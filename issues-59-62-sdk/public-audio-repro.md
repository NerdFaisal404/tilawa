# Wa / Fa word swap replay

Source: Khalil Al-Husary murattal, Quran.com reciter 6. The positive case uses the continuous [Yā-Sīn chapter audio](https://download.quranicaudio.com/qdc/khalil_al_husary/murattal/36.mp3), SHA-256 `1a53d3dac9d1ddb8195e5ced3d232e2cc9399e2212793795f40ee2c7c0a39196`, and [Quran.com word timings](https://api.quran.com/api/v4/chapter_recitations/6/36?segments=true).

1. Decode the chapter with FFmpeg to 16 kHz mono float32 PCM.
2. Extract 36:67 at chapter times 1112.420 through 1131.990 seconds. Keep this as the clean control.
3. In a second copy, replace 36:67:9 (1126.286 through 1127.180 seconds) with 36:76:1 (1261.740 through 1263.920 seconds) from the same chapter master. Test a direct splice and a 5 ms crossfade.
4. In separate declared sessions for 36:67, set `pronunciation: true` and stream 1,600 samples per call before calling `end()`.
5. Compare the published npm package 2.5.1 with the research engine at `0f81e74`, using the same V3 models, V5 verifier and one ONNX Runtime CPU thread.

This intentionally altered recording is a local test fixture. It does not measure detection rates on learner recordings.
