# Page 604 verification

The audio source is [Husary 64 kbps on EveryAyah](https://everyayah.com/data/Husary_64kbps/). The verification downloads it to your machine and decodes each ayah to mono 16 kHz. The omission cases leave out one entire ayah while preserving the other source segments. The benchmark uses the v3 Lite manifest to measure session setup before any audio.

From this evidence directory, set `TILAWA_REPO` to a checkout of the PR and `V3_MODELS` to your directory of prepared v3 Lite and Full models, including the manifests. Use Node 22, FFmpeg and pnpm.

```sh
pnpm --dir "$TILAWA_REPO" install --frozen-lockfile
pnpm --dir "$TILAWA_REPO" --filter @tilawa/sdk build
npm install @tilawa/core@2.5.1 onnxruntime-node@1.30.0

mkdir -p audio
for surah in 112 113 114; do
  case "$surah" in
    112) last=4 ;;
    113) last=5 ;;
    114) last=6 ;;
  esac
  for ayah in $(seq 1 "$last"); do
    verse="$(printf '%03d%03d' "$surah" "$ayah")"
    curl -fsSL --retry 2 -o "audio/$verse.mp3" "https://everyayah.com/data/Husary_64kbps/$verse.mp3" || exit
  done
done
curl -fsSL --retry 2 -o audio/001001.mp3 https://everyayah.com/data/Husary_64kbps/001001.mp3

node verify.mjs baseline "$TILAWA_REPO" "$V3_MODELS" > baseline.jsonl
node verify.mjs candidate "$TILAWA_REPO" "$V3_MODELS" > candidate.jsonl
TILAWA_BASMALA=1 node verify.mjs candidate "$TILAWA_REPO" "$V3_MODELS" > basmala.jsonl
node check.mjs

node bench-page.mjs "$TILAWA_REPO" "$V3_MODELS/tilawa-v3-lite-c16-l256-int8/1" > bench-page.json
```

The JSONL files in this directory are the captured streams from the Mac. The benchmark JSON also includes all 120 pairs of measured durations, in milliseconds.
