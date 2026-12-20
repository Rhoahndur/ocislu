import {sundaiGrid,sundaiPitch,sundaiBacking,sundaiThickness} from './sundai.mjs';

export function sundaiSTL() {
const {n,cells}=sundaiGrid(),p=sundaiPitch;
const triangles=[];
function quad(a,b,c,d) {triangles.push([a,b,c],[a,c,d]);}
for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
  const high=cells[y*n+x],z=high?sundaiThickness:sundaiBacking;
  const a=x*p,b=y*p,c=a+p,d=b+p;
  quad([a,b,z],[c,b,z],[c,d,z],[a,d,z]);
  quad([a,d,0],[c,d,0],[c,b,0],[a,b,0]);
  const edges=[
    {outside:y===0,low:y>0&&!cells[(y-1)*n+x],a:[a,b],b:[c,b]},
    {outside:x===n-1,low:x<n-1&&!cells[y*n+x+1],a:[c,b],b:[c,d]},
    {outside:y===n-1,low:y<n-1&&!cells[(y+1)*n+x],a:[c,d],b:[a,d]},
    {outside:x===0,low:x>0&&!cells[y*n+x-1],a:[a,d],b:[a,b]},
  ];
  for(const edge of edges) {
    const {a,b}=edge;
    const wall=(lo,hi)=>quad([...a,lo],[...b,lo],[...b,hi],[...a,hi]);
    if(edge.outside) wall(0,sundaiBacking);
    if(high && (edge.outside||edge.low)) wall(sundaiBacking,sundaiThickness);
  }
}
const result=new Uint8Array(84+triangles.length*50);
const view=new DataView(result.buffer);
result.set(new TextEncoder().encode('Ocislu SundAI engraved plaque; millimeters; 60x60x2; backing 1.2'));
view.setUint32(80,triangles.length,true);
let offset=84;
for(const tri of triangles) {
  const [a,b,c]=tri;
  const u=b.map((v,i)=>v-a[i]),v=c.map((q,i)=>q-a[i]);
  const norm=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const length=Math.hypot(...norm);
  for(const val of [...norm.map(q=>q/length),...a,...b,...c]) {view.setFloat32(offset,val,true);offset+=4;}
  offset+=2;
}
return result;
}
