import {writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {binary,issues,read} from './shared.mjs';

// Flatten the named local imports in this project. The resulting HTML uses no
// fetch, server, CDN, eval, dynamic imports or runtime module resolution.
function bundle(entry) {
  const seen=new Set(), result=[];
  function include(name) {
    if (seen.has(name)) return;
    seen.add(name);
    let source=read('web/'+name);
    source=source.replace(/^import \{[^}]+\} from '\.\/([\w-]+\.mjs)';$/gm,(_,dep)=>{
      include(dep);
      return '';
    });
    result.push('// '+name+'\n'+source.replace(/^export /gm,''));
  }
  include(entry);
  const js="'use strict';\n"+result.join('\n');
  new Script(js,{filename:entry});
  return js;
}
const worker=bundle('worker.mjs');
const app=bundle('main.mjs');
const payload=JSON.stringify({wasm:binary.toString('base64'),issues,worker});
const script='(()=>{\n'+app+'\nstartApp('+payload+');\n})();';
new Script(script);
const html=read('web/index.html')
  .replace('/* STYLES */',()=>read('web/styles.css'))
  .replace('/* BUNDLE */',()=>script.replace(/<\/script/gi,'<\\/script'));
writeFileSync('Ocislu.html',html);
console.log('Built Ocislu.html ('+Math.round(Buffer.byteLength(html)/1024)+' KiB, offline)');
