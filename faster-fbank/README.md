# A faster fbank

Baseline: `1250b00` (3.1.0). Candidate: `sdk/faster-fbank`. ARM64 Node 22 on an Apple M1 Pro. `--jitless` runs JavaScript in V8's interpreter, as a stand-in for the engines without a JIT on phones. It is not a phone measurement.

- `fbank-compare.mjs`: every feature value of both builds over 256 published ayah recordings (`bits`), and the time per second of audio (`time`).
- `engine-time.mjs`: the time of a whole session on 78:1-12 (83 s), split into ONNX Runtime and JavaScript.
- `results.txt`: the output of both.

The data folder is described in [issue-156/README.md](../issue-156/README.md). The audio is not included.
