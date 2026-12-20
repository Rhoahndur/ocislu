import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {PrinterConnection,printerReport} from '../web/printer.mjs';

const fast={settle:10,startup:100,quiet:8,query:40,poll:10,stale:35};
async function until(fn) {
  for (let n=0;n<300;n++) {if(fn()) return;await sleep(5);}
  assert.fail('Connection state timed out');
}
function device({silence=false,failOpen=false,preparation=false}={}) {
  const sent=[];
  let input;
  const port={
    opened:0,closed:0,sent,actual:23.75,target:0,bedTarget:0,
    async open(options) {
      assert.deepEqual(options,{baudRate:250000,dataBits:8,stopBits:1,parity:'none',flowControl:'none'});
      if(failOpen) throw Error('Port in use');
      ++this.opened;
      const readable=new ReadableStream({start(c){input=c;}});
      const writable=new WritableStream({write(value){
        const text=new TextDecoder().decode(value);
        assert.ok(['M115\n','M105\n','M114\n'].includes(text) ||
          (preparation && ['M104 S200','M140 S60','M104 S0','M140 S0','G21','M200 D0','M83','G1 E5 F120','M400','M82','G28'].includes(text.trim())),
          'Only bounded commands permitted');
        sent.push(text);
        if (silence) return;
        if(text.trim()===port.dropCommand) return;
        if(text.trim()===port.rejectCommand) {
          input.enqueue(new TextEncoder().encode('Error: simulated command rejection\n'));
          return;
        }
        if(text==='G28\n'){
          input.enqueue(new TextEncoder().encode('echo:busy: processing\r\n'));
          setTimeout(()=>input.enqueue(new TextEncoder().encode('ok\r\n')),80);
          return;
        }
        if(text==='M114\n'){
          input.enqueue(new TextEncoder().encode('X:5.00 Y:43.00 Z:5.00 E:0.00 Count X:400 Y:3440 Z:2000\r\nok\r\n'));
          return;
        }
        if(text==='M104 S200\n')port.target=200;
        if(text==='M104 S0\n')port.target=0;
        if(text==='M140 S60\n')port.bedTarget=60;
        if(text==='M140 S0\n')port.bedTarget=0;
        const response=text==='M115\n'?
          'FIRMWARE_NAME:Marlin 2.0_DW5 TM3D SSMDBB SOURCE_CODE_URL:example\r\nok\r\n':
          text==='M105\n'?`ok T:${port.actual} /${port.target} B:22.47 /${port.bedTarget} @:0 B@:0\r\n`:'ok\r\n';
        // Split commands, numbers and CRLF across independent chunks.
        for(let i=0;i<response.length;i+=3) input.enqueue(new TextEncoder().encode(response.slice(i,i+3)));
      }});
      this.readable=readable;this.writable=writable;
      input.enqueue(new TextEncoder().encode('\xffstart\r\nMarlin 2.0_DW5\r\nwait\r'));
      input.enqueue(new TextEncoder().encode('\n'));
    },
    async close() {
      assert.equal(this.readable.locked,false);
      assert.equal(this.writable.locked,false);
      ++this.closed;
    },
    unplug(){input.error(Error('USB unplugged'));},
  };
  return port;
}
const parsed=printerReport('ok T:23.75 /0.00 B:22.47 /0.00');
assert.deepEqual(parsed.nozzle,{actual:23.75,target:0});
assert.deepEqual(printerReport('ok T0:20.5 /200 B:21 /60').bed,{actual:21,target:60});
assert.equal(printerReport('wait').nozzle,null);

const port=device(), updates=[];
const client=new PrinterConnection({requestPort:async()=>port},s=>updates.push(s),fast);
const run=client.connect();
await until(()=>updates.at(-1)?.state==='connected');
assert.equal(updates.at(-1).firmware,'Marlin 2.0_DW5 TM3D SSMDBB');
assert.deepEqual(updates.at(-1).nozzle,{actual:23.75,target:0});
await until(()=>port.sent.filter(c=>c==='M105\n').length>=2);
await assert.rejects(client.query(client.session,'G28'),/Unsupported/);
assert.equal(port.sent.includes('G28\n'),false);
await client.disconnect();await run;
assert.equal(port.closed,1);
assert.equal(updates.at(-1).nozzle,null);
assert.equal(client.session,null);

