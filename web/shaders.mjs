export const planeVertex = `#version 300 es
void main() {
  vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  gl_Position=vec4(p*2.0-1.0,0.999,1.0);
}`;

export const cameraUniforms = `
precision highp float;
precision highp int;
uniform vec3 uRight, uUp, uEye, uCenter;
uniform vec2 uViewport, uPan;
uniform float uScale, uDpr;
`;

export const planeFragment = `#version 300 es
${cameraUniforms}
uniform float uSpacing;
uniform vec4 uBed;
uniform vec4 uFootprint;
out vec4 pixel;
float grid(vec2 p) {
  vec2 d=abs(fract(p-0.5)-0.5)/max(fwidth(p),vec2(1e-7));
  return 1.0-smoothstep(0.0,uDpr*0.82,min(d.x,d.y));
}
void main() {
  vec2 q=gl_FragCoord.xy-0.5*uViewport;
  vec2 p=(q-uPan)/uScale;
  vec3 point=uCenter+p.x*uRight+p.y*uUp;
  vec2 xy=point.xy-uEye.xy*point.z/uEye.z;
  float radial=length(q/uViewport);
  float light=1.0-smoothstep(0.0,0.79,radial);
  vec3 bg=mix(vec3(0.053,0.065,0.084), vec3(0.127,0.158,0.192),light);
  vec2 uv=xy/uSpacing;
  float fade=light*0.76+0.16;
  float line=grid(uv)*0.115+grid(uv*5.0)*0.035*smoothstep(.18,.55,uEye.z);
  vec2 edge=min(xy-uBed.xy, uBed.zw-xy)/max(vec2(1e-6),fwidth(xy));
  float border=min(edge.x,edge.y);
  if (uBed.z>uBed.x) {
    if (border<0.0) { line*=.23; bg*=.71; }
    bg+=vec3(.12,.36,.33)*(1.0-smoothstep(0.0,1.55*uDpr,abs(border)));
  }
  vec2 local=(xy-uFootprint.xy)/uFootprint.zw;
  float shadow=exp(-1.35*dot(local,local));
  bg+=vec3(.73,.83,.91)*line*fade;
  bg*=1.0-.55*shadow;
  pixel=vec4(bg,1.0);
}`;

export const pathVertex = `#version 300 es
${cameraUniforms}
layout(location=5) in vec2 aCorner;
layout(location=0) in vec3 aStart;
layout(location=1) in vec3 aEnd;
layout(location=2) in float aSpeed;
layout(location=3) in float aWidth;
layout(location=4) in uint aFlags;
uniform int uBase, uCurrent, uPass, uColor;
uniform bool uTravel;
uniform float uFraction, uMaxSpeed, uDepth;
uniform int uHidden;
uniform vec3 uPalette[9];
uniform vec3 uMotion[5];
out vec2 vLocal;
flat out vec2 vShape;
flat out vec3 vColor;
flat out int vKind;
flat out int vId;
vec3 project(vec3 p) {
  vec3 d=p-uCenter;
  return vec3(dot(d,uRight),dot(d,uUp),dot(d,uEye));
}
vec3 speedColor(float t) {
  vec3 low=vec3(.27,.48,.98), mid=vec3(.23,.88,.78), high=vec3(1.,.55,.21);
  return t<.5 ? mix(low,mid,t*2.) : mix(mid,high,(t-.5)*2.);
}
void main() {
  int id=uBase+gl_InstanceID;
  int kind=int(aFlags&255u);
  int feature=int((aFlags>>8u)&255u);
  vKind=kind;
  vId=id+1;
  if ((kind!=1 && (!uTravel || uPass==1)) || (kind==1 && (uHidden&(1<<feature))!=0)) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vec3 a=project(aStart);
  vec3 b=project(aEnd);
  if (id==uCurrent && uPass!=1) b=mix(a,b,uFraction);
  vec2 d=(b.xy-a.xy)*uScale;
  float len=length(d);
  vec2 tangent=len>.0001?d/len:vec2(1.,0.);
  vec2 normal=vec2(-tangent.y,tangent.x);
  float radius=kind==1?max(.52*uDpr,.5*aWidth*uScale):(kind==0?.72:2.95)*uDpr;
  if (uPass==2) radius=max(radius,3.25*uDpr);
  if (uPass==3) radius+=1.65*uDpr;
  float side=radius+uDpr*.5;
  vec2 corner=aCorner;
  vLocal=vec2(mix(-side,len+side,corner.x),(corner.y*2.-1.)*side);
  vShape=vec2(len,radius);
  vec2 px=a.xy*uScale+tangent*vLocal.x+normal*vLocal.y+uPan;
  float z=mix(a.z,b.z,corner.x);
  gl_Position=vec4(2.0*px/uViewport,-clamp(z/uDepth,-.98,.98),1.);
  if (kind!=1) {
    vColor=uMotion[kind];
  } else {
    vec3 base = uColor==0 ? uPalette[feature] : (uColor==1 ? uMotion[1] : speedColor(min(1.,aSpeed/uMaxSpeed)));
    vec2 dir=aEnd.xy-aStart.xy;
    vec2 n=length(dir)>.00001 ? normalize(vec2(dir.y,-dir.x)) : vec2(0.,0.);
    if (dot(n,uEye.xy)<0.) n=-n;
    vec2 key=normalize(uEye.xy*.66-uRight.xy*.82);
    float lambert=dot(n,key);
    float rim=pow(1.-min(1.,abs(dot(n,uEye.xy))),3.);
    float gloss=pow(max(0.,dot(n,normalize(uEye.xy-uRight.xy*.43))),16.);
    float viewMix=smoothstep(.65,1.,uEye.z);
    float shade=mix(.66+.32*lambert+.18*rim,1.,viewMix);
    vColor=base*shade+vec3(.15,.18,.19)*gloss*(1.-viewMix);
  }
}`;

export const pathFragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 vLocal;
flat in vec2 vShape;
flat in vec3 vColor;
flat in int vKind;
flat in int vId;
uniform int uPass;
uniform float uDpr;
out vec4 pixel;
void main() {
  vec2 d=vec2(vLocal.x-clamp(vLocal.x,0.,vShape.x),vLocal.y);
  float dist=length(d);
  if (dist>vShape.y+.35) discard;
  if (uPass==2) {
    pixel=vec4(float(vId&255),float((vId>>8)&255),float((vId>>16)&255),255.)/255.;
    return;
  }
  if (vKind==0 && mod(vLocal.x/uDpr,9.)>5.8 && uPass!=3) discard;
  float coverage=clamp(vShape.y+.5-dist,0.,1.);
  vec3 color=vColor;
  if (vKind==1) {
    float s=clamp(dist/vShape.y,0.,1.);
    color*=1.08-.35*s*s;
  }
  if (uPass==3) color=vec3(1.,.86,.47);
  if (uPass==1) { color=mix(color,vec3(.8,.88,.96),.52); coverage*=.075; }
  pixel=vec4(color,coverage);
}`;
