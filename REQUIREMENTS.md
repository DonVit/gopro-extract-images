# Requirements for the Visual Diversity MP4 Frame Extractor

## 1. Goal and scope

Build a Node.js CLI that extracts a chronological set of representative stills from one local MP4. Every exported frame must carry the camera's timestamp-matched GPS coordinates in its own image metadata. A meaningful moment is a sampled view with a visible change in subject, object, action, or composition. A person entering a room, moving to a different part of it, or starting a new activity can warrant another frame within the same shot. Near-identical views, minor exposure shifts, and routine camera motion should generally yield fewer frames.

The extractor estimates visual novelty from sampled images. Its coverage depends on the sample rate, image quality, and what the embedding model distinguishes. An event between sampling points can be missed, and subtle actions can require a higher sampling rate or similarity threshold. The output has no fixed image budget.

V1 covers local MP4 input with timed GoPro GPS telemetry, geotagged JPEG or PNG output, JSON metadata, and contact sheets. External GPS tracks, other camera telemetry formats, adaptive sampling, motion compensation, scene detection, video summarization, and a web interface are future extensions.

## 2. Command-line interface

```text
frame-extractor INPUT.mp4 [--output-dir output]
```

Expose `frame-extractor` through the npm package's `bin` entry. Document the supported Node.js LTS versions, native dependencies, and install steps. A normal install and run must work without a Python runtime.

| Option | V1 default | Behavior |
| --- | --- | --- |
| `--output-dir PATH` | `output` | Parent directory for the video-specific result. |
| `--sample-fps RATE` | `2` | Positive, finite target sampling rate in frames per second. |
| `--similarity-threshold SCORE` | `0.90` | Finite cosine similarity cutoff in `[-1, 1]`. Raising it makes more candidates eligible. |
| `--min-interval SECONDS` | `0.5` | Nonnegative, finite interval between saved frames. Zero disables the interval filter. |
| `--history-window SECONDS` | `10` | Nonnegative, finite lookback from the candidate timestamp. Zero compares only with the last selected frame. |
| `--model NAME` | Automatic, with CLIP ViT-B/32 preferred | Support CLIP ViT-B/32, MobileNetV2, and compatible custom ONNX encoders. When CLIP is unreachable and the model was left implicit, use the pinned MobileNetV2 fallback. Report the selected checkpoint. |
| `--pretrained NAME` | Pinned checkpoint for the default encoder | Resolve the model and checkpoint to an ONNX image encoder artifact and its preprocessing configuration. A nondefault model requires an explicit compatible checkpoint. |
| `--device DEVICE` | `cpu` | Accept `cpu`, `cuda`, or `auto`. Auto uses CUDA when available and CPU otherwise. An explicit unavailable CUDA request fails with an actionable error. |
| `--batch-size COUNT` | `16` | Positive integer upper bound on an inference batch. |
| `--image-format FORMAT` | `jpeg` | Both formats include EXIF GPS tags. Use JPEG for GPS in Windows File Explorer Properties → Details. |
| `--jpeg-quality QUALITY` | `90` | Integer from 1 to 100. Applies to JPEG. Reject an explicit JPEG quality setting with PNG output. |
| `--gps-max-offset SECONDS` | `1.0` | Maximum absolute time difference between a candidate and its matched GPS fix. Accept finite nonnegative values. Zero requires an exact timestamp match. |
| `--quality-filter` | Disabled | Enable checks for near-black, near-white, and blurry frames. |
| `--no-contact-sheet` | Contact sheets enabled | Skip sheet generation. |
| `--no-analysis` | Local analysis enabled | Skip object detection and text recognition after extraction. |
| `--analysis-quality` | `low` | Choose `low` for YOLOX-Nano and OCR, `medium` for Qwen3-VL 2B, `high` for Qwen3-VL 4B, `higher` for Qwen3-VL 8B, or `codex` for online Codex CLI analysis. |

Use `frame-extractor --analyze-only RESULT_DIRECTORY --analysis-quality high` to analyze an existing extraction with the high preset.

Expose the quality thresholds as CLI options and describe their units, ranges, and effective defaults in CLI help. Pin the default checkpoint, ONNX artifact checksum, and preprocessing settings before release. Record the resolved model, checkpoint identifier, artifact checksum, device, and effective configuration in metadata, including defaults. Document how to populate the model cache so later runs can use the checkpoint offline.

Validate the input path, options, model/checkpoint compatibility, and output destination before decoding frames. Use a nonzero exit status and an actionable error on invalid input or processing failure. Report sampled and selected counts during processing, plus GPS rejection count, elapsed time, effective device, and the result path at completion. Use counts for progress when duration is unknown.

