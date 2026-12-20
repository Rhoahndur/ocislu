export function gestures(canvas,camera,redraw,pick) {
  const points=new Map();
  let drag=false,pan=false,origin=null;
  const distance=()=>{
    const [a,b]=points.values();
    return Math.hypot(a[0]-b[0],a[1]-b[1]);
  };
  function local(e) {
    const r=canvas.getBoundingClientRect();
    return [e.clientX-r.left,e.clientY-r.top];
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    points.set(e.pointerId,local(e));
    if (points.size===1) {
      origin=local(e);
      pan=e.shiftKey || e.button!==0;
      drag=false;
    } else drag=true;
  };
  canvas.onpointermove=e=>{
    if (!points.has(e.pointerId)) return;
    const [x,y]=local(e), [ox,oy]=points.get(e.pointerId);
    if (!drag && Math.hypot(x-origin[0],y-origin[1])<3) return;
    drag=true;
    const previous=points.size===2?distance():0;
    points.set(e.pointerId,[x,y]);
    if (points.size===2) {
      const [a,b]=points.values();
      if (previous>1) camera.magnify(distance()/previous,(a[0]+b[0])/2,(a[1]+b[1])/2);
    } else if (pan || e.shiftKey) {
      camera.pan[0]+=x-ox;
      camera.pan[1]+=y-oy;
    } else camera.rotate(x-ox,y-oy);
    redraw();
  };
  canvas.onpointerup=e=>{
    points.delete(e.pointerId);
    if (!drag && !points.size && e.button===0) pick(...local(e));
  };
  canvas.onlostpointercapture=canvas.onpointercancel=e=>points.delete(e.pointerId);
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    const dy=e.deltaY*(e.deltaMode===1?16:1);
    camera.magnify(Math.exp(-dy*(e.ctrlKey?.009:.002)),...local(e));
    redraw();
  },{passive:false});
}
