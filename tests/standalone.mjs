// Exercise the built HTML with a Node worker and small test doubles at the
// DOM/WebGL boundary. This is a wiring test, not browser or layout validation.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Worker} from 'node:worker_threads';
import {resolveObjectURL} from 'node:buffer';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

const html=readFileSync('Ocislu.html','utf8');
const script=html.match(/<script>([\s\S]+)<\/script>/)[1];
const elements=new Map(), frames=[];
const noop=()=>{};
const mock=props=>new Proxy(props,{get:(t,k)=>t[k]??noop});
const gl=mock({getShaderParameter:()=>true,getProgramParameter:()=>true,
  drawingBufferWidth:900,drawingBufferHeight:700,OUT_OF_MEMORY:1285,getError:()=>0});
const canvas=mock({createRadialGradient:()=>mock({}),createLinearGradient:()=>mock({})});

class Element {
  constructor() {
    this.children=[];
    this.attrs=new Map();
    this.dataset={};
    this.style={setProperty:noop};
    this.clientHeight=160;
    this.clientWidth=900;
    this.value='';
    this.textContent='';
  }
  append(...items) {
    this.children.push(...items);
    for (const child of items) this.textContent+=typeof child==='string'?child:child.textContent;
  }
  prepend(...items) { this.children.unshift(...items); }
  replaceChildren(...items) { this.children=[]; this.textContent=''; this.append(...items); }
  replaceWith() {}
  addEventListener() {}
  setAttribute(k,v) { this.attrs.set(k,String(v)); }
  getAttribute(k) { return this.attrs.get(k); }
  getContext(mode) { return mode==='webgl2'?gl:canvas; }
  showModal() { this.open=true; }
  close() { this.open=false; }
  click() { if (!this.disabled) this.onclick({target:this}); }
  change(value) { this.value=String(value); this.onchange({target:this}); }
}

const get=id=>{
  assert.ok(elements.has(id),'Missing UI element #'+id);
  return elements.get(id);
};
for (const [,tag,id] of html.matchAll(/(<[^<>]+?\bid="(\w+)"[^<>]*>)/g)) {
  const el=new Element();
  assert.ok(!elements.has(id));
  el.hidden=/\bhidden\b/.test(tag);
  el.checked=/\bchecked\b/.test(tag);
  el.value=tag.match(/value="([^"]+)"/)?.[1] || '';
  elements.set(id,el);
}
for (const [,id] of script.matchAll(/\$\('(\w+)'\)/g)) get(id);
for (const [,mode] of html.matchAll(/data-mode="(\w+)"/g)) {
  const el=new Element(); el.dataset.mode=mode; get('modes').append(el);
}
get('rate').value='10';
get('stage').clientHeight=700;
const dom={
  getElementById:get,querySelectorAll:()=>[],querySelector:()=>null,
  addEventListener:noop,createElement:()=>new Element(),createElementNS:()=>new Element(),
  createDocumentFragment:()=>new Element(),
};