const unplug=device(), events=[];
const disconnected=new PrinterConnection({requestPort:async()=>unplug},s=>events.push(s),fast);
const task=disconnected.connect();
await until(()=>events.at(-1)?.state==='connected');
unplug.unplug();
await task;
assert.match(events.at(-1).message,/unplugged/);
assert.equal(events.at(-1).state,'disconnected');
assert.equal(unplug.closed,1);

// A failed connection can be retried using a different port.
const replacement=device();
disconnected.serial={requestPort:async()=>replacement};
const retry=disconnected.connect();
await until(()=>events.at(-1)?.state==='connected');
await disconnected.disconnect();await retry;
assert.equal(replacement.closed,1);

const silent=device({silence:true}), silentEvents=[];
await new PrinterConnection({requestPort:async()=>silent},s=>silentEvents.push(s),fast).connect();
assert.match(silentEvents.at(-1).message,/No firmware/);
assert.equal(silent.closed,1);
assert.deepEqual(silent.sent,['M115\n','M115\n']);
assert.equal(silentEvents.at(-1).updated,0);

const busy=device({failOpen:true}), busyEvents=[];
await new PrinterConnection({requestPort:async()=>busy},s=>busyEvents.push(s),fast).connect();
assert.equal(busyEvents.at(-1).message,'Port in use');
assert.equal(busy.closed,0);

const canceledEvents=[];
await new PrinterConnection({requestPort:async()=>{const e=Error();e.name='NotFoundError';throw e;}},
  s=>canceledEvents.push(s),fast).connect();
assert.equal(canceledEvents.at(-1).message,'Printer selection canceled.');

const boot=device(), bootEvents=[];
const bootClient=new PrinterConnection({requestPort:async()=>boot},s=>bootEvents.push(s),{...fast,settle:500});
const bootTask=bootClient.connect();
await until(()=>bootEvents.at(-1)?.state==='startup');
await bootClient.disconnect();await bootTask;
assert.deepEqual(boot.sent,[]);
assert.equal(boot.closed,1);


// Reported values become stale, then disappear when repeated queries fail.
const stalls=device(), staleEvents=[];
let reads=0;
const originalWriter=stalls.open.bind(stalls);
stalls.open=async options=>{
 await originalWriter(options);
 const first=stalls.writable;
 stalls.writable=new WritableStream({async write(value){
   const cmd=new TextDecoder().decode(value);
   if (cmd==='M105\n' && ++reads>1) {stalls.sent.push(cmd);return;}
   const writer=first.getWriter();
   try {await writer.write(value);} finally {writer.releaseLock();}
 }});
};
await new PrinterConnection({requestPort:async()=>stalls},s=>staleEvents.push(s),fast).connect();
assert.ok(staleEvents.some(s=>s.state==='connected'));
assert.ok(staleEvents.some(s=>s.state==='stale'));
assert.match(staleEvents.at(-1).message,/stopped answering/);
assert.equal(staleEvents.at(-1).nozzle,null);

// Cancellation while the chooser is open must not open its eventual selection.
let select;
const chooserEvents=[], chosen=device();
const chooser=new PrinterConnection({requestPort:()=>new Promise(r=>select=r)},s=>chooserEvents.push(s),fast);
const choosing=chooser.connect();
const cancel=chooser.disconnect();
select(chosen);
await Promise.all([choosing,cancel]);
assert.equal(chosen.opened,0);
assert.equal(chooser.session,null);



