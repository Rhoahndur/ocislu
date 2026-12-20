// Record real renderer inputs for optional offscreen OpenGL ES checks.
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {binary,issues} from '../tools/shared.mjs';
import {importJob} from '../web/import.mjs';
import {Job} from '../web/job.mjs';
import {samples} from '../web/samples.mjs';
import {Camera} from '../web/camera.mjs';
import {Renderer} from '../web/renderer.mjs';

const calls = [];
const gl = {
  drawingBufferWidth:1024,drawingBufferHeight:768,
  ARRAY_BUFFER:34962, STATIC_DRAW:35044, DITHER:3024, SRC_ALPHA:770, ONE_MINUS_SRC_ALPHA:771,
  LEQUAL:515, VERTEX_SHADER:35633, FRAGMENT_SHADER:35632, FLOAT:5126, UNSIGNED_INT:5125,
  TRIANGLES:4, TRIANGLE_STRIP:5, SCISSOR_TEST:3089, COLOR_BUFFER_BIT:16384,
  DEPTH_BUFFER_BIT:256, DEPTH_TEST:2929, BLEND:3042, RGBA:6408, UNSIGNED_BYTE:5121,
  OUT_OF_MEMORY:1285, NO_ERROR:0, getParameter:()=>24, checkFramebufferStatus:()=>36053,
  FRAMEBUFFER_COMPLETE:36053, FRAMEBUFFER:36160, DRAW_FRAMEBUFFER:36009, READ_FRAMEBUFFER:36008,
  RENDERBUFFER:36161,RGBA8:32856,COLOR_ATTACHMENT0:36064,DEPTH_ATTACHMENT:36096,
  DEPTH_COMPONENT24:33190,NEAREST:9728,
  getError:()=>0, getShaderParameter:()=>true, getProgramParameter:()=>true,
  getUniformLocation:(p,name)=>name,
};
let serial=0;
const api = new Proxy(gl,{get:(target,key)=>target[key]??((...args)=>{
  if (key.startsWith('create')) {
    calls.push([key,++serial,...args]);
    return serial;
  }
  if ((key==='bufferData' && typeof args[1]!=='number') || key==='bufferSubData') {
    const index=key==='bufferData'?1:2;
    const name='build/vertices-'+calls.length+'.bin';
    writeFileSync(name,args[index]);
    args[index]=name;
  }
  calls.push([key,...args]);
})});
const renderer = new Renderer({getContext:()=>api});
const cam=new Camera();
cam.width=1024; cam.height=768;
const sample=samples[Number(process.argv[2])||0];
const file=new File([sample.make()],'sample.gcode');
const job=new Job(await importJob(file,{},binary,issues));
if (sample.top) cam.view(true);
cam.fit(job);
renderer.upload(job);
const state={first:0,last:job.count-1,i:job.last(Math.round(job.layers*.84)),fraction:1,hidden:0,
  color:0,selected:false,travel:false,future:false};
const pos=cam.project(job.point(state.i));
assert.ok(pos[0]>0 && pos[0]<1024 && pos[1]>0 && pos[1]<768);
renderer.draw(cam,state,1);
calls.push(['snapshot']);
if (state.i>=25010) {
  renderer.draw(cam,{...state,playing:true},1);
  calls.push(['baseline']);
  renderer.draw(cam,{...state,playing:true,i:state.i-7,fraction:.51},1);
  const start=calls.length;
  renderer.draw(cam,{...state,playing:true},1);
  assert.equal(calls.slice(start).filter(c=>c[0]==='drawArraysInstanced').reduce((n,c)=>n+c[4],0),8);
  calls.push(['compare']);
  const backward=calls.length;
  renderer.draw(cam,{...state,playing:true,i:state.i-100},1);
  assert.ok(calls.slice(backward).some(c=>c[0]==='drawArraysInstanced' && c[4]===state.i-100));
}
renderer.draw(cam,state,1,[Math.floor(pos[0]),767-Math.floor(pos[1])]);
assert.ok(calls.some(c=>c[0]==='drawArraysInstanced' && c[4]===state.i+1));
writeFileSync('build/graphics.json',JSON.stringify(calls));
console.log('Camera, buffer and draw checks passed. Projected tip:',pos.slice(0,2));
