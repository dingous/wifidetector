use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    env,
    fs::File,
    io::{BufRead, BufReader},
};
#[path = "../../../v2/crates/wifi-densepose-sensing-server/src/temporal_motion.rs"]
mod temporal_motion;

fn quantile(values: &[f64], q: f64) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[((sorted.len() - 1) as f64 * q).round() as usize]
}

fn replay(label: &str, path: &str) -> Result<Value, Box<dyn std::error::Error>> {
    if !["absent", "still", "walking"].contains(&label) {
        return Err("unknown label".into());
    }
    let mut history = VecDeque::new();
    let mut last_time: Option<f64> = None;
    let mut samples = Vec::new();
    let mut excluded = 0usize;
    let mut gaps = 0usize;
    for line in BufReader::new(File::open(path)?).lines() {
        let line = line?;
        if line.len() > 2_000_000 {
            return Err("oversized recording frame".into());
        }
        let frame: Value = serde_json::from_str(&line)?;
        // Broadcast recordings also contain edge-vitals messages, which have
        // neither the CSI amplitude array nor a comparable capture timestamp.
        // They must not be inserted as zero-amplitude temporal samples.
        if frame["type"] == "edge_vitals" {
            excluded += 1;
            continue;
        }
        if frame.get("source").and_then(Value::as_str) != Some("esp32")
            || frame.get("_simulated").and_then(Value::as_bool) == Some(true)
        {
            return Err("replay accepts real ESP32 frames only".into());
        }
        let nf = frame["node_features"]
            .as_array()
            .and_then(|a| a.iter().find(|x| x["node_id"] == 1));
        if nf.is_none() || nf.unwrap()["stale"] == true {
            excluded += 1;
            history.clear();
            continue;
        }
        let Some(time) = frame["timestamp"].as_f64().filter(|x| x.is_finite()) else {
            excluded += 1;
            continue;
        };
        let node = frame["nodes"]
            .as_array()
            .and_then(|a| a.iter().find(|x| x["node_id"] == 1));
        let Some(amps) = node
            .and_then(|x| x["amplitude"].as_array())
            .filter(|a| !a.is_empty())
        else {
            // Housekeeping broadcasts with no CSI are not a radio sample or
            // a grid transition. The next real timestamp still enforces gaps.
            excluded += 1;
            continue;
        };
        let Some(amps) = amps.iter().map(Value::as_f64).collect::<Option<Vec<_>>>() else {
            excluded += 1;
            history.clear();
            continue;
        };
        if let Some(prev) = last_time {
            if time <= prev {
                excluded += 1;
                continue;
            }
            if time - prev > 0.5 {
                gaps += 1;
                history.clear();
            }
        }
        last_time = Some(time);
        history.push_back(amps);
        while history.len() > temporal_motion::WINDOW_FRAMES {
            history.pop_front();
        }
        // Do not score warm-up, including after a real gap or grid transition.
        if history.len() < temporal_motion::WINDOW_FRAMES {
            continue;
        }
        if let Some(m) = temporal_motion::measure(&history) {
            samples.push((
                time,
                m.score,
                m.step_rms,
                m.window_rms,
                nf.unwrap()["classification"]["motion_level"].as_str() == Some("present_moving"),
            ));
        } else {
            history.clear();
            excluded += 1;
        }
    }
    if samples.len() < 100 {
        return Err("insufficient real comparable frames".into());
    }
    let start = samples.first().unwrap().0;
    let duration = samples.last().unwrap().0 - start;
    // Temporal block split, never a random frame split. A full 5-second purge
    // exceeds the 32-frame measurement window for these ~32 Hz captures.
    let mut blocks = Vec::new();
    for (name, lo, hi) in [
        ("train", start, start + duration * 0.6),
        ("heldout", start + duration * 0.6 + 5.0, start + duration),
    ] {
        let selected: Vec<_> = samples.iter().filter(|s| s.0 >= lo && s.0 <= hi).collect();
        if selected.is_empty() {
            return Err("empty temporal block".into());
        }
        let scores: Vec<_> = selected.iter().map(|s| s.1).collect();
        blocks.push(json!({"split":name,"frames":selected.len(),
            "score_p50":quantile(&scores,0.5),"score_p95":quantile(&scores,0.95),
            "score_p99":quantile(&scores,0.99),
            "fixed_threshold_moving_fraction":scores.iter().filter(|s| **s>0.12).count() as f64/scores.len() as f64,
            "legacy_moving_fraction":selected.iter().filter(|s| s.4).count() as f64/selected.len() as f64,
            "scores":scores}));
    }
    Ok(
        json!({"label":label,"evidence":"MEASURED_REPLAY","duration_s":duration,
        "excluded":excluded,"gaps":gaps,"blocks":blocks}),
    )
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut results = Vec::new();
    for arg in env::args().skip(1) {
        let (label, path) = arg.split_once('=').ok_or("expected label=path")?;
        results.push(replay(label, path)?);
    }
    if results.is_empty() {
        return Err("provide labeled real recordings".into());
    }
    // Fit a motion-only threshold on TRAIN blocks, giving each confirmed class
    // equal weight. Never optimize on held-out samples or call quiet absence.
    let mut quiet_train = Vec::new();
    let mut candidates = Vec::new();
    for r in &results {
        candidates.extend(
            r["blocks"][0]["scores"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_f64),
        );
        if r["label"] == "absent" || r["label"] == "still" {
            quiet_train.extend(
                r["blocks"][0]["scores"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(Value::as_f64),
            );
        }
    }
    if quiet_train.is_empty() {
        return Err("need quiet training recordings".into());
    }
    if !results.iter().any(|r| r["label"] == "walking") {
        return Err("need walking training recording".into());
    }
    candidates.sort_by(f64::total_cmp);
    candidates.dedup_by(|a, b| *a == *b);
    let mut threshold = 0.0;
    let mut train_macro_accuracy = -1.0;
    for candidate in candidates {
        let mut accuracy = 0.0;
        for r in &results {
            let moving = r["label"] == "walking";
            let scores = r["blocks"][0]["scores"].as_array().unwrap();
            accuracy += scores
                .iter()
                .filter(|x| (x.as_f64().unwrap() > candidate) == moving)
                .count() as f64
                / scores.len() as f64;
        }
        accuracy /= results.len() as f64;
        if accuracy > train_macro_accuracy {
            threshold = candidate;
            train_macro_accuracy = accuracy;
        }
    }
    let quiet_p99 = quantile(&quiet_train, 0.99);
    for r in &mut results {
        for b in r["blocks"].as_array_mut().unwrap() {
            let scores = b["scores"].as_array().unwrap();
            let fraction = scores
                .iter()
                .filter(|x| x.as_f64().unwrap() > threshold)
                .count() as f64
                / scores.len() as f64;
            let conservative = scores
                .iter()
                .filter(|x| x.as_f64().unwrap() > quiet_p99)
                .count() as f64
                / scores.len() as f64;
            b["train_fitted_moving_fraction"] = json!(fraction);
            b["quiet_train_p99_moving_fraction"] = json!(conservative);
            b.as_object_mut().unwrap().remove("scores");
        }
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&json!({"schema":"temporal-replay-v1",
        "threshold":threshold,"threshold_fit":"macro accuracy across confirmed training classes only",
        "training_macro_accuracy":train_macro_accuracy,"quiet_train_p99":quiet_p99,
        "limitation":"within-session temporal holdout; not independent-room or session validation; motion is not occupancy",
        "results":results}))?
    );
    Ok(())
}

