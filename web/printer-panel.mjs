import {PrinterConnection} from './printer.mjs';
import {$,put} from './inspector.mjs';

export function setupPrinter() {
  const serial=globalThis.navigator?.serial;
  const connection=new PrinterConnection(serial,status=>{
    put('printerState',status.message);
    put('printerFirmware',status.firmware || '—');
    for (const [key,id] of [['nozzle','printerNozzle'],['bed','printerBed']]) {
      const reading=status[key];
      put(id,reading?reading.actual.toFixed(1)+' °C / '+reading.target.toFixed(0)+' °C':'—');
    }
    const active=status.state!=='disconnected';
    $('printerStart').disabled=active || !serial;
    $('printerStop').disabled=!active || status.state==='closing';
    put('connectPrinter',active?'Printer · '+(status.state==='connected'?'Live':status.state==='stale'?'Stale':'Connecting'):'Connect Printer');
    $('printerReadings').style.opacity=status.state==='connected'?'1':'.55';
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
}
