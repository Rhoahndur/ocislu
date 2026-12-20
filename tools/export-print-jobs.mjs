import {writeFileSync} from 'node:fs';
import {firstLayerTestJob,sundaiPrintJob} from '../web/print-jobs.mjs';

for (const job of [firstLayerTestJob(), sundaiPrintJob()]) {
  const path='models/'+job.name;
  writeFileSync(path,job.gcode);
  console.log('Wrote '+path+' ('+Math.round(Buffer.byteLength(job.gcode)/1024)+' KiB, '+job.layers+' layers)');
}
