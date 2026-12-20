import {Job} from '../web/job.mjs';
import {Playback} from '../web/playback.mjs';
import {importJob} from '../web/import.mjs';
import {samples} from '../web/samples.mjs';
import {binary,issues} from '../tools/shared.mjs';
import assert from 'node:assert/strict';

async function load(s) {
  return new Job(await importJob(new File([s],'test.gcode'),{},binary,issues));
}
for (const [idx,sample] of samples.entries()) {
  const job=await load(sample.make());
  assert.equal(job.layers,[288,90,80][idx]);
  assert.equal(job.warnings.length,0);
  const p=new Playback(job);
  assert.equal(p.progress,1);
  p.toggle();
  assert.equal(p.progress,0);
  const t=job.duration*.43;
  p.advance(t/p.rate);
  const point=job.point(p.i,p.fraction);
  const line=job.line(p.i);
  p.scrub(.9);
  p.scrub(.43);
  assert.equal(job.line(p.i),line);
  assert.deepEqual(job.point(p.i,p.fraction),point);
  p.step(1); assert.equal(p.fraction,1);
  p.jump(10); assert.equal(p.layer,10);
  p.mode='below'; assert.equal(p.last,job.last(9));
  p.mode='solo'; assert.equal(p.first,job.first(10));
  assert.equal(p.last,job.last(10));
  p.setRange(2,9);
  assert.equal(p.progress,1);
  assert.equal(p.layer,9);
  p.scrub(0);
  assert.equal(p.layer,2);
  assert.equal(p.fraction,0);
  p.advance(1e6);
  assert.equal(p.progress,1);
  assert.equal(p.playing,false);
  assert.equal(p.layer,9);
}
const zero=new Playback(await load('G1 X1 Y1 Z1\nG1 X2 E1\nG1 X3 E2'));
zero.toggle();
zero.advance(.0075);
assert.ok(Math.abs(zero.progress-.75)<1e-6);
zero.advance(1);
assert.equal(zero.playing,false);
console.log('Layer filters, playback, zero-duration jobs and deterministic seeking passed');
