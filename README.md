# GoPro Frame Extractor

Extract visually distinct JPEG or PNG stills from an original GoPro MP4 and embed GPS fixes from the camera’s telemetry as EXIF metadata.

The CLI identifies objects and transcribes visible text during extraction. Use `--analyze-only` to run analysis on saved frames. Each preset writes a JSON report with one record per frame.

- `low` runs object detection and OCR locally on the CPU by default.
- `medium`, `high`, and `higher` run Qwen3-VL locally.
- `codex` uses the signed-in Codex CLI to send frame copies with embedded GPS metadata removed to OpenAI for analysis.

## Install and run

Install Node.js 22.15 or later in the 22.x series, or Node.js 24.x. For MP4 extraction, install a full FFmpeg 5.1+ build with the `rawvideo` encoder. Put `ffmpeg` and `ffprobe` on `PATH`, or set `FRAME_EXTRACTOR_FFMPEG` and `FRAME_EXTRACTOR_FFPROBE` to their executable paths. [Download FFmpeg](https://ffmpeg.org/download.html)

```sh
npm ci
npm start -- --help
npm start -- ./GH010001.MP4 --output-dir ./output
```

Omit `--analysis-quality` to use `low`. For an extraction without analysis, run `npm start -- ./GH010001.MP4 --no-analysis`. To install the CLI globally, run `npm install --global .` from the checkout and use `frame-extractor` in place of `npm start --`.

## Optional Qwen model setup

The default `low` preset uses lightweight object detection and OCR models on the CPU. Qwen3-VL and llama.cpp are optional for `medium`, `high`, and `higher`. To run the 8B model on a new extraction, use `npm start -- ./GH010001.MP4 --analysis-quality higher`.

The default model cache on Windows is `%LOCALAPPDATA%\frame-extractor`. On other platforms it is `$XDG_CACHE_HOME/frame-extractor` or `~/.cache/frame-extractor`. Set `FRAME_EXTRACTOR_MODEL_CACHE` to use a different cache directory. The first run downloads and verifies the files for the selected preset. [Qwen3-VL weights](https://hub.docker.com/r/ai/qwen3-vl/tags)

| Preset | Subdirectory within the model cache | Files | Approximate size |
| --- | --- | --- | --- |
| `medium` | `vision/qwen3-vl-2b/` | `model.gguf`, `projector.gguf` | 1.95 GB total |
| `high` | `vision/qwen3-vl-4b/` | `model.gguf`, `projector.gguf` | 3.38 GB total |
| `higher` | `vision/qwen3-vl-8b/` | `model.gguf`, `projector.gguf` | 6.31 GB total |

On Windows x64, the CLI checks for the pinned Vulkan executable at `.model-cache/vision/llama.cpp-b13565/llama-server.exe` in the project. If it is absent, the CLI uses or installs the portable runtime under `vision/llama.cpp-b13565/` in the model cache. The installer uses Windows’ built-in ZIP-capable `tar.exe`, including when the CLI is launched from Git Bash. On other platforms, put a multimodal `llama-server` on `PATH`. Set `FRAME_EXTRACTOR_LLAMA_SERVER` to the path of a specific executable to override the lookup. If Windows returns `Access is denied` from the app cache, use the working executable in the project cache or set the override to an executable Windows allows. [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)

The Windows CLI prefers the first NVIDIA device reported by llama.cpp. To choose another device, list the devices with the executable you use and set `FRAME_EXTRACTOR_LLAMA_DEVICE` to its ID. These PowerShell commands use the project copy and show an example device ID.

```powershell
& ".\.model-cache\vision\llama.cpp-b13565\llama-server.exe" --list-devices
$env:FRAME_EXTRACTOR_LLAMA_DEVICE = "Vulkan1"
npm start -- --analyze-only ./output/GH010001 --analysis-quality high
```

The `higher` preset lets llama.cpp fit model layers to available GPU memory and keep the remaining layers in system RAM. Processing may take longer when the model uses both CPU and GPU.

## Object and text analysis

The CLI detects objects and reads visible text after extraction. Use `--analyze-only` to rerun this step on an existing result directory containing a `frames/` folder. This mode takes an optional `--analysis-quality` value and reads the saved JPEG and PNG frames directly.

```sh
npm start -- --analyze-only ./output/GH010001 --analysis-quality medium
npm start -- --analyze-only ./output/GH010001 --analysis-quality high
npm start -- --analyze-only ./output/GH010001 --analysis-quality higher
```

| Quality | Analysis engine | Report |
| --- | --- | --- |
| `low` (default) | YOLOX-Nano with COCO labels, PP-OCRv3, and English/French Tesseract on CPU | `frame_analysis.local.json` |
| `medium` | Quantized Qwen3-VL 2B Instruct with images up to 1280 px on the longest edge | `frame_analysis.medium.json` |
| `high` | Quantized Qwen3-VL 4B Instruct with images up to 1920 px on the longest edge | `frame_analysis.high.json` |
| `higher` | Quantized Qwen3-VL 8B Instruct with images up to 2304 px on the longest edge | `frame_analysis.higher.json` |
| `codex` | Online image analysis with the Codex CLI | `frame_analysis.codex.json` |

See the [GH011667 comparison matrix](FRAME_ANALYSIS_COMPARISON.md) for the frame-by-frame comparison of `low`, `medium`, `high`, `higher`, and the Codex report.

Each report is a JSON array with one record per frame. The CLI writes the report after all frames finish. A successful rerun replaces the report for the selected quality.

```json
[
  {
    "frame": "frame_000010.jpg",
    "objects": ["black sign", "snowy mountain range"],
    "text": ["COURCHEVEL"]
  }
]
```

The Qwen presets identify objects from the complete image and use Tesseract and Qwen to transcribe cropped text regions. Inference runs on your machine and works offline once the required files are cached. Distant or blurred lettering can be missed or misread.

When llama.cpp returns an empty grammar stack error, the CLI retries the same request once with a simpler JSON grammar and validates the reply.

The `higher` preset routes more uncertain OCR crops through the 8B model and checks the full image for text when the detector finds no crops.

### Codex CLI setup

Install or update the Codex CLI and sign in. The `codex` preset uses the CLI’s saved authentication and requires an internet connection. [Codex CLI documentation](https://learn.chatgpt.com/docs/codex/cli)

```sh
npm install -g @openai/codex@latest
codex login
npm start -- --analyze-only ./output/GH010001 --analysis-quality codex
```

You can also pass `--analysis-quality codex` with an input MP4 to run it after extraction. Selecting this preset sends a temporary copy of each selected frame to OpenAI’s Codex service. The copies have embedded EXIF and GPS metadata removed. The report is saved beside the extracted frames as `frame_analysis.codex.json`. Set `FRAME_EXTRACTOR_CODEX` to select a specific Codex executable.

## Frame-selection encoder

The frame selector uses a pinned 352 MB CLIP ViT-B/32 image encoder and verifies its SHA-256. Run `npm start -- --prepare-model` to cache or verify the frame-selection encoder in advance. A run with the chosen `--analysis-quality` prepares the models for object and text analysis. For an offline CLIP install, place the pinned artifact in the model cache as `fd6e1402a588279d1723c7534d4bcba5bc0b14b47dfab0e46f8c47b8270d7d40.onnx`, then run `npm start -- --prepare-model --model ViT-B-32` to verify it locally. [Model artifact](https://huggingface.co/Xenova/clip-vit-base-patch32/blob/6ef1ebc/onnx/vision_model.onnx)

If the CLIP download is unreachable, the automatic model choice tries a checksum-pinned 3.7 MB MobileNetV2 encoder from GitHub. A cached CLIP checkpoint takes priority, followed by a cached MobileNetV2 checkpoint. The CLI reports the fallback and records the actual checkpoint in `metadata.json`. MobileNetV2 compares image-classification scores, so it can select a different set of frames. Use `--model ViT-B-32` to require CLIP or `--model MobileNetV2` to pick the smaller encoder directly. [ONNX Model Zoo MobileNetV2](https://github.com/onnx/models/tree/main/validated/vision/classification/mobilenet)

`--device` sets the ONNX device for frame selection. CPU is the default. Use `--device auto` to use CUDA when the installed ONNX Runtime supports it and can start a CUDA session. Use `--device cuda` to require CUDA. The pinned runtime's prebuilt Windows package supports CPU for this workflow. [ONNX Runtime Node.js provider support](https://onnxruntime.ai/docs/get-started/with-javascript/node.html#supported-versions)

## Command reference

### Extraction and analysis

| Option | Default | Effect |
| --- | --- | --- |
| `--output-dir PATH` | `output` | Parent directory for results. |
| `--sample-fps RATE` | `2` | Sampling targets per second. The rate must be greater than zero. |
| `--similarity-threshold N` | `0.90` | Cosine similarity cutoff from `-1` to `1`. Higher values make more views eligible. |
| `--min-interval SECONDS` | `0.5` | Minimum time between selected frames. Use `0` to remove that minimum. |
| `--history-window SECONDS` | `10` | Lookback for frame comparisons. Use `0` to compare with the last selected frame only. |
| `--model NAME` | `ViT-B-32` | Select `ViT-B-32`, `MobileNetV2`, or a custom ONNX encoder with `--pretrained`. |
| `--pretrained MANIFEST` | — | Path to a local ONNX encoder manifest. |
| `--device MODE` | `cpu` | ONNX inference device for frame selection. Accepts `cpu`, `cuda`, or `auto`. |
| `--batch-size COUNT` | `16` | Positive integer limit for encoder inference batches. |
| `--image-format FORMAT` | `jpeg` | Export `jpeg` or `png` with embedded GPS EXIF. |
| `--jpeg-quality N` | `90` | JPEG compression quality from `1` to `100`. |
| `--gps-max-offset SECONDS` | `1` | Maximum separation between a frame and its matched GPS fix. |
| `--no-contact-sheet` | Off | Skip contact sheets. |
| `--no-analysis` | Off | Skip object and text analysis after extraction. |
| `--analysis-quality LEVEL` | `low` | Choose `low`, `medium`, `high`, `higher`, or `codex` for object and text analysis. |

### Image quality filter

| Option | Default | Effect |
| --- | --- | --- |
| `--quality-filter` | Off | Enable exposure and blur checks. |
| `--no-exposure-check` | Off | Disable the exposure check when the filter is enabled. |
| `--no-blur-check` | Off | Disable the blur check when the filter is enabled. |
| `--black-level N` | `12` | Near-black luminance threshold from `0` to `255`. |
| `--white-level N` | `243` | Near-white luminance threshold from `0` to `255`. It must be greater than the black level. |
| `--exposure-fraction N` | `0.98` | Reject a frame if its near-black fraction or its near-white fraction reaches this threshold. Accepts values greater than `0` through `1`. |
| `--min-sharpness N` | `25` | Minimum Laplacian variance on 8-bit luminance. |

### Standalone commands

| Option | Effect |
| --- | --- |
| `--analyze-only DIRECTORY` | Analyze saved frames. Pair with the optional `--analysis-quality LEVEL` and supply the result directory. |
| `--prepare-model` | Cache or verify the frame-selection encoder. Accepts `--model NAME` and `--pretrained MANIFEST`. |
| `-h`, `--help` | List command usage and options. |
| `-v`, `--version` | Print the CLI version. |

## Output and settings

The result is written to `output/GH010001/` with the extracted images, `metadata.json`, and numbered contact sheets. A result directory must be new for each run. JPEG and PNG files carry latitude and longitude, GPS time when available, and WGS 84 ellipsoid height from a 3D fix. `metadata.json` also records matched GPS sample times and timing offsets. [CIPA EXIF 3.1 standard](https://www.cipa.jp/e/std/std-sec.html)

On Windows, check an exported JPEG under **File Explorer → Properties → Details → GPS**.

By default the CLI samples two frames per second and accepts GPS fixes within one second of a frame. Candidates with missing or stale fixes are skipped, and the run fails if no candidates can be geotagged. Use the original camera MP4 with the GoPro GPMF GPS track. [GoPro telemetry documentation](https://gopro.github.io/gpmf-parser/)

```powershell
npm start -- .\GH010001.MP4 --output-dir .\experiment --sample-fps 4 --similarity-threshold 0.94 --gps-max-offset 0.5
```

The image-quality checks use 8-bit luminance with BT.709 coefficients after resizing to fit within 256 × 256 pixels. The blur threshold is the variance of the four-neighbor Laplacian. Scores can differ slightly across providers or batch sizes. For repeat comparisons on the same configuration and runtime, use a score tolerance of `1e-5`.

### Local ONNX checkpoint

For compatible local image encoders, use `--model NAME --pretrained path/to/manifest.json`. The model accepts an RGB float32 NCHW input with a square image and a dynamic batch or batch size 1. The input may declare symbolic channel or spatial dimensions. The CLI feeds three channels and the square size specified in the manifest. The model output must be a float32 or float64 `[batch, embedding_size]` tensor. The manifest includes `model`, `checkpoint`, `file` (relative to the manifest or absolute), `sha256`, `input`, `output`, `size`, `mean`, and `std`. Supply a standalone ONNX file with its weights included.

## Verification

Run `npm test` for deterministic selection, timestamp sampling, synthetic GPS5 and GPS9, image-quality checks, Node.js CPU inference, and independent JPEG and PNG EXIF readback. For the end-to-end test, set `FRAME_EXTRACTOR_TEST_VIDEO` to an original GoPro MP4 with valid GPS and ensure both FFmpeg executables are available. The test checks the standalone image metadata against each frame's JSON record. It uses a small local test model by default. To exercise CLIP on the same path, populate the cache and set `FRAME_EXTRACTOR_TEST_DEFAULT_MODEL=1`. [GoPro sample videos](https://github.com/gopro/gpmf-parser/blob/main/samples/SAMPLES.md)
