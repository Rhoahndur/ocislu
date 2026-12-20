import {compilePrintJob,validatePrintCommand} from './print-jobs.mjs';

// Browser transport for the verified CR-10 V2 firmware. Command allowlist is
// enforced independently for idle preparation, calibration, and validated print jobs.
export function printerReport(line) {
  const firmware=line.match(/FIRMWARE_NAME:\s*(.*?)(?:\s+(?:SOURCE_CODE_URL|PROTOCOL_VERSION|MACHINE_TYPE|UUID):|$)/i)?.[1];
  const temperature=key=> {
    const m=line.match(new RegExp('(?:^|\\s)'+key+':\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\/\\s*(-?\\d+(?:\\.\\d+)?)'));
    return m ? {actual:Number(m[1]),target:Number(m[2])} : null;
  };
  const xyz=line.match(/^(?:ok\s+)?X:\s*(-?\d+(?:\.\d+)?)\s+Y:\s*(-?\d+(?:\.\d+)?)\s+Z:\s*(-?\d+(?:\.\d+)?)/);
  const position=xyz?{x:Number(xyz[1]),y:Number(xyz[2]),z:Number(xyz[3])}:null;
  const zOffMatch=line.match(/(?:M851\b[^\n]*?\bZ\s*(-?\d+(?:\.\d+)?)|Probe Z Offset:\s*(-?\d+(?:\.\d+)?))/i);
  const zOffset=zOffMatch?Number(zOffMatch[1] ?? zOffMatch[2]):null;
  return {firmware, position, zOffset, nozzle:temperature('T0?'), bed:temperature('B')};
}

export function summarizeLeveling(text) {
  if (!text) return '';
  if (/unknown command/i.test(text)) return 'M420 V unsupported by this firmware.';
  const hasGrid=/(?:Leveling Grid|Bed Topography|Mesh Bed Leveling|\b0\s+[+-]?\d+\.\d+)/i.test(text);
  if (/Bed Leveling\s+ON/i.test(text)) return hasGrid?'Bed leveling ON with mesh data.':'Bed leveling ON.';
  if (/Bed Leveling\s+OFF/i.test(text)) return hasGrid?'Bed leveling OFF (mesh data present; M420 S1 enables it).':'Bed leveling OFF.';
  return hasGrid?'Mesh data received. Inspect the report below.':'Leveling report received. Inspect the report below.';
}

