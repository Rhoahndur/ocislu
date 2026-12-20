import {sundaiLetters} from './sundai-letters.mjs';

export const sundaiSize=40, sundaiThickness=.8, sundaiBacking=0, sundaiPitch=.2;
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
  // Keep the original lettering and curves in their 60-unit design space.
  // Use 2x wider cone/scoop cutout slots (~1.7 mm) for clean 0.4 mm nozzle prints.
  x*=1.5;y*=1.5;
  if (sundaiDistance(x,y,sundaiCone)<=1.3 || sundaiDistance(x,y,sundaiScoop)<=1.3) return true;
  let inside=false;
  for(const ring of sundaiLetters) if (sundaiInside(x,y,ring)) inside=!inside;
  return inside;
}

// Solid footprint shared by the STL export and the sample preview.
let sundaiGridCache;
export function sundaiGrid() {
  if(sundaiGridCache) return sundaiGridCache;
  const n=Math.round(sundaiSize/sundaiPitch), cells=new Uint8Array(n*n);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++)
    cells[y*n+x]=sundaiEngraved((x+.5)*sundaiPitch,(y+.5)*sundaiPitch)?0:1;
  // Join enclosed islands (cone, scoop and letter counters) to the main
  // sheet with 1.2 mm stencil bridges along the shortest grid path.
  function mainRegion() {
    const seen=new Uint8Array(n*n),queue=[];
    for(let i=0;i<cells.length;i++) {
      if(!cells[i] || seen[i])continue;
      const part=[i];seen[i]=1;
      for(let j=0;j<part.length;j++){
        const k=part[j],x=k%n,y=Math.floor(k/n);
        for(const next of [x? k-1:-1,x<n-1?k+1:-1,y?k-n:-1,y<n-1?k+n:-1])
          if(next>=0 && cells[next] && !seen[next]){seen[next]=1;part.push(next);}
      }
      if(part.length>queue.length){queue.length=0;queue.push(...part);}
    }
    return queue;
  }
  while(true) {
    const main=mainRegion(),parents=new Int32Array(n*n).fill(-2),queue=main.slice();
    for(const k of main)parents[k]=-1;
    let target=-1;
    for(let j=0;j<queue.length && target<0;j++){
      const k=queue[j],x=k%n,y=Math.floor(k/n);
      for(const next of [x?k-1:-1,x<n-1?k+1:-1,y?k-n:-1,y<n-1?k+n:-1]){
        if(next<0 || parents[next]!==-2)continue;
        parents[next]=k;queue.push(next);
        if(cells[next]){target=next;break;}
      }
    }
    if(target<0)break;
    for(let k=target;k>=0;k=parents[k]){
      const x=k%n,y=Math.floor(k/n);
      for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++)
        if(dx*dx+dy*dy<=16 && x+dx>=0 && x+dx<n && y+dy>=0 && y+dy<n)
          cells[(y+dy)*n+x+dx]=1;
    }
  }
  // Prevent diagonal-only contacts in the upper relief. These would create
  // nonmanifold vertical edges in a cell extrusion.
  let changed=true;
  while(changed) {
  changed=false;
  for(let y=0;y<n-1;y++) for(let x=0;x<n-1;x++) {
    const i=y*n+x,a=cells[i],b=cells[i+1],c=cells[i+n],d=cells[i+n+1];
    if (a===d && b===c && a!==b) {
      changed=true;
      if(a) cells[i+1]=1;
      else cells[i]=1;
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
    '; SundAI stencil 40 x 40 x 0.8 mm; four layers; through cutouts',
    ';FLAVOR:Marlin','G21','G90','M83','G92 E0','G0 X130 Y130 Z0.2 F900'];
  const width=.4,h=.2,origin=130,{n}=sundaiGrid();
  let last=[0,0];
  for(let layer=0;layer<4;layer++) {
    rows.push(';LAYER:'+layer,';WIDTH:0.4','G0 Z'+((layer+1)*h).toFixed(2)+' F900',';TYPE:SKIN');
    const vertical=!!(layer%2);
    for(let row=0;row<100;row++) {
      const v=row*width+sundaiPitch/2,runs=[];
      let from=null;
      for(let col=0;col<=n;col++) {
        const u=(col+.5)*sundaiPitch;
        const high=col<n && sundaiHigh(vertical?v:u,vertical?u:v);
        if(high && from===null)from=col*sundaiPitch;
        if(!high && from!==null){runs.push([from,col*sundaiPitch]);from=null;}
      }
      if(row%2)runs.reverse();
      for(const run of runs){
        let [from,to]=row%2?[run[1],run[0]]:run;
        const a=vertical?[v,from]:[from,v],b=vertical?[v,to]:[to,v];
        const retract=Math.hypot(a[0]-last[0],a[1]-last[1])>2;
        if(retract)rows.push('G1 E-0.6 F1800');
        rows.push('G0 X'+(origin+a[0]).toFixed(3)+' Y'+(origin+a[1]).toFixed(3)+' F6000');
        if(retract)rows.push('G1 E0.6 F1800');
        rows.push('G1 X'+(origin+b[0]).toFixed(3)+' Y'+(origin+b[1]).toFixed(3)+
          ' E'+(Math.abs(to-from)*width*h/2.40528).toFixed(5)+' F2400');
        last=b;
      }
    }
  }
  return rows.join('\n')+'\n';
}
