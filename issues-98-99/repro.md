# Browser comparison for position event metadata

The test compares current upstream with the research PR in Chromium on Apple Silicon. V3 Lite and Full use WebAssembly 1.30.0 and one inference thread. The same model instance, reference, phrases, recordings and chunk sizes are used for both revisions. The harness recreates the upstream tracker, local search, continuation matcher and session from the commit in `baseline-sha.txt`; the remaining matching and listener code is identical in both revisions.

The recordings are [public Husary EveryAyah segments](https://everyayah.com/data/Husary_64kbps/) and the repo's Yā-Sīn WAV. The test includes Al-Fatiha with 20 seconds of digital silence, multiple fresh position locks in a single audio window, clean Al-Ikhlas, cuts, and declared and free Yā-Sīn sessions. For Al-Ikhlas it also exercises global acquisition and a local search with the optional consonant and rival guards disabled. The before-and-after assertion includes all existing event fields, emission order, timestamps and final mistakes. It disregards only the newly added fields. A separate assertion checks each present support count, preserves evidence on a repeat, and distinguishes a terminal repeat from fresh locks sharing the same clock.

From a scratch directory containing `browser-replay.mjs` and `baseline-sha.txt`:

```sh
for verse in 001001 112001 112002; do
  curl -fsSL --retry 2 -o "$verse.mp3" "https://everyayah.com/data/Husary_64kbps/$verse.mp3" || exit
done
TILAWA_METADATA_AUDIO_DIR="$PWD" TILAWA_METADATA_HUSARY_MP3="$PWD/001001.mp3" \
  TILAWA_METADATA_WORKTREE="$CANDIDATE" TILAWA_METADATA_FRONTEND="$PLAYWRIGHT_FRONTEND" \
  TILAWA_METADATA_ASSETS="$V3_ASSETS" node browser-replay.mjs "$REPO" "$PWD/output"
```

`CANDIDATE` is a clone or worktree of the PR with pnpm dependencies installed and `pnpm --filter @tilawa/sdk build` completed. `REPO` is the local source repo. `PLAYWRIGHT_FRONTEND` is the frontend directory with its dependencies and Chromium installed. `V3_ASSETS` is the prepared asset directory containing the models and runtime. The script serves test data only on loopback. An optional `TILAWA_METADATA_TIERS` value selects model tiers, and `TILAWA_METADATA_CASES` selects comma-separated case names.

For full research regression checks, run `pnpm --filter @tilawa/core exec vitest run --maxWorkers=4 --testTimeout=30000` and `pnpm --filter @tilawa/sdk exec vitest run --maxWorkers=3 --testTimeout=30000` from the PR checkout. The comparison is a local engine validation and the public npm vendored code is unchanged.
