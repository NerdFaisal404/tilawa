# Issue 156, item 3: an ayah joined to the one before it

Baseline: `1250b00` (3.1.0). Candidate: `sdk/joined-ayah-onset`. Released v6 Lite and verifier, `startMemorization` on 1:1-7 with `pronunciation: true`, 100 ms pushes.

- `fatiha.jsonl`: 192 published Hafs recordings of al-Fatiha from mp3quran.net, one per reciter. `joinedToTheAyahBefore` is the engine's own pause check. Events are `[word, state, class, expected, observed]`, without the `suspected` ones.
- `run.mjs`: the replay. The recordings go in `fat/` of the data folder described in [issue-156](../issue-156/README.md), as 16 kHz mono WAV. The audio is not included.
