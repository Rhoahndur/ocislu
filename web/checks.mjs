export function bedBox(profile) {
  if (!profile.enabled) return null;
  const x = profile.origin==='center' ? -profile.x/2 : 0;
  const y = profile.origin==='center' ? -profile.y/2 : 0;
  return [x,y,x+profile.x,y+profile.y];
}

export function checkVolume(job,profile) {
  const box=bedBox(profile);
  if (!box) return [];
  const entries = ['Deposition outside the build volume.','Marked purge or custom path outside the volume.',
    'Travel, parking or other motion outside the volume.'].map((message,i)=>({
      message, severity:i===0?'warning':'info', count:0, lines:[],
    }));
  const f=job.f;
  for (let i=0;i<job.count;i++) {
    for (let j=i*14+2; j<=i*14+5; j+=3) {
      if (f[j]<box[0]-.0001 || f[j]>box[2]+.0001 || f[j+1]<box[1]-.0001 ||
          f[j+1]>box[3]+.0001 || f[j+2]<-.0001 || f[j+2]>profile.z+.0001) {
        const entry=entries[job.kind(i)!==1?2:job.feature(i)===8?1:0];
        ++entry.count;
        if (entry.lines.length<100 && entry.lines.at(-1)!==job.line(i)) entry.lines.push(job.line(i));
        break;
      }
    }
  }
  return entries.filter(entry=>entry.count);
}

export function notes(job,override) {
  const {meta,stats}=job;
  const notes=[];
  if (!stats.deposits) notes.push('No depositing moves found. Displaying travel and other moves.');
  if (override) notes.push('Using your '+override+' firmware selection.');
  else if (meta.inferred) notes.push(meta.dialect+' inferred from file metadata or commands.');
  else notes.push('Firmware not identified. Assuming Marlin behavior.');
  if (meta.flavor) notes.push('Declared flavor · '+meta.flavor.slice(0,80));
  notes.push(meta.hasLayers ? 'Layer hints and deposition height determine layer numbers.'
    : 'Layers are inferred from deposition height. Travel hops are ignored.');
  if (stats.features[0]) notes.push('Some deposited paths have no recognized feature label.');
  notes.push('Starts in millimeters with absolute coordinates and E at zero. The first known XYZ position anchors the path. No incoming line is assumed.');
  notes.push('Filament measures positive deposition after retraction recovery. Bead width defaults to '+meta.width.toFixed(2)+' mm unless labeled.');
  notes.push('Time uses commanded feed and known dwells. Heating, acceleration and unknown operations are excluded.');
  notes.push('This is a motion preview. It does not predict adhesion, collisions or print success.');
  return notes;
}
