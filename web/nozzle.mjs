// Screen-space lathed tip. Constant apparent size keeps the cursor visible
// when inspecting tiny layers or fitting an entire build plate.
export function drawNozzle(ctx,cam,point) {
  const [x,y]=cam.project(point);
  const tilt=Math.sin(cam.pitch), lift=Math.cos(cam.pitch);
  ctx.save();
  ctx.translate(x,y);
  const glow=ctx.createRadialGradient(0,0,1,0,0,18);
  glow.addColorStop(0,'#ffe696c0'); glow.addColorStop(1,'#ffad3000');
  ctx.fillStyle=glow; ctx.fillRect(-18,-18,36,36);
  ctx.lineWidth=1.4;
  ctx.strokeStyle='#ffde80';
  ctx.beginPath(); ctx.ellipse(0,0,10,Math.max(3,tilt*10),0,0,Math.PI*2); ctx.stroke();
  if (lift<.2) {
    ctx.fillStyle='#ffc24c';
    ctx.beginPath(); ctx.arc(0,0,3.3,0,Math.PI*2); ctx.fill();
    ctx.restore();
    return;
  }
  function section(z0,z1,r0,r1,colors,top) {
    const y0=-z0*lift,y1=-z1*lift,r=Math.max(r0,r1);
    const g=ctx.createLinearGradient(-r,0,r,0);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    ctx.fillStyle=g;
    ctx.beginPath();
    ctx.ellipse(0,y0,r0,tilt*r0,0,0,Math.PI);
    ctx.lineTo(-r1,y1);
    ctx.ellipse(0,y1,r1,tilt*r1,0,Math.PI,Math.PI*2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle=top;
    ctx.beginPath(); ctx.ellipse(0,y1,r1,tilt*r1,0,0,Math.PI*2); ctx.fill();
  }
  const gold=['#c6842b','#ffe6a4','#ffcb62','#e99d36','#955317','#ffcd6c'];
  const steel=['#657586','#d4e0eb','#919fae','#4c5968','#35424e','#a4b1bc'];
  section(1,4,1.5,2.3,gold,'#fff4b8');
  section(4,15,2.3,9,gold,'#ffc763');
  section(15,17,9,9,steel,'#c2ced7');
  section(17,21,9,14,gold,'#ffdc7b');
  section(21,31,14,14,['#cd8328','#ffe087','#ffe087','#f6af3b','#f6af3b','#9f641d','#b97324'],'#ffda73');
  section(31,33,14,12,gold,'#ffe295');
  for (let i=0;i<5;i++) section(33+i*3,36+i*3,8.5,8,steel,'#263544');
  section(48,49,8,7.5,steel,'#afbdc9');
  section(49,49,4,4,steel,'#2a3740');
  ctx.restore();
}

export function drawAxes(ctx,cam) {
  const names=['X','Y','Z'], colors=['#ff8487','#7fe3a4','#78afff'];
  ctx.save();
  ctx.font='600 10px ui-monospace, monospace';
  ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.lineWidth=1.6;
  for (const k of [0,1,2].sort((a,b)=>cam.eye[a]-cam.eye[b])) {
    const dx=cam.right[k],dy=-cam.up[k];
    ctx.strokeStyle=ctx.fillStyle=colors[k];
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(dx*27,dy*27); ctx.stroke();
    if (Math.hypot(dx,dy)>.2) ctx.fillText(names[k],dx*37,dy*37);
  }
  ctx.fillStyle='#e1eaf0';
  ctx.beginPath(); ctx.arc(0,0,2.6,0,Math.PI*2); ctx.fill();
  ctx.restore();
}
