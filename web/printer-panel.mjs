import {PrinterConnection} from './printer.mjs';
import {$,put} from './inspector.mjs';

export function setupPrinter() {
  const serial=globalThis.navigator?.serial;
  let latest;
  function prepButtons() {
    const fresh=latest?.state==='connected' && Date.now()-latest.updated<8000;
    const idle=$('printerIdle').checked;
    const busy=!!latest?.preparing;
    $('heatNozzle').disabled=$('heatBed').disabled=!fresh || !idle || busy;
    $('homePrinter').disabled=!fresh || !idle || busy || !$('probeChecked').checked;
    $('heatersOff').disabled=!connection.session?.open || busy || latest?.state==='closing';
    const temp=latest?.nozzle;
    $('extrudeTest').disabled=!fresh || !idle || busy || !$('nozzleClear').checked ||
      !temp || temp.actual<190 || temp.actual>225 || temp.target<190 || temp.target>225;
  }
  const connection=new PrinterConnection(serial,status=>{
    latest=status;
    if (status.state==='opening') {
      $('nozzleClear').checked=false;
      $('probeChecked').checked=false;
    }
    put('printerState',status.message);
    put('printerFirmware',status.firmware || '—');
    const position=status.position;
    put('printerPosition',position?['x','y','z'].map(k=>k.toUpperCase()+' '+position[k].toFixed(2)).join(' · ')+' mm':'—');
    put('printerHomed',status.homed?'Homed during this connection':'Home XYZ to establish position');
    for (const [key,id] of [['nozzle','printerNozzle'],['bed','printerBed']]) {
      const reading=status[key];
      put(id,reading?reading.actual.toFixed(1)+' °C / '+reading.target.toFixed(0)+' °C':'—');
    }
    const active=status.state!=='disconnected';
    $('printerStart').disabled=active || !serial;
    $('printerStop').disabled=!active || status.state==='closing';
    put('connectPrinter',active?'Printer · '+(status.state==='connected'?'Live':status.state==='stale'?'Stale':'Connecting'):'Connect Printer');
    $('printerReadings').style.opacity=status.state==='connected'?'1':'.55';
    prepButtons();
    if (status.preparing) put('prepState',status.preparingAction==='home'?'Homing XYZ. Watch the probe; use the physical power switch if movement is wrong.':'Sending preparation commands…');
    else if (status.actionMessage) put('prepState',status.actionMessage);
    else if (status.state==='connected') put('prepState','Heat the nozzle, then test extrusion when it reaches 190–225°C.');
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
  for (const [id,action] of [['heatNozzle','nozzle'],['heatBed','bed'],['heatersOff','off'],['extrudeTest','extrude'],['homePrinter','home']]) {
    $(id).onclick=()=>connection.prepare(action,{idle:$('printerIdle').checked,clearance:$('nozzleClear').checked,probeChecked:$('probeChecked').checked})
      .catch(e=>put('prepState',e.message));
  }
  prepButtons();
}
