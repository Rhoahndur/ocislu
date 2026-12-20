import {sundaiGrid,sundaiHigh,sundaiPitch,sundaiSize} from './sundai.mjs';

export const CR10_LIMITS={
  bedX:300, bedY:300, bedZ:300,
  minNozzle:180, maxNozzle:230,
  minBed:40, maxBed:70,
  retract:4.5, retractFeed:2700,
  zHop:0.4, travelFeed:4800,
};

function clampTemp(value,min,max,fallback) {
  const n=Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min,Math.min(max,n));
}

function extrudeLength(distance,width,height) {
  return distance*width*height/2.40528;
}

function startSequence(nozzle,bed,useMesh,title) {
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
    'M104 S'+nozzle,
    'M190 S'+bed,
    'M109 S'+nozzle,
    'G28',
  ];
  if (useMesh) lines.push('M420 S1');
  lines.push(
    'G92 E0',
    ';TYPE:CUSTOM',
    'G0 Z2.000 F900',
    'G0 X20.000 Y30.000 F6000',
    'G0 Z0.280 F900',
    'G1 X20.000 Y130.000 E6.00000 F1200',
    'G0 X20.600 Y130.000 F6000',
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
  let x=20.6, y=30, layerZ=0.2, zHopped=true, retracted=true;
  const f3=n=>n.toFixed(3);
  function setLayerZ(z) {
    layerZ=z;
    if (!zHopped) {
      lines.push('G0 Z'+f3(layerZ+CR10_LIMITS.zHop)+' F900');
      zHopped=true;
    }
  }
  function moveTo(nx,ny,retractDist=3.5) {
    const dist=Math.hypot(nx-x,ny-y);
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
  return {setLayerZ,moveTo,lineTo,loop};
}

function rectLoop(x0,y0,x1,y1) {
  return [[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
}

export function firstLayerTestJob({nozzle=200,bed=60,useMesh=true}={}) {
  const nTemp=clampTemp(nozzle,CR10_LIMITS.minNozzle,CR10_LIMITS.maxNozzle,200);
  const bTemp=clampTemp(bed,CR10_LIMITS.minBed,CR10_LIMITS.maxBed,60);
  const lines=startSequence(nTemp,bTemp,useMesh,'CR-10 V2 First-layer calibration test (40 x 40 mm frame + 20 x 20 mm patch)');
  const writer=createJobWriter(lines);
  const width=0.4, height=0.2, feed=1200;
  lines.push(';LAYER:0',';WIDTH:0.4',';TYPE:SKIRT');
  writer.setLayerZ(0.2);
  writer.loop(rectLoop(126,126,174,174),width,height,feed);
  writer.loop(rectLoop(126.4,126.4,173.6,173.6),width,height,feed);
  lines.push(';TYPE:WALL-OUTER');
  writer.loop(rectLoop(140,140,160,160),width,height,feed);
  lines.push(';TYPE:SKIN');
  for (let row=0,y=140.4;y<=159.6+1e-6;row++,y+=width) {
    const a=row%2?159.6:140.4, b=row%2?140.4:159.6;
    writer.moveTo(a,y);
    writer.lineTo(b,y,width,height,feed);
  }
  lines.push(...endSequence());
  const gcode=lines.join('\n')+'\n';
  return {id:'first-layer',name:'CR10V2-first-layer-test.gcode',label:'First-layer test (1 layer)',gcode,layers:1};
}

export function sundaiPrintJob({nozzle=200,bed=60,useMesh=true}={}) {
  const nTemp=clampTemp(nozzle,CR10_LIMITS.minNozzle,CR10_LIMITS.maxNozzle,200);
  const bTemp=clampTemp(bed,CR10_LIMITS.minBed,CR10_LIMITS.maxBed,60);
  const lines=startSequence(nTemp,bTemp,useMesh,'SundAI 4-layer stencil (40 x 40 x 0.8 mm)');
  const writer=createJobWriter(lines);
  const width=0.4, height=0.2, origin=130, {n}=sundaiGrid();
  for (let layer=0;layer<4;layer++) {
    const z=(layer+1)*height;
    const feed=layer===0?1500:2700;
    lines.push(';LAYER:'+layer,';WIDTH:0.4');
    writer.setLayerZ(z);
    if (layer===1) lines.push('M106 S128');
    if (layer===0) {
      lines.push(';TYPE:SKIRT');
      writer.loop(rectLoop(126,126,174,174),width,height,feed);
      writer.loop(rectLoop(126.4,126.4,173.6,173.6),width,height,feed);
    }
    lines.push(';TYPE:WALL-OUTER');
    writer.loop(rectLoop(origin+0.2,origin+0.2,origin+sundaiSize-0.2,origin+sundaiSize-0.2),width,height,feed);
    lines.push(';TYPE:SKIN');
    const vertical=!!(layer%2);
    for (let row=1;row<99;row++) {
      const v=row*width+sundaiPitch/2, runs=[];
      let from=null;
      for (let col=0;col<=n;col++) {
        const u=(col+0.5)*sundaiPitch;
        const high=col<n && sundaiHigh(vertical?v:u,vertical?u:v);
        if (high && from===null) from=col*sundaiPitch;
        if (!high && from!==null) {
          const clampedFrom=Math.max(0.4,from);
          const clampedTo=Math.min(sundaiSize-0.4,col*sundaiPitch);
          if (clampedTo-clampedFrom>=0.2) runs.push([clampedFrom,clampedTo]);
          from=null;
        }
      }
      if (row%2) runs.reverse();
      for (const run of runs) {
        const [fromPos,toPos]=row%2?[run[1],run[0]]:run;
        const a=vertical?[origin+v,origin+fromPos]:[origin+fromPos,origin+v];
        const b=vertical?[origin+v,origin+toPos]:[origin+toPos,origin+v];
        writer.moveTo(a[0],a[1]);
        writer.lineTo(b[0],b[1],width,height,feed);
      }
    }
  }
  lines.push(...endSequence());
  const gcode=lines.join('\n')+'\n';
  return {id:'sundai',name:'CR10V2-SundAI-stencil.gcode',label:'SundAI stencil (4 layers)',gcode,layers:4};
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
