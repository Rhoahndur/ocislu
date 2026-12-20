import {sundaiLetters} from './sundai-letters.mjs';

export const sundaiSize=60, sundaiThickness=2, sundaiBacking=1.2, sundaiPitch=.25;
export const sundaiCone=[[16,32],[30,10],[44,32]];
// Scoop contour with a rounded crown and scalloped lower edge.
export const sundaiScoop=[];
function sundaiCurve(a,b,c,d) {
  for (let i=0;i<=32;i++) {
    const t=i/32,u=1-t;
    sundaiScoop.push([u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0],
      u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1]]);
  }
}
sundaiCurve([12,34],[11,58],[49,58],[48,34]);
sundaiCurve([48,34],[45,29],[40,33],[39,34]);
sundaiCurve([39,34],[36,29],[32,32],[30,34]);
sundaiCurve([30,34],[27,29],[23,32],[21,34]);
sundaiCurve([21,34],[17,29],[13,31],[12,34]);

function sundaiDistance(x,y,path) {
  let best=Infinity;
  for(let i=1;i<path.length;i++) {
    const [a,b]=path[i-1],[c,d]=path[i];
    const dx=c-a,dy=d-b, len=dx*dx+dy*dy;
    const t=len?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/len)):0;
    best=Math.min(best,(x-a-dx*t)**2+(y-b-dy*t)**2);
  }
  return Math.sqrt(best);
}
function sundaiInside(x,y,ring) {
  let inside=false;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const a=ring[i],b=ring[j];
    if ((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) inside=!inside;
  }
  return inside;
}
export function sundaiEngraved(x,y) {
  const border=Math.min(Math.abs(x-2.5),Math.abs(x-57.5));
  if (y>=2 && y<=58 && border<=.5) return true;
  if (x>=2 && x<=58 && Math.min(Math.abs(y-2.5),Math.abs(y-57.5))<=.5) return true;
  if (sundaiDistance(x,y,sundaiCone)<=.5 || sundaiDistance(x,y,sundaiScoop)<=.5) return true;
  let inside=false;
  for(const ring of sundaiLetters) if (sundaiInside(x,y,ring)) inside=!inside;
  return inside;
}

// Height field shared by the STL export and the sample preview.
let sundaiGridCache;
export function sundaiGrid() {
  if(sundaiGridCache) return sundaiGridCache;
  const n=Math.round(sundaiSize/sundaiPitch), cells=new Uint8Array(n*n);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++)
    cells[y*n+x]=sundaiEngraved((x+.5)*sundaiPitch,(y+.5)*sundaiPitch)?0:1;
  // Prevent diagonal-only contacts in the upper relief. These would create
  // nonmanifold vertical edges in a cell extrusion.
  let changed=true;
  while(changed) {
  changed=false;
  for(let y=0;y<n-1;y++) for(let x=0;x<n-1;x++) {
    const i=y*n+x,a=cells[i],b=cells[i+1],c=cells[i+n],d=cells[i+n+1];
    if (a===d && b===c && a!==b) {
      changed=true;
      if(a) cells[i]=0;
      else cells[i+1]=0;
    }
  }
  }
  sundaiGridCache={n,cells};
  return sundaiGridCache;
}
export function sundaiHigh(x,y) {
  const {n,cells}=sundaiGrid();
  const col=Math.floor(x/sundaiPitch),row=Math.floor(y/sundaiPitch);
  return col>=0 && row>=0 && col<n && row<n && !!cells[row*n+col];
}

export function sundaiPreview() {
  const rows=['; Ocislu preview only. Slice the supplied STL before printing.',
    '; SundAI plaque 60 x 60 x 2 mm; engraved 0.8 mm; solid backing 1.2 mm',
    ';FLAVOR:Marlin','G21','G90','M83','G92 E0','G0 X120 Y120 Z0.2 F900'];
  const width=.4,h=.2,origin=120;
  for(let layer=0;layer<10;layer++) {
    rows.push(';LAYER:'+layer,';WIDTH:0.4','G0 Z'+((layer+1)*h).toFixed(2)+' F900',';TYPE:SKIN');
    const surface=layer>=6,vertical=!!(layer%2);
    let path=0;
    for(let row=0;row<150;row++) {
      const v=(row+.5)*width;
      let from=null;
      for(let col=0;col<=240;col++) {
        const u=(col+.5)*sundaiPitch;
        const high=col<240 && (!surface || sundaiHigh(vertical?v:u,vertical?u:v));
        if(high && from===null) from=col*sundaiPitch;
        if(!high && from!==null) {
          const to=col*sundaiPitch;
          let a=vertical?[v,from]:[from,v],b=vertical?[v,to]:[to,v];
          if(path++%2) [a,b]=[b,a];
          const start=a.map(q=>(origin+q).toFixed(3)),end=b.map(q=>(origin+q).toFixed(3));
          rows.push('G1 E-0.6 F1800','G0 X'+start[0]+' Y'+start[1]+' F6000',
            'G1 E0.6 F1800','G1 X'+end[0]+' Y'+end[1]+' E'+((to-from)*width*h/2.40528).toFixed(5)+' F1800');
          from=null;
        }
      }
    }
  }
  return rows.join('\n')+'\n';
}
