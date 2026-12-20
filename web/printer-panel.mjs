import {PrinterConnection} from './printer.mjs';
import {firstLayerTestJob,sundaiPrintJob} from './print-jobs.mjs';
import {$,put} from './inspector.mjs';

export function setupPrinter(onPreviewJob,onPrintSync) {
  const serial=globalThis.navigator?.serial;
  let latest, wakeLock=null;
  function currentJob(kind) {
    const useMesh=$('useBedMesh').checked;
    return kind==='first-layer'?firstLayerTestJob({useMesh}):sundaiPrintJob({useMesh});
  }
  function saveGcode(job) {
    const url=URL.createObjectURL(new Blob([job.gcode],{type:'text/plain'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=job.name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  }
  async function syncWakeLock(active) {
    const api=globalThis.navigator?.wakeLock;
    if (!api) return;
    if (active && !wakeLock) {
      try {
        wakeLock=await api.request('screen');
        wakeLock.addEventListener?.('release',()=>{wakeLock=null;});
        put('wakeState','Wake lock active: keeping Mac screen awake during USB print. Keep the lid open.');
      } catch {
        put('wakeState','Could not acquire wake lock. Keep this tab visible and the Mac awake during USB printing.');
      }
    } else if (!active && wakeLock) {
      const lock=wakeLock; wakeLock=null;
      try { await lock.release(); } catch {}
      put('wakeState','USB prints keep the screen awake while the lid stays open. For lid-closed printing, use Save .gcode on an SD card.');
    }
  }
  document.addEventListener('visibilitychange',()=>{
    const st=latest?.print?.state || '';
    if (!document.hidden && ['heating','homing','printing','pausing','paused','resuming'].includes(st)) {
      syncWakeLock(true);
    }
  });
  function prepButtons() {
    const open=!!connection.session?.open;
    const fresh=latest?.state==='connected' && Date.now()-latest.updated<8000;
    const idle=$('printerIdle').checked;
    const probe=$('probeChecked').checked;
    const busy=!!latest?.preparing;
    const printState=latest?.print?.state || '';
    const printing=['heating','homing','printing','pausing','paused','resuming','canceling'].includes(printState);
    const paused=printState==='paused';
    const closing=latest?.state==='closing';

    $('heatNozzle').disabled=$('heatBed').disabled=!fresh || !idle || busy || printing;
    $('readLeveling').disabled=!fresh || busy || printing;
    $('homePrinter').disabled=$('autoLevel').disabled=!fresh || !idle || busy || printing || !probe;
    $('enableLeveling').disabled=$('saveSettings').disabled=!fresh || !idle || busy || printing;
    $('heatersOff').disabled=!open || busy || closing || (printing && !paused);
    const temp=latest?.nozzle;
    $('extrudeTest').disabled=!fresh || !idle || busy || printing || !$('nozzleClear').checked ||
      !temp || temp.actual<190 || temp.actual>225 || temp.target<190 || temp.target>225;

    const zAdj=latest?.sessionZAdjust || 0;
    const canZ=fresh && !busy && !closing && (!printing || ['printing','paused'].includes(printState));
    $('zCloser').disabled=!canZ || zAdj<=-0.99;
    $('zHigher').disabled=!canZ || zAdj>=0.99;

    $('printFirstLayer').disabled=$('printSundai').disabled=!fresh || !idle || !probe || busy || printing;
    $('pausePrint').disabled=!['heating','homing','printing'].includes(printState);
    $('resumePrint').disabled=!paused;
    $('cancelPrint').disabled=!['heating','homing','printing','pausing','paused','resuming'].includes(printState);
    $('emergencyStop').disabled=!open || closing;
    syncWakeLock(printing);
  }
  const connection=new PrinterConnection(serial,status=>{
    latest=status;
    if (status.state==='opening') {
      $('nozzleClear').checked=false;
      $('probeChecked').checked=false;
    }
    put('printerState',status.message);
    put('printerFirmware',status.firmware || '—');
    if (status.log?.length) put('printerLog',status.log.join('\n'));
    put('levelingReport',status.levelingReport || 'No report read during this connection.');
    put('levelingSummary',status.levelingSummary || 'Read bed leveling to inspect the current mesh and Z-offset.');
    const zParts=[];
    if (status.zOffset!==null && status.zOffset!==undefined) zParts.push('M851 Z '+status.zOffset.toFixed(2)+' mm');
    if (status.sessionZAdjust) zParts.push('session '+(status.sessionZAdjust>0?'+':'')+status.sessionZAdjust.toFixed(2)+' mm');
    put('printerZOffset',zParts.length?zParts.join(' · '):'—');
    const position=status.position;
    put('printerPosition',position?['x','y','z'].map(k=>k.toUpperCase()+' '+position[k].toFixed(2)).join(' · ')+' mm':'—');
    put('printerHomed',status.homed?'Homed during this connection':'Home XYZ to establish position');
    for (const [key,id] of [['nozzle','printerNozzle'],['bed','printerBed']]) {
      const reading=status[key];
      put(id,reading?reading.actual.toFixed(1)+' °C / '+reading.target.toFixed(0)+' °C':'—');
    }
    const p=status.print;
    if (p) {
      put('printJobName',p.label);
      const layerText=p.layer?'Layer '+p.layer+'/'+p.totalLayers+' · ':'';
      put('printStats',layerText+p.percent+'% · '+p.index+'/'+p.total);
      $('printProgress').value=p.percent;
      put('printPhase',p.message);
      if (onPrintSync && p.line && ['heating','homing','printing','pausing','paused','resuming','completed'].includes(p.state)) {
        onPrintSync(p.name,p.line,p.state);
      }
    } else {
      put('printJobName','No active USB print');
      put('printStats','Idle');
      $('printProgress').value=0;
      put('printPhase','Start the first-layer test first, inspect adhesion, then print the SundAI stencil.');
    }
    const active=status.state!=='disconnected';
    $('printerStart').disabled=active || !serial;
    $('printerStop').disabled=!active || status.state==='closing';
    const badge=p && ['heating','homing','printing','paused'].includes(p.state)?
      'Printing '+p.percent+'%':status.state==='connected'?'Live':status.state==='stale'?'Stale':'Connecting';
    put('connectPrinter',active?'Printer · '+badge:'Connect Printer');
    $('printerReadings').style.opacity=status.state==='connected'?'1':'.55';
    prepButtons();
    if (status.preparing) {
      put('prepState',status.preparingAction==='home'?'Homing XYZ. Watch the probe; use the physical power switch if movement is wrong.':
        status.preparingAction==='level'?'Probing bed mesh (G29). Watch the probe; keep the power switch accessible.':
        'Sending command to printer…');
    } else if (status.actionMessage) put('prepState',status.actionMessage);
    else if (status.state==='connected') put('prepState','Ready. Inspect leveling, test extrusion if needed, or start the first-layer test.');
    else put('prepState','Preparation unavailable until fresh temperatures are received.');
  });
  $('connectPrinter').onclick=()=>$('printerDialog').showModal();
  $('printerClose').onclick=()=>$('printerDialog').close();
  $('printerStart').disabled=!serial;
  if (!serial) put('printerState','Web Serial is unavailable here. Use desktop Chrome, or enable Web Serial in your browser.');
  $('printerStart').onclick=()=>{
    if (!$('printerIdle').checked) {
      put('printerState','Confirm that the printer is idle before connecting. Opening USB can reset its controller.');
      return;
    }
    connection.connect().catch(e=>put('printerState',e.message));
  };
  $('printerStop').disabled=true;
  $('printerStop').onclick=()=>connection.disconnect();
  $('probeChecked').onchange=$('nozzleClear').onchange=$('printerIdle').onchange=prepButtons;
  for (const [id,action] of [
    ['heatNozzle','nozzle'],
    ['heatBed','bed'],
    ['heatersOff','off'],
    ['extrudeTest','extrude'],
    ['homePrinter','home'],
    ['autoLevel','level'],
    ['enableLeveling','enableLevel'],
    ['saveSettings','saveSettings'],
  ]) {
    $(id).onclick=()=>connection.prepare(action,{
      idle:$('printerIdle').checked,
      clearance:$('nozzleClear').checked,
      probeChecked:$('probeChecked').checked
    }).catch(e=>put('prepState',e.message));
  }
  $('readLeveling').onclick=()=>connection.inspectLeveling().catch(e=>put('prepState',e.message));
  $('zCloser').onclick=()=>connection.adjustZOffset(-0.05).catch(e=>put('prepState',e.message));
  $('zHigher').onclick=()=>connection.adjustZOffset(0.05).catch(e=>put('prepState',e.message));

  $('previewFirstLayer').onclick=()=>{
    const job=currentJob('first-layer');
    if (onPreviewJob) { $('printerDialog').close(); onPreviewJob(job.gcode,job.name); }
  };
  $('previewSundai').onclick=()=>{
    const job=currentJob('sundai');
    if (onPreviewJob) { $('printerDialog').close(); onPreviewJob(job.gcode,job.name); }
  };
  $('downloadFirstLayer').onclick=()=>saveGcode(currentJob('first-layer'));
  $('downloadSundai').onclick=()=>saveGcode(currentJob('sundai'));
  $('printFirstLayer').onclick=()=>{
    const job=currentJob('first-layer');
    if (onPreviewJob) onPreviewJob(job.gcode,job.name,{live:true});
    connection.startPrint(job,{idle:$('printerIdle').checked,probeChecked:$('probeChecked').checked})
      .catch(e=>put('printPhase',e.message));
  };
  $('printSundai').onclick=()=>{
    const job=currentJob('sundai');
    if (onPreviewJob) onPreviewJob(job.gcode,job.name,{live:true});
    connection.startPrint(job,{idle:$('printerIdle').checked,probeChecked:$('probeChecked').checked})
      .catch(e=>put('printPhase',e.message));
  };
  $('pausePrint').onclick=()=>connection.pausePrint();
  $('resumePrint').onclick=()=>connection.resumePrint();
  $('cancelPrint').onclick=()=>connection.cancelPrint().catch(e=>put('printPhase',e.message));
  $('emergencyStop').onclick=()=>connection.emergencyStop().catch(e=>put('printerState',e.message));
  prepButtons();
}
