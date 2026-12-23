import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = name => readFile(new URL(name, import.meta.url),'utf8').then(JSON.parse);
const rows=[];
for(const tier of ['lite','full']){
  const [base,next] = await Promise.all([read('baseline-'+tier+'.json'),read('candidate-'+tier+'.json')]);
  const run = (report,name) => {
    const result=report.runs.find(r=>r.name===name);
    assert.ok(result,name);
    return result;
  };
  assert.equal(base.browser,next.browser);
  assert.equal(next.arch,'arm64');
  assert.deepEqual(base.model,next.model);
  assert.equal(next.model.backend,'onnxruntime-web/wasm');
  assert.equal(base.referenceCases.find(r=>r.name==='cross-page').exception,'RangeError');
  assert.equal(next.referenceCases.find(r=>r.name==='cross-page').passage.toSurah,114);
  assert.equal(next.referenceCases.find(r=>r.name==='reversed-surahs').exception,'RangeError');
  for(const name of ['yasin-clean','yasin-cut-default']){
    assert.deepEqual(run(base,name).events,run(next,name).events);
  }
  assert.deepEqual(run(base,'yasin-cut-default').events,run(base,'yasin-cut-opt-in').events);
  const previous=run(base,'yasin-cut-opt-in').mistakes;
  const earlier=run(next,'yasin-cut-opt-in').mistakes;
  assert.deepEqual(previous,[{errorClass:'omitted_word',word:'36:2:1',timeMs:12880}]);
  assert.deepEqual(earlier,[{errorClass:'omitted_word',word:'36:2:1',timeMs:8480}]);
  const clean=run(next,'page-clean');
  assert.equal(clean.first,'112:1:1');
  for (const page of ['page-clean','page-skip-113:3','page-skip-114:3']) assert.equal(run(next,page).last,'114:6:3');
  assert.deepEqual(clean.checker,[]);
  assert.deepEqual(run(next,'page-skip-113:3').mistakes.map(m=>[m.word,m.errorClass]),[['113:3:1','skipped_passage']]);
  assert.deepEqual(run(next,'page-skip-114:3').mistakes.map(m=>[m.word,m.errorClass]),[['114:3:1','omitted_word']]);
  assert.deepEqual(run(next,'descending-ayah-report').report,{
    passage:{surah:112,fromAyah:4,toSurah:113,toAyah:1},errors:[],
  });
  rows.push({
    tier,browser:next.browser,rangeBefore:'RangeError',pageFirst:clean.first,pageLast:clean.last,cleanWarnings:clean.checker.length,
    confirmedLocations:['113:3:1','114:3:1'],reportEnd:'113:1',previousMs:previous[0].timeMs,earlyMs:earlier[0].timeMs,
  });
}
console.log(JSON.stringify(rows,null,2));
