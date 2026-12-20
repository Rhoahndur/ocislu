import {clamp} from './job.mjs';

export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

export class Camera {
  constructor() {
    this.center = [0,0,0];
    this.span = 100;
    this.pan = [0,0];
    this.zoom = 1;
    this.width = this.height = 1;
    this.view(false);
  }
  view(top) {
    this.top = top;
    this.yaw = top ? 0 : .58;
    this.pitch = top ? Math.PI/2 : .47;
    this.axes();
  }
  axes() {
    const c=Math.cos(this.yaw), s=Math.sin(this.yaw);
    const v=Math.cos(this.pitch), w=Math.sin(this.pitch);
    this.right = [c,s,0];
    this.up = [-s*w,c*w,v];
    this.eye = [s*v,-c*v,w];
  }
  rotate(x,y) {
    this.top = false;
    this.yaw -= x*.007;
    this.pitch = clamp(this.pitch+y*.006,.035,Math.PI/2);
    this.axes();
  }
  get scale() { return this.zoom*Math.min(this.width/this.extent[0],this.height/this.extent[1]); }
  magnify(factor, x=this.width/2, y=this.height/2) {
    const next=clamp(this.zoom*factor,.05,150);
    this.pan = [x-this.width/2,y-this.height/2].map((d,i)=>d-(d-this.pan[i])*next/this.zoom);
    this.zoom = next;
  }
  project(p) {
    const d=[p[0]-this.center[0],p[1]-this.center[1],p[2]-this.center[2]];
    return [this.width/2+this.pan[0]+this.scale*dot(this.right,d),
      this.height/2+this.pan[1]-this.scale*dot(this.up,d),dot(this.eye,d)];
  }
  fit(job, includeTravel=false) {
    const box = includeTravel ? job.stats.all : job.stats.bounds;
    this.center = [0,1,2].map(k=>(box[k]+box[k+3])/2);
    this.span = Math.max(1,...[0,1,2].map(k=>box[k+3]-box[k]));
    this.pan = [0,0];
    this.zoom = 1;
    const r=this.right, u=this.up;
    let left=Infinity, bottom=Infinity, right=-Infinity, top=-Infinity;
    const f=job.f;
    const model=job.stats.deposits>job.stats.features[8];
    for (let i=0;i<job.count;i++) {
      if (!includeTravel && job.stats.deposits &&
          (job.kind(i)!==1 || (model && job.feature(i)===8))) continue;
      for (let j=i*14+2;j<i*14+8;j+=3) {
        const x=f[j]-this.center[0], y=f[j+1]-this.center[1], z=f[j+2]-this.center[2];
        const h=x*r[0]+y*r[1], v=x*u[0]+y*u[1]+z*u[2];
        left=Math.min(h,left); right=Math.max(h,right);
        top=Math.max(v,top); bottom=Math.min(v,bottom);
      }
    }
    this.center = this.center.map((n,k)=>n+r[k]*(left+right)/2+u[k]*(bottom+top)/2);
    this.extent = [Math.max(4,(right-left)*1.36),Math.max(4,(top-bottom)*1.32)];
  }
  grid() {
    const target=50/this.scale;
    const base=10**Math.floor(Math.log10(target));
    return [1,2,5,10].find(n=>n*base>=target)*base;
  }
}
