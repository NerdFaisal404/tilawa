# Issue 157, item 2: neighbouring words in `observed`

Baseline: `1250b00` (3.1.0). Candidate: `sdk/hold-note-text`. The takes, models and replay are those of [issue-156](../issue-156/README.md).

- `hold-notes.jsonl`: every `madd_natural`, `ghunna` and `missing_shadda` note, with its text on both builds.
- `compare.mjs`: compares every event of the two builds, then the text of those notes.
