// Decode a window, not a second copy of the entire file. A new job or a later
// seek invalidates any older asynchronous read before it can change the pane.
export class SourcePane {
  constructor(container,onLine) {
    this.container=container;
    this.generation=0;
    this.onLine=onLine;
    this.rows=[];
    this.base=0;
  }
  setJob(file,job) {
    ++this.generation;
    this.file=file;
    this.job=job;
    this.base=0;
    this.rows=[];
    this.container.replaceChildren();
  }
  async show(line) {
    const token=++this.generation;
    const {lines,offsets}=this.job;
    const n=Math.max(3,Math.min(15,Math.floor((this.container.clientHeight-12)/22)));
    const start=Math.max(1,Math.min(lines-n+1,line-Math.floor(n/2)));
    const end=Math.min(lines,start+n-1);
    if (start<this.base || end>=this.base+this.rows.length) {
      const low=Math.max(1,start-30), high=Math.min(lines,end+30);
      const text=await this.file.slice(offsets[low-1],offsets[high]).text();
      if (token!==this.generation) return;
      this.base=low;
      this.rows=text.split('\n').map(t=>t.replace(/\r$/,'').slice(0,512));
    }
    const holder=document.createDocumentFragment();
    const digits=String(end).length;
    for (let k=start;k<=end;k++) {
      const row=document.createElement('button');
      const number=document.createElement('span');
      number.textContent=String(k).padStart(digits,' ');
      row.append(number,this.rows[k-this.base] || ' ');
      row.setAttribute('aria-current',String(k===line));
      row.title='Inspect line '+k;
      row.onclick=()=>this.onLine(k);
      holder.append(row);
    }
    this.container.style.setProperty('--lh',Math.max(21,Math.floor((this.container.clientHeight-12)/n))+'px');
    this.container.replaceChildren(holder);
  }
}
