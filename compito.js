// Il formato di un compito (vedi FORMATO.md). Lo usano la pagina e gli script: niente che dipenda dal browser.

export const STATI = [
  { id: 'da-smistare', nome: 'Da smistare' },
  { id: 'da-fare', nome: 'Da fare' },
  { id: 'in-corso', nome: 'In corso' },
  { id: 'aspetta', nome: 'Aspetta qualcuno' },
  { id: 'li-per-ora', nome: 'Lì per ora' },
  { id: 'finito', nome: 'Fatto e finito' },
];
export const LIVELLI = ['alta', 'media', 'bassa'];

const ORDINE = ['compito', 'titolo', 'progetto', 'stato', 'priorita', 'urgenza', 'scadenza', 'responsabile', 'aspetta', 'oggi', 'proposta', 'proposta-progetto', 'origine', 'creato', 'aggiornato', 'chiuso-da', 'chiuso-il'];

export function leggi(testo) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(testo);
  if (!m) return { campi: {}, corpo: testo };
  const campi = {};
  for (const riga of m[1].split(/\r?\n/)) {
    const i = riga.indexOf(':');
    if (i > 0) campi[riga.slice(0, i).trim()] = riga.slice(i + 1).trim();
  }
  return { campi, corpo: m[2].replace(/\r\n/g, '\n').trim() };
}

export function scrivi({ campi, corpo }) {
  const nomi = [...ORDINE.filter((k) => k in campi), ...Object.keys(campi).filter((k) => !ORDINE.includes(k))];
  const righe = nomi
    .filter((k) => campi[k] !== undefined && campi[k] !== null && String(campi[k]).trim() !== '')
    .map((k) => `${k}: ${String(campi[k]).replace(/\s*\r?\n\s*/g, ' ').trim()}`);
  return `---\n${righe.join('\n')}\n---\n\n${corpo.trim()}\n`;
}

// Il corpo diviso in sezioni: [{ titolo, righe }]. Il testo prima del primo titolo ha titolo vuoto.
export function sezioni(corpo) {
  const lista = [{ titolo: '', righe: [] }];
  for (const riga of corpo.split('\n')) {
    const m = /^##\s+(.+?)\s*$/.exec(riga);
    if (m) lista.push({ titolo: m[1], righe: [] });
    else lista[lista.length - 1].righe.push(riga);
  }
  return lista.filter((s) => s.titolo || s.righe.some((r) => r.trim()));
}

// Aggiunge una riga in fondo a una sezione, creandola se manca.
export function aggiungi(corpo, titolo, riga) {
  const righe = corpo.split('\n');
  const inizio = righe.findIndex((r) => r.trim() === `## ${titolo}`);
  if (inizio < 0) return `${corpo.trim()}\n\n## ${titolo}\n${riga}`.trim();
  let fine = righe.findIndex((r, i) => i > inizio && /^##\s/.test(r));
  if (fine < 0) fine = righe.length;
  while (fine > inizio + 1 && !righe[fine - 1].trim()) fine--;
  righe.splice(fine, 0, riga);
  return righe.join('\n');
}

export function oggi() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function slug(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function nuovoId(titolo) {
  const caso = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${oggi()}-${slug(titolo).slice(0, 40).replace(/-+$/, '') || 'compito'}-${caso}`;
}

// Da una frase lunga ricava un titolo corto; il resto va nel contesto.
export function titoloDa(testo) {
  const t = testo.replace(/\s+/g, ' ').trim();
  if (t.length <= 100) return t;
  const due = t.indexOf(': ');
  if (due >= 25 && due <= 100) return t.slice(0, due);
  const taglio = t.lastIndexOf(' ', 96);
  return `${t.slice(0, taglio > 40 ? taglio : 96)}…`;
}
