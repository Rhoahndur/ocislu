import assert from 'node:assert/strict';
import {firstLayerTestJob,sundaiPrintJob,compilePrintJob,validatePrintCommand} from '../web/print-jobs.mjs';
import {importJob} from '../web/import.mjs';
import {Job} from '../web/job.mjs';
import {binary,issues} from '../tools/shared.mjs';

const first=firstLayerTestJob();
const compiledFirst=compilePrintJob(first.gcode);
assert.equal(compiledFirst.totalLayers,1);
// Golden-standard start sequence: preheat nozzle to no-ooze 150C, heat bed, home, then finish nozzle heat.
const idxPreheat=compiledFirst.steps.findIndex(s=>s.command==='M104 S150');
const idxHome=compiledFirst.steps.findIndex(s=>s.command==='G28');
const idxHeat=compiledFirst.steps.findIndex(s=>s.command==='M109 S205');
assert.ok(idxPreheat>=0 && idxHome>idxPreheat && idxHeat>idxHome,'Nozzle should preheat to 150C before G28 and finish heating after G28');
assert.ok(compiledFirst.steps.some(s=>s.command==='M420 S1'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M190 S60'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M104 S0'));
assert.ok(compiledFirst.steps.some(s=>s.command==='M140 S0'));

const noMesh=firstLayerTestJob({useMesh:false});
assert.equal(compilePrintJob(noMesh.gcode).steps.some(s=>s.command==='M420 S1'),false);

const parsedFirst=new Job(await importJob(new File([first.gcode],first.name),{},binary,issues));
assert.equal(parsedFirst.layers,1);
assert.ok(parsedFirst.stats.bounds[0]>=120.5 && parsedFirst.stats.bounds[3]<=179.5);
assert.ok(parsedFirst.stats.bounds[1]>=120.5 && parsedFirst.stats.bounds[4]<=179.5);

const sundai=sundaiPrintJob();
const compiledSundai=compilePrintJob(sundai.gcode);
assert.equal(compiledSundai.totalLayers,5);
assert.ok(compiledSundai.steps.some(s=>s.command==='M109 S205'),'Layer 1 should print at 205C for bed adhesion');
assert.ok(compiledSundai.steps.some(s=>s.command==='M104 S200'),'Layers 2-5 should step down to 200C');
assert.ok(compiledSundai.steps.some(s=>s.command==='M106 S128'),'Layer 2 should ramp fan to 50%');
assert.ok(compiledSundai.steps.some(s=>s.command==='M106 S191'),'Layer 3+ should ramp fan to 75%');
assert.ok(compiledSundai.steps.some(s=>s.command==='G0 Z0.840 F900'),'Should include 0.6 mm Z-hop on layer 1 travels');
assert.ok(compiledSundai.steps.some(s=>s.command==='G0 Z1.640 F900'),'Should include 0.6 mm Z-hop on layer 5 travels');

const parsedSundai=new Job(await importJob(new File([sundai.gcode],sundai.name),{},binary,issues));
assert.equal(parsedSundai.layers,5);
assert.ok(parsedSundai.duration<600,'SundAI embossed badge nominal motion should stay under 10 minutes');

// Command validator must reject unsafe commands, out-of-bounds coordinates and unsafe temperatures.
assert.throws(()=>validatePrintCommand('M502'),/Blocked/);
assert.throws(()=>validatePrintCommand('G0 X310 Y150'),/bounds/);
assert.throws(()=>validatePrintCommand('G1 Y-5 E1'),/bounds/);
assert.throws(()=>validatePrintCommand('M104 S260'),/Nozzle temperature/);
assert.throws(()=>validatePrintCommand('M140 S95'),/Bed temperature/);
assert.equal(validatePrintCommand('M104 S150'),'M104 S150');
assert.equal(validatePrintCommand('M104 S0'),'M104 S0');
assert.equal(validatePrintCommand('G0 Z15.000 F900',true),'G0 Z15.000 F900');

console.log('Golden-standard CR-10 V2 print job generation and validation passed ('+Math.round(parsedSundai.duration)+'s nominal SundAI badge)');