function printerDelay(ms,signal) {
  return new Promise((resolve,reject)=>{
    if (signal.aborted) return reject(signal.reason);
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}

function parseCoords(command,pos,relative) {
  const code=command.split(/\s+/)[0].toUpperCase();
  if (code!=='G0' && code!=='G1') return;
  for (const axis of ['X','Y','Z']) {
    const m=command.match(new RegExp('(?:^|\\s)'+axis+'(-?\\d+(?:\\.\\d+)?)','i'));
    if (!m) continue;
    const val=Number(m[1]), key=axis.toLowerCase();
    pos[key]=relative?(pos[key] ?? 0)+val:val;
  }
}

export class PrinterConnection {
  constructor(serial,onUpdate,timing={}) {
    this.serial=serial;
    this.update=onUpdate;
    this.timing={
      settle:15000,startup:90000,quiet:1500,query:5000,
      home:120000,level:300000,heat:600000,move:60000,
      poll:2000,stale:8000,...timing
    };
    this.session=null;
  }
  emit(s,values) {
    Object.assign(s.status,values);
    if (this.session===s) this.update({...s.status,print:s.status.print?{...s.status.print}:null});
  }
  async connect() {
    if (this.session) return;
    if (!this.serial) throw Error('Use a desktop browser with Web Serial enabled, such as Chrome. Ocislu can still replay files here.');
    const s={
      abort:new AbortController(),
      status:{
        state:'choosing',firmware:'',nozzle:null,bed:null,updated:0,
        position:null,homed:false,levelingReport:'',levelingSummary:'',
        zOffset:null,sessionZAdjust:0,print:null,preparing:false,preparingAction:null,
        actionMessage:'',log:[]
      },
      manual:false,
      liveCommands:[],
    };
    s.queue=Promise.resolve();
    this.session=s;
    this.emit(s,{message:'Choose the printer USB serial port.'});
    s.run=this.run(s);
    await s.run;
  }
  note(s,text) {
    const stamp=new Date().toTimeString().slice(0,8);
    const next=[...(s.status.log || []),stamp+' '+text].slice(-25);
    this.emit(s,{log:next});
  }
  async disconnect() {
    const s=this.session;
    if (!s) return;
    s.manual=true;
    this.emit(s,{state:'closing',message:'Disconnecting…'});
    s.abort.abort(Error('Disconnected'));
    await s.run;
  }
  async emergencyStop() {
    const s=this.session;
    if (!s || !s.open) throw Error('Connect the printer first.');
    s.estop=true;
    if (s.print) s.print.cancelRequested=true;
    const message='Emergency stop (M112) sent. Printer controller halted — power-cycle or reset the printer before reconnecting.';
    try {
      await this.writeRaw(s,'M112\n');
    } catch {}
    s.abort.abort(Error(message));
    await s.run;
  }
  async writeRaw(s,text) {
    for (let attempt=0;attempt<3;attempt++) {
      if (!s.port?.writable) return;
      if (!s.port.writable.locked) {
        const writer=s.port.writable.getWriter();
        try { await writer.write(new TextEncoder().encode(text)); }
        finally { writer.releaseLock(); }
        return;
      }
      await new Promise(r=>setTimeout(r,20));
    }
  }
  async run(s) {
    const signal=s.abort.signal;
    const check=()=>{if (signal.aborted) throw signal.reason;};
    try {
      // Must be called synchronously from the user's click.
      s.port=await this.serial.requestPort();
      check();
      this.emit(s,{state:'opening',message:'Opening at 250000 baud…'});
      await s.port.open({baudRate:250000,dataBits:8,stopBits:1,parity:'none',flowControl:'none'});
      s.open=true;
      check();
      s.reader=s.port.readable.getReader();
      s.lastTraffic=Date.now();
      s.buffer='';
      s.wait=false; s.banner=false;
      s.readTask=this.read(s).catch(e=>{s.abort.abort(e);});
      this.emit(s,{state:'startup',message:'Waiting for printer startup…'});
      const began=Date.now();
      while (true) {
        check();
        const age=Date.now()-began;
        if (age>=this.timing.settle && (s.wait || Date.now()-s.lastTraffic>=this.timing.quiet)) break;
        if (age>=this.timing.startup) break;
        await printerDelay(Math.min(200,this.timing.settle || 1),signal);
      }
      this.emit(s,{state:'querying',message:'Reading firmware and temperatures…'});
      for (let i=0;i<2 && !s.status.firmware;i++) await this.query(s,'M115');
      if (!s.status.firmware) throw Error('No firmware reply at 250000 baud. Close other serial applications and check the printer.');
      let misses=0;
      while (true) {
        check();
        if (s.print && s.print.active && s.status.print?.state!=='paused') {
          await printerDelay(Math.min(250,this.timing.poll),signal);
          continue;
        }
        const received=await this.query(s,'M105');
        if (received) misses=0;
        else ++misses;
        const stale=!s.status.updated || Date.now()-s.status.updated>this.timing.stale;
        this.emit(s,{state:stale?'stale':'connected',message:stale?'Temperature reply overdue. Retrying…':'Receiving live temperatures'});
        if (misses>=3) throw Error('Printer stopped answering temperature queries. Reconnect when it is available.');
        await printerDelay(this.timing.poll,signal);
      }
    } catch(e) {
      s.failure=s.manual?'':e.name==='NotFoundError'?'Printer selection canceled.':e.message;
    } finally {
      s.abort.abort(Error('Connection closed'));
      await s.print?.task?.catch(()=>{});
      await s.queue;
      if (s.reader) {
        try {await s.reader.cancel();} catch {}
        await s.readTask;
        s.reader.releaseLock();
      }
      if (s.open) {
        try {await s.port.close();}
        catch(e) {s.failure ||= 'Port could not close. Close this tab before reconnecting. '+e.message;}
      }
      if (s.failure) this.note(s,'Stopped: '+s.failure);
      this.emit(s,{
        state:'disconnected',message:s.failure || 'Disconnected',
        nozzle:null,bed:null,updated:0,position:null,homed:false,
        levelingReport:'',levelingSummary:'',zOffset:null,sessionZAdjust:0,
        print:null,preparing:false,preparingAction:null
      });
      if (this.session===s) this.session=null;
    }
  }
  async read(s) {
    const decoder=new TextDecoder();
    while (!s.abort.signal.aborted) {
      const {value,done}=await s.reader.read();
      if (done) {
        if (!s.abort.signal.aborted) throw Error('Printer USB connection closed.');
        break;
      }
      s.lastTraffic=Date.now();
      s.buffer+=decoder.decode(value,{stream:true});
      if (s.buffer.length>32768) throw Error('Unexpected serial data. Check the selected device and baud rate.');
      let end;
      while ((end=s.buffer.indexOf('\n'))>=0) {
        const line=s.buffer.slice(0,end).replace(/\r$/,'').replace(/[^\x20-\x7e]/g,'');
        s.buffer=s.buffer.slice(end+1);
        if (/^(?:echo:\s*)?Marlin\s/i.test(line)) s.banner=true;
        if (line==='wait' && s.banner) s.wait=true;
        if (/^(?:start|echo:\s*External Reset)$/i.test(line)) {
          s.wait=false;
          if (s.status.state!=='startup') throw Error('Printer restarted. Reconnect to read fresh status.');
        }
        if (/^echo:busy:/i.test(line) && s.pending?.keepAlive) s.pending.keepAlive();
        if (/^(?:Error:|!!|echo:.*(?:cold extrusion prevented|too long extrusion prevented))/i.test(line)) {
          this.note(s,'RX '+line.slice(0,180));
          if (s.pending) {s.pending.error=line.slice(0,180);s.pending.done=true;s.pending.wake?.();}
          else throw Error('Printer reported '+line.slice(0,180));
        }
        if (s.pending?.command==='M420 V' && line && line!=='wait' &&
            !/^ok(?:\s|$)/i.test(line) && !/^echo:busy:/i.test(line)) {
          if (s.pending.lines.join('\n').length<8192) s.pending.lines.push(line);
          s.pending.received=true;
        }
        const report=printerReport(line);
        if (s.pending?.command==='M115' && report.firmware) {
          this.emit(s,{firmware:report.firmware.slice(0,160)});
          s.pending.received=true;
        }
        if (report.nozzle && report.bed) {
          const isM105=s.pending?.command==='M105';
          const isHeatWait=s.pending && /^M1(?:09|90)\b/.test(s.pending.command);
          if (isM105 || isHeatWait) {
            this.emit(s,{nozzle:report.nozzle,bed:report.bed,updated:Date.now(),state:'connected'});
            if (isHeatWait && s.pending?.keepAlive) s.pending.keepAlive();
            if (isM105) s.pending.received=true;
          }
        }
        if (s.pending?.command==='M114' && report.position) {
          this.emit(s,{position:report.position});
          s.pending.received=true;
        }
        if (s.pending?.command==='M851' && report.zOffset!==null) {
          this.emit(s,{zOffset:report.zOffset});
          s.pending.received=true;
        }
        if (s.pending?.command==='M851' && /unknown command/i.test(line)) {
          s.pending.received=true;
        }
        // Wait for the matching report and its acknowledgement. This prevents a
        // late acknowledgement from being consumed as the next query's reply.
        if (/^ok(?:\s|$)/i.test(line) && s.pending?.received) {
          s.pending.done=true;
          s.pending.wake?.();
        }
      }
    }
  }
  enqueue(s,task) {
    const result=s.queue.then(task);
    s.queue=result.catch(()=>{});
    return result;
  }
  async inspectLeveling() {
    const s=this.session;
    if (!s || !s.open || s.abort.signal.aborted) throw Error('Connect the printer first.');
    if (s.status.preparing || s.print?.active) throw Error('Wait for the current action or print to finish.');
    this.emit(s,{preparing:true,preparingAction:'inspect',actionMessage:'',levelingReport:'',levelingSummary:''});
    try {
      await this.enqueue(s,async()=>{
        const complete=await this.exchange(s,'M420 V');
        const text=s.lastLevelingLines?.join('\n') || 'No leveling details were returned.';
        try { await this.exchange(s,'M851'); } catch {}
        this.emit(s,{
          levelingReport:text,
          levelingSummary:summarizeLeveling(text),
          actionMessage:complete?
            'Bed-leveling report received. No calibration or offset change was requested.':
            'Leveling report incomplete or timed out. Do not infer that a valid mesh exists.'
        });
      });
    } finally {
      if (this.session===s) this.emit(s,{preparing:false,preparingAction:null});
    }
  }
  async adjustZOffset(delta) {
    const s=this.session;
    if (!s || !s.open || s.abort.signal.aborted) throw Error('Connect the printer first.');
    if (delta!==-0.05 && delta!==0.05) throw Error('Z-offset step must be -0.05 or +0.05 mm.');
    const next=Math.round((s.status.sessionZAdjust+delta)*100)/100;
    if (next<-1 || next>1) throw Error('Session Z-offset adjustment limit (±1.00 mm) reached.');
    const cmd='M290 Z'+delta.toFixed(2);
    if (s.print?.active && s.status.print?.state!=='paused') {
      s.liveCommands.push({command:cmd,delta});
      this.emit(s,{actionMessage:'Queued live Z babystep ('+(delta>0?'+':'')+delta.toFixed(2)+' mm).'});
      return;
    }
    if (s.status.preparing) throw Error('Wait for the current preparation action to finish.');
    this.emit(s,{preparing:true,preparingAction:'zoffset',actionMessage:''});
    try {
      await this.enqueue(s,async()=>{
        if (!/^Marlin\b/i.test(s.status.firmware)) throw Error('Z-offset adjustment requires the identified Marlin firmware.');
        const ok=await this.exchange(s,cmd);
        if (!ok) throw Error('No acknowledgement for '+cmd+'.');
        try { await this.exchange(s,'M851'); } catch {}
        this.emit(s,{
          sessionZAdjust:next,
          actionMessage:'Adjusted Z offset by '+(delta>0?'+':'')+delta.toFixed(2)+' mm (session total '+(next>=0?'+':'')+next.toFixed(2)+' mm). Use Save settings to persist to EEPROM.'
        });
      });
    } finally {
      if (this.session===s) this.emit(s,{preparing:false,preparingAction:null});
    }
  }
  async prepare(action,{idle=false,clearance=false,probeChecked=false}={}) {
    const s=this.session;
    if (!s || !s.open || s.abort.signal.aborted) throw Error('Connect the printer first.');
    const valid=['nozzle','bed','off','extrude','home','level','enableLevel','saveSettings'];
    if (!valid.includes(action)) throw Error('Unknown preparation action');
    if (s.print?.active && !(action==='off' && s.status.print?.state==='paused'))
      throw Error('Wait for the active print to pause or finish.');
    if (s.status.preparing) throw Error('Wait for the current preparation action to finish.');
    this.emit(s,{preparing:true,preparingAction:action,actionMessage:''});
    try {
      await this.enqueue(s,async()=>{
        if (action!=='off') {
          if (!idle) throw Error('Confirm the printer is idle.');
          if (s.status.state!=='connected' || Date.now()-s.status.updated>this.timing.stale)
            throw Error('Wait for fresh temperature readings.');
          if (!/^Marlin\b/i.test(s.status.firmware)) throw Error('Preparation requires the identified Marlin firmware.');
        }
        if (action==='home' || action==='level') {
          if (!probeChecked) throw Error('Confirm the bed is clear and the probe self-test passed before homing or probing.');
          this.emit(s,{
            position:null,homed:false,
            actionMessage:action==='level'?
              'Homing and probing bed mesh (G28, G29). Watch the probe and keep the power switch accessible.':
              'Homing XYZ. Watch the probe and keep the power switch accessible.'
          });
        }
        if (action==='extrude') {
          if (!clearance) throw Error('Check that the nozzle is clear of the bed.');
          const t=s.status.nozzle;
          if (!t || t.actual<190 || t.actual>225 || t.target<190 || t.target>225)
            throw Error('Wait until the nozzle reaches 190–225°C with a PLA temperature target.');
        }
        const commands={
          home:['G28','M114','M105'],
          level:['G28','G29','M420 S1','M420 V','M114','M105'],
          enableLevel:['M420 S1','M420 V'],
          saveSettings:['M500'],
          nozzle:['M104 S200'],
          bed:['M140 S60'],
          off:['M104 S0','M140 S0','M107'],
          extrude:['G21','M200 D0','M83','G1 E5 F120','M400','M82'],
        }[action];
        for (const command of commands) {
          if (s.abort.signal.aborted) throw s.abort.signal.reason;
          const timeout=command==='G29'?this.timing.level:
            command==='G28'?this.timing.home:
            command==='M400'?15000:this.timing.query;
          let acknowledged;
          try { acknowledged=await this.exchange(s,command,timeout); }
          catch(error) {s.abort.abort(error);throw error;}
          if (!acknowledged) {
            const error=Error('No acknowledgement for '+command+'. Check the printer display before reconnecting.');
            s.abort.abort(error);
            throw error;
          }
        }
        if (action==='home' || action==='level') this.emit(s,{homed:true});
        if (action==='level' || action==='enableLevel') {
          const text=s.lastLevelingLines?.join('\n') || '';
          if (text) this.emit(s,{levelingReport:text,levelingSummary:summarizeLeveling(text)});
        }
        const messages={
          home:'Homing acknowledged; coordinates read from the printer. Next inspect or run bed leveling.',
          level:'Bed mesh probing completed and enabled. Inspect the report below, then save to EEPROM if desired.',
          enableLevel:'Bed leveling mesh enabled (M420 S1).',
          saveSettings:'Current mesh and Z-offset saved to printer EEPROM (M500).',
          off:'Cooldown commands acknowledged (heaters and fan off). Parts remain hot while cooling.',
          extrude:'5 mm extrusion completed. Look for a continuous strand from the nozzle.',
          nozzle:'Nozzle target set to 200°C. Watch the actual temperature rise.',
          bed:'Bed target set to 60°C.',
        };
        this.emit(s,{actionMessage:messages[action]});
      });
    } finally {
      if (this.session===s) this.emit(s,{preparing:false,preparingAction:null});
    }
  }
  async startPrint(job,{idle=false,probeChecked=false}={}) {
    const s=this.session;
    if (!s || !s.open || s.abort.signal.aborted) throw Error('Connect the printer first.');
    if (!idle) throw Error('Confirm the printer is idle before starting a print.');
    if (!probeChecked) throw Error('Confirm the bed is clear and the probe self-test passed before printing.');
    if (s.status.state!=='connected' || Date.now()-s.status.updated>this.timing.stale)
      throw Error('Wait for fresh temperature readings before starting a print.');
    if (!/^Marlin\b/i.test(s.status.firmware)) throw Error('Printing requires the identified Marlin firmware.');
    if (s.status.preparing || s.print?.active) throw Error('Wait for the current action or print to finish.');
    const compiled=compilePrintJob(job.gcode);
    const p={
      active:true,
      name:job.name,
      label:job.label || job.name,
      steps:compiled.steps,
      totalLayers:compiled.totalLayers,
      index:0,
      pauseRequested:false,
      cancelRequested:false,
      resumeResolve:null,
      startedAt:Date.now(),
      pos:{x:10,y:10,z:5},
      relativeXYZ:false,
      homedInJob:false,
      parkedPos:null,
    };
    s.print=p;
    s.liveCommands=[];
    this.emit(s,{
      print:{
        state:'heating',name:p.name,label:p.label,index:0,total:p.steps.length,
        percent:0,layer:0,totalLayers:p.totalLayers,line:p.steps[0]?.line || 1,
        startedAt:p.startedAt,message:'Starting '+p.label+'… Stay with the printer.'
      },
      actionMessage:'Starting '+p.label+'. Watch probe contact and first-layer adhesion.'
    });
    p.task=this.runPrint(s,p);
    await p.task;
  }
  pausePrint() {
    const s=this.session, p=s?.print;
    if (!p || !p.active || p.cancelRequested) return;
    if (s.status.print?.state==='paused' || p.pauseRequested) return;
    p.pauseRequested=true;
    this.emit(s,{print:{...s.status.print,state:'pausing',message:'Pausing after current move and parking head…'}});
  }
  resumePrint() {
    const s=this.session, p=s?.print;
    if (!p || !p.active || s.status.print?.state!=='paused') return;
    p.pauseRequested=false;
    this.emit(s,{print:{...s.status.print,state:'resuming',message:'Returning to print position…'}});
    if (p.resumeResolve) { const r=p.resumeResolve; p.resumeResolve=null; r(); }
  }
  async cancelPrint() {
    const s=this.session, p=s?.print;
    if (!p || !p.active || p.cancelRequested) return;
    p.cancelRequested=true;
    p.pauseRequested=false;
    this.emit(s,{print:{...s.status.print,state:'canceling',message:'Canceling print, turning heaters off and parking head…'}});
    if (s.pending && /^M1(?:09|90)\b/.test(s.pending.command)) {
      try { await this.writeRaw(s,'M108\n'); } catch {}
    }
    if (p.resumeResolve) { const r=p.resumeResolve; p.resumeResolve=null; r(); }
  }
  async runPrint(s,p) {
    const signal=s.abort.signal;
    let lastPoll=Date.now();
    const updateProgress=(state,message)=>{
      const pct=p.steps.length?Math.round((p.index/p.steps.length)*100):100;
      const cur=p.steps[Math.min(p.index,p.steps.length-1)];
      this.emit(s,{
        print:{
          state,name:p.name,label:p.label,index:p.index,total:p.steps.length,
          percent:pct,layer:cur?.layer || 0,totalLayers:p.totalLayers,
          line:cur?.line || 0,startedAt:p.startedAt,message
        }
      });
    };
    const sendPrintCmd=async(command,timeout)=>{
      const ok=await this.enqueue(s,()=>this.exchange(s,command,timeout,true));
      if (!ok) throw Error('No acknowledgement for print command: '+command);
    };
    try {
      while (p.index<p.steps.length) {
        if (signal.aborted) throw signal.reason;
        if (p.cancelRequested) break;
        // Drain any queued live Z-offset babystep commands.
        while (s.liveCommands.length && !p.cancelRequested) {
          const item=s.liveCommands.shift();
          await sendPrintCmd(item.command,this.timing.query);
          const next=Math.round((s.status.sessionZAdjust+item.delta)*100)/100;
          this.emit(s,{
            sessionZAdjust:next,
            actionMessage:'Applied live Z babystep ('+(item.delta>0?'+':'')+item.delta.toFixed(2)+' mm; session '+(next>=0?'+':'')+next.toFixed(2)+' mm).'
          });
        }
        // Handle Pause request cleanly between commands.
        if (p.pauseRequested && !p.cancelRequested) {
          p.parkedPos={...p.pos};
          const parkSeq=p.homedInJob?
            ['M400','G91','M83','G1 E-4.000 F1800','G0 Z10.000 F900','G90','G0 X10.000 Y240.000 F3000']:
            ['M400'];
          for (const c of parkSeq) await sendPrintCmd(c,this.timing.move);
          updateProgress('paused','Paused and parked. Resume when ready, or Cancel / Cooldown.');
          await new Promise((resolve,reject)=>{
            const onAbort=()=>reject(signal.reason);
            signal.addEventListener('abort',onAbort,{once:true});
            p.resumeResolve=()=>{signal.removeEventListener('abort',onAbort);resolve();};
          });
          if (p.cancelRequested) break;
          if (p.homedInJob && p.parkedPos) {
            const resumeSeq=[
              'G90',
              'G0 X'+p.parkedPos.x.toFixed(3)+' Y'+p.parkedPos.y.toFixed(3)+' F3000',
              'G0 Z'+p.parkedPos.z.toFixed(3)+' F900',
              'M83',
              'G1 E4.000 F1800',
            ];
            for (const c of resumeSeq) await sendPrintCmd(c,this.timing.move);
          }
          updateProgress('printing','Resumed '+p.label+'.');
        }
        const step=p.steps[p.index];
        const code=step.command.split(/\s+/)[0].toUpperCase();
        const phase=code==='M109' || code==='M190'?'heating':code==='G28'?'homing':'printing';
        const phaseMsg=code==='M190'?'Waiting for bed temperature…':
          code==='M109'?'Waiting for nozzle temperature…':
          code==='G28'?'Homing XYZ before print…':
          step.layer?'Printing layer '+step.layer+' of '+p.totalLayers+'…':'Preparing toolpath…';
        updateProgress(phase,phaseMsg);
        const timeout=code==='M109' || code==='M190'?this.timing.heat:
          code==='G28'?this.timing.home:this.timing.move;
        await sendPrintCmd(step.command,timeout);
        if (code==='G91') p.relativeXYZ=true;
        else if (code==='G90') p.relativeXYZ=false;
        else if (code==='G28') { p.homedInJob=true; this.emit(s,{homed:true}); }
        parseCoords(step.command,p.pos,p.relativeXYZ);
        ++p.index;
        // Keep temperatures fresh during long prints without timing out on full planner buffers.
        const printPollMs=Math.max(5000,this.timing.poll);
        if (!p.cancelRequested && !p.pauseRequested && Date.now()-lastPoll>=printPollMs) {
          lastPoll=Date.now();
          await this.enqueue(s,()=>this.exchange(s,'M105',this.timing.move));
        }
      }
      if (p.cancelRequested) {
        const cancelSeq=['M104 S0','M140 S0','M107'];
        if (p.homedInJob) {
          cancelSeq.push('G91','M83','G1 E-4.000 F1800','G0 Z15.000 F900','G90','G0 X10.000 Y240.000 F3000','M82','M84');
        }
        for (const c of cancelSeq) {
          if (signal.aborted) break;
          try { await this.enqueue(s,()=>this.exchange(s,c,this.timing.move,true)); } catch {}
        }
        p.active=false;
        updateProgress('canceled','Print canceled. Heaters off and head parked.');
        this.emit(s,{actionMessage:'Print canceled. Heaters off and head parked.'});
      } else {
        p.active=false;
        updateProgress('completed','Print completed! Heaters off and bed presented.');
        this.emit(s,{actionMessage:p.label+' completed. Wait for the bed to cool slightly before removing the print.'});
      }
    } catch(error) {
      p.active=false;
      const cur=p.steps[Math.min(p.index,p.steps.length-1)];
      const detail=error.message+(cur?' (at cmd '+(p.index+1)+'/'+p.steps.length+': '+cur.command+')':'');
      this.note(s,'Print failed: '+detail);
      updateProgress('failed','Print stopped: '+detail);
      this.emit(s,{actionMessage:'Print stopped: '+detail});
      if (!signal.aborted) s.abort.abort(Error(detail));
    }
  }
  async query(s,command) {
    if (!['M115','M105','M114','M851'].includes(command)) throw Error('Unsupported printer query');
    return this.enqueue(s,()=>this.exchange(s,command));
  }
  async exchange(s,command,timeout=this.timing.query,fromPrint=false) {
    const allowed=[
      'M115','M105','M114','M420 V','M420 S1','M851','M500',
      'G28','G29','M104 S200','M140 S60','M104 S0','M140 S0','M107',
      'G21','M200 D0','M83','G1 E5 F120','M400','M82',
      'M290 Z-0.05','M290 Z0.05',
    ];
    if (fromPrint) validatePrintCommand(command,true);
    else if (!allowed.includes(command)) throw Error('Unsupported printer command');
    const signal=s.abort.signal;
    if (signal.aborted) throw signal.reason;
    s.pending={command,received:!['M115','M105','M114','M420 V','M851'].includes(command),done:false,lines:[],wake:null,keepAlive:null};
    const writer=s.port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(command+'\n'));
    } finally {writer.releaseLock();}
    if (!s.pending.done) {
      await new Promise((resolve,reject)=>{
        if (signal.aborted) return reject(signal.reason);
        const onAbort=()=>{clearTimeout(timer);if(s.pending){s.pending.wake=null;s.pending.keepAlive=null;}reject(signal.reason);};
        const finish=()=>{signal.removeEventListener('abort',onAbort);clearTimeout(timer);if(s.pending){s.pending.wake=null;s.pending.keepAlive=null;}resolve();};
        let timer=setTimeout(finish,timeout);
        s.pending.keepAlive=()=>{clearTimeout(timer);timer=setTimeout(finish,timeout);};
        signal.addEventListener('abort',onAbort,{once:true});
        s.pending.wake=finish;
        if (s.pending.done) finish();
      });
    }
    if (command==='M420 V') s.lastLevelingLines=s.pending.lines;
    const failure=s.pending.error;
    const result=s.pending.done && s.pending.received;
    s.pending=null;
    if (failure) throw Error(failure);
    return result;
  }
}
