import assert from 'node:assert/strict';
import {firstLayerTestJob,sundaiPrintJob,compilePrintJob,validatePrintCommand} from '../web/print-jobs.mjs';
import {sundaiHigh} from '../web/sundai.mjs';
import {importJob} from '../web/import.mjs';
import {Job} from '../web/job.mjs';
import {binary,issues} from '../tools/shared.mjs';

const first=firstLayerTestJob();
const compiledFirst=compilePrintJob(first.gcode);
assert.equal(compiledFirst.totalLayers,1);
assert.ok(compiledFirst.steps.some(s=>s.command==='G28'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M420 S1'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M109 S200'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M190 S60'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M104 S0'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M140 S0'));

const noMesh=firstLayerTestJob({useMesh:false});
assert.equal(compilePrintJob(noMesh.gcode).steps.some(s=>s.command==='M420 S1'),false);

const parsedFirst=new Job(await importJob(new File([first.gcode],first.name),{},binary,issues));
assert.equal(parsedFirst.layers,1);
assert.ok(parsedFirst.stats.bounds[0]>=125.5 && parsedFirst.stats.bounds[3]<=174.5);
assert.ok(parsedFirst.stats.bounds[1]>=125.5 && parsedFirst.stats.bounds[4]<=174.5);

const sundai=sundaiPrintJob();
const compiledSundai=compilePrintJob(sundai.gcode);
assert.equal(compiledSundai.totalLayers,4);
assert.ok(compiledSundai.steps.some(s=>s.command==='M106 S128'));
assert.ok(compiledSundai.steps.some(s=>s.command==='G0 Z0.600 F900'),'Should include 0.4 mm Z-hop on layer 1 travels');
assert.ok(compiledSundai.steps.some(s=>s.command==='G0 Z1.200 F900'),'Should include 0.4 mm Z-hop on layer 4 travels');
const parsedSundai=new Job(await importJob(new File([sundai.gcode],sundai.name),{},binary,issues));
assert.equal(parsedSundai.layers,4);
assert.ok(parsedSundai.duration<540,'SundAI print nominal motion should stay well under 10 minutes');

// Check that stencil infill inside the 40x40 inner region never deposits in cutouts.
for (let i=0;i<parsedSundai.count;i++) {
  if (parsedSundai.kind(i)!==1) continue;
  const [x0,y0]=parsedSundai.point(i,0), [x1,y1]=parsedSundai.point(i,1);
  if (x0>130.3 && x0<169.7 && y0>130.3 && y0<169.7 && x1>130.3 && x1<169.7 && y1>130.3 && y1<169.7) {
    for (let k=1;k<10;k++) {
      const [x,y]=parsedSundai.point(i,k/10);
      assert.ok(sundaiHigh(x-130,y-130),'SundAI print deposition enters cutout at '+x.toFixed(2)+','+y.toFixed(2));
    }
  }
}

// Command validator must reject unsafe commands, out-of-bounds coordinates and unsafe temperatures.
assert.throws(()=>validatePrintCommand('M502'),/Blocked/);
assert.throws(()=>validatePrintCommand('G0 X310 Y150'),/bounds/);
assert.throws(()=>validatePrintCommand('G1 Y-5 E1'),/bounds/);
assert.throws(()=>validatePrintCommand('M104 S260'),/Nozzle temperature/);
assert.throws(()=>validatePrintCommand('M140 S95'),/Bed temperature/);
assert.equal(validatePrintCommand('M104 S0'),'M104 S0');
assert.equal(validatePrintCommand('G0 Z15.000 F900',true),'G0 Z15.000 F900');

console.log('Local CR-10 V2 print job generation and safety validation passed ('+Math.round(parsedSundai.duration)+'s nominal SundAI)');
