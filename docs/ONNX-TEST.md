# ONNX browser detector test bundle

This branch keeps the existing CineViz application and replaces automatic shot detection with the locally validated ONNX pipeline. EDL-based analysis remains available. There is no automatic fallback to the previous rules detector.

## Run

Use Node 20.19+ or Node 22.12+ (Node 24 was used for local verification).

```sh
npm ci
npm run dev
```

For a GitHub Pages build:

```sh
GITHUB_PAGES=true npm run build
npm run check:web-release
```

The manifest and both model files are tracked under `public/models.local/`. Vite copies them into the generated website; visitors download them and compute in their browser with ONNX Runtime Web/WASM. No Jianying process, native ByteNN library or inference server is needed at runtime. Model files are SHA-256 checked before inference.

## Input and limits

Automatic detection sequentially decodes all frames from MP4/MOV/M4V containers. The codec must be supported by the browser's WebCodecs implementation. Color is sampled approximately every 0.5 seconds; shot thumbnails use the middle frame. Output retains source frame numbers, presentation timestamps, model identity and timing information.

Case01 (89.356 seconds, 2678 frames) previously produced 24 automatic boundary candidates / 25 shots in the local browser test. This case participated in development and is not a held-out accuracy benchmark. General accuracy, long-film memory use and cross-browser performance are not established by this upload.

## Model provenance

The two networks were converted locally from installed Jianying 11.7.0 assets. They are not self-trained weights. The repository owner requested this test upload; that instruction does not establish a license from the original model owner. No independent redistribution license is asserted by this bundle. The unrelated CineScale H5 and private research/user data are excluded.

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| backbone.onnx | 2,377,373 | 9e073a8c6011586b3eb97534f094f0a593bc32b268a6f5ef414f76be10e02fc5 |
| temporal.onnx | 1,239,803 | e542b93b166a9ba6cfe9405affd63c4b87f74f8d78d2f1b377ba9ed50682c1a3 |
