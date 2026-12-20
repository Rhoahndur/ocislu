import {sundaiSTL} from './sundai-stl.mjs';
import {setupPrinter} from './printer-panel.mjs';
import {Job,clamp,statistics} from './job.mjs';
import {Renderer} from './renderer.mjs';
import {Camera} from './camera.mjs';
import {drawNozzle,drawAxes} from './nozzle.mjs';
import {SourcePane} from './source.mjs';
import {Playback} from './playback.mjs';
import {samples} from './samples.mjs';
import {icon} from './icons.mjs';
import {gestures} from './gestures.mjs';
import {bedBox} from './checks.mjs';
import {$,put,pressed,fmt,checks,legend,inspect,summary} from './inspector.mjs';

function startApp(assets) {
  for (const el of document.querySelectorAll('[data-icon]')) el.replaceWith(icon(el.dataset.icon));
  const cam=new Camera();
  const scene=$('scene'), overlay=$('overlay');
  const ctx=overlay.getContext('2d');
  let renderer,job,playback,file,worker,sampleIndex=-1,preview=null;
  let livePrintName='',liveHorizonLine=0,liveActive=false,liveTick=0;
  let profile={dialect:'',enabled:false,x:220,y:220,z:250,origin:'corner'};
  const settings={color:0,travel:false,future:false,nozzle:true,hidden:0,selected:false};
  const source=new SourcePane($('source'),goLine);
  let sourceOverride=0,shown=0,frame=0,lastTick=0,lastUI=0,dpr=1;
  setupPrinter(
    (gcode,name,opts={})=>{
      livePrintName=opts.live?name:'';
      liveHorizonLine=opts.live?1:0;
      liveActive=!!opts.live;
      liveTick=0;
      if (opts.live) {
        settings.future=true;
        $('future').checked=true;
        settings.nozzle=true;
        $('nozzle').checked=true;
      }
      load(new File([gcode],name,{type:'text/plain'}));
    },
    (name,line,state)=>{
      livePrintName=name;
      liveHorizonLine=line;
      const streaming=['heating','homing','printing','pausing','resuming'].includes(state);
      liveActive=streaming;
      if (!streaming) liveTick=0;
      if (!job || !playback || worker || file?.name!==name) return;
      pause();
      playback.mode='stack';
      const clamped=clamp(line,1,job.lines);
      const horizon=job.instruction(job.byLine(clamped)).last;
      if (state==='completed') {
        playback.seek(job.count-1);
        sourceOverride=job.lines;
      } else if (playback.i>horizon) {
        playback.seek(horizon);
        sourceOverride=clamped;
      }
      schedule();
    },
    ()=>panel('printer')
  );
  const workerURL=URL.createObjectURL(new Blob([assets.worker],{type:'text/javascript'}));
  const binary=Uint8Array.from(atob(assets.wasm),c=>c.charCodeAt(0));
  let toastTimer;
  function toast(text) {
    clearTimeout(toastTimer);
    put('toast',text);
    $('toast').hidden=false;
    toastTimer=setTimeout(()=>$('toast').hidden=true,3000);
  }
  function error(message,title='Couldn’t open job') {
    put('errorTitle',title);
    put('reason',message);
    if (!$('error').open) $('error').showModal();
  }
  try { renderer=new Renderer(scene); }
  catch (e) { error(e.message,'Graphics unavailable'); return; }

  function schedule() {
    if (!frame) frame=requestAnimationFrame(paint);
  }
  function resize() {
    const {clientWidth:w,clientHeight:h}=$('stage');
    if (!w || !h) return;
    dpr=Math.min(window.devicePixelRatio || 1,2);
    cam.width=w; cam.height=h;
    for (const canvas of [scene,overlay]) {
      canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);
    shown=0;
    schedule();
  }
  resize();
  const resizeObserver=new ResizeObserver(resize);
  resizeObserver.observe($('stage'));
  window.addEventListener('resize',resize);
  scene.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    pause();
    toast('Graphics context lost. Waiting for the GPU…');
  });
  scene.addEventListener('webglcontextrestored',()=>{
    renderer=new Renderer(scene);
    if (preview || job) renderer.upload(preview || job);
    schedule();
  });

  function viewState() {
    const p=playback;
    return {...settings,playing:p.playing,first:p.first,last:p.last,i:p.i,fraction:p.fraction,bed:bedBox(profile)};
  }
  function paint(now) {
    frame=0;
    ctx.clearRect(0,0,cam.width,cam.height);
    if (preview) {
      renderer.draw(cam,{...settings,first:0,last:preview.count-1,i:preview.count-1,
        fraction:1,hidden:0,selected:false},dpr);
      return;
    }
    if (!job) return;
    const p=playback;
    let pacingLive=false;
    if (p.playing) {
      if (lastTick) p.advance(Math.min(.25,(now-lastTick)/1000));
      lastTick=now;
    } else if (liveActive && file?.name===livePrintName && liveHorizonLine) {
      const horizon=job.instruction(job.byLine(clamp(liveHorizonLine,1,job.lines))).last;
      if (p.i<horizon) {
        // Pace the 3D nozzle at 1x real commanded speed behind Marlin's ~16-move planner buffer.
        const maxLag=16;
        if (horizon-p.i>maxLag+4) {
          p.seek(horizon-maxLag);
          liveTick=now;
        } else if (liveTick) {
          const prevRate=p.rate;
          p.rate=1;
          p.advance(Math.min(.25,(now-liveTick)/1000));
          p.rate=prevRate;
          if (p.i>horizon) p.seek(horizon);
        }
        liveTick=now;
        sourceOverride=job.line(p.i);
        pacingLive=p.i<horizon;
      } else {
        liveTick=0;
      }
    }
    renderer.draw(cam,viewState(),dpr);
    if (settings.nozzle && p.mode!=='below') drawNozzle(ctx,cam,job.point(p.i,p.fraction));
    ctx.save();
    ctx.translate(cam.width-54,cam.height-48);
    drawAxes(ctx,cam);
    ctx.restore();
    pressed($('view3d'),!cam.top);
    pressed($('viewTop'),cam.top);
    if (!p.playing && !pacingLive || now-lastUI>=50) {
      lastUI=now;
      const line=sourceOverride || job.line(p.i);
      inspect(p,settings,line);
      if (line!==shown && !$('inspect').hidden) {
        shown=line;
        source.show(line).catch(()=>toast('Cannot read source. Reopen this file.'));
      }
    }
    if (p.playing || pacingLive) schedule();
  }
  function pause() {
    if (playback) playback.playing=false;
    lastTick=0;
    schedule();
  }
  function interact(action) {
    if (!job || worker) return;
    pause();
    settings.selected=false;
    sourceOverride=0;
    action(playback);
    schedule();
  }
  function reveal(i) {
    if (playback.mode==='below' || i<playback.start || i>playback.end) playback.mode='stack';
    playback.seek(i);
    settings.selected=true;
    if (job.kind(i)!==1 && !settings.travel) {
      settings.travel=true;
      $('travel').checked=true;
    }
    settings.hidden &= ~(1<<job.feature(i));
    legend(job,settings,schedule);
  }
  function goLine(line) {
    interact(()=>{
      line=clamp(line,1,job.lines);
      reveal(job.instruction(job.byLine(line)).last);
      sourceOverride=line;
      panel(false);
    });
  }
  function panel(tab) {
    const mode=tab===true?'checks':tab===false?'inspect':tab;
    $('inspect').hidden=mode!=='inspect';
    $('checks').hidden=mode!=='checks';
    $('printerPanel').hidden=mode!=='printer';
    pressed($('inspectTab'),mode==='inspect');
    pressed($('checksTab'),mode==='checks');
    pressed($('printerTab'),mode==='printer');
    shown=0;
    schedule();
  }
  $('inspectTab').onclick=()=>panel('inspect');
  $('checksTab').onclick=()=>panel('checks');
  $('printerTab').onclick=()=>panel('printer');
  function view(top) {
    if (!job || worker) return;
    cam.view(top); cam.fit(job); schedule();
  }
  $('view3d').onclick=()=>view(false);
  $('viewTop').onclick=()=>view(true);
  $('fit').onclick=e=>{ if (job) { cam.fit(job,e.shiftKey); schedule(); } };
  $('plus').onclick=()=>{cam.magnify(1.25);schedule();};
  $('minus').onclick=()=>{cam.magnify(.8);schedule();};
  gestures(scene,cam,schedule,(x,y)=>{
    if (!job || worker) return;
    const id=renderer.draw(cam,viewState(),dpr,[Math.floor(x*dpr),scene.height-1-Math.floor(y*dpr)]);
    if (id>=0 && id<job.count) interact(()=>{ reveal(id); panel(false); });
    else { settings.selected=false; schedule(); }
  });

  $('play').onclick=()=>{
    if (!job || worker) return;
    sourceOverride=0; settings.selected=false;
    lastTick=0; lastUI=0;
    playback.toggle();
    schedule();
  };
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause(); });
  $('timeline').oninput=e=>interact(p=>p.scrub(+e.target.value/1e6));
  $('start').onclick=()=>interact(p=>p.scrub(0));
  $('end').onclick=()=>interact(p=>p.scrub(1));
  $('prev').onclick=()=>interact(p=>{p.step(-1);settings.selected=true;});
  $('next').onclick=()=>interact(p=>{p.step(1);settings.selected=true;});
  $('rate').onchange=e=>{ if (playback) playback.rate=+e.target.value; };
  $('upLayer').onclick=()=>interact(p=>p.jump(p.layer+1));
  $('downLayer').onclick=()=>interact(p=>p.jump(p.layer-1));
  $('layerSlider').oninput=e=>interact(p=>p.jump(+e.target.value));
  $('firstLayer').onclick=()=>interact(p=>{p.mode='solo';p.jump(1);});
  for (const b of $('modes').children) b.onclick=()=>interact(p=>{
    if (b.dataset.mode==='range') p.setRange(p.low,p.high);
    else p.mode=b.dataset.mode;
  });
  for (const id of ['layer','line','low','high']) {
    const input=$(id);
    input.onkeydown=e=>{if (e.key==='Enter') input.blur();};
    input.onchange=()=>{
      const value=clamp(Math.round(Number(input.value)||1),1,Number(input.max));
      input.value=value;
      if (id==='line') goLine(value);
      else interact(p=>{
        if (id==='layer') {
          if (p.mode==='range' && (value<p.low || value>p.high)) p.mode='stack';
          p.jump(value);
        } else if (id==='low') p.setRange(value,Math.max(value,p.high));
        else p.setRange(Math.min(value,p.low),value);
      });
    };
    input.onblur=()=>schedule();
  }
  for (const id of ['travel','nozzle','future','color']) $(id).onchange=e=>{
    settings[id]=id==='color'?Number(e.target.value):e.target.checked;
    if (id==='color') settings.hidden=0;
    if (job) legend(job,settings,schedule);
    schedule();
  };

  function showSettings() {
    $('useBed').checked=profile.enabled;
    $('volume').disabled=!profile.enabled;
    $('firmware').value=profile.dialect;
    $('origin').value=profile.origin;
    for (const k of ['x','y','z']) $('bed'+k.toUpperCase()).value=profile[k];
    put('firmwareNote',job?.meta.inferred?'Detected '+job.meta.inferred+' in this file.'
      :'No recognized firmware declaration. Auto-detect defaults to Marlin.');
    $('profile').showModal();
  }
  $('settings').onclick=$('profileLink').onclick=showSettings;
  $('useBed').onchange=e=>$('volume').disabled=!e.target.checked;
  $('dismiss').onclick=()=>$('profile').close();
  $('profileForm').onsubmit=e=>{
    e.preventDefault();
    const next={enabled:$('useBed').checked,dialect:$('firmware').value,origin:$('origin').value,
      x:+$('bedX').value||220,y:+$('bedY').value||220,z:+$('bedZ').value||250};
    $('profile').close();
    if (job && next.dialect!==profile.dialect) load(file,sampleIndex,next,true);
    else {
      profile=next;
      if (job) checks(job,profile,goLine);
      schedule();
    }
  };
  $('help').onclick=()=>{pause();$('guide').showModal();};

  function menu(open) {
    $('samples').hidden=!open;
    $('fileMenu').setAttribute('aria-expanded',String(open));
  }
  $('fileMenu').onclick=()=>menu($('samples').hidden);
  document.addEventListener('pointerdown',e=>{ if (!e.target.closest('.files')) menu(false); });
  for (const [index,sample] of samples.entries()) {
    const button=document.createElement('button');
    const title=document.createElement('span'), detail=document.createElement('small');
    title.textContent=sample.name;
    detail.textContent=sample.detail;
    title.append(detail);
    button.append(icon(['vessel','bracket','cube','top'][index]),title);
    button.onclick=()=>openSample(index);
    $('sampleList').append(button);
  }
  function openSample(index) {
    menu(false);
    const sample=samples[index];
    load(new File([sample.make()],sample.name+'.gcode',{type:'text/plain'}),index);
  }
  $('downloadModel').onclick=()=>{
    const url=URL.createObjectURL(new Blob([sundaiSTL()],{type:'model/stl'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='SundAI-plaque.stl';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
    toast('STL downloaded. Slice it with your CR-10 V2 profile before printing.');
  };
  $('open').onclick=()=>$('file').click();
  $('file').onchange=e=>{
    const selected=e.target.files[0];
    if (selected) load(selected);
    e.target.value='';
  };
  document.addEventListener('dragover',e=>{
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) $('drop').hidden=false;
  });
  document.addEventListener('dragleave',e=>{ if (!e.relatedTarget) $('drop').hidden=true; });
  document.addEventListener('drop',e=>{
    e.preventDefault();
    $('drop').hidden=true;
    if (e.dataTransfer.files.length===1) load(e.dataTransfer.files[0]);
    else toast('Drop one G-code file at a time.');
  });

  function cancel() {
    if (!worker) return;
    worker.terminate();
    worker=null;
    $('loading').hidden=true;
    preview=null;
    if (job) { renderer.upload(job); cam.fit(job); }
    schedule();
  }
  $('cancel').onclick=cancel;
  function load(next,index=-1,nextProfile=profile,reparse=false) {
    cancel();
    pause();
    $('loading').hidden=false;
    $('progress').value=0;
    put('loadingLabel','Indexing moves…');
    const previousLine=job?job.line(playback.i):0;
    const started=performance.now();
    const fail=message=>{ cancel(); $('loading').hidden=true; error(message); };
    try {
      const task=worker=new Worker(workerURL);
      task.onerror=e=>{ if (task===worker) fail(e.message || 'This browser could not start the local parser.'); };
      task.onmessage=({data})=>{
        if (task!==worker) return;
        if (data.type==='error') return fail(data.message);
        if (data.type==='progress') {
          $('progress').value=data.fraction;
          put('loadingLabel',fmt.format(data.count)+' moves indexed');
        } else if (data.type==='preview') {
          const {stats,add}=statistics();
          add(data.buffer);
          preview=new Job({buffer:data.buffer,stats});
          cam.fit(preview);
          renderer.upload(preview);
          schedule();
        } else if (data.type==='ready') {
          const result=new Job(data.job);
          try { renderer.upload(result); }
          catch (e) { return fail(e.message); }
          task.terminate();
          worker=null;
          preview=null;
          file=next;
          sampleIndex=index;
          job=result;
          profile=nextProfile;
          playback=new Playback(job);
          playback.rate=Number($('rate').value);
          if (reparse) playback.seek(job.byLine(previousLine));
          else if (livePrintName && file.name===livePrintName && liveHorizonLine) {
            playback.mode='stack';
            playback.seek(0);
            sourceOverride=1;
          }
          else if (index>=0 && index!==3) playback.jump(Math.round(job.layers*.84));
          settings.hidden=0;
          settings.selected=false;
          if (!job.stats.deposits) settings.travel=$('travel').checked=true;
          sourceOverride=shown=0;
          source.setJob(file,job);
          $('sampleBadge').hidden=index<0;
          $('downloadModel').hidden=index!==3;
          $('loading').hidden=true;
          put('filename',file.name);
          document.title=file.name+' · Ocislu';
          $('filename').title=file.name+' · '+fmt.format(job.lines)+' lines · indexed in '+Math.round(performance.now()-started)+' ms';
          summary(job,index>=0);
          checks(job,profile,goLine);
          legend(job,settings,schedule);
          if (!reparse && $('printerPanel').hidden) panel('inspect');
          cam.view(!!samples[index]?.top);
          cam.fit(job);
          schedule();
          if ($('checkCount').textContent) toast('Some moves need review. See Checks.');
        }
      };
      task.postMessage({file:next,options:{dialect:nextProfile.dialect},binary,issues:assets.issues});
    } catch (e) { fail(e.message); }
  }

  document.addEventListener('keydown',e=>{
    if (document.querySelector('dialog[open]') || e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.key==='Escape') { menu(false); if (worker) cancel(); return; }
    if (e.target.matches('input,select,textarea') ||
        (e.target.closest('button') && (e.key===' ' || e.key==='Enter'))) return;
    const id=({' ':'play',ArrowRight:'next',ArrowLeft:'prev',ArrowUp:'upLayer',ArrowDown:'downLayer',
      Home:'start',End:'end','3':'view3d',t:'viewTop',T:'viewTop','?':'help','+':'plus','-':'minus'})[e.key];
    if (id) { e.preventDefault(); $(id).click(); }
    else if (e.key.toLowerCase()==='f') {e.preventDefault();$('fit').onclick(e);}
  });
  openSample(3);
}
