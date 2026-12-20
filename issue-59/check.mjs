import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';

const files = (tier) => ['baseline', 'candidate'].map(mode => {
  const path = mode + '-' + tier + '.jsonl';
  const entries = readFileSync(path, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.ok(entries.at(-1).completedAt, path + ' is incomplete');
  return entries;
});
const find = (cases, spec, kind, option) => {
  const result = cases.find(entry => entry.case === spec && entry.kind === kind && entry.option === option);
  assert.ok(result, 'Missing ' + [spec, kind, option].join(' '));
  return result;
};
const omissions = (row) => row.checker.filter(event => event.state === 'confirmed' && ['omitted_word', 'skipped_passage'].includes(event.class));
const verdictKeys = (rows) => rows.map(({ class: errorClass, word }) => errorClass + '@' + word).sort();
const cue = (row) => row.checker.find(event => event.due);
const seconds = (ms) => (ms / 1000).toFixed(3);
let parity = 0;
let early = 0;
const advanced = [];

for (const tier of ['lite', 'full']) {
  const [baseline, candidate] = files(tier);
  assert.equal(baseline[0].model, candidate[0].model);
  assert.equal(baseline[0].yasinFixture, candidate[0].yasinFixture);
  console.log(tier.toUpperCase() + ' | ' + baseline[0].startedAt + ' baseline | ' + candidate[0].startedAt + ' candidate (UTC)');
  const specs = [...new Set(baseline.filter(entry => entry.case).map(entry => entry.case))];
  for (const spec of specs) {
    const before = find(baseline, spec, 'declared', 'default');
    const normal = find(candidate, spec, 'declared', 'default');
    const free = find(baseline, spec, 'free', 'default');
    const newFree = find(candidate, spec, 'free', 'default');
    const newFreeOptIn = find(candidate, spec, 'free', 'afterWords=2');
    const configured = find(candidate, spec, 'declared', 'afterWords=2');
    const detail = tier + ' ' + spec;
    assert.equal(normal.eventDigest, before.eventDigest, 'Declared default changed for ' + detail);
    assert.equal(newFree.eventDigest, free.eventDigest, 'Free default changed for ' + detail);
    assert.equal(newFreeOptIn.eventDigest, free.eventDigest, 'Free with opt-in changed for ' + detail);
    parity += 3;

    if (spec.endsWith('clean')) {
      assert.equal(configured.eventDigest, normal.eventDigest, 'Clean control changed for ' + detail);
      console.log(spec + ' | clean control | checker events: ' + configured.checker.length + ' | counted mistakes: ' + configured.verdicts.length);
      continue;
    }
    assert.deepEqual(verdictKeys(configured.verdicts), verdictKeys(normal.verdicts), 'Final verdict set changed for ' + detail);
    const baselineOmissions = omissions(normal);
    const configuredOmissions = omissions(configured);
    if (!baselineOmissions.length && !configuredOmissions.length) {
      assert.equal(configured.eventDigest, normal.eventDigest, 'Control with no confirmed omission changed for ' + detail);
      console.log(spec + ' | unchanged checker output | ' + (normal.checker.map(event => event.state + ' ' + event.class).join(', ') || 'none'));
      continue;
    }
    const keysBefore = verdictKeys(baselineOmissions);
    const keysAfter = verdictKeys(configuredOmissions);
    if (JSON.stringify(keysBefore) !== JSON.stringify(keysAfter)) {
      console.log(spec + ' | changed confirmed omissions | ' + JSON.stringify(keysBefore) + ' → ' + JSON.stringify(keysAfter));
    }
    for (const event of configuredOmissions) {
      const previous = baselineOmissions.find(other => other.class === event.class && other.word === event.word);
      if (!previous) continue;
      const deltaMs = previous.atMs - event.atMs;
      if (deltaMs > 0) {
        early++;
        advanced.push({ tier, spec, word: event.word, class: event.class, defaultMs: previous.atMs, afterWordsMs: event.atMs, deltaMs });
      }
      console.log([
        spec, event.class + ' at ' + event.word,
        'default ' + seconds(previous.atMs) + ' s' + (previous.atEnd ? ' (end)' : ''),
        'afterWords=2 ' + seconds(event.atMs) + ' s' + (event.atEnd ? ' (end)' : ''),
        deltaMs > 0 ? seconds(deltaMs) + ' s earlier' : (deltaMs < 0 ? seconds(-deltaMs) + ' s later' : 'same timing'),
        cue(normal) ? 'default due at ' + seconds(cue(normal).atMs) + ' s' : 'no default due signal',
      ].join(' | '));
    }
  }
  console.log();
}
assert.ok(early > 0, 'No real recording confirmed an omission earlier');
console.log(parity + ' full event-stream comparisons matched in default declared and both free modes.');
console.log(early + ' matching omissions confirmed earlier with afterWords=2.');
if (process.env.JSON_SUMMARY === '1') console.log(JSON.stringify(advanced));
