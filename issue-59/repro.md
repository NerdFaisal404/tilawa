# Recordings and reproduction for issue #59

The comparison uses the same v3 Lite and Full models on each research SDK build. Audio is fed in 100 ms chunks through ONNX Runtime CPU with one thread. Yā-Sīn comes from the repository's e2e fixture, using the cuts from PR #64. Al-Falaq and An-Nas use [Husary's public EveryAyah recordings](https://everyayah.com/data/Husary_64kbps/).

Set `BASELINE` to an upstream checkout at `71f6201`, `CANDIDATE` to a checkout of the PR, and `V3_MODELS` to the directory of prepared model bundles and their manifests. Build the research SDK in both checkouts with `pnpm install --frozen-lockfile` and `pnpm --filter @tilawa/sdk build`. Run from a scratch directory with Node and FFmpeg.

```sh
mkdir -p audio
for surah in 113 114; do
  if [ "$surah" = 113 ]; then last=5; else last=6; fi
  for ayah in $(seq 1 "$last"); do
    verse="$(printf '%03d%03d' "$surah" "$ayah")"
    curl -fsSL --retry 2 \
      -o "audio/$verse.mp3" "https://everyayah.com/data/Husary_64kbps/$verse.mp3" || exit
  done
done
for tier in lite full; do
  node verify.mjs baseline "$BASELINE" "$V3_MODELS" "$tier" > "baseline-$tier.jsonl"
  node verify.mjs candidate "$CANDIDATE" "$V3_MODELS" "$tier" > "candidate-$tier.jsonl"
done
node check.mjs
```

Times in the results measure from the start of each recording. The JSONL files include event-stream digests, model and build hashes, the checker states, and each session's final verdicts.
