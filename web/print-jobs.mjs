import {sundaiCone,sundaiScoop} from './sundai.mjs';
import {sundaiLetters} from './sundai-letters.mjs';

export const CR10_LIMITS={
  bedX:300, bedY:300, bedZ:300,
  minNozzle:120, maxNozzle:230,
  minBed:40, maxBed:70,
  retract:4.5, retractFeed:2700,
  zHop:0.6, travelFeed:4800,
};

function clampTemp(value,min,max,fallback) {
  const n=Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min,Math.min(max,n));
}

function extrudeLength(distance,width,height) {
  return distance*width*height/2.40528;
}

// Golden-standard CR-10 V2 PLA start sequence:
// 1. Heat bed to target and preheat nozzle to no-ooze 150 C.
// 2. Home XYZ and enable mesh while nozzle is cool (no ooze blob on bed center).
// 3. Move to purge start, finish heating nozzle to print temp, then purge.
function startSequence(firstLayerNozzle,bed,useMesh,title) {
  const lines=[
    '; '+title,
    '; Generated locally by Ocislu for CR-10 V2 (0.4 mm nozzle, 1.75 mm PLA)',
    ';FLAVOR:Marlin',
    'G21',
    'G90',
    'M200 D0',
    'M83',
    'M107',
    'M140 S'+bed,
    'M104 S150',
    'M190 S'+bed,
    'G28',
  ];
  if (useMesh) lines.push('M420 S1');
  lines.push(
    'G92 E0',
    ';TYPE:CUSTOM',
    'G0 Z10.000 F900',
    'G0 X20.000 Y30.000 F'+CR10_LIMITS.travelFeed,
    'M109 S'+firstLayerNozzle,
    'G0 Z0.280 F900',
    'G1 X20.000 Y130.000 E6.00000 F1200',
    'G0 X20.600 Y130.000 F'+CR10_LIMITS.travelFeed,
    'G1 X20.600 Y30.000 E6.00000 F1200',
    'G1 E-'+CR10_LIMITS.retract.toFixed(3)+' F'+CR10_LIMITS.retractFeed,
    'G0 Z2.000 F900'
  );
  return lines;
}

function endSequence() {
  return [
    ';TYPE:CUSTOM',
    'G1 E-'+CR10_LIMITS.retract.toFixed(3)+' F'+CR10_LIMITS.retractFeed,
    'G91',
    'G0 Z15.000 F900',
    'G90',
    'G0 X10.000 Y240.000 F3000',
    'M107',
    'M104 S0',
    'M140 S0',
    'M82',
    'M84',
  ];
}

function createJobWriter(lines) {
  let x=20.6, y=30, layerZ=0.24, zHopped=true, retracted=true;
  const f3=n=>n.toFixed(3);
  function setLayerZ(z) {
    layerZ=z;
    if (!zHopped) {
      lines.push('G0 Z'+f3(layerZ+CR10_LIMITS.zHop)+' F900');
      zHopped=true;
    }
  }
  // Retract and Z-hop on any non-adjacent jump (> 0.8 mm) so molten filament
  // never oozes across gaps or clips already-printed features.
  function moveTo(nx,ny,retractDist=0.8) {
    const dist=Math.hypot(nx-x,ny-y);
    if (dist<1e-4) return;
    if (!retracted && dist>retractDist) {
      lines.push('G1 E-'+CR10_LIMITS.retract.toFixed(3)+' F'+CR10_LIMITS.retractFeed);
      retracted=true;
    }
    if (retracted && !zHopped) {
      lines.push('G0 Z'+f3(layerZ+CR10_LIMITS.zHop)+' F900');
      zHopped=true;
    }
    lines.push('G0 X'+f3(nx)+' Y'+f3(ny)+' F'+CR10_LIMITS.travelFeed);
    x=nx; y=ny;
  }
  function prime() {
    if (zHopped) {
      lines.push('G0 Z'+f3(layerZ)+' F900');
      zHopped=false;
    }
    if (!retracted) return;
    lines.push('G1 E'+CR10_LIMITS.retract.toFixed(3)+' F'+CR10_LIMITS.retractFeed);
    retracted=false;
  }
  function lineTo(nx,ny,width,height,feed) {
    const dist=Math.hypot(nx-x,ny-y);
    if (dist<1e-5) return;
    prime();
    lines.push('G1 X'+f3(nx)+' Y'+f3(ny)+' E'+extrudeLength(dist,width,height).toFixed(5)+' F'+feed);
    x=nx; y=ny;
  }
  function loop(points,width,height,feed) {
    moveTo(points[0][0],points[0][1]);
    for (let i=1;i<points.length;i++) lineTo(points[i][0],points[i][1],width,height,feed);
  }
  function polyline(points,width,height,feed) {
    if (points.length<2) return;
    moveTo(points[0][0],points[0][1]);
    for (let i=1;i<points.length;i++) lineTo(points[i][0],points[i][1],width,height,feed);
  }
  return {setLayerZ,moveTo,lineTo,loop,polyline};
}