#[cfg(test)]
mod replay_tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT: AtomicUsize = AtomicUsize::new(0);

    fn fixture(extra_snapshots: bool, simulated: bool) -> std::path::PathBuf {
        let path = env::temp_dir().join(format!(
            "temporal-test-{}-{}.jsonl",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let mut file = File::create(&path).unwrap();
        for i in 0..500 {
            let frame = json!({"type":"sensing_update", "source":"esp32", "_simulated":simulated,
                "timestamp": i as f64 * 0.05,
                "nodes":[{"node_id":1,"amplitude":[1.0,9.0,2.0]}],
                "node_features":[{"node_id":1,"stale":false,"classification":{"motion_level":"absent"}}]});
            writeln!(file, "{frame}").unwrap();
            if extra_snapshots {
                writeln!(file, "{frame}").unwrap();
                let mut empty = frame.clone();
                empty["nodes"][0]["amplitude"] = json!([]);
                writeln!(file, "{empty}").unwrap();
                writeln!(file, "{{\"type\":\"edge_vitals\"}}").unwrap();
            }
        }
        path
    }

    #[test]
    fn housekeeping_and_duplicate_broadcasts_do_not_change_radio_windows() {
        let clean = fixture(false, false);
        let noisy = fixture(true, false);
        let a = replay("absent", clean.to_str().unwrap()).unwrap();
        let b = replay("absent", noisy.to_str().unwrap()).unwrap();
        std::fs::remove_file(clean).unwrap();
        std::fs::remove_file(noisy).unwrap();
        assert_eq!(a["blocks"], b["blocks"]);
        assert_eq!(b["excluded"], 1500);
        assert_eq!(b["gaps"], 0);
    }

    #[test]
    fn simulated_capture_is_rejected() {
        let path = fixture(false, true);
        let result = replay("walking", path.to_str().unwrap());
        std::fs::remove_file(path).unwrap();
        assert!(result.unwrap_err().to_string().contains("real ESP32"));
    }
}
