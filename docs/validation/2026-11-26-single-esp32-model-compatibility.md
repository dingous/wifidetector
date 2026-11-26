# Single ESP32 model compatibility audit

Scope: the installed ESP32-S3 single-link capture and Rust sensing server. No
camera, synthetic sensing stream or training run was used for this audit.

## Download and format evidence — MEASURED

The official Hugging Face artifacts were downloaded at immutable revisions;
filenames, revisions and SHA-256 values are recorded in
`tools/temporal-replay/model-catalog.json`. Weights and runtime reports stay
outside Git and the image build context. The server copies are under
`data/model-downloads/official-20261126`, outside the active model discovery
directory, so downloading cannot implicitly activate a pose model.

The downloaded encoder headers were parsed without executing downloaded code:
`model.safetensors` has an 8→64→128 encoder and a 128-dimensional presence head;
`csi-embed-v2.safetensors` has 8→64→128 weights and no pose decoder.

The installed binary successfully ran:

```text
sensing-server --convert-model data/model-downloads/official-20261126/encoder/model.safetensors --convert-out data/model-downloads/official-20261126/encoder/format-test-only.rvf
```

That verifies container conversion only. The model-format module explicitly
states that flattening tensors into RVF does not adapt the decoder architecture
or establish end-to-end pose inference. The converted artifact is not activated.

## Compatibility limitations — SOURCE CONTRACT

The official MM-Fi model requires input `[3,114,10]` amplitude at 100 Hz and
its matching PyTorch architecture. The current single-link ESP32 stream cannot
supply those three independent antenna links. Copying or interpolating one link
would not create the missing measurements. Its checkpoint was downloaded but not
deserialized or loaded into the live pose path.

The MM-Fi file checksum matches the pinned revision's Hugging Face LFS SHA-256
`52b7a9...ce78c`, but the accompanying model card and metadata cite a different
checksum (`d43ccd...6e13e`). Therefore the benchmark attribution is not accepted
as verified for this downloaded checkpoint. No pose accuracy is claimed here.

The published CSI encoder's temporal-triplet metric measures embedding quality,
not human presence accuracy. Its presence head was not validated with independent
empty/stationary/occupied recordings in this installation and is not enabled.

## UI behavior

The original Sensing viewport and calibrated motion computation remain intact.
In the `original-calibrated` installation mode, all navigation views show real
radio state or explicit capability limits. Hardware does not create randomized
CSI; Live Demo shares the actual Sensing renderer; Training lists downloaded
models and existing recordings; Pose Fusion does not start a camera; Observatory
shows the real stream without invented scenarios. These are working views, not
evidence that unsupported pose, counting or medical functions have been solved.

Sources:

- https://huggingface.co/ruvnet/wifi-densepose-pretrained
- https://huggingface.co/ruvnet/wifi-densepose-mmfi-pose
- `docs/huggingface/MODEL_CARD.md` (Rust conversion caveat)
- `v2/crates/wifi-densepose-sensing-server/src/model_format.rs`
