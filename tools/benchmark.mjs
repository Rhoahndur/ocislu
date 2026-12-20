import {writeFileSync} from 'node:fs';
import {binary,issues} from './shared.mjs';
import {importJob} from '../web/import.mjs';
import {Job} from '../web/job.mjs';
import {Camera} from '../web/camera.mjs';
import {Playback} from '../web/playback.mjs';
import assert from 'node:assert/strict';

// A million short perimeter moves. Vary Z once per 2,000 moves.
function fixture() {
  const pattern=[];
  for (let i=1;i<=2000;i++) {
    const t=i*Math.PI/1000;
    pattern.push('G1 X'+(100+40*Math.cos(t)).toFixed(3)+' Y'+(100+40*Math.sin(t)).toFixed(3)+' E0.006');
  }
  const one=pattern.join('\n')+'\n';
  const chunks=['G90\nM83\nG1 X140 Y100 Z0.2 F3000\n;TYPE:External perimeter\n'];
  for (let z=1;z<=500;z++) chunks.push('G0 Z'+(z/5).toFixed(2)+'\n',one);
  return new File(chunks,'million.gcode');
}

const file=fixture();
const start=performance.now();
let preview;
const job=new Job(await importJob(file,{},binary,issues,event=>{
  if (event.type==='preview') preview=performance.now()-start;
}));
const indexed=performance.now();
assert.equal(job.layers,500);
assert.equal(job.stats.deposits,1_000_000);
const cam=new Camera();
cam.width=1050; cam.height=700; cam.fit(job);
const fit=performance.now();
const p=new Playback(job);
let checksum=0;
const seeks=[];
for (let i=0;i<10000;i++) {
  const t=performance.now();
  p.scrub((i*9973%10000)/10000);
  const coords=cam.project(job.point(p.i,p.fraction));
  checksum+=job.line(p.i)+p.layer+coords[0];
  seeks.push(performance.now()-t);
}
assert.ok(Number.isFinite(checksum));
seeks.sort((a,b)=>a-b);
console.log(JSON.stringify({
  platform:process.platform+' '+process.arch,node:process.version,moves:job.count,layers:job.layers,
  inputBytes:file.size,indexBytes:job.buffer.byteLength+job.offsets.byteLength,
  previewBatchMs:+preview.toFixed(3),indexMs:+(indexed-start).toFixed(3),fitMs:+(fit-indexed).toFixed(3),
  seekP99Ms:+seeks[9900].toFixed(4),peakProcessMiB:+(process.resourceUsage().maxRSS/1024).toFixed(1),
},null,2));

// Export after sampling peak RSS so the temporary file copy is excluded.
if (process.argv.includes('--write')) writeFileSync('build/million.gcode',new Uint8Array(await file.arrayBuffer()));
