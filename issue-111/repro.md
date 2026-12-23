# Tilawa issue #111 device replay

The replay used Chromium on a physical Apple M1 Pro MacBook Pro with macOS 26.2, the V3 Lite and Full registered models, the V5 pronunciation verifier, WebAssembly with one thread, and the original Husary EveryAyah recordings. The harness decodes each file to 16 kHz mono float32 PCM. It sends the same recording, in 100 ms chunks, to the same declared session in every mode.

Two sessions share one Lite instance. The first reads Al-Masad 111:1–5 and continues into Al-Ikhlas 112:1–4 with a basmala between them. The second reads Al-Ikhlas alone. The third reads Al-Masad on a separate Full instance. The serial case finishes each push or end before starting another. The split case starts the first Lite and Full calls together, then runs the remaining Lite call. The concurrent case starts all three calls together. The guarded case also starts all three together and has an instrumented guard that throws if the SDK calls one ONNX session again before its previous call has settled. The guard is a test probe. The split case only measures overlap and lets ONNX Runtime report its own error.

Create and build a baseline checkout at upstream `0f81e74` and a checkout of the PR. Install the listed dependencies in both checkouts. In the candidate, run `npm ci && npm run build` in `packages/tilawa-core`, and `npm ci` in `web/frontend`. Install Chromium for the frontend's Playwright version if needed. Prepare a `v3` asset directory including the models, v5 verifier, reference, and WebAssembly runtime using the repository's asset-preparation script.

In a scratch directory near the harness, make a copy of the baseline's `packages/tilawa-core/dist` into `baseline-dist`, and add a `node_modules` symlink to the candidate SDK's `node_modules` for resolution. The harness builds the browser module locally and serves the inference assets over loopback. No audio goes to a server outside the test machine.

Download the [Husary 64 kbps public recording segments](https://everyayah.com/data/Husary_64kbps/), decode, and concatenate them with no extra padding:

```sh
for verse in 001001 111001 111002 111003 111004 111005 112001 112002 112003 112004; do
  curl -fsSL --retry 2 -o "$verse.mp3" "https://everyayah.com/data/Husary_64kbps/$verse.mp3" || exit
  ffmpeg -v error -i "$verse.mp3" -ar 16000 -ac 1 -f f32le "$verse.f32" || exit
done
cat 11100[1-5].f32 > surah-111.f32
cat 11200[1-4].f32 > surah-112.f32
cat surah-111.f32 001001.f32 surah-112.f32 > follow-through.f32
TILAWA_REPLAY_PROFILE=smoke TILAWA_REPLAY_CASES=serial,split,guarded TILAWA_REPLAY_OUTPUT=baseline-smoke \
  node replay.mjs baseline "$CANDIDATE" "$V3_ASSETS"
TILAWA_REPLAY_PROFILE=smoke TILAWA_REPLAY_CASES=serial,split,guarded TILAWA_REPLAY_OUTPUT=candidate-smoke \
  node replay.mjs candidate "$CANDIDATE" "$V3_ASSETS"
TILAWA_REPLAY_PROFILE=full TILAWA_REPLAY_CASES=serial,split,concurrent,guarded TILAWA_REPLAY_OUTPUT=candidate-final \
  node replay.mjs candidate "$CANDIDATE" "$V3_ASSETS"
node check.mjs
```

The JSON result files contain observed position/checker events, counts, and model hashes. The published evidence omits both recordings and model binaries. The candidate's entire-recording event sequences are compared to serial input in the same build. The prefix replay also compares directly with the baseline serial event sequences.
