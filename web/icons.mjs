const icons = {
  upload:'M12 16V3m-6 6 6-6 6 6M4 14v6h16v-6',
  down:'m6 9 6 6 6-6',
  file:'M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6M9 17h4',
  shield:'M12 2 3.5 5.5V11c0 5.1 3.3 8.4 8.5 11 5.2-2.6 8.5-5.9 8.5-11V5.5z M8.5 12l2.5 2.5 5-5',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.7 2.5Q12 12.5 12 14M12 17h.01',
  fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  top:'M4 4h16v16H4zM4 10h16M10 4v16',
  cube:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14',
  palette:'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.8-3c-1.1-2 .3-3.5 2.2-3.5h1c4 0 4-6 0-9A10 10 0 0 0 12 3ZM7 12h.1M9 8h.1M14 7h.1M17 10h.1',
  start:'M5 5v14M19 5 9 12l10 7Z',end:'M19 5v14M5 5l10 7-10 7Z',
  prev:'m14 6-6 6 6 6',next:'m10 6 6 6-6 6',
  play:'M7 4.5v15L19 12Z',pause:'M6 5h4v14H6zm8 0h4v14h-4z',
  inspect:'M3 4h18v16H3zM15 4v16M7 9h4m-4 4h2',
  checks:'M9 6h12M9 12h12M9 18h12M2 6l1.5 1.5 3-3M2 12l1.5 1.5 3-3M2 18l1.5 1.5 3-3',
  settings:'M3 7h5m4 0h9M3 17h9m4 0h5M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  spool:'M20 11a9 9 0 1 1-18 0 9 9 0 1 1 18 0M14 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0M11 20h11',
  vessel:'M6 3h12q-3 5 0 10t-1 8H7q-4-3-1-8T6 3zm2 16 8-9M7 14l7-8',
  bracket:'M3 5h18v14h-5v-9H8v9H3z',
};
export function icon(key) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  for (const [k,v] of Object.entries({class:'icon',viewBox:'0 0 24 24','aria-hidden':'true',
    fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linejoin':'round','stroke-linecap':'round'})) {
    svg.setAttribute(k,v);
  }
  const path=document.createElementNS(ns,'path');
  path.setAttribute('d',icons[key]);
  svg.append(path);
  return svg;
}