function rectLoop(x0,y0,x1,y1) {
  return [[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
}

function pointInRing(x,y,ring) {
  let inside=false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const a=ring[i],b=ring[j];
    if ((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
  }
  return inside;
}

function insideSundaiLetter(x60,y60) {
  let inside=false;
  for (const ring of sundaiLetters) if (pointInRing(x60,y60,ring)) inside=!inside;
  return inside;
}

function offsetPolyline(points,offset) {
  const out=[];
  for (let i=0;i<points.length;i++) {
    const prev=points[Math.max(0,i-1)], next=points[Math.min(points.length-1,i+1)];
    const dx=next[0]-prev[0], dy=next[1]-prev[1], len=Math.hypot(dx,dy) || 1;
    out.push([points[i][0]-dy/len*offset, points[i][1]+dx/len*offset]);
  }
  return out;
}

export function firstLayerTestJob({nozzle=205,bed=60,useMesh=true}={}) {
  const nTemp=clampTemp(nozzle,180,CR10_LIMITS.maxNozzle,205);
  const bTemp=clampTemp(bed,CR10_LIMITS.minBed,CR10_LIMITS.maxBed,60);
  const lines=startSequence(nTemp,bTemp,useMesh,'CR-10 V2 First-layer calibration test (50 x 50 mm frame + 20 x 20 mm patch)');
  const writer=createJobWriter(lines);
  const width=0.44, height=0.24, feed=1200;
  lines.push(';LAYER:0',';WIDTH:0.44',';TYPE:SKIRT');
  writer.setLayerZ(height);
  writer.loop(rectLoop(121,121,179,179),width,height,feed);
  writer.loop(rectLoop(121.44,121.44,178.56,178.56),width,height,feed);
  lines.push(';TYPE:WALL-OUTER');
  writer.loop(rectLoop(140,140,160,160),width,height,feed);
  lines.push(';TYPE:SKIN');
  for (let row=0,y=140.44;y<=159.56+1e-6;row++,y+=width) {
    const a=row%2?159.56:140.44, b=row%2?140.44:159.56;
    writer.moveTo(a,y);
    writer.lineTo(b,y,width,height,feed);
  }
  lines.push(...endSequence());
  const gcode=lines.join('\n')+'\n';
  return {id:'first-layer',name:'CR10V2-first-layer-test.gcode',label:'First-layer test (1 layer)',gcode,layers:1};
}

// Raised / embossed SundAI badge:
// - 50 x 50 mm centered on the CR-10 V2 300 x 300 bed (X 125..175, Y 125..175)
// - Layers 1-2 (0.24 + 0.20 = 0.44 mm): solid cross-hatched flat base (strong bed adhesion)
// - Layers 3-5 (0.64, 0.84, 1.04 mm): raised border frame, smooth double-pass cone/scoop, and raised SundAI lettering
export function sundaiPrintJob({nozzle=200,bed=60,useMesh=true}={}) {
  const nTemp=clampTemp(nozzle,180,CR10_LIMITS.maxNozzle,200);
  const firstLayerTemp=Math.min(CR10_LIMITS.maxNozzle,nTemp+5);
  const bTemp=clampTemp(bed,CR10_LIMITS.minBed,CR10_LIMITS.maxBed,60);
  const size=50, origin=125, scale=size/60;
  const toBed=([u,v])=>[origin+u*scale, origin+v*scale];
  const conePts=sundaiCone.map(toBed);
  const scoopPts=sundaiScoop.map(toBed);
  const coneLeft=offsetPolyline(conePts,0.2), coneRight=offsetPolyline(conePts,-0.2).reverse();
  const scoopOuter=offsetPolyline(scoopPts,0.2), scoopInner=offsetPolyline(scoopPts,-0.2).reverse();

  const lines=startSequence(firstLayerTemp,bTemp,useMesh,'SundAI raised embossed badge (50 x 50 x 1.04 mm; 2 base + 3 relief layers)');
  const writer=createJobWriter(lines);
  const layerSpecs=[
    {z:0.24, h:0.24, w:0.44, feed:1500, base:true, vertical:false, fan:null, temp:null},
    {z:0.44, h:0.20, w:0.40, feed:2700, base:true, vertical:true,  fan:128,  temp:nTemp},
    {z:0.64, h:0.20, w:0.40, feed:2100, base:false,vertical:false, fan:191,  temp:null},
    {z:0.84, h:0.20, w:0.40, feed:2100, base:false,vertical:true,  fan:null, temp:null},
    {z:1.04, h:0.20, w:0.40, feed:2100, base:false,vertical:false, fan:null, temp:null},
  ];

  for (let layer=0;layer<layerSpecs.length;layer++) {
    const {z,h,w,feed,base,vertical,fan,temp}=layerSpecs[layer];
    lines.push(';LAYER:'+layer,';WIDTH:'+w.toFixed(2));
    if (temp!==null) lines.push('M104 S'+temp);
    if (fan!==null) lines.push('M106 S'+fan);
    writer.setLayerZ(z);

    if (layer===0) {
      lines.push(';TYPE:SKIRT');
      writer.loop(rectLoop(origin-4,origin-4,origin+size+4,origin+size+4),w,h,feed);
      writer.loop(rectLoop(origin-4+w,origin-4+w,origin+size+4-w,origin+size+4-w),w,h,feed);
    }

    // Two perimeter walls on every layer (outer border of the badge + raised rim on relief layers).
    lines.push(';TYPE:WALL-OUTER');
    writer.loop(rectLoop(origin+w/2,origin+w/2,origin+size-w/2,origin+size-w/2),w,h,feed);
    lines.push(';TYPE:WALL-INNER');
    writer.loop(rectLoop(origin+w*1.5,origin+w*1.5,origin+size-w*1.5,origin+size-w*1.5),w,h,feed);

    if (base) {
      // Solid cross-hatched base with slight overlap into the inner wall.
      lines.push(';TYPE:SKIN');
      const inset=w*1.9;
      const min=origin+inset, max=origin+size-inset;
      let row=0;
      for (let pos=min;pos<=max+1e-6;pos+=w,row++) {
        const a=row%2?max:min, b=row%2?min:max;
        const p0=vertical?[pos,a]:[a,pos], p1=vertical?[pos,b]:[b,pos];
        writer.moveTo(p0[0],p0[1]);
        writer.lineTo(p1[0],p1[1],w,h,feed);
      }
    } else {
      // Raised relief: smooth double-pass vector outlines for cone and scoop.
      lines.push(';TYPE:WALL-OUTER');
      writer.polyline(coneLeft,w,h,feed);
      writer.polyline(coneRight,w,h,feed);
      writer.polyline(scoopOuter,w,h,feed);
      writer.polyline(scoopInner,w,h,feed);

      // Raised SundAI lettering filled one letter at a time to avoid excessive
      // Bowden retractions across letter gaps (prevents extruder filament grinding).
      lines.push(';TYPE:SKIN');
      const step=0.36, sampleStep=0.15;
      const letterBands=[[16,21.6],[21.6,26.2],[26.2,30.9],[30.9,35.6],[35.6,41.6],[41.6,44]];
      const yMin=38.4*scale, yMax=45.4*scale;
      for (const [bx0,bx1] of letterBands) {
        const xMin=bx0*scale, xMax=bx1*scale;
        let row=0;
        const uStart=vertical?xMin:yMin, uEnd=vertical?xMax:yMax;
        const vStart=vertical?yMin:xMin, vEnd=vertical?yMax:xMax;
        for (let u=uStart;u<=uEnd+1e-6;u+=step,row++) {
          const runs=[];
          let from=null;
          for (let v=vStart;v<=vEnd+sampleStep;v+=sampleStep) {
            const bx=vertical?u:v, by=vertical?v:u;
            const inside=v<=vEnd && insideSundaiLetter(bx/scale,by/scale);
            if (inside && from===null) from=v;
            if (!inside && from!==null) {
              if (v-from>=0.25) runs.push([from,v]);
              from=null;
            }
          }
          if (row%2) runs.reverse();
          for (const run of runs) {
            const [a,b]=row%2?[run[1],run[0]]:run;
            const p0=vertical?[origin+u,origin+a]:[origin+a,origin+u];
            const p1=vertical?[origin+u,origin+b]:[origin+b,origin+u];
            writer.moveTo(p0[0],p0[1]);
            writer.lineTo(p1[0],p1[1],w,h,feed);
          }
        }
      }
    }
  }
  lines.push(...endSequence());
  const gcode=lines.join('\n')+'\n';
  return {id:'sundai',name:'CR10V2-SundAI-badge.gcode',label:'SundAI embossed badge (5 layers)',gcode,layers:5};
}

const ALLOWED_PRINT_CODES=new Set([
  'G0','G1','G21','G28','G90','G91','G92',
  'M82','M83','M84','M104','M105','M106','M107','M109','M140','M190','M200','M290','M400','M420',
]);

export function validatePrintCommand(raw,relativeXYZ=false) {
  const command=raw.replace(/;.*$/,'').trim();
  if (!command) return null;
  if (/[^\x20-\x7e]/.test(command)) throw Error('Unsupported control character in G-code: '+command);
  const code=command.split(/\s+/)[0].toUpperCase();
  if (!ALLOWED_PRINT_CODES.has(code)) throw Error('Blocked G-code command for USB print: '+code);
  const param=letter=>{
    const m=command.match(new RegExp('(?:^|\\s)'+letter+'(-?\\d+(?:\\.\\d+)?)','i'));
    return m?Number(m[1]):null;
  };
  if ((code==='G0' || code==='G1') && !relativeXYZ) {
    const x=param('X'), y=param('Y'), z=param('Z');
    if (x!==null && (x<0 || x>CR10_LIMITS.bedX)) throw Error('X coordinate out of CR-10 V2 bounds: '+command);
    if (y!==null && (y<0 || y>CR10_LIMITS.bedY)) throw Error('Y coordinate out of CR-10 V2 bounds: '+command);
    if (z!==null && (z<0 || z>CR10_LIMITS.bedZ)) throw Error('Z coordinate out of CR-10 V2 bounds: '+command);
  }
  if (code==='M104' || code==='M109') {
    const s=param('S');
    if (s===null || (s!==0 && (s<CR10_LIMITS.minNozzle || s>CR10_LIMITS.maxNozzle)))
      throw Error('Nozzle temperature out of PLA bounds: '+command);
  }
  if (code==='M140' || code==='M190') {
    const s=param('S');
    if (s===null || (s!==0 && (s<CR10_LIMITS.minBed || s>CR10_LIMITS.maxBed)))
      throw Error('Bed temperature out of PLA bounds: '+command);
  }
  return command;
}

export function compilePrintJob(gcode) {
  const rawLines=gcode.split(/\r?\n/);
  const steps=[];
  let layer=0, totalLayers=0, relativeXYZ=false;
  for (let i=0;i<rawLines.length;i++) {
    const raw=rawLines[i];
    const layerMatch=raw.match(/^\s*;LAYER:(\d+)/i);
    if (layerMatch) {
      layer=Number(layerMatch[1])+1;
      totalLayers=Math.max(totalLayers,layer);
    }
    const command=validatePrintCommand(raw,relativeXYZ);
    if (!command) continue;
    const code=command.split(/\s+/)[0].toUpperCase();
    if (code==='G91') relativeXYZ=true;
    else if (code==='G90') relativeXYZ=false;
    steps.push({command,layer,line:i+1});
  }
  if (!steps.length) throw Error('Print job contains no executable G-code commands.');
  return {steps,totalLayers};
}
