import {sundaiSTL} from '../web/sundai-stl.mjs';
import {writeFileSync} from 'node:fs';
import {sundaiGrid,sundaiPitch} from '../web/sundai.mjs';

const result=sundaiSTL();
writeFileSync('models/SundAI-plaque.stl',result);
const {n,cells}=sundaiGrid(),p=sundaiPitch;
const rects=[];
for(let y=0;y<n;y++){
 let start=-1;
 for(let x=0;x<=n;x++){
  if(x<n && cells[y*n+x]) {if(start<0)start=x;}
  else if(start>=0){rects.push([start*p,y*p,(x-start)*p,p]);start=-1;}
 }
}
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 40 40">
<title>SundAI through-cut ice cream stencil, 40 x 40 x 0.8 mm</title>
<rect width="40" height="40" fill="#173b3d"/>
<g transform="translate(0 40) scale(1 -1)" fill="#62ead2">
${rects.map(([x,y,w,h])=>`<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('\n')}
</g></svg>`;
writeFileSync('models/SundAI-plaque.svg',svg);
console.log('Generated four-layer through-cut STL and SVG, '+result.length+' STL bytes.');
