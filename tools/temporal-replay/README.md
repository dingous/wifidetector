# Offline temporal motion replay

This tool executes the production `temporal_motion.rs` module on existing,
locally stored ESP32 JSONL recordings. It does not open a camera, generate live
sensor data, train a pose model, or change the running server.

```powershell
cargo run --locked --release --manifest-path tools/temporal-replay/Cargo.toml -- absent=C:/private/empty.jsonl still=C:/private/still.jsonl walking=C:/private/walking.jsonl
```

Keep captures and reports outside the repository: they contain personal sensing
data. Labels are supplied by the operator, not inferred ground truth.

The motion score compares the first 56 recorded amplitude bins after normalizing
each frame by its RMS gain. It averages the newest normalized frame difference
and temporal standard deviation over 32 frames. Static differences between
subcarriers and uniform receiver gain changes cannot independently trigger motion.
Normalization can also suppress real motion that changes only common gain.

Replay excludes edge-vitals messages, empty housekeeping snapshots, duplicate or
nonincreasing timestamps, stale nodes, invalid samples, and warm-up windows. A
gap over 0.5 seconds resets history. Each recording has separate state. Samples
must declare the ESP32 source and must not declare simulation; this is a format
guard, not cryptographic proof of provenance. Only node 1 is evaluated.

The first 60% of each session selects a threshold by training macro accuracy,
with equal weight per labeled recording. The final 40%, after a five-second
purge, evaluates it. These are correlated frames from the same sessions, not an
independent session or room test. Reported legacy fractions are recorded old
decisions, not a replay of the complete old classifier. The fitted threshold
is reported only; it is not installed as a universal runtime threshold.

For a locally validated setup the operator may explicitly install that threshold
with `RUVIEW_TEMPORAL_MOTION_THRESHOLD` (finite, strictly between 0 and 1). The
server publishes the full-window score, threshold and motion decision under
`node_features[].temporal_motion`. The motion card uses this evidence directly,
without the legacy adaptive baseline or occupancy classification. Radio gaps
over 0.5 seconds invalidate the indicator and restart its window. It remains an
experimental room-specific motion indicator, not a validated occupancy detector.

`Dockerfile.live` is a local overlay for an existing sensing image. Stage the
release binary as `sensing-server`, `ui/components/SensingTab.js`,
`ui/components/temporal-motion-view.js`, `ui/services/sensing.service.js`, and `ui/sw.js` in a separate build
directory. Pass the original image digest as `BASE_IMAGE`. Never include captures,
server data, credentials or environment files in that context. Preserve `/app/data`
in a private volume and retain the stopped original container for rollback.
Keep the original API token enforcement, loopback HTTP/WebSocket publication and
restricted UDP ingress. Set `CSI_SOURCE=esp32`; no demo source is needed.

The opt-in `installation-profile.json` template activates the single-ESP32 UI
profile only when copied to `/app/ui/installation-profile.json`. Stage `app.js`,
`gaussian-splats.js` and `SingleEsp32Profile.js` with the other overlay files.
All ten navigation views then describe this installation's measured capabilities;
pose and occupancy are explicitly unvalidated, and demo generators are not
initialized. The Sensing 3D map lays real amplitudes on a schematic grid. It is
not recovered room geometry. Points and the prominent motion status are
red/green/gray according to the real temporal decision. The renderer's
`realMotionOnly` mode never creates a randomized body or breathing animation.
Stage Three.js r128 as `three-r128.min.js`, with `three-LICENSE.txt`, from the
official `mrdoob/three.js` r128 release so the browser needs no external CDN.
Verify the checksum in `three-r128-provenance.json` and copy `dockerignore.live`
as `.dockerignore` into the staging directory before building. Its allowlist
excludes any private runtime checks, captures, reports and screenshots.

Live Demo and Sensing share the same real-stream panel and WebGL canvas. Tab
switches move that panel without inventing new data, duplicating element IDs,
starting a second renderer or enabling a client simulation fallback.

The operator can select `profile: original-calibrated` to restore the upstream
tab layout instead of the single-ESP32 profile. In that layout Sensing retains
its original viewport and side panels, while its motion classification uses the
published temporal score and calibrated threshold. The real-only renderer and
no-signal timeout remain enabled; this UI rollback does not change firmware,
recordings, server-side processing or the installed threshold.

`OriginalRealPanels.js` configures the remaining original-layout tabs for real
radio state. It bypasses the Hardware demo generator and the unvalidated pose
auto-demo, preserves the original Sensing viewport, and exposes downloaded model
compatibility through `model-catalog.json`. Official checkpoints are stored in
the private data volume's `model-downloads` directory, never the image context
or active model-discovery directory. See
`docs/validation/2026-11-26-single-esp32-model-compatibility.md` for the audit.

For deployment, stage `refresh.html`, `refresh.js`, and a `build-info.json` with
the public release `version` and the tested Git `revision` (7–40 lowercase hex
characters). The header shows that revision. `/ui/refresh.html` replaces only
RuView UI caches and its service-worker registration; it preserves browser API
credentials and sensor settings. Public shell assets prefer the current network
version with an offline cache fallback. Authenticated APIs remain network-only.

Quiet motion evidence cannot distinguish an empty room from a stationary person.
Existing adaptive model feature fields and runtime occupancy heuristics are not
retrained by this tool. A validation file containing only decisions and no raw
amplitudes cannot be used to validate a changed temporal calculation.

```powershell
cargo test --locked --manifest-path tools/temporal-replay/Cargo.toml
```

Unit tests use deterministic artificial inputs solely to verify the algorithm
and parser. Measurement reports must use actual recordings, never these fixtures.


## Browser motion confirmation review

`node tools/temporal-replay/filter-confirmation.mjs still=C:/private/still.jsonl walking=C:/private/walking.jsonl`
recomputes the normalized 32-frame score from real captures and executes the
same browser confirmation filter as the live UI. Output contains aggregate
counts only. Raw scores and the server API remain unchanged; this is an alert
confirmation layer (0.8 s above 1.2 times the calibrated threshold to enter, 0.4 s below
the original calibrated threshold to leave), not a new presence model. Gaps, invalid frames and reconnects reset
confirmation. All UI subscribers receive the same confirmed view.

Counts describe a retrospective review of the same sessions used to choose the
confirmation duration. They are not independent accuracy estimates. Continuous
counts carry state within each recording; cold-start counts restart at each
block to expose the initial detection delay. Sustained interference can still
trigger alerts. Sub-0.8 s movement can be suppressed along with brief noise.
Live walking and quiet validation remains necessary after installation.


## Published-score recovery replay

`node tools/temporal-replay/published-motion.mjs still=C:/private/still.jsonl walking=C:/private/walking.jsonl`
executes the UI filter on the original published temporal scores, including null
windows. This is the appropriate replay for stream interruption diagnostics;
recomputing scores from exported amplitudes would omit backend grid resets.

When an already confirmed movement loses its score during a fresh, online
radio window rebuild, the UI remains unavailable. Decision memory can resume
only on a valid above-maintenance-threshold sample within 2.0 seconds of the
last confirmed sample. This deadline never extends on missing frames. Source
changes, stale nodes, malformed scores, clock resets, changed thresholds and
longer gaps discard that memory. A quiet recovery never resumes movement.
The new logic removes extra onset delay after a short rebuild; it does not
remove genuine missing-score intervals or mix 128/192-subcarrier windows.
