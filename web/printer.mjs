// Browser transport for the verified CR-10 V2 firmware. Command allowlist is
// intentionally independent of the imported G-code and playback controls.
export function printerReport(line) {
  const firmware=line.match(/FIRMWARE_NAME:\s*(.*?)(?:\s+(?:SOURCE_CODE_URL|PROTOCOL_VERSION|MACHINE_TYPE|UUID):|$)/i)?.[1];
  const temperature=key=> {
    const m=line.match(new RegExp('(?:^|\\s)'+key+':\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\/\\s*(-?\\d+(?:\\.\\d+)?)'));
    return m ? {actual:Number(m[1]),target:Number(m[2])} : null;
  };
  const xyz=line.match(/^(?:ok\s+)?X:\s*(-?\d+(?:\.\d+)?)\s+Y:\s*(-?\d+(?:\.\d+)?)\s+Z:\s*(-?\d+(?:\.\d+)?)/);
  const position=xyz?{x:Number(xyz[1]),y:Number(xyz[2]),z:Number(xyz[3])}:null;
  return {firmware, position, nozzle:temperature('T0?'), bed:temperature('B')};
}

function printerDelay(ms,signal) {
  return new Promise((resolve,reject)=>{
    if (signal.aborted) return reject(signal.reason);
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}

export class PrinterConnection {
  constructor(serial,onUpdate,timing={}) {
    this.serial=serial;
    this.update=onUpdate;
    this.timing={settle:15000,startup:90000,quiet:1500,query:5000,home:120000,poll:2000,stale:8000,...timing};
    this.session=null;
  }
  emit(s,values) {
    Object.assign(s.status,values);
    if (this.session===s) this.update({...s.status});
  }
  async connect() {
    if (this.session) return;
    if (!this.serial) throw Error('Use a desktop browser with Web Serial enabled, such as Chrome. Ocislu can still replay files here.');
    const s={abort:new AbortController(),status:{state:'choosing',firmware:'',nozzle:null,bed:null,updated:0,position:null,homed:false},manual:false};
    s.queue=Promise.resolve();
    this.session=s;
    this.emit(s,{message:'Choose the printer USB serial port.'});
    s.run=this.run(s);
    await s.run;
  }
  async disconnect() {
    const s=this.session;
    if (!s) return;
    s.manual=true;
    this.emit(s,{state:'closing',message:'Disconnecting…'});
    s.abort.abort(Error('Disconnected'));
    await s.run;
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
      this.emit(s,{state:'disconnected',message:s.failure || 'Disconnected',nozzle:null,bed:null,updated:0,position:null,homed:false});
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
        if (/^(?:Error:|!!|echo:.*(?:cold extrusion prevented|too long extrusion prevented))/i.test(line)) {
          if (s.pending) {s.pending.error=line.slice(0,180);s.pending.done=true;}
          else throw Error('Printer reported '+line.slice(0,180));
        }
        const report=printerReport(line);
        if (s.pending?.command==='M115' && report.firmware) {
          this.emit(s,{firmware:report.firmware.slice(0,160)});
          s.pending.received=true;
        }
        if (s.pending?.command==='M105' && report.nozzle && report.bed) {
          this.emit(s,{nozzle:report.nozzle,bed:report.bed,updated:Date.now()});
          s.pending.received=true;
        }
        if (s.pending?.command==='M114' && report.position) {
          this.emit(s,{position:report.position});
          s.pending.received=true;
        }
        // Wait for the matching report and its acknowledgement. This prevents a
        // late acknowledgement from being consumed as the next query's reply.
        if (/^ok(?:\s|$)/i.test(line) && s.pending?.received) s.pending.done=true;
      }
    }
  }
  enqueue(s,task) {
    const result=s.queue.then(task);
    s.queue=result.catch(()=>{});
    return result;
  }
  async prepare(action,{idle=false,clearance=false,probeChecked=false}={}) {
    const s=this.session;
    if (!s || !s.open || s.abort.signal.aborted) throw Error('Connect the printer first.');
    if (!['nozzle','bed','off','extrude','home'].includes(action)) throw Error('Unknown preparation action');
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
        if (action==='home') {
          if (!probeChecked) throw Error('Confirm the bed is clear and the probe self-test passed before homing.');
          this.emit(s,{position:null,homed:false,actionMessage:'Homing XYZ. Watch the probe and keep the power switch accessible.'});
        }
        if (action==='extrude') {
          if (!clearance) throw Error('Check that the nozzle is clear of the bed.');
          const t=s.status.nozzle;
          if (!t || t.actual<190 || t.actual>225 || t.target<190 || t.target>225)
            throw Error('Wait until the nozzle reaches 190–225°C with a PLA temperature target.');
        }
        const commands={
          home:['G28','M114','M105'],
          nozzle:['M104 S200'],
          bed:['M140 S60'],
          off:['M104 S0','M140 S0'],
          extrude:['G21','M200 D0','M83','G1 E5 F120','M400','M82'],
        }[action];
        for (const command of commands) {
          if (s.abort.signal.aborted) throw s.abort.signal.reason;
          let acknowledged;
          try { acknowledged=await this.exchange(s,command,command==='G28'?this.timing.home:command==='M400'?15000:this.timing.query); }
          catch(error) {s.abort.abort(error);throw error;}
          if (!acknowledged) {
            const error=Error('No acknowledgement for '+command+'. Check the printer display before reconnecting.');
            s.abort.abort(error);
            throw error;
          }
        }
        if (action==='home') this.emit(s,{homed:true});
        this.emit(s,{actionMessage:action==='home'?'Homing acknowledged; coordinates read from the printer. Next check bed leveling.':
          action==='off'?'Heater-off commands acknowledged. Parts remain hot while cooling.':
          action==='extrude'?'5 mm extrusion completed. Look for a continuous strand from the nozzle.':
          action==='nozzle'?'Nozzle target set to 200°C. Watch the actual temperature rise.':'Bed target set to 60°C.'});
      });
    } finally {
      if (this.session===s) this.emit(s,{preparing:false,preparingAction:null});
    }
  }
  async query(s,command) {
    if (!['M115','M105','M114'].includes(command)) throw Error('Unsupported printer query');
    return this.enqueue(s,()=>this.exchange(s,command));
  }
  async exchange(s,command,timeout=this.timing.query) {
    const allowed=['M115','M105','M114','G28','M104 S200','M140 S60','M104 S0','M140 S0',
      'G21','M200 D0','M83','G1 E5 F120','M400','M82'];
    if (!allowed.includes(command)) throw Error('Unsupported printer command');
    const signal=s.abort.signal;
    if (signal.aborted) throw signal.reason;
    s.pending={command,received:!['M115','M105','M114'].includes(command),done:false};
    const writer=s.port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(command+'\n'));
    } finally {writer.releaseLock();}
    const began=Date.now();
    while (!s.pending.done && Date.now()-began<timeout) {
      await printerDelay(Math.min(50,this.timing.query/4),signal);
    }
    const failure=s.pending.error;
    const result=s.pending.done && s.pending.received;
    s.pending=null;
    if (failure) throw Error(failure);
    return result;
  }
}
