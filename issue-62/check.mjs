import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
const baseline = read('baseline.jsonl');
const candidate = read('candidate.jsonl');
const basmala = read('basmala.jsonl');
const expectedPage = {
  from: { surah: 112, ayah: 1, word: 1 },
  to: { surah: 114, ayah: 6, word: 3 },
};
const expectedVerdicts = {
  clean: [],
  'skip-113-3': [{ errorClass: 'skipped_passage', word: '113:3:1' }],
  'skip-114-3': [{ errorClass: 'omitted_word', word: '114:3:1' }],
};
const find = (results, tier, config, input) => {
  const result = results.find(entry => entry.tier === tier && entry.config === config && (input === undefined || entry.input === input));
  assert.ok(result, [tier, config, input].join(' '));
  return result;
};

for (const tier of ['lite', 'full']) {
  const declaration = find(baseline, tier, 'declared-page');
  assert.ok(declaration.rejected);
  for (const [input, verdicts] of Object.entries(expectedVerdicts)) {
    const old = find(baseline, tier, 'declared-first-surah', input);
    const free = find(baseline, tier, 'free', input);
    assert.deepEqual(old.verdicts, []);
    assert.deepEqual(free.verdicts, verdicts);
    const next = find(candidate, tier, 'declared-page', input);
    assert.deepEqual(next.passage, expectedPage);
    assert.equal(next.firstLock, '112:1:1');
    assert.equal(next.lastLock, '114:6:3');
    assert.deepEqual(next.verdicts, verdicts);
    if (input === 'clean') assert.deepEqual(next.checkerEvents, []);
    const label = !verdicts.length ? 'clean, no checker events' : verdicts[0].errorClass + ' confirmed at ' + verdicts[0].word;
    console.log(tier.toUpperCase() + ' | ' + next.firstLock + ' to ' + next.lastLock + ' | ' + label);
  }
  const joins = find(basmala, tier, 'declared-page', 'clean-with-basmalas');
  assert.deepEqual(joins.passage, expectedPage);
  assert.equal(joins.lastLock, '114:6:3');
  assert.deepEqual(joins.verdicts, []);
  assert.ok(joins.checkerEvents.every(event => event.state !== 'confirmed'));
  console.log(tier.toUpperCase() + ' | basmala at both joins | no final mistakes');
}

console.log('Both models passed the page range, clean recitation, both omissions, and basmala controls.');
