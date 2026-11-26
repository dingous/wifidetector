//! Motion evidence from comparable frames in time, never spatial channel shape.
//! This does not establish occupancy: a stationary person can have no motion.
use std::collections::VecDeque;

pub const WINDOW_FRAMES: usize = 32;
pub const CAPTURE_BINS: usize = 56;

#[derive(Clone, Copy, Debug, serde::Serialize, serde::Deserialize)]
pub struct MotionIndicator {
    pub score: f64,
    pub threshold: f64,
    pub moving: bool,
}

pub fn parse_threshold(value: &str) -> Result<f64, &'static str> {
    let threshold = value.parse::<f64>().map_err(|_| "expected a number")?;
    if !threshold.is_finite() || threshold <= 0.0 || threshold >= 1.0 {
        return Err("motion threshold must be finite and between zero and one");
    }
    Ok(threshold)
}

/// Same full-window measurement and strict comparison used by offline replay.
/// No adaptive baseline subtraction: it would change the fitted score's scale.
pub fn indicator(history: &VecDeque<Vec<f64>>, threshold: f64) -> Option<MotionIndicator> {
    if history.len() < WINDOW_FRAMES || !threshold.is_finite() || threshold <= 0.0 || threshold >= 1.0 {
        return None;
    }
    let score = measure(history)?.score;
    Some(MotionIndicator { score, threshold, moving: score > threshold })
}

#[derive(Clone, Copy, Debug)]
pub struct TemporalMotion {
    pub step_rms: f64,
    pub window_rms: f64,
    pub score: f64,
}

/// Normalize frame-wide gain before comparing subcarrier shapes. Use the same
/// first 56 bins retained by real recording exports, so offline replay executes
/// the production calculation rather than an approximation over different bins.
pub fn measure(history: &VecDeque<Vec<f64>>) -> Option<TemporalMotion> {
    let rows: Vec<_> = history.iter().rev().take(WINDOW_FRAMES).collect();
    if rows.len() < 2 {
        return None;
    }
    let bins = rows[0].len().min(CAPTURE_BINS);
    if bins < 2 || rows.iter().any(|r| r.len().min(CAPTURE_BINS) != bins) {
        return None;
    }
    let mut normalized = Vec::with_capacity(rows.len());
    for row in rows {
        if row[..bins].iter().any(|x| !x.is_finite() || *x < 0.0) {
            return None;
        }
        let rms = (row[..bins].iter().map(|x| x * x).sum::<f64>() / bins as f64).sqrt();
        if !rms.is_finite() || rms <= 1e-9 {
            return None;
        }
        normalized.push(row[..bins].iter().map(|x| x / rms).collect::<Vec<_>>());
    }
    let step_rms = (normalized[0]
        .iter()
        .zip(&normalized[1])
        .map(|(a, b)| (a - b).powi(2))
        .sum::<f64>()
        / bins as f64)
        .sqrt();
    let mut variance = 0.0;
    for k in 0..bins {
        let mean = normalized.iter().map(|r| r[k]).sum::<f64>() / normalized.len() as f64;
        variance += normalized
            .iter()
            .map(|r| (r[k] - mean).powi(2))
            .sum::<f64>()
            / normalized.len() as f64;
    }
    let window_rms = (variance / bins as f64).sqrt();
    Some(TemporalMotion {
        step_rms,
        window_rms,
        score: (0.5 * step_rms + 0.5 * window_rms).clamp(0.0, 1.0),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn indicator_requires_full_window_and_valid_threshold() {
        let mut h: VecDeque<_> = (0..31).map(|_| vec![1.0, 2.0]).collect();
        assert!(indicator(&h, 0.07).is_none());
        h.push_back(vec![1.0, 2.0]);
        assert!(!indicator(&h, 0.07).unwrap().moving);
        for value in ["NaN", "inf", "-1", "0", "1", "bad"] {
            assert!(parse_threshold(value).is_err());
        }
        assert_eq!(parse_threshold("0.07"), Ok(0.07));
    }
    #[test]
    fn shaped_but_stationary_channel_has_no_motion() {
        let profile = vec![0.0, 1.0, 100.0, 3.0, 90.0, 0.0];
        let h = (0..32).map(|_| profile.clone()).collect();
        assert!(measure(&h).unwrap().score < 1e-12);
    }
    #[test]
    fn frame_wide_gain_is_not_body_motion() {
        let h = (1..33)
            .map(|gain| vec![0.0, gain as f64, 9.0 * gain as f64, 3.0 * gain as f64])
            .collect();
        assert!(measure(&h).unwrap().score < 1e-12);
    }
    #[test]
    fn changing_channel_shape_is_temporal_evidence() {
        let h = (0..32)
            .map(|i| {
                if i % 2 == 0 {
                    vec![1.0, 8.0, 2.0]
                } else {
                    vec![8.0, 1.0, 2.0]
                }
            })
            .collect();
        assert!(measure(&h).unwrap().score > 0.25);
    }
    #[test]
    fn insufficient_or_invalid_frames_are_not_measurements() {
        assert!(measure(&VecDeque::new()).is_none());
        assert!(measure(&VecDeque::from([vec![1.0, 2.0]])).is_none());
        for bad in [
            vec![0.0, 0.0],
            vec![f64::NAN, 1.0],
            vec![f64::INFINITY, 1.0],
            vec![-1.0, 2.0],
            vec![1.0],
        ] {
            assert!(measure(&VecDeque::from([vec![1.0, 2.0], bad])).is_none());
        }
    }
}