class FileWorker {
  constructor(url) {
    this.code=resolveObjectURL(url).text();
    this.active=true;
  }
  async postMessage(data) {
    const script=await this.code;
    if (!this.active) return;
    this.worker=new Worker(`
      const {parentPort}=require('node:worker_threads');
      globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
      parentPort.on('message',data=>self.onmessage({data}));
      ${script}`,{eval:true});
    this.worker.on('message',data=>this.onmessage({data}));
    this.worker.on('error',error=>this.onerror(error));
    this.worker.postMessage(data);
  }
  terminate() { this.active=false; this.worker?.terminate(); }
}
const box={
  document:dom,window:{devicePixelRatio:1,addEventListener:noop},
  ResizeObserver:class {observe(){}},Worker:FileWorker,
  File,Blob,atob,URL,performance,console,
  requestAnimationFrame:f=>frames.push(f),setTimeout:(fn,ms)=>setTimeout(fn,ms).unref(),clearTimeout,
};
function paint(t=performance.now()) { frames.splice(0).forEach(f=>f(t)); }
async function settle() {
  for (let n=0;n<400 && !get('loading').hidden;n++) { await delay(10); paint(); }
  assert.ok(get('loading').hidden,'Import did not complete');
  paint();
  await delay(1);
}
function choose(data,name) {
  get('file').files=[new File([data],name)];
  get('file').onchange({target:get('file')});
}
runInNewContext(script,box);
await settle();
get('connectPrinter').click();
assert.equal(get('printerPanel').hidden,false);
assert.equal(get('printerStart').disabled,true);
for(const id of ['heatNozzle','heatBed','heatersOff','extrudeTest','homePrinter','readLeveling',
  'autoLevel','enableLeveling','zCloser','zHigher','saveSettings',
  'printFirstLayer','printSundai','pausePrint','resumePrint','cancelPrint','emergencyStop'])
  assert.equal(get(id).disabled,true);
assert.ok(get('printerState').textContent.includes('Web Serial'));
get('previewFirstLayer').click();
await settle();
assert.equal(get('printerPanel').hidden,false);
assert.equal(get('filename').textContent,'CR10V2-first-layer-test.gcode');
assert.equal(get('layer').value,1);
get('previewSundai').click();
await settle();
assert.equal(get('filename').textContent,'CR10V2-SundAI-badge.gcode');
assert.equal(get('layer').value,5);
get('inspectTab').click();
assert.equal(get('printerPanel').hidden,true);
get('sampleList').children[3].click(); await settle();
assert.ok(!get('error').open,get('reason').textContent);
assert.equal(get('filename').textContent,'SundAI ice cream.gcode');
assert.equal(get('layer').value,4);
assert.ok(get('source').textContent.includes('G1 X'));
get('viewTop').click();
get('play').click();
paint(10000);
const before=get('move').textContent;
paint(10150);
assert.notEqual(get('move').textContent,before);
get('play').click();
get('firstLayer').click();
paint();
assert.equal(get('layer').value,1);
get('modes').children[3].click();
get('low').change(3); get('high').change(4); paint();
assert.equal(get('layer').value,4);
get('start').click(); paint();
assert.equal(get('layer').value,3);
get('sampleList').children[1].click(); await settle();
assert.equal(get('filename').textContent,'Bridge bracket.gcode');
assert.ok(get('legend').textContent.includes('Support'));
get('settings').click();
get('useBed').checked=true;
get('bedX').value='10';
get('origin').value='corner';
get('profileForm').onsubmit({preventDefault:noop});
assert.ok(get('bounds').children[0].textContent.includes('outside'));
get('checksTab').click();
get('bounds').children[0].children[1].click();
paint();
assert.ok(get('checks').hidden);
choose('GCDE','sample.bgcode'); await settle();
assert.ok(get('error').open && get('reason').textContent.includes('Binary'));
assert.equal(get('filename').textContent,'Bridge bracket.gcode');
get('error').close();
choose('G1 X0 Y0 Z1 F100\nG1 X10 E1\n'.repeat(10000),'cancel.gcode');
get('cancel').click(); await settle();
assert.equal(get('filename').textContent,'Bridge bracket.gcode');
choose(';generated by PrusaSlicer\nG1 X0 Y0 Z1 F600\nG1 X1 E1\nODD_MACRO\nG1 X5 Y5 Z5\nG92 E0\nG1 X6 E1','fixture.gcode');
await settle();
assert.equal(get('slicer').textContent,'PrusaSlicer');
get('checksTab').click();
get('report').children[0].children[1].click(); paint();
assert.equal(get('line').value,4);
assert.equal(get('sourceNote').hidden,false);
get('line').change(3); paint();
assert.equal(get('x').textContent,'1.00');
assert.equal(get('sourceNote').hidden,true);
console.log('Standalone bundle and worker integration checks passed');
