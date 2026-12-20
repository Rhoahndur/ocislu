import {sundaiPreview} from './sundai.mjs';
// Procedural fixtures for inspection only. There is deliberately no machine
// startup, heating, homing or export path for these examples.
export const samples = [
  {name:'Helix vessel', detail:'Twisted walls · 288 layers', make:vessel},
  {name:'Bridge bracket', detail:'Supports and bridges · 90 layers', make:bracket},
  {name:'Calibration cube', detail:'Walls and infill · 80 layers', make:cube},
  {name:'SundAI ice cream', detail:'Through-cut stencil · 40 × 40 × 0.8 mm', make:sundaiPreview, top:true},
];

function pathWriter() {
  const lines = ['; Ocislu preview only. Do not print.', ';FLAVOR:Marlin', 'G21','G90','M83','G92 E0'];
  const fix = n => n.toFixed(3);
  let x, y, last, width;
  function layer(i,h,w) {
    width = w;
    last = null;
    lines.push(';LAYER:'+i,';WIDTH:'+w,'G0 Z'+fix((i+1)*h)+' F900');
  }
  function path(type, speed, points, height) {
    if (type !== last) lines.push(';TYPE:'+type);
    last = type;
    const [sx,sy] = points[0];
    if (x!==undefined && Math.hypot(sx-x,sy-y)>2) {
      lines.push('G1 E-0.6 F1800','G0 X'+fix(sx)+' Y'+fix(sy)+' F9000','G1 E0.6 F1800');
    } else lines.push('G0 X'+fix(sx)+' Y'+fix(sy)+' F9000');
    x=sx; y=sy;
    for (let i=1; i<points.length; ++i) {
      const [nx,ny] = points[i];
      const e = Math.hypot(nx-x,ny-y)*height*width/2.40528;
      lines.push('G1 X'+fix(nx)+' Y'+fix(ny)+' E'+e.toFixed(5)+(i===1?' F'+speed*60:''));
      x=nx; y=ny;
    }
  }
  return {layer,path,finish:()=>lines.join('\n')+'\n'};
}

function vessel() {
  const job = pathWriter(), h=.28, w=.55, steps=224;
  for (let i=0;i<288;i++) {
    job.layer(i,h,w);
    const t=i/287;
    const r=29 + 9*Math.sin(Math.PI*(1.57*t+.04)) + 10*t*t*t;
    const ring=[];
    for (let j=0;j<steps;j++) {
      const a = (j-Math.round(1.45*t*steps/(2*Math.PI)))*2*Math.PI/steps-.17+1.45*t;
      const phase = 14*(a-1.45*t);
      const radius = r + (2.8*Math.cos(phase)+.46*Math.cos(phase*2))*(.58+.42*Math.sin(Math.PI*t));
      ring.push([110+radius*Math.cos(a),110+radius*Math.sin(a)]);
    }
    // Offset along the local normal so consecutive beads touch at the flutes.
    const inner = ring.map(([x,y],j)=>{
      const a=ring[(j+steps-1)%steps], b=ring[(j+1)%steps];
      const dx=b[0]-a[0], dy=b[1]-a[1], k=w/Math.hypot(dx,dy);
      return [x-dy*k,y+dx*k];
    });
    inner.push(inner[0]);
    ring.push(ring[0]);
    job.path('WALL-INNER',55,inner,h);
    job.path('WALL-OUTER',38,ring,h);
  }
  return job.finish();
}

function box(x,y,w,h) { return [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]; }
function hatch(job,type,x,y,w,h,spacing,vertical,height) {
  for (let d=spacing/2,i=0; d<(vertical?w:h); d+=spacing,i++) {
    const pair = vertical ? [[x+d,y],[x+d,y+h]] : [[x,y+d],[x+w,y+d]];
    job.path(type,type==='Bridge infill'?22:60,i%2?pair.reverse():pair,height);
  }
}

function bracket() {
  const job=pathWriter(), h=.3;
  for (let i=0;i<90;i++) {
    job.layer(i,h,.5);
    if (i<70) {
      for (const x of [77,129]) {
        job.path('WALL-OUTER',36,box(x,96,14,28),h);
        job.path('WALL-INNER',47,box(x+.5,96.5,13,27),h);
        hatch(job,i<3?'SKIN':'FILL',x+1,97,12,26,i<3?.5:3,!!(i%2),h);
      }
      if (i<68) hatch(job,'SUPPORT',97,98,26,24,i>64?.65:2.6,i%3!==0,h);
    } else {
      job.path('WALL-OUTER',36,box(77,96,66,28),h);
      job.path('WALL-INNER',47,box(77.5,96.5,65,27),h);
      const solid=i<73 || i>=87;
      hatch(job,i===70?'Bridge infill':solid?'SKIN':'FILL',78,97,64,26,solid?.5:3,!!(i%2),h);
    }
  }
  return job.finish();
}

function cube() {
  const job=pathWriter(), h=.25;
  for (let i=0;i<80;i++) {
    job.layer(i,h,.5);
    if (i===0) job.path('SKIRT',25,box(96,96,28,28),h);
    job.path('WALL-OUTER',35,box(100,100,20,20),h);
    job.path('WALL-INNER',52,box(100.5,100.5,19,19),h);
    const solid=i<4 || i>=76;
    hatch(job,solid?'SKIN':'FILL',101,101,18,18,solid?.5:2.5,!!(i%2),h);
  }
  return job.finish();
}
