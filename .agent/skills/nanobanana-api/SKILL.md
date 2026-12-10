---
name: nanobanana-api
description: >-
  Dual-provider API contract for Nano Banana 3 (gemini-nano-banana-3) and
  Nano Banana 2.1 across OpenRouter chat/completions and native Gemini
  v1beta/interactions. Covers geometry-locked padding, masked alignment, batch
  map generation, pricing, and BYOK security.
---

# Nano Banana 3 API Skill

## 1. Providers & Endpoints

### OpenRouter (Default, CORS `*` browser-ready)

- Endpoint: `POST https://openrouter.ai/api/v1/chat/completions`
- Key check: `GET https://openrouter.ai/api/v1/key`
- Model IDs: `google/gemini-nano-banana-3`, `google/gemini-nano-banana-2.1`
- Required fields: `modalities: ['image', 'text']`, `image_config: { aspect_ratio, image_size, background? }`
- Verified `image_size` enum: `'0.5K' | '1K' | '2K' | '4K' | '8K'` (custom pixel strings return `400`).
- Verified `aspect_ratio` enum: `'1:1' | '1:4' | '1:8' | '2:3' | '3:2' | '3:4' | '4:1' | '4:3' | '4:5' | '5:4' | '8:1' | '9:16' | '16:9' | '21:9'`.
- Reasoning: `reasoning: { effort: 'none' | 'minimal' | 'high' }`. Preserve `reasoning_details` (encrypted thought signatures) across multi-turn edits.
- Grounding: `plugins: [{ id: 'web' }]` (`+$0.014` per call).

### Gemini Direct (`v1beta/interactions` — Post-May 2026 Schema)

- Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/interactions`
- Headers: `x-goog-api-key: <key>`, `Api-Revision: 2026-05-20`, `Content-Type: application/json`
- Model IDs: `gemini-nano-banana-3`, `gemini-nano-banana-2.1` (NEVER deprecated `gemini-2.5-*` or legacy `generateContent`).
- Image config lives in `response_format: { type: 'image', mime_type, aspect_ratio | image_size, background?, task? }`.
- Unlocks `task: 'svg_layering'`, custom pixel `image_size` (`512..5632` step 32), native `image_metadata: { reference_type: 'base_image' | 'mask' }`, and `previous_interaction_id`.

## 2. Geometry-Locked Decomposition & Perception Pipeline (`perceptionAlign.ts`, `studioStore.ts`)

- For source-image `explode`, `cutout`, `normals`, `depth`, and `segmentation`:
  - Pad non-preset aspect ratios to the closest of the 14 discrete presets (`prepareAlignedSource` / `preparePerceptionSource`), strip unrelated `references`/`brandKit`/`conversation`/`webSearch`, and pass `sourcePadded: true` so prompts enforce strict pixel registration and padding preservation.
  - Unpad every returned image (`unpadImageResult` / `unpadPerceptionResult`) and run edge registration (`autoAlignImageToSource` / `autoAlignPerceptionMap`, with alpha-dilated masking via `buildAlphaWeightMask` + `premultiplyTransparentRgba` for sparse cutouts).
  - On `explode` from a source image, inherit the source layer's box and auto-hide (`visible: false`) the decomposed source layer(s) to prevent doubling.
- Sequential multi-layer `generatePerceptionMapsBatch` supports `AbortController` cancellation, per-layer saving as each finishes, and upfront cost estimation.

## 3. Verified Pricing & BYOK Security

- Input prompt: `$1.50 / 1M` tokens · Text/reasoning: `$7.50 / 1M` tokens · Web Search: `+$0.014` · Image output: `$30.00 / 1M` (`0.5K` ~$0.0168, `1K` $0.0336, `2K` ~$0.0672, `4K` ~$0.1128, `8K` $0.3402).
- Never hardcode, commit, or log API keys. Honor `settings.keyStorageMode` (`local` vs `session`-only) and `wipeApiKeys()`. Never spend paid API credits in automated QA/CI.

## 4. Human Authorship Invariant (_Share the Craft, Keep the Authorship_)

- AI features exist to amplify human creative intent and remove mechanical drudgery—never to replace the maker with a black box. Keep edits non-destructive (separate layers, auto-hidden originals, strict byte-preserving masks) and keep pricing/effort transparent upfront with zero account lock-in.
