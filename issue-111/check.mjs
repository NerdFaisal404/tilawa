import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const read = name => readFile(new URL(name, import.meta.url), 'utf8').then(JSON.parse);
const [baseline, candidate, complete] = await Promise.all([
  read('baseline-smoke.json'), read('candidate-smoke.json'), read('candidate-final.json'),
]);
const find = (report, label, pronunciation = false) => {
  const result = report.results.find(run => run.label === label && run.pronunciation === pronunciation);
  assert.ok(result, [report.mode, label, pronunciation].join(' '));
  return result;
};
const sameEvents = (a, b) => assert.deepEqual(a.cases.map(c => c.events), b.cases.map(c => c.events));
const healthy = run => {
  assert.deepEqual(run.failures, []);
  assert.equal(run.sameSessionOverlaps, 0);
  assert.ok(run.cases.every(c => c.state === 'ended' && c.locks.length > 0));
};
const baselineSerial = find(baseline, 'serial');
const baselineSplit = find(baseline, 'split');
const baselineGuarded = find(baseline, 'guarded');
healthy(baselineSerial);
assert.ok(baselineSplit.failures.some(f => f.reason.includes('operation does not support unaligned accesses')));
assert.equal(baselineSplit.sameSessionOverlaps, 0);
assert.ok(baselineGuarded.sameSessionOverlaps > 0);
for (const run of candidate.results) {
  healthy(run);
  sameEvents(baselineSerial, run);
}
for (const pronunciation of [false, true]) {
  const serial = find(complete, 'serial', pronunciation);
  for (const label of ['serial', 'split', 'concurrent', 'guarded']) {
    const run = find(complete, label, pronunciation);
    healthy(run);
    sameEvents(serial, run);
    assert.equal(run.cases[0].locks.at(-1), '112:4:5');
    assert.equal(run.cases[1].locks.at(-1), '112:4:5');
    assert.equal(run.cases[2].locks.at(-1), '111:5:5');
  }
}
assert.equal(Object.keys(complete.model).length, 2);
assert.ok(Object.values(complete.model).every(m => m.backend === 'onnxruntime-web/wasm' && m.wordVerifier?.sha256));
const sum = complete.results.reduce((total, run) => total + run.submitted, 0);
const digest = events => createHash('sha256').update(JSON.stringify(events)).digest('hex');
console.log('Tilawa #111 shared browser inference');
console.log(`Chromium ${complete.browser} | ${complete.architecture} | Node ${complete.node} harness`);
console.log(`Baseline, eight-second inputs: serial ${baselineSerial.submitted} calls with no errors; concurrent Lite and Full reproduced ${baselineSplit.failures[0].reason}.`);
console.log(`Baseline same-session guard detected ${baselineGuarded.sameSessionOverlaps} overlap.`);
console.log('Fixed, eight-second inputs: all nine sessions completed. All position and checker event sequences match the baseline serial control.');
console.log(`Fixed, whole recordings: ${complete.results.length * 3} completed sessions, ${sum} model calls, zero inference errors and zero same-session overlap.`);
console.log('All whole-recording event sequences match their serial controls, both with pronunciation checking on and off.');
for (const run of complete.results) {
  console.log(`${run.label} pronunciation=${run.pronunciation} calls=${run.submitted} ${run.cases.map(c => c.name + '=' + digest(c.events).slice(0,12)).join(' ')}`);
}