## 3. Decode and sample by presentation time

- Require a readable local MP4 with a decodable video stream. Use the default non-cover-art video stream, or the first such stream if none is marked default. Ignore audio. Apply the stream's display rotation before quality evaluation, embedding, and export.
- Use source presentation timestamps in presentation order. Normalize the first decoded video frame to `0` seconds. Use the normalized source timestamp for selection and metadata. Support variable-frame-rate video without deriving elapsed time from an average FPS.
- Put the first sampling target at `0` and subsequent targets at successive multiples of `1 / sample_fps`. For each target, use the first frame at or after it. If a frame meets multiple targets, emit it once as a candidate and advance past all targets it meets. Stop at end of stream without synthesizing a frame or timestamp.
- Keep timestamp precision through sampling and selection. Report an error if the decoder cannot supply a usable presentation timeline. Use `null` when duration, source FPS, or source frame count is unavailable from the stream or container. Avoid an extra full decode solely to populate source metadata.
- Treat an MP4 that yields no decoded video frames as a processing error. If one or more candidates have a usable GPS match and every GPS-matched candidate fails enabled quality checks, complete successfully with zero selected images and a zero-result summary.

## 4. Match GPS fixes to frames

1. Read the MP4's timed GoPro GPMF track (`gpmd`). Support `GPS5` using its associated fix status and `GPS9` using its per-sample fix status. Apply the stream's coordinate scale. Accept finite, in-range WGS 84 coordinates with a 2D or 3D fix. Prefer GPS9 if both records describe a valid fix at the same instant. [GoPro GPMF telemetry and timing specification](https://gopro.github.io/gpmf-parser/)
2. Align telemetry sample time and decoded video presentation time on the same MP4 timeline, honoring track timescales, offsets, and edit lists. Derive the timing of individual readings within multi-sample GPMF payloads using the telemetry timing information. Use the first decoded video frame's presentation time as the origin for both timelines. Use source GPS UTC as optional fix metadata.
3. Match each candidate to the nearest valid fix within `gps_max_offset_seconds`, inclusive. On equal offsets, use the earlier fix. Treat explicit no-fix intervals as gaps and match only within the same uninterrupted segment. Use the matched sample's recorded coordinates directly.
4. Skip candidates without a usable GPS match and count them under `gps_unavailable`. They cannot seed or update selection history. Fail with an actionable error if the GPS track is absent or unreadable, or if no candidate has a usable GPS match. The error should distinguish missing telemetry from missing fixes or time alignment.

## 5. Select frames in chronological order

1. Count each sampled candidate and apply the GPS check, then any enabled quality checks. Reject a candidate that fails a check without updating the selection history.
2. Select the first quality-passing candidate. For later candidates, reject any with an elapsed time since the last selection strictly below `min_interval_seconds`. A candidate exactly at the interval is eligible.
3. Embed eligible candidates using the model's image preprocessing. L2-normalize embeddings, then compare the candidate with the most recently selected frame and every other selected frame within `history_window_seconds` of the candidate, including the time boundary. Keep the most recently selected frame in the comparison set even after the window expires.
4. Compute the dot product of the normalized candidate embedding and each comparison embedding. Use the **maximum cosine similarity** as the decision score. Select if the score is strictly below the threshold. A score equal to the threshold is a rejection.
5. On selection, save the candidate and add its embedding to the history. Inference may be batched, while decisions and output numbering follow the original timestamp order. Any speculative inference for batching must preserve decisions and rejection counts.

The last selected frame anchors gradual changes so that small differences can accumulate until a new image qualifies. The recent window suppresses repeated views during back-and-forth motion. A returning view can qualify once its earlier match has left the window and it differs sufficiently from the last selected frame. This policy allows recurring moments across the video and bounds the active comparison history by time.

## 6. Quality checks

- Apply checks to the oriented sampled image before the embedding model's crop or resize. Measure exposure by the fraction of luminance values near black or white. Measure sharpness using variance of the luminance Laplacian on a consistently resized image. Define and document luminance conversion, resize dimensions, and threshold units so the checks can be reproduced.
- Allow the exposure and blur thresholds to be tuned or their checks independently disabled. Publish the chosen thresholds in CLI help and effective metadata after evaluating them on the reference clips. These heuristics are opt-in because legitimate dark, bright, or low-texture views can score poorly.
- Count a rejected candidate once, under the first stage that rejects it in the order `gps_unavailable`, `quality`, `minimum_interval`, `similarity`. The novelty check covers visual duplicate suppression. Rejected frames never replace the temporal anchor.

## 7. Output and metadata

```text
output/
  video_name/
    frames/
      frame_000001.jpg
      frame_000002.jpg
    metadata.json
    contact_sheet_0001.jpg
```

- Derive the result directory from the input filename without its extension. Fail with a clear error if that destination already exists and leave its contents intact. Stage all files until processing succeeds, then publish the result as a unit. Clean up staging files on handled errors. A competing run targeting the same destination must fail without replacing a completed result.
- Save selected frames at their oriented source dimensions, without the embedding model's crop or scaling. Number images from `000001` in timestamp order and use the extension corresponding to the selected image format.
- Write latitude, longitude, and their hemisphere references to the image's EXIF GPS directory. Use the JPEG APP1 EXIF segment or PNG `eXIf` chunk so the location travels with the image. Write the GPS UTC date and time when known. Include altitude and its reference when a valid 3D fix provides an elevation that can be represented using the EXIF altitude reference. Preserve other known source altitude values and their datum in JSON. Treat a failed GPS metadata write as an output failure. [ExifTool GPS tag reference](https://exiftool.org/TagNames.pdf#page=117) · [PNG EXIF specification](https://www.w3.org/TR/png/#11eXIf)
- Require latitude and longitude to appear under GPS in Windows File Explorer Properties → Details for exported JPEGs. Verify the EXIF values in both JPEG and PNG with an independent metadata reader. The Windows GPS property policy documents JPEG as a supported container. [Microsoft Windows GPS photo metadata policy](https://learn.microsoft.com/en-us/windows/win32/wic/-wic-photoprop-system-gps-latitude)
- Generate paginated contact sheets in timestamp order, with a frame number and timestamp on each tile. Preserve aspect ratio, cap the number of thumbnails per page, and include every selected frame. Produce no sheet pages for a zero-frame result or when sheets are disabled. A contact sheet combines multiple locations and carries no single GPS fix.
- Write versioned UTF-8 JSON. Store paths relative to the result directory with `/` separators. Timestamp values are seconds from the first decoded frame and must retain sufficient precision to map selections back to the source.
- After publishing the extraction, identify objects and transcribe readable text with the selected preset. Include one record per frame with its filename and arrays of object labels and text. Write `frame_analysis.local.json` for low, `frame_analysis.medium.json` for medium, `frame_analysis.high.json` for high, `frame_analysis.higher.json` for higher, or `frame_analysis.codex.json` for codex. The codex preset sends temporary copies with embedded GPS metadata removed to OpenAI’s Codex service. Publish the report only after every frame is processed. An analysis retry can reuse the saved frames.

| JSON field | Required contents |
| --- | --- |
| `schema_version` | Integer, starting at `1`. |
| `source` | Filename, selected video and telemetry stream indices, duration in seconds, source FPS and video frame count when known, and oriented width and height in pixels. For variable FPS, identify an available FPS value as an average. |
| `configuration` | Effective CLI settings plus resolved model, pinned checkpoint identifier, preprocessing settings, actual inference device, and enough tool and dependency version information to reproduce the run. |
| `statistics` | Sampled and selected counts, rejected counts by stage, and elapsed seconds. Sampled count equals the selected count plus all rejected counts. |
| `extracted_frames` | Ordered records containing `path`, `timestamp_seconds`, `max_cosine_similarity`, `matched_frame_path`, and `gps`. The first frame has `null` for both comparison fields. If multiple matches have the same score, report the latest selected match. |
| `extracted_frames[].gps` | Signed `latitude` and `longitude` in decimal degrees, `source_altitude_meters` and `source_altitude_datum` when known, `fix_type` (`2d` or `3d`), `sample_timestamp_seconds` on the normalized video timeline, `offset_seconds` (sample time minus frame time), and `fix_time_utc` as an ISO 8601 UTC timestamp when known. Use `null` for unavailable optional values. |
| `contact_sheets` | Ordered list of relative page paths, empty when no sheets were generated. |

An extracted frame record has this shape.

```json
{
  "path": "frames/frame_000002.jpg",
  "timestamp_seconds": 4.517,
  "max_cosine_similarity": 0.8734,
  "matched_frame_path": "frames/frame_000001.jpg",
  "gps": {
    "latitude": -33.8568,
    "longitude": 151.2153,
    "source_altitude_meters": null,
    "source_altitude_datum": null,
    "fix_type": "2d",
    "sample_timestamp_seconds": 4.5,
    "offset_seconds": -0.017,
    "fix_time_utc": "2026-01-01T00:00:04.500Z"
  }
}
```

## 8. Performance and implementation constraints

- Decode incrementally. Bound full-resolution frame buffers by batch size and release candidates after processing. Retain only recent comparison embeddings plus the last selected embedding as needed. Stream or page telemetry so GPS matching retains only the fixes needed around the candidate time. Keep thumbnail buffers bounded by the size of one contact sheet page. Metadata may grow with the number of selected frames.
- Load the model once per run. Close decoder and file resources on success and handled failure. CPU mode must support the full workflow. CUDA changes the inference device while preserving the sampling, selection, and output contract.
- Use Node.js with npm packaging. Use FFmpeg and ffprobe for media decoding and inspection, a GPMF parser that preserves per-fix timing, and a metadata writer that supports EXIF GPS in both image formats. Use `onnxruntime-node` for local inference with the pinned image encoder and preprocessing. Document the supported device/provider combinations for the pinned runtime. Verify the complete workflow on Windows with CPU execution. Keep decoding, GPS alignment, selection, and image writing independently testable. [ONNX Runtime Node.js provider support](https://onnxruntime.ai/docs/get-started/with-javascript/node.html#supported-versions)

## 9. Acceptance criteria

Use input fixtures with valid GPS coverage for visual-selection tests unless the test is about missing GPS.

| Scenario | Expected result |
| --- | --- |
| Static sequence longer than the history window | One selection with quality checks disabled. Expiration alone cannot trigger a new selection. |
| Minor exposure changes or routine camera motion | Reference clips stay within their annotated acceptable selection counts. |
| Subject enters or starts a visibly different action within one shot | With a reference clip whose annotated changes persist across sample points, select a frame within each required timestamp range under the recorded configuration. |
| Gradual change | Synthetic embeddings that remain similar to their immediate predecessors but diverge from the last selection eventually cause another selection. |
| A → B → A | With mutually novel A and B, select the first A and B. Suppress a return to A while its earlier selection is in history. Allow a return after that history entry expires if B is still the last selection. |
| Exact filter boundaries | A candidate at the minimum time interval is eligible. A candidate at the similarity threshold is rejected. An earlier selection exactly at the history-window boundary is included. |
| Quality filtering and zero results | The configured filter rejects synthetic black, white, and blurred samples. The first quality-passing frame can seed selection. An all-rejected input generates metadata with zero images or sheet pages. |
| Variable FPS, short clips, and rotation | A short clip can contribute its first frame. Variable-rate timestamps map to the correct source frames, including when one frame satisfies multiple sample targets. A rotation fixture exports in display orientation. |
| Moving camera with GPS5 and GPS9 | On fixtures for each format, exported coordinates follow the route as capture time changes. Cover a nonzero track offset, variable video frame rate, and multiple fixes per telemetry payload. The matched fix times and coordinates agree with annotated source fixes. |
| GPS gaps and missing telemetry | Skip candidates during explicit no-fix intervals and when the nearest valid fix is outside the configured offset. Include a tie case and a fix at the exact offset limit. A clip with no GPS track or no matchable fixes exits nonzero without publishing output. |
| GPS in standalone file properties | Copy selected JPEG and PNG frames out of the output directory. An independent EXIF reader recovers their signed coordinates within `0.000001°` of the matched fixes and reads UTC time and altitude when written. Cover southern and western hemispheres and a 2D fix with no altitude. Confirm JPEG latitude and longitude in Windows File Explorer Properties → Details. |
| Output correspondence and repeat runs | Metadata counts reconcile and each listed image and sheet exists. Pagination covers every selection in order. Repeating on the same input, configuration, checkpoint, and runtime yields identical selected timestamps and scores within a documented numeric tolerance. |
| Invalid input, output collision, and interrupted write | Invalid or undecodable input exits nonzero. Existing results are preserved on a collision. An injected write failure leaves no published partial result. |
| Long input and batch boundaries | The same fixture produces the same selections with batch sizes of one and the default, within the documented score tolerance. Candidate buffers, active comparison history, and page buffers stay within their configured limits as runtime grows. |

Maintain a small set of annotated reference clips for model calibration and visual review. Include a static clip, a camera pan or shake, gradual movement, and distinct actions within a single shot. Record required event windows, acceptable frame counts, and the evaluation configuration before tuning. Test the selection algorithm with synthetic timestamps and embeddings separately from the reference clips so threshold behavior can be verified independently of model output.

## 10. Release deliverables

- A working Node.js CLI with npm installation and usage instructions, including CPU execution and optional CUDA setup on supported platforms.
- Geotagged images, JSON metadata, contact sheets, and a terminal summary from a documented example command. Include steps for checking a JPEG's GPS properties in Windows.
- Automated acceptance tests for deterministic selection, sampling, GPS alignment and EXIF output, plus an annotated reference set to evaluate the embedding model and defaults.
