import {clamp} from './job.mjs';

export class Playback {
  constructor(job) {
    this.job=job;
    this.low=1;
    this.high=job.layers;
    this.mode='stack';
    this.playing=false;
    this.rate=10;
    this.seek(job.count-1);
  }
  get layer() { return this.job.layer(this.i); }
  get start() { return this.mode==='range' ? this.job.first(this.low) : 0; }
  get end() { return this.mode==='range' ? this.job.last(this.high) : this.job.count-1; }
  get first() { return this.mode==='solo' ? this.job.first(this.layer) : this.start; }
  get last() {
    if (this.mode==='below') return this.job.first(this.layer)-1;
    if (this.mode==='solo') return this.job.last(this.layer);
    return this.end;
  }
  get time() { return this.job.elapsed(this.i,this.fraction); }
  get duration() { return this.job.time(this.end)-this.job.time(this.start-1); }
  get progress() {
    const start=this.start;
    return this.duration>0 ? (this.time-this.job.time(start-1))/this.duration :
      (this.i-start+this.fraction)/(this.end-start+1);
  }
  seek(i,fraction=1) {
    this.i=clamp(i,this.start,this.end);
    this.fraction=clamp(fraction,0,1);
  }
  setRange(low,high) {
    this.low=clamp(low,1,this.job.layers);
    this.high=clamp(high,this.low,this.job.layers);
    this.mode='range';
    this.seek(this.job.last(this.high));
  }
  jump(layer) {
    this.seek(this.job.last(clamp(layer,1,this.job.layers)));
  }
  scrub(value) {
    const t=clamp(value,0,1);
    if (t===0) return this.seek(this.start,0);
    if (t===1) return this.seek(this.end,1);
    if (this.duration>0) {
      const {i,fraction}=this.job.atTime(this.job.time(this.start-1)+this.duration*t);
      this.seek(i,fraction);
    } else {
      const cursor=this.start+t*(this.end-this.start+1);
      this.seek(Math.floor(cursor),cursor%1);
    }
  }
  step(direction) {
    const {first,last}=this.job.instruction(this.i);
    if (direction<0) {
      if (first<=this.start) this.seek(this.start,0);
      else this.seek(first-1);
    } else if (this.fraction<1 || this.i!==last || last===this.end) this.seek(last);
    else this.seek(this.job.instruction(last+1).last);
  }
  toggle() {
    if (!this.playing && this.i===this.end && this.fraction===1) this.scrub(0);
    this.playing=!this.playing;
  }
  advance(seconds) {
    if (!this.playing) return;
    // Unknown feed throughout a job uses a visibly labeled move-based fallback.
    const span=this.duration || (this.end-this.start+1)/20;
    const progress=this.progress+seconds*this.rate/span;
    this.scrub(progress);
    if (progress>=1) this.playing=false;
  }
}
