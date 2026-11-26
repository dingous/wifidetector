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

Quiet motion evidence cannot distinguish an empty room from a stationary person.
Existing adaptive model feature fields and runtime occupancy heuristics are not
retrained by this tool. A validation file containing only decisions and no raw
amplitudes cannot be used to validate a changed temporal calculation.

```powershell
cargo test --locked --manifest-path tools/temporal-replay/Cargo.toml
```

Unit tests use deterministic artificial inputs solely to verify the algorithm
and parser. Measurement reports must use actual recordings, never these fixtures.
