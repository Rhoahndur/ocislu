import {readFileSync} from 'node:fs';
export const read = path => readFileSync(path,'utf8');
export const binary = readFileSync('build/engine.wasm');
export const issues = read('core/issues.def').trim().split('\n').map(line => {
  const [,id,severity,message] = line.match(/^ISSUE\((\w+), (\w+), "(.+)"\)$/);
  return {id,severity,message};
});
