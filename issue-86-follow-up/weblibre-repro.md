# WebLibre microphone retry verification

Device used in the capture is a Pixel 7 Android 16 emulator with the [upstream WebLibre 0.40.0 ARM64 release](https://github.com/FaFre/WebLibre/releases/tag/v0.40.0). All microphone input stayed in the browser. The emulator input was quiet.

Build the PR's web demo and prepare its v3 assets. Start its built server on host port 4322. Run `node android-proof-server.mjs` from a scratch directory. On your test emulator, use `adb reverse tcp:4323 tcp:4323` and open `http://localhost:4323/?tier=lite&micProof=1` in WebLibre.

The proxy holds the first Web Audio worklet startup after the real microphone stream opens. It records each page state and each track's ready state in `android-weblibre.jsonl`.

1. Tap **Start reciting**. Allow the Android app permission if asked.
2. Leave the browser's site prompt open for at least 20 seconds after **Allow microphone access** appears on the page.
3. Allow the site. A stalled setup should show **Try again** around 15 seconds after access is granted and the first track should end.
4. Tap **Try again** and then **Stop**. Tap **Recite again** and **Stop** once more without clearing the browser's data. The next two tracks should each start and then end.

The attached JSONL is the captured state sequence for the screenshots.
