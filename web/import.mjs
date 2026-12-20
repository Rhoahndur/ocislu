import {createEngine, CHUNK, STRIDE} from './engine.mjs';
import {statistics} from './job.mjs';

export function detect(text, override) {
  const slicer = /OrcaSlicer/i.test(text) ? 'OrcaSlicer'
    : /PrusaSlicer/i.test(text) ? 'PrusaSlicer'
    : /Cura(_SteamEngine|Engine|\b)/i.test(text) ? 'Cura' : 'Unknown';
  const flavor = text.match(/;\s*(?:gcode_flavo[u]?r|flavo[u]?r)\s*[:=]\s*([^\r\n;]+)/i)?.[1]?.trim();
  const inferred = /klipper/i.test(flavor || '') || /^(?:PRINT_START|START_PRINT|SET_VELOCITY_LIMIT)\b/im.test(text)
    ? 'Klipper' : /marlin/i.test(flavor || '') ? 'Marlin' : null;
  const dialect = override || inferred || 'Marlin';
  let estimate = Number(text.match(/^;\s*TIME:\s*(\d+(?:\.\d+)?)/im)?.[1] || 0);
  const timing = text.match(/;\s*(?:estimated print(?:ing)? time(?: \(normal mode\))?|model printing time|total estimated time)\s*[=:]\s*([^;\r\n]+)/i);
  if (!estimate && timing) {
    for (const m of timing[1].matchAll(/([\d.]+)\s*([dhms])/gi)) {
      estimate += Number(m[1]) * ({d:86400,h:3600,m:60,s:1})[m[2].toLowerCase()];
    }
  }
  const width = Number(text.match(/^;\s*(?:external perimeter extrusion width|line_width|extrusion_width)\s*=\s*([\d.]+)(?:\s*mm)?\s*$/im)?.[1]);
  return {slicer, dialect, inferred, flavor, estimate: Number.isFinite(estimate) ? estimate : 0,
    width: width >= .01 && width <= 5 ? width : .45,
    hasLayers: /^;\s*(?:LAYER:|LAYER_CHANGE|CHANGE_LAYER)/im.test(text)};
}

function checkFormat(bytes, name) {
  const signature = String.fromCharCode(...bytes.subarray(0,5));
  if (signature.startsWith('GCDE') || /\.bgcode$/i.test(name))
    throw Error('Binary G-code detected. Disable binary G-code in your slicer and export a text .gcode file.');
  if (signature.startsWith('PK') || /\.(3mf|stl|obj|amf|zip)$/i.test(name))
    throw Error('Open this model or project in your slicer first, then export plain text G-code.');
  if (bytes.includes(0) || (bytes[0]===31 && bytes[1]===139))
    throw Error('Expected plain text G-code. Decompress or re-export the file first.');
}

// Append directly from the reusable WebAssembly staging window. Reserve
// address space once where supported, growing committed pages on demand.
// Older engines can still collect fixed-size copies and join them at EOF.
function collector(maxByteLength) {
  const grow = typeof ArrayBuffer.prototype.resize==="function";
  const store = grow ? new ArrayBuffer(0,{maxByteLength}) : null;
  const pieces=[];
  let size=0;
  return {
    append(bytes) {
      if (store) {
        store.resize(size+bytes.byteLength);
        new Uint8Array(store,size).set(bytes);
      } else pieces.push(bytes.slice());
      size+=bytes.byteLength;
    },
    finish() {
      if (store) return store;
      const result=new Uint8Array(size);
      let at=0;
      for (const bytes of pieces) { result.set(bytes,at); at+=bytes.length; }
      return result.buffer;
    },
  };
}

export async function importJob(file, options, binary, issues, report = () => {}) {
  if (!file.size) throw Error('The selected file is empty.');
  if (file.size > 512 * 1024**2) throw Error('Choose a text G-code file under 512 MiB.');
  const header = new Uint8Array(await file.slice(0,CHUNK).arrayBuffer());
  checkFormat(header,file.name);
  const footer = file.size > CHUNK ? await file.slice(Math.max(CHUNK,file.size-CHUNK)).text() : '';
  const meta = detect(new TextDecoder().decode(header)+'\n'+footer, options.dialect);
  if (/ultigcode|volumetric/i.test(meta.flavor || ''))
    throw Error('Volumetric flavor detected. Export linear filament distances in millimeters.');
  const {stats,add} = statistics();
  const warnings = new Map(), batches = collector(5_000_000*STRIDE), indexes = collector(4*12_000_001);
  const offsets = new Uint32Array(CHUNK);
  let lines = 0, preview = false;
  const feed = createEngine(binary,meta.dialect,meta.width,buffer => {
    if (stats.count + buffer.byteLength/STRIDE > 5_000_000)
      throw Error('This job exceeds the five million segment limit. Reduce arc detail or split the job.');
    add(buffer);
    batches.append(buffer);
    if (!preview && stats.deposits >= 16) {
      preview = true;
      report({type:'preview', buffer:buffer.slice().buffer});
    }
  }, (line,code) => {
    const issue = issues[code];
    if (issue.severity === 'error') throw Error('Line '+line+' · '+issue.message);
    if (!warnings.has(code)) warnings.set(code,{...issue, count:0, lines:[]});
    const item = warnings.get(code);
    ++item.count;
    if (item.lines.length < 100) item.lines.push(line);
  });
  for (let pos = 0; pos < file.size;) {
    const chunk = pos ? new Uint8Array(await file.slice(pos,pos+CHUNK).arrayBuffer()) : header;
    if (chunk.includes(0)) throw Error('Unexpected binary data in G-code.');
    const end = pos + chunk.length === file.size ? chunk.length : chunk.lastIndexOf(10)+1;
    if (!end) throw Error('A line exceeds 256 KiB. Try exporting without embedded thumbnails.');
    let start = 0, count = 0;
    while (start < end) {
      offsets[count++] = pos + start;
      const next = chunk.indexOf(10,start);
      if (next < 0) break;
      start = next + 1;
    }
    lines += count;
    if (lines > 12_000_000) throw Error('This file exceeds the 12 million line limit.');
    indexes.append(new Uint8Array(offsets.buffer,0,4*count));
    if (!feed(chunk.subarray(0,end))) throw Error('Unsupported job.');
    pos += end;
    report({type:'progress', fraction: pos/file.size, count:stats.count});
  }
  if (!stats.count) throw Error('No replayable moves found. Check for absolute X, Y and Z coordinates in sliced G-code.');
  if (!stats.deposits) stats.bounds = stats.all.slice();
  indexes.append(new Uint8Array(new Uint32Array([file.size]).buffer));
  return {buffer: batches.finish(), offsets:new Uint32Array(indexes.finish()),
    stats, meta, warnings:[...warnings.values()], lines};
}
