import {features,kinds} from './job.mjs';
import {motion,palette} from './renderer.mjs';
import {icon} from './icons.mjs';
import {notes,checkVolume} from './checks.mjs';

export const $ = id=>document.getElementById(id);
export const put = (id,text)=>{ if ($(id).textContent!==text) $(id).textContent=text; };
export const pressed = (button,value)=>button.setAttribute('aria-pressed',String(value));
export const fmt = new Intl.NumberFormat('en-US');
export function clock(seconds) {
  const n=Math.floor(seconds);
  const two=x=>String(x).padStart(2,'0');
  return (n>=3600?two(Math.floor(n/3600))+':':'')+two(Math.floor(n/60)%60)+':'+two(n%60);
}
function duration(t) {
  const s=Math.round(t);
  if (!t) return '—';
  if (s>=3600) return Math.floor(s/3600)+'h '+Math.floor(s/60)%60+'m';
  if (s>=60) return Math.floor(s/60)+'m '+s%60+'s';
  return (s||'<1')+'s';
}
function element(tag,text) {
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
function dotElement() {
  const dot=element('b','');
  dot.className='dot';
  return dot;
}

export function summary(job,sample) {
  const {stats,meta}=job;
  put('dialect',meta.dialect);
  put('nominal',duration(job.duration));
  put('filament',stats.filament>=1000?(stats.filament/1000).toFixed(2)+' m':stats.filament.toFixed(1)+' mm');
  const box=stats.bounds;
  put('dimensions',[0,1,2].map(k=>(box[k+3]-(k===2?Math.min(0,box[k]):box[k])).toFixed(1)).join(' × ')+' mm');
  $('dimensions').title='XY centerline extents and height from Z zero';
  put('slicer',sample?'Built-in sample':meta.slicer);
  $('estimateRow').hidden=!meta.estimate;
  put('estimate',duration(meta.estimate));
  put('layers','/ '+fmt.format(job.layers));
  for (const id of ['layer','low','high','layerSlider']) $(id).max=job.layers;
  $('line').max=job.lines;
  $('move').title=fmt.format(job.count)+' indexed segments';
}

export function checks(job,profile,onLine) {
  const limits=checkVolume(job,profile);
  const parser=job.warnings;
  const count=parser.concat(limits).filter(w=>w.severity==='warning').length;
  put('checkCount',count?String(count):'');
  function entries(id,list,empty) {
    const box=$(id);
    box.replaceChildren();
    if (!list.length) box.append(element('p',empty));
    for (const item of list) {
      const entry=element('div','');
      entry.className='entry '+item.severity;
      entry.append(element('p',item.message));
      const lines=item.lines;
      if (lines.length) {
        let index=0;
        const jump=element('button','Line '+fmt.format(lines[0])+' ↗');
        jump.onclick=()=>{
          onLine(lines[index]);
          index=(index+1)%lines.length;
          jump.textContent='Line '+fmt.format(lines[index])+' ↗';
        };
        entry.append(jump);
      }
      if (item.count>1) entry.append(element('span',fmt.format(item.count)+' occurrences'+(item.count>100?' · first 100 linked':'')));
      box.append(entry);
    }
  }
  entries('report',parser,'No parser warnings for the recognized instructions.');
  entries('bounds',limits,profile.enabled?'No indexed endpoints outside the selected volume.'
    :'No volume configured. Set the origin and dimensions to check nozzle positions.');
  $('assumptions').replaceChildren(...notes(job,profile.dialect).map(text=>element('p',text)));
}

export function legend(job,settings,onChange) {
  const box=$('legend');
  box.replaceChildren();
  function item(text,color,id=-1) {
    const label=element(id<0?'span':'button',text);
    label.style.setProperty('--color',color);
    label.prepend(dotElement());
    if (id>=0) {
      pressed(label,!(settings.hidden & (1<<id)));
      label.title='Show or hide '+text.toLowerCase();
      label.onclick=()=>{
        settings.hidden^=1<<id;
        pressed(label,!(settings.hidden & (1<<id)));
        onChange();
      };
    }
    box.append(label);
  }
  if (settings.color===0) {
    features.forEach((name,i)=>{ if (job.stats.features[i]) item(name,palette[i],i); });
  } else if (settings.color===1) {
    if (job.stats.deposits) item('Deposit',motion[1]);
  } else {
    const key=element('span','0'), gradient=element('b','');
    gradient.className='gradient';
    key.append(gradient,Math.round(job.stats.maxSpeed)+' mm/s');
    box.append(key);
  }
  if (settings.travel) kinds.forEach((name,i)=>{ if (i!==1 && job.stats.kinds[i]) item(name,motion[i]); });
}

export function inspect(p,settings,sourceLine) {
  const {job,i,layer}=p;
  for (const [id,value] of [['layer',layer],['low',p.low],['high',p.high],['line',sourceLine]]) {
    if (document.activeElement!==$(id)) $(id).value=value;
  }
  $('layerSlider').min=p.mode==='range'?p.low:1;
  $('layerSlider').max=p.mode==='range'?p.high:job.layers;
  $('layerSlider').value=layer;
  const pct=100*(layer-Number($('layerSlider').min))/Math.max(1,Number($('layerSlider').max)-Number($('layerSlider').min));
  $('layerSlider').style.setProperty('--progress',pct+'%');
  $('layerFlag').style.bottom='calc('+pct+'% + '+(7-.14*pct)+'px)';
  put('layerFlag',String(layer));
  $('upLayer').disabled=layer>=Number($('layerSlider').max);
  $('downLayer').disabled=layer<=Number($('layerSlider').min);
  const point=job.point(i,p.fraction);
  put('zHeight','Z '+point[2].toFixed(2)+' mm');
  put('move',fmt.format(i+1));
  const kind=job.kind(i), feature=job.feature(i);
  const label=kind===1 && feature ? features[feature] : kinds[kind];
  if ($('kind').textContent!==label) $('kind').replaceChildren(dotElement(),label);
  $('kind').style.setProperty('--color',kind===1 && settings.color===0 ? palette[feature] : motion[kind]);
  for (const [k,id] of ['x','y','z'].entries()) {
    put(id,point[k].toFixed(2));
    $(id).title=point[k].toFixed(4)+' mm';
  }
  const {delta,first,last}=job.instruction(i);
  put('delta',(delta>0?'+':'')+delta.toFixed(4)+' mm');
  $('delta').title='Entire G-code instruction · '+(last-first+1)+' segment(s)';
  put('speed',job.speed(i)&&kind!==4?Number(job.speed(i).toFixed(2))+' mm/s':'—');
  const time=p.duration>0;
  put('elapsed',time?clock(p.time-job.time(p.start-1)):fmt.format(i-p.start+1));
  put('total',time?clock(p.duration):fmt.format(p.end-p.start+1)+' moves');
  put('percent',Math.floor(p.progress*100)+'%');
  $('timeline').value=Math.round(p.progress*1e6);
  $('timeline').style.setProperty('--progress',p.progress*100+'%');
  $('timeline').setAttribute('aria-valuetext',Math.round(p.progress*100)+'%');
  if ($('play').getAttribute('aria-label')!==(p.playing?'Pause':'Play')) {
    $('play').setAttribute('aria-label',p.playing?'Pause':'Play');
    $('play').replaceChildren(icon(p.playing?'pause':'play'));
  }
  const past=sourceLine!==job.line(i);
  $('sourceNote').hidden=!past;
  if (past) put('sourceNote','No indexed move on this line. Showing the move at line '+fmt.format(job.line(i))+'.');
  $('range').hidden=p.mode!=='range';
  for (const b of $('modes').children) pressed(b,b.dataset.mode===p.mode);
  const empty=p.last<p.first;
  $('emptyView').hidden=!empty;
  if (empty) put('emptyView','No layers below layer 1');
}
