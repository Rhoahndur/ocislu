import {STRIDE} from './engine.mjs';
import {planeVertex,planeFragment,pathVertex,pathFragment} from './shaders.mjs';

export const palette = ['#72d8cd','#52ebce','#46addc','#bc96ff','#ffb05b','#ef7c9c','#ffda77','#89a7ff','#c0c9da'];
export const motion = ['#91a5ff','#52ebce','#ff7993','#ffb35d','#f1ebbe'];
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);

function program(gl, vertex, fragment) {
  const p = gl.createProgram();
  for (const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const uniforms = new Map();
  return {use:()=>gl.useProgram(p), u:key=>{
    if (!uniforms.has(key)) uniforms.set(key,gl.getUniformLocation(p,'u'+key));
    return uniforms.get(key);
  }};
}

export class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2',{antialias:false,alpha:false,depth:true});
    if (!gl) throw Error('WebGL 2 is unavailable. Enable hardware acceleration or use a browser with WebGL 2.');
    this.plane = program(gl,planeVertex,planeFragment);
    this.path = program(gl,pathVertex,pathFragment);
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    for (let i=0; i<5; ++i) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5,2,gl.FLOAT,false,0,0);
    gl.bindVertexArray(null);
    gl.disable(gl.DITHER);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
    this.path.use();
    gl.uniform3fv(this.path.u('Palette[0]'),palette.flatMap(rgb));
    gl.uniform3fv(this.path.u('Motion[0]'),motion.flatMap(rgb));
  }
  upload(job) {
    const gl=this.gl;
    this.job=job;
    this.releaseCache();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    const bytes=new Uint8Array(job.buffer);
    // WebGL implementations may reject resizable buffers. Bound the extra
    // fixed-size upload space, even for a multi-million-segment file.
    if (job.buffer.resizable && bytes.length>4*1024*1024) {
      const staging=new Uint8Array(4*1024*1024);
      gl.bufferData(gl.ARRAY_BUFFER,bytes.length,gl.STATIC_DRAW);
      for (let at=0; at<bytes.length; at+=staging.length) {
        const page=bytes.subarray(at,at+staging.length);
        staging.set(page);
        gl.bufferSubData(gl.ARRAY_BUFFER,at,staging.subarray(0,page.length));
      }
    } else gl.bufferData(gl.ARRAY_BUFFER,job.buffer.resizable ? bytes.slice() : bytes,gl.STATIC_DRAW);
    if (gl.getError()===gl.OUT_OF_MEMORY) throw Error('GPU memory exhausted. Try a smaller file.');
  }
  camera(program,cam,dpr) {
    const gl=this.gl, u=program.u;
    program.use();
    gl.uniform3fv(u('Right'),cam.right);
    gl.uniform3fv(u('Up'),cam.up);
    gl.uniform3fv(u('Eye'),cam.eye);
    gl.uniform3fv(u('Center'),cam.center);
    gl.uniform2f(u('Viewport'),gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.uniform2f(u('Pan'),cam.pan[0]*dpr,-cam.pan[1]*dpr);
    gl.uniform1f(u('Scale'),cam.scale*dpr);
    gl.uniform1f(u('Dpr'),dpr);
  }
  // Draw only the current layer range. Attribute offsets provide a base
  // instance without copying a slice to another GPU buffer on every seek.
  batch(first,last,pass) {
    if (first>last) return;
    const gl=this.gl, at=first*STRIDE;
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,STRIDE,at+8);
    gl.vertexAttribPointer(1,3,gl.FLOAT,false,STRIDE,at+20);
    gl.vertexAttribPointer(2,1,gl.FLOAT,false,STRIDE,at+36);
    gl.vertexAttribPointer(3,1,gl.FLOAT,false,STRIDE,at+48);
    gl.vertexAttribIPointer(4,1,gl.UNSIGNED_INT,STRIDE,at+52);
    gl.uniform1i(this.path.u('Base'),first);
    gl.uniform1i(this.path.u('Pass'),pass);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,last-first+1);
  }
  releaseCache() {
    const gl=this.gl, cache=this.cache;
    if (!cache) return;
    gl.deleteFramebuffer(cache.target);
    gl.deleteRenderbuffer(cache.color);
    gl.deleteRenderbuffer(cache.depth);
    this.cache=null;
  }
  // Retain exactly the completed prefix (including depth). The interpolated
  // tip is drawn on the display surface only, so reversing or pausing cannot
  // leave partial strokes in the retained image.
  prefix(cam,state,dpr,w,h) {
    const gl=this.gl;
    if (this.noCache || w*h>8_000_000 || state.i-state.first<25000) return null;
    if (this.cache && (this.cache.w!==w || this.cache.h!==h)) this.releaseCache();
    if (!this.cache) {
      const depthBits=gl.getParameter(gl.DEPTH_BITS);
      const target=gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      const attach=(format,attachment)=>{
        const rb=gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER,rb);
        gl.renderbufferStorage(gl.RENDERBUFFER,format,w,h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,rb);
        return rb;
      };
      const color=attach(gl.RGBA8,gl.COLOR_ATTACHMENT0);
      const depth=attach(depthBits===16?gl.DEPTH_COMPONENT16:gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT);
      this.cache={target,color,depth,w,h};
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        this.releaseCache();
        this.noCache=true;
        return null;
      }
    }
    const c=this.cache;
    gl.bindFramebuffer(gl.FRAMEBUFFER,c.target);
    const key=[...cam.center,cam.yaw,cam.pitch,cam.scale,...cam.pan,dpr,state.first,
      state.color,state.hidden,state.travel,...(state.bed||[])].join('/');
    if (key!==c.key || state.i<c.next) {
      c.key=key;
      c.next=state.first;
    }
    return c;
  }
  draw(cam,state,dpr,pick=null) {
    const gl=this.gl, job=this.job;
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const cache=!pick && state.playing && !state.future && state.i<=state.last
      ? this.prefix(cam,state,dpr,w,h) : null;
    const reuse=cache && cache.next>state.first;
    gl.viewport(0,0,w,h);
    if (pick) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(pick[0],pick[1],1,1);
    }
    gl.clearColor(0,0,0,1);
    if (!reuse) gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    if (!pick && !reuse) {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      this.camera(this.plane,cam,dpr);
      const box=job.stats.bounds, u=this.plane.u;
      gl.uniform1f(u('Spacing'),cam.grid());
      gl.uniform4fv(u('Bed'),state.bed || [0,0,0,0]);
      gl.uniform4f(u('Footprint'),(box[0]+box[3])/2,(box[1]+box[4])/2,
        Math.max(1,(box[3]-box[0])*.57),Math.max(1,(box[4]-box[1])*.57));
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    if (pick) gl.disable(gl.BLEND);
    else gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    this.camera(this.path,cam,dpr);
    const u=this.path.u;
    gl.uniform1f(u('Depth'),Math.max(200,cam.span*4));
    gl.uniform1f(u('MaxSpeed'),Math.max(1,job.stats.maxSpeed));
    gl.uniform1i(u('Current'),state.i);
    gl.uniform1f(u('Fraction'),state.fraction);
    gl.uniform1i(u('Travel'),state.travel?1:0);
    gl.uniform1i(u('Color'),state.color);
    gl.uniform1i(u('Hidden'),state.hidden);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    if (cache) {
      this.batch(cache.next,state.i-1,0);
      cache.next=state.i;
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
      // Some default framebuffers use incompatible depth formats. In that
      // case fall back to drawing the entire visible range on every frame.
      if (!cache.checked && gl.getError()!==gl.NO_ERROR) {
        gl.bindVertexArray(null);
        this.releaseCache();
        this.noCache=true;
        return this.draw(cam,state,dpr);
      }
      cache.checked=true;
      this.batch(state.i,state.i,0);
    } else this.batch(state.first,Math.min(state.i,state.last),pick?2:0);
    if (!pick && state.future) this.batch(Math.max(state.i+1,state.first),state.last,1);
    if (!pick && state.selected && state.i>=state.first && state.i<=state.last) {
      gl.disable(gl.DEPTH_TEST);
      this.batch(state.i,state.i,3);
    }
    gl.bindVertexArray(null);
    if (pick) {
      const p=new Uint8Array(4);
      gl.readPixels(pick[0],pick[1],1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
      gl.disable(gl.SCISSOR_TEST);
      return p[0]+p[1]*256+p[2]*65536-1;
    }
  }
}