// Preparation uses the same queue and requires fresh, hot readings to extrude.
const prepPort=device({preparation:true}),prepEvents=[];
const prep=new PrinterConnection({requestPort:async()=>prepPort},s=>prepEvents.push(s),{...fast,stale:150});
const prepRun=prep.connect();
await until(()=>prepEvents.at(-1)?.state==='connected');
await assert.rejects(prep.prepare('nozzle'),/idle/);
await assert.rejects(prep.prepare('extrude',{idle:true,clearance:true}),/190/);
await assert.rejects(prep.prepare('G28',{idle:true}),/Unknown/);
await prep.prepare('nozzle',{idle:true});
await prep.prepare('bed',{idle:true});
assert.equal(prepPort.target,200);assert.equal(prepPort.bedTarget,60);
prepPort.actual=200;
await until(()=>prepEvents.at(-1)?.nozzle?.actual===200);
await assert.rejects(prep.prepare('extrude',{idle:true}),/clear/);
const before=prepPort.sent.length;
const extrusion=prep.prepare('extrude',{idle:true,clearance:true});
await assert.rejects(prep.prepare('extrude',{idle:true,clearance:true}),/current/);
await extrusion;
assert.deepEqual(prepPort.sent.slice(before).filter(c=>c!=='M105\n'),
  ['G21\n','M200 D0\n','M83\n','G1 E5 F120\n','M400\n','M82\n']);
assert.match(prepEvents.at(-1).actionMessage,/completed/);
await prep.prepare('off');
assert.equal(prepPort.target,0);assert.equal(prepPort.bedTarget,0);
await prep.disconnect();await prepRun;

for(const failure of ['dropCommand','rejectCommand']){
 const bad=device({preparation:true}),events=[];
 const controller=new PrinterConnection({requestPort:async()=>bad},s=>events.push(s),{...fast,stale:150});
 const run=controller.connect();
 await until(()=>events.at(-1)?.state==='connected');
 bad[failure]='M104 S200';
 await assert.rejects(controller.prepare('nozzle',{idle:true}),/acknowledgement|rejection/);
 await run;
 assert.equal(events.at(-1).state,'disconnected');
 assert.equal(bad.closed,1);
 assert.ok(!events.some(s=>s.actionMessage?.includes('target set')));
}


assert.deepEqual(printerReport('X:5.00 Y:43.00 Z:5.00 E:10 Count X:400 Y:3440 Z:2000').position,{x:5,y:43,z:5});
assert.equal(printerReport('Count X:400 Y:3440 Z:2000').position,null);
// Position coordinates are only consumed as a response to the M114 query.
const homing=device({preparation:true}),homeEvents=[];
const home=new PrinterConnection({requestPort:async()=>homing},s=>homeEvents.push(s),{...fast,home:200,stale:300});
const homeRun=home.connect();
await until(()=>homeEvents.at(-1)?.state==='connected');
await assert.rejects(home.prepare('home',{idle:true}),/probe self-test/);
const start=homing.sent.length;
await home.prepare('home',{idle:true,probeChecked:true});
assert.deepEqual(homing.sent.slice(start).filter(c=>c!=='M105\n'),['G28\n','M114\n']);
assert.equal(homeEvents.at(-1).homed,true);
assert.deepEqual(homeEvents.at(-1).position,{x:5,y:43,z:5});
assert.ok(homeEvents.at(-1).updated>0);
await home.disconnect();await homeRun;
assert.equal(homeEvents.at(-1).homed,false);
assert.equal(homeEvents.at(-1).position,null);

const failedHome=device({preparation:true}),failedEvents=[];
failedHome.rejectCommand='G28';
const badHome=new PrinterConnection({requestPort:async()=>failedHome},s=>failedEvents.push(s),{...fast,home:200,stale:300});
const badRun=badHome.connect();
await until(()=>failedEvents.at(-1)?.state==='connected');
await assert.rejects(badHome.prepare('home',{idle:true,probeChecked:true}),/rejection/);
await badRun;
assert.equal(failedEvents.at(-1).homed,false);
assert.equal(failedHome.sent.filter(c=>c==='G28\n').length,1);
assert.equal(failedHome.sent.includes('M114\n'),false);
console.log('Browser serial polling, preparation, homing, position readback and failure cleanup passed');
