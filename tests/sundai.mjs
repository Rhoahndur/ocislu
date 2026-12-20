import assert from 'node:assert/strict';
import {sundaiSTL} from '../web/sundai-stl.mjs';
import {sundaiGrid,sundaiPitch,sundaiBacking,sundaiThickness,sundaiPreview,sundaiHigh} from '../web/sundai.mjs';
import {importJob} from '../web/import.mjs';
import {Job} from '../web/job.mjs';
import {binary,issues} from '../tools/shared.mjs';

const bytes=sundaiSTL(),view=new DataView(bytes.buffer),count=view.getUint32(80,true);
const edges=new Map(),bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
let volume=0;
for(let i=0;i<count;i++) {
 const v=[0,1,2].map(k=>[0,1,2].map(j=>view.getFloat32(84+i*50+12+k*12+j*4,true)));
 for(const point of v) for(let k=0;k<3;k++){
  bounds[k]=Math.min(bounds[k],point[k]);bounds[k+3]=Math.max(bounds[k+3],point[k]);
 }
 const ids=v.map(p=>p.map(x=>Math.round(x*100000)).join(','));
 for(let k=0;k<3;k++) {
  const a=ids[k],b=ids[(k+1)%3],forward=a<b;
  const key=forward?a+'|'+b:b+'|'+a;
  const value=edges.get(key)||[0,0];
  ++value[0];value[1]+=forward?1:-1;edges.set(key,value);
 }
 const [a,b,c]=v;
 volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
}
assert.deepEqual(bounds,[0,0,0,60,60,2]);
for(const [key,[count,direction]] of edges) {
 assert.equal(count,2,'Mesh edge must have exactly two faces '+key);
 assert.equal(direction,0,'Faces must have consistent orientation '+key);
}
const {n,cells}=sundaiGrid();
const expected=60*60*sundaiBacking+cells.reduce((a,b)=>a+b,0)*sundaiPitch**2*(sundaiThickness-sundaiBacking);
assert.ok(Math.abs(volume-expected)<.01);
const job=new Job(await importJob(new File([sundaiPreview()],'SundAI.gcode'),{},binary,issues));
assert.equal(job.layers,10);
assert.deepEqual(job.warnings,[]);
assert.ok(job.stats.bounds[0]>=119.8 && job.stats.bounds[3]<=180.2);
for(let i=0;i<job.count;i++){
 if(job.kind(i)!==1 || job.layer(i)<=6)continue;
 // Rows are emitted from runs of full height cells. The interior of each
 // segment must stay on the solid region, leaving the engraving empty.
 for(let k=1;k<10;k++){
  const [x,y]=job.point(i,k/10);
  assert.ok(sundaiHigh(x-120,y-120),'Deposition enters engraved area');
 }
}
console.log('SundAI STL closed edges, face orientation, dimensions, volume and engraving preview passed');
