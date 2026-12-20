import {STRIDE} from './engine.mjs';

export const kinds = ['Travel', 'Deposit', 'Retract', 'Prime', 'Dwell'];
export const features = ['Unlabeled', 'Outer wall', 'Inner wall', 'Infill', 'Solid fill', 'Support', 'Bridge', 'Skirt / brim', 'Custom'];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function lowerBound(lo, hi, test) {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (test(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// Layout mirrors ocislu::Move. Avoid creating a JS object per segment.
export class Job {
  constructor(data) {
    Object.assign(this, data);
    this.f = new Float32Array(data.buffer);
    this.u = new Uint32Array(data.buffer);
    this.d = new Float64Array(data.buffer);
    this.count = data.buffer.byteLength / STRIDE;
    this.duration = this.time(this.count-1);
    this.layers = this.layer(this.count-1);
  }
  time(i) { return i < 0 ? 0 : this.d[i*7]; }
  line(i) { return this.u[i*14+10]; }
  layer(i) { return this.u[i*14+11]; }
  kind(i) { return this.u[i*14+13] & 255; }
  feature(i) { return this.u[i*14+13] >>> 8; }
  speed(i) { return this.f[i*14+9]; }
  delta(i) { return this.f[i*14+8]; }
  width(i) { return this.f[i*14+12]; }
  point(i, t=1) {
    const j = i*14+2;
    return [0,1,2].map(k => this.f[j+k]*(1-t) + this.f[j+k+3]*t);
  }
  byLine(line) {
    return Math.min(this.count-1, lowerBound(0, this.count, i => this.line(i) >= line));
  }
  // Arc tessellation and retraction recovery can split a source instruction
  // into many display segments. Keep stepping and ΔE at instruction granularity.
  instruction(i) {
    const line=this.line(i);
    if (this.cachedInstruction?.line===line) return this.cachedInstruction;
    const first=this.byLine(line);
    const last=lowerBound(i+1,this.count,k=>this.line(k)>line)-1;
    let delta=0;
    for (let j=first; j<=last; ++j) delta+=this.delta(j);
    return this.cachedInstruction={line,first,last,delta};
  }
  first(layer) { return lowerBound(0, this.count, i => this.layer(i) >= layer); }
  last(layer) { return this.first(layer+1)-1; }
  atTime(t) {
    const i = Math.min(this.count-1, lowerBound(0, this.count, n => this.time(n) >= t));
    const start = this.time(i-1);
    const span = this.time(i)-start;
    return {i, fraction: span ? clamp((t-start)/span,0,1) : 1};
  }
  elapsed(i, fraction) { return this.time(i-1) + (this.time(i)-this.time(i-1))*fraction; }
}

// Collect facts as each batch arrives. Do not trust slicer metadata for geometry.
export function statistics() {
  const bounds = [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  const all = bounds.slice(), custom = bounds.slice();
  const stats = {bounds, all, count: 0, filament: 0, travel: 0, deposits: 0, maxSpeed: 0,
    kinds: Array(kinds.length).fill(0), features: Array(features.length).fill(0)};
  function extend(box,f,j) {
    for (let k=0; k<3; ++k) {
      box[k] = Math.min(box[k], f[j+k], f[j+3+k]);
      box[k+3] = Math.max(box[k+3], f[j+k], f[j+3+k]);
    }
  }
  function add(buffer) {
    const data = ArrayBuffer.isView(buffer) ? buffer.buffer : buffer;
    const offset = buffer.byteOffset || 0;
    const f = new Float32Array(data,offset,buffer.byteLength/4);
    const u = new Uint32Array(data,offset,buffer.byteLength/4);
    for (let j=0; j<f.length; j+=14) {
      const kind = u[j+13]&255;
      ++stats.count;
      ++stats.kinds[kind];
      extend(all,f,j+2);
      if (kind === 1) {
        // Marked purge lines can span the whole bed. Fit and measure the
        // actual model when other paths exist, but keep all moves available.
        extend((u[j+13]>>>8)===8 ? custom : bounds,f,j+2);
        stats.bounds = Number.isFinite(bounds[0]) ? bounds : custom;
        ++stats.deposits;
        ++stats.features[u[j+13]>>>8];
        stats.filament += f[j+8];
        stats.maxSpeed = Math.max(stats.maxSpeed,f[j+9]);
      } else if (kind === 0) {
        stats.travel += Math.hypot(f[j+5]-f[j+2],f[j+6]-f[j+3],f[j+7]-f[j+4]);
      }
    }
  }
  return {stats, add};
}
