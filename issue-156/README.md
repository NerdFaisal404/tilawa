# Issue 156, item 1: pronunciation notes on memorization mistakes

Baseline: `1250b00` (3.1.0). Candidate: `checker/pronunciation-on-mistakes`. Both use the released `tilawa-v6-lite-int8@2` and `tilawa-v6-verifier-int8@2`, `startMemorization` with `pronunciation: true`, 100 ms pushes, one ONNX CPU thread, ARM64 Node on an Apple M1 Pro.

## Takes

Eight published recitations (Quran.com recitation ids 2, 3, 4, 5, 6, 7, 9, 10), 2:1-5, 78:1-8 and surahs 112 to 114. Each passage is read as is (`clean`), and with one ayah left out (`skip`), one word cut (`cut`) or one word replaced by a word of another ayah (`swap`), cut at the published word timings. 436 takes, 235 minutes. They are edited studio audio. The audio is not included.

## Files

- `results.jsonl`: every checker event of every take on both builds, as `[audio pushed (ms), state, class, word]`.
- `run.mjs`, `compare.mjs`: the replay and the comparison.

## Run it again

1. Build `packages/core` and `packages/sdk` on each commit.
2. In a data folder, put the two released models in `models/` as `<id>-2.onnx`. In `mdl/`, put the stream model as `model.onnx`, its manifest from `packages/tilawa-core/src/models-v6.json` as `manifest.json` (with `file` set to `model.onnx`), and the verifier's manifest as `ver.json`.
3. Save `https://api.quran.com/api/v4/recitations/<id>/by_ayah/<surah>:<ayah>?fields=segments,url` as `seg/<id>-<surah>-<ayah>.json`, and its audio as 16 kHz mono `wav/<id>-<surah>-<ayah>.mp3.wav`.
4. `node run.mjs <repo> base-0.json 2,3,4,5,6,7,9,10 <data>`, the same with the candidate to `cand-0.json`, then `node compare.mjs base cand 1`.
