import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTilawa, readWav } from '@tilawa/core/node';

const [modelsDir, yasinPath] = process.argv.slice(2);
if (!modelsDir || !yasinPath) {
  throw new Error('Usage: node verify.mjs <v3 models directory> <Ya-Sin e2e WAV>');
}
const fatiha = Array.from({ length: 7 }, (_, i) => {
  return execFileSync('ffmpeg', [
    '-v', 'error', '-i', '00100' + (i + 1) + '.mp3', '-ac', '1',
    '-ar', '16000', '-f', 'f32le', '-',
  ]);
});
const pcm = Buffer.concat(fatiha);
const clips = [
  {
    title: 'Al-Fatiha 1:1-7 (Husary, EveryAyah)',
    samples: new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4),
    sampleRate: 16000,
    passage: { surah: 1, fromAyah: 1, toAyah: 7 },
  },
  {
    title: 'Ya-Sin 36:1-5 (repository e2e fixture)',
    ...await readWav(yasinPath),
    passage: { surah: 36, fromAyah: 1, toAyah: 5 },
  },
];

const metadata = path => JSON.parse(readFileSync(path, 'utf8')).version;
console.log(JSON.stringify({
  node: process.version,
  arch: process.arch,
  tilawa: metadata('node_modules/@tilawa/core/package.json'),
  onnxruntime: metadata('node_modules/onnxruntime-node/package.json'),
}));

const formatWord = ({ surah, ayah, word }) => [surah, ayah, word].join(':');
for (const tier of ['lite', 'full']) {
  const modelDir = join(modelsDir, ['tilawa-v3', tier, 'c16-l256-int8'].join('-'), '1');
  const engine = await createTilawa({ tier, modelDir, telemetry: false });
  try {
    for (const clip of clips) {
      for (const mode of ['default', 'declaredStart=false']) {
        const policy = mode === 'default' ? undefined : { refinements: { declaredStart: false } };
        const session = engine.startMemorization(clip.passage, policy);
        const locks = [];
        session.subscribe(event => {
          if (event.type !== 'position' || event.state !== 'locked') return;
          const candidate = event.observed[0];
          locks.push({
            ms: event.timeMs,
            word: formatWord(candidate.word),
            spanStart: formatWord(candidate.span.start),
            spanEnd: formatWord(candidate.span.end),
          });
        });
        const chunk = clip.sampleRate / 10;
        for (let offset = 0; offset < clip.samples.length; offset += chunk) {
          await session.pushAudio(clip.samples.subarray(offset, offset + chunk), clip.sampleRate);
        }
        await session.end();
        console.log(JSON.stringify({
          tier, clip: clip.title, mode, locks: locks.length, firstLock: locks[0], lastLock: locks.at(-1),
          mistakes: session.mistakes().map(({ errorClass, location }) => ({ errorClass, location: formatWord(location) })),
        }));
        session.dispose();
      }
    }
  } finally {
    await engine.dispose();
  }
}
