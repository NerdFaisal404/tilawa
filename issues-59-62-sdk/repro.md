# Browser replay for the SDK engine promotion

The comparison uses the public SDK wrapper at upstream `0f81e74` on the published `2.5.1` engine pin. The candidate is the package built from the PR. It uses the official V3 Lite and Full assets through Chromium WebAssembly with one ONNX thread, 16 kHz mono float PCM and 100 ms chunks.

Build the SDK in both checkouts with `npm ci && npm run build` under `packages/tilawa-core`. Install the frontend dependencies and its Playwright Chromium in the candidate checkout. Place a copy of the baseline's `packages/tilawa-core/dist` at `baseline-dist` next to the harness and symlink `node_modules` to the candidate SDK's installed modules. Point `V3_ASSETS` at the directory prepared by the repo's script that contains `models/`, `reference/`, and `runtime/`.

The three-surah page contains the original [Husary EveryAyah recordings](https://everyayah.com/data/Husary_64kbps/) in order, with a separate trial omitting 113:3 or 114:3. The shorter report trial includes the opening basmala between 112:4 and 113:1. The Yā-Sīn test uses the repository's existing fixture and deletes seconds 5–8 in both engines. All recordings are downloaded or decoded locally.

```sh
for verse in 001001 112001 112002 112003 112004 113001 113002 113003 113004 113005 114001 114002 114003 114004 114005 114006; do
  curl -fsSL --retry 2 -o "$verse.mp3" "https://everyayah.com/data/Husary_64kbps/$verse.mp3" || exit
  ffmpeg -v error -i "$verse.mp3" -ac 1 -ar 16000 -f f32le "$verse.f32" || exit
done
ffmpeg -v error -i "$CANDIDATE/web/frontend/e2e/fixtures/multi_036_001_005.wav" -ac 1 -ar 16000 -f f32le yasin.f32
for mode in baseline candidate; do
  for tier in lite full; do
    node replay.mjs "$mode" "$tier" "$CANDIDATE" "$V3_ASSETS" || exit
  done
done
node check.mjs
```

The archived files contain event streams and report metadata only. See verification.json for the facts used to render the screenshot.
