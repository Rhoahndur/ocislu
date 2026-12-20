import {sundaiSTL} from '../web/sundai-stl.mjs';
import {writeFileSync} from 'node:fs';
import {sundaiCone,sundaiScoop} from '../web/sundai.mjs';
import {sundaiLetters} from '../web/sundai-letters.mjs';

const result=sundaiSTL();
writeFileSync('models/SundAI-plaque.stl',result);
const line=path=>path.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ');
const text=sundaiLetters.map(r=>line(r)+'Z').join(' ');
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 60 60">
<title>SundAI engraved ice cream plaque, 60 mm square</title>
<rect width="60" height="60" rx=".2" fill="#62ead2"/>
<g transform="translate(0 60) scale(1 -1)" stroke="#173b3d" stroke-width="1" stroke-linejoin="round" fill="none">
<rect x="2.5" y="2.5" width="55" height="55"/>
<path d="${line(sundaiCone)}"/>
<path d="${line(sundaiScoop)}Z"/>
</g>
<path transform="translate(0 60) scale(1 -1)" d="${text}" fill="#173b3d" fill-rule="evenodd"/>
</svg>`;
writeFileSync('models/SundAI-plaque.svg',svg);
console.log('Generated SundAI-plaque.stl and SVG, '+result.length+' bytes.');
