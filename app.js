import { STATI, LIVELLI, leggi, scrivi, aggiungi, sezioni, oggi, nuovoId, titoloDa } from './compito.js';
import { archivioLocale, archivioGitHub, trasportoGitHub } from './archivio.js';

// Sul PC la pagina lavora sui file locali; ovunque altro (telefono) lavora sul repository su GitHub,
// con il nome del repository e il codice di accesso salvati solo su quel dispositivo.
const ACCESSO = 'compiti-accesso';
const parametri = new URLSearchParams(location.search);
const inLocale = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && !parametri.has('github');

function accessoSalvato() {
  try {
    return JSON.parse(localStorage.getItem(ACCESSO) || 'null');
  } catch {
    return null;
  }
}
function scegliArchivio() {
  if (inLocale) return archivioLocale();
  const a = accessoSalvato();
  return a?.repository && a?.codice ? archivioGitHub({ repository: a.repository, trasporto: trasportoGitHub(a.codice) }) : null;
}
let archivio = scegliArchivio();

const S = {
  compiti: [], // { id, percorso, versione, campi, corpo }
  progetti: [],
  persone: [],
  io: 'io',
  caricato: false,
  errore: '',
  vista: { nome: 'oggi', arg: '' },
  aperte: new Set(), // sezioni richiudibili lasciate aperte
  modifica: null, // id del compito in modifica
  passi: 0, // spostamenti fatti dentro la pagina: serve per "indietro"
};

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const maiuscola = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const nomeStato = (id) => STATI.find((s) => s.id === id)?.nome || id || 'Senza stato';
const nomeProgetto = (id) => S.progetti.find((p) => p.id === id)?.nome || (id ? maiuscola(id) : 'Senza progetto');
const nomePersona = (id) => S.persone.find((p) => p.id === id)?.nome || maiuscola(id || '');
const mio = (c) => (c.campi.responsabile || S.io) === S.io;
const peso = (l) => ({ alta: 0, media: 1, bassa: 2 })[l] ?? 3;
const ordina = (lista) =>
  [...lista].sort((a, b) => peso(a.campi.priorita) - peso(b.campi.priorita) || peso(a.campi.urgenza) - peso(b.campi.urgenza) || String(b.campi.aggiornato).localeCompare(String(a.campi.aggiornato)));

function scadePresto(c) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.campi.scadenza || '')) return false;
  return (Date.parse(c.campi.scadenza) - Date.parse(oggi())) / 86400000 <= 2;
}

// ---- archivio ----

async function carica(silenzioso = false) {
  if (!archivio) return disegna();
  try {
    const { file, avviso } = await archivio.carica();
    if (avviso) avvisa(avviso, true);
    const json = (nome) => JSON.parse(file.find((f) => f.percorso === nome)?.testo || '[]');
    S.progetti = json('progetti.json');
    S.persone = json('persone.json');
    S.io = S.persone.find((p) => p.io)?.id || S.io;
    S.compiti = file
      .filter((f) => f.percorso.startsWith('compiti/'))
      .map((f) => ({ id: f.percorso.slice(8, -3), percorso: f.percorso, versione: f.versione, ...leggi(f.testo) }));
    S.caricato = true;
    S.errore = '';
  } catch (e) {
    if (silenzioso && S.caricato) return;
    S.errore = e.message;
  }
  disegna();
}

// Cambia un compito e lo salva. Se nel frattempo è stato cambiato da altri (Claude, uno script), non lo sovrascrive.
async function cambia(c, modifiche, storia, altroCorpo) {
  const campi = { ...c.campi, ...modifiche, aggiornato: oggi() };
  let corpo = altroCorpo ?? c.corpo;
  if (storia) corpo = aggiungi(corpo, 'Storia', `- ${oggi()} | ${S.io} | ${storia}`);
  try {
    const { versione } = await archivio.salva(c.percorso, scrivi({ campi, corpo }), c.versione);
    Object.assign(c, { campi, corpo, versione });
    return true;
  } catch (e) {
    if (e.conflitto?.testo) {
      Object.assign(c, { versione: e.conflitto.versione, ...leggi(e.conflitto.testo) });
      avvisa('Questo compito è stato cambiato nel frattempo: l\'ho ricaricato, non ho salvato la tua modifica. Riprova.', true);
    } else avvisa(e.message, true);
    return false;
  } finally {
    disegna();
  }
}

const finisci = (c) => cambia(c, { stato: 'finito', 'chiuso-da': S.io, 'chiuso-il': oggi(), proposta: '', oggi: '' }, 'fatto e finito');
const parcheggia = (c) => cambia(c, { stato: 'li-per-ora', proposta: '', oggi: '' }, c.campi.proposta ? 'non è finito: resta lì per ora' : 'messo lì per ora');
const riprendi = (c) => cambia(c, { stato: 'da-fare', 'chiuso-da': '', 'chiuso-il': '', proposta: '' }, c.campi.stato === 'finito' ? 'riaperto' : 'ripreso');

// ---- pezzi di pagina ----

function riga(c, conProgetto = true) {
  const sotto = [];
  if (c.campi.stato === 'da-smistare' && c.campi['proposta-progetto']) sotto.push(`<span class="segno">Claude propone: ${esc(nomeProgetto(c.campi['proposta-progetto']))}</span>`);
  else if (conProgetto) sotto.push(esc(nomeProgetto(c.campi.progetto)));
  if (c.campi.stato === 'aspetta') sotto.push(`<span class="segno">aspetta ${esc(nomePersona(c.campi.aspetta) || 'qualcuno')}</span>`);
  if (!mio(c)) sotto.push(`di ${esc(nomePersona(c.campi.responsabile))}`);
  if (c.campi.scadenza) sotto.push(`<span class="${scadePresto(c) ? 'segno' : ''}">entro il ${esc(c.campi.scadenza)}</span>`);
  if (c.campi.proposta === 'finito') sotto.push('<span class="segno">Claude: sembra finito</span>');
  return `<li><a class="riga" href="#c/${esc(c.id)}"><span class="punto ${esc(c.campi.priorita || '')}"></span><span><span class="riga-titolo">${esc(c.campi.titolo || c.id)}</span><span class="riga-sotto">${sotto.join('')}</span></span></a></li>`;
}

function sezione(titolo, lista, { chiave = '', conProgetto = true } = {}) {
  if (!lista.length) return '';
  const elenco = `<ul class="elenco">${ordina(lista).map((c) => riga(c, conProgetto)).join('')}</ul>`;
  const testa = `${esc(titolo)} <span class="conto">${lista.length}</span>`;
  if (!chiave) return `<section class="sezione"><h2>${testa}</h2>${elenco}</section>`;
  return `<details class="sezione" data-chiave="${esc(chiave)}"${S.aperte.has(chiave) ? ' open' : ''}><summary>${testa}</summary>${elenco}</details>`;
}

function invitoConferma() {
  const n = S.compiti.filter((c) => c.campi.proposta === 'finito' && c.campi.stato !== 'finito').length;
  if (!n) return '';
  return `<a class="invito" href="#conferma"><span><strong>${n === 1 ? '1 cosa sembra finita' : `${n} cose sembrano finite`}</strong> secondo Claude. Decidi tu.</span><span aria-hidden="true">›</span></a>`;
}

// ---- viste ----

function vistaOggi() {
  const aperti = S.compiti.filter((c) => !['finito', 'li-per-ora'].includes(c.campi.stato));
  const miei = aperti.filter(mio);
  const inCorso = miei.filter((c) => c.campi.stato === 'in-corso');
  const daFare = miei.filter((c) => c.campi.stato === 'da-fare');
  const adesso = daFare.filter((c) => c.campi.oggi || (c.campi.priorita === 'alta' && c.campi.urgenza === 'alta') || scadePresto(c));
  const importanti = daFare.filter((c) => !adesso.includes(c) && c.campi.priorita === 'alta');
  const resto = daFare.filter((c) => !adesso.includes(c) && !importanti.includes(c));
  const smistare = S.compiti.filter((c) => c.campi.stato === 'da-smistare');
  const html =
    invitoConferma() +
    sezione('Da smistare', smistare) +
    sezione('In corso', inCorso) +
    sezione('Adesso', adesso) +
    sezione('Importanti, senza fretta', importanti, { chiave: 'oggi-importanti' }) +
    sezione('Il resto', resto, { chiave: 'oggi-resto' });
  return html || '<p class="vuoto">Niente che aspetti te. Aggiungi una cosa con il tasto +.</p>';
}

function vistaAltri() {
  const lista = S.compiti.filter((c) => !['finito', 'li-per-ora', 'da-smistare'].includes(c.campi.stato) && (c.campi.stato === 'aspetta' || !mio(c)));
  const gruppi = new Map();
  for (const c of lista) {
    const chi = c.campi.stato === 'aspetta' ? c.campi.aspetta || 'da chiarire' : c.campi.responsabile;
    if (!gruppi.has(chi)) gruppi.set(chi, []);
    gruppi.get(chi).push(c);
  }
  const html = [...gruppi].sort((a, b) => b[1].length - a[1].length).map(([chi, cc]) => sezione(nomePersona(chi), cc)).join('');
  return html || '<p class="vuoto">Non stai aspettando nessuno.</p>';
}

function conti(lista) {
  const aperti = lista.filter((c) => !['finito', 'li-per-ora'].includes(c.campi.stato));
  const altri = aperti.filter((c) => c.campi.stato === 'aspetta' || !mio(c)).length;
  return { tuoi: aperti.length - altri, altri, fermi: lista.filter((c) => c.campi.stato === 'li-per-ora').length };
}

function vistaProgetti() {
  const voci = [...S.progetti.map((p) => p.id), ''].map((id) => ({ id, lista: S.compiti.filter((c) => (c.campi.progetto || '') === id) })).filter((v) => v.id || v.lista.length);
  voci.sort((a, b) => conti(b.lista).tuoi - conti(a.lista).tuoi);
  const righe = voci.map(({ id, lista }) => {
    const n = conti(lista);
    const testo = lista.length ? [`${n.tuoi} aspettano te`, n.altri ? `${n.altri} aspettano altri` : '', n.fermi ? `${n.fermi} lì per ora` : ''].filter(Boolean).join(' · ') : 'nessun compito';
    return `<li><a class="progetto-riga" href="#progetto/${esc(id || '-')}"><b>${esc(nomeProgetto(id))}</b><small>${testo}</small></a></li>`;
  });
  const esci = archivio?.nome === 'github' ? '<p class="vuoto"><button class="tasto-testo" type="button" data-azione="esci">Esci da questo dispositivo</button></p>' : '';
  return `<section class="sezione"><ul class="elenco">${righe.join('')}</ul></section>${esci}`;
}

// La schermata che compare la prima volta su un dispositivo che non è il PC.
function vistaAccesso() {
  return `<form id="accesso" class="campi" style="margin-top:8px">
    <p class="campo largo" style="margin:0">Per leggere i tuoi compiti da questo dispositivo servono due cose. Restano salvate solo qui.</p>
    <label class="campo largo"><span>Repository dei compiti</span><input id="acc-repo" placeholder="utente/nome" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(parametri.get('repo') || '')}"></label>
    <label class="campo largo"><span>Codice di accesso personale di GitHub</span><input id="acc-codice" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go"></label>
    <button class="tasto primo campo largo" type="submit">Entra</button>
    <p class="campo largo" style="margin:0;color:var(--tenue);font-size:0.9rem">Il codice si crea su GitHub, in Settings › Developer settings › Fine-grained tokens: accesso al solo repository dei compiti, permesso "Contents" in lettura e scrittura.</p>
  </form>`;
}

async function entra(evento) {
  evento.preventDefault();
  const repository = $('#acc-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
  const codice = $('#acc-codice').value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !codice) return avvisa('Servono il repository (utente/nome) e il codice di accesso.', true);
  const prova = archivioGitHub({ repository, trasporto: trasportoGitHub(codice) });
  avvisa('Controllo l\'accesso…');
  try {
    await prova.carica();
  } catch (e) {
    return avvisa(e.message, true);
  }
  localStorage.setItem(ACCESSO, JSON.stringify({ repository, codice }));
  archivio = prova;
  avvisa('Accesso riuscito.');
  carica();
}

function esci() {
  const a = accessoSalvato();
  localStorage.removeItem(ACCESSO);
  if (a?.repository) localStorage.removeItem(`compiti-letti:${a.repository}`);
  archivio = null;
  S.caricato = false;
  S.compiti = [];
  location.hash = '#oggi';
  disegna();
}

function richiestaPerClaude(c) {
  return `Lavoriamo a questo compito: «${c.campi.titolo || c.id}» (progetto ${nomeProgetto(c.campi.progetto)}).\nÈ il file ${c.percorso} nell'archivio dei compiti: leggilo per intero prima di fare altro, dimmi a che punto è e proponi il prossimo passo.\nNon scrivere mai che è finito: se ti sembra finito, proponilo e decido io.`;
}

function vistaProgetto(id) {
  const vero = id === '-' ? '' : id;
  const lista = S.compiti.filter((c) => (c.campi.progetto || '') === vero);
  const di = (stato) => lista.filter((c) => c.campi.stato === stato);
  const html =
    sezione('In corso', di('in-corso'), { conProgetto: false }) +
    sezione('Da fare', di('da-fare'), { conProgetto: false }) +
    sezione('Aspetta qualcuno', di('aspetta'), { conProgetto: false }) +
    sezione('Da smistare', di('da-smistare'), { conProgetto: false }) +
    sezione('Lì per ora', di('li-per-ora'), { chiave: `p-${vero}-fermi`, conProgetto: false }) +
    sezione('Fatto e finito', di('finito'), { chiave: `p-${vero}-finiti`, conProgetto: false });
  return `<a class="tasto-testo" href="#progetti">‹ Progetti</a>${html || '<p class="vuoto">Nessun compito in questo progetto.</p>'}`;
}

function vistaParcheggio() {
  const lista = S.compiti.filter((c) => c.campi.stato === 'li-per-ora' && c.campi.proposta !== 'finito');
  const gruppi = new Map();
  for (const c of lista) {
    const p = c.campi.progetto || '';
    if (!gruppi.has(p)) gruppi.set(p, []);
    gruppi.get(p).push(c);
  }
  const html = [...gruppi].map(([p, cc]) => sezione(nomeProgetto(p), cc, { conProgetto: false })).join('');
  return invitoConferma() + (html || '<p class="vuoto">Qui finiscono le cose che funzionano, si possono migliorare e adesso non sono una priorità.</p>');
}

const VISTE = {
  oggi: ['Oggi', vistaOggi],
  altri: ['Aspetta altri', vistaAltri],
  progetti: ['Progetti', vistaProgetti],
  parcheggio: ['Lì per ora', vistaParcheggio],
};

// ---- il compito aperto ----

function inRiga(t) {
  return esc(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}

function legame(t) {
  const i = t.indexOf(' | ');
  const etichetta = i < 0 ? '' : t.slice(0, i).trim();
  const indirizzo = (i < 0 ? t : t.slice(i + 3)).trim();
  if (/^(https?|claude):\/\//.test(indirizzo)) return `<a href="${esc(indirizzo)}" target="_blank" rel="noopener">${esc(etichetta || indirizzo)}</a>`;
  return `<span class="legame"><span>${esc(etichetta)}</span><code>${esc(indirizzo)}</code><button class="tasto-testo" type="button" data-azione="copia" data-testo="${esc(indirizzo)}">Copia</button></span>`;
}

function htmlCorpo(corpo) {
  return sezioni(corpo)
    .filter((s) => s.titolo !== 'Storia')
    .map((s) => {
      let html = s.titolo ? `<h3>${esc(s.titolo)}</h3>` : '';
      let lista = [];
      let paragrafo = [];
      const chiudi = () => {
        if (lista.length) html += `<ul>${lista.join('')}</ul>`;
        if (paragrafo.length) html += `<p>${paragrafo.join('<br>')}</p>`;
        lista = [];
        paragrafo = [];
      };
      for (const r of s.righe) {
        const m = /^\s*[-*]\s+(.*)$/.exec(r);
        if (m) {
          if (paragrafo.length) chiudi();
          lista.push(`<li>${s.titolo === 'Collegamenti' ? legame(m[1]) : inRiga(m[1])}</li>`);
        } else if (!r.trim()) chiudi();
        else {
          if (lista.length) chiudi();
          paragrafo.push(inRiga(r));
        }
      }
      chiudi();
      return html;
    })
    .join('');
}

const scelta = (campo, etichetta, valore, opzioni, largo = false) =>
  `<label class="campo${largo ? ' largo' : ''}"><span>${etichetta}</span><select data-campo="${campo}">${opzioni
    .map(([v, n]) => `<option value="${esc(v)}"${v === (valore || '') ? ' selected' : ''}>${esc(n)}</option>`)
    .join('')}</select></label>`;

function foglioCompito(c) {
  if (!c) return `<div class="foglio-dentro"><div class="foglio-testa"><button class="tasto-testo" type="button" data-azione="chiudi">‹ Indietro</button></div><p class="vuoto">Questo compito non c'è più.</p></div>`;
  const f = c.campi;
  const finito = f.stato === 'finito';
  const testa = (destra) => `<div class="foglio-testa"><button class="tasto-testo" type="button" data-azione="chiudi">‹ Indietro</button>${destra}</div>`;

  if (S.modifica === c.id)
    return `<div class="foglio-dentro">${testa('')}
      <div class="campi">
        <label class="campo largo"><span>Titolo</span><input id="mod-titolo" value="${esc(f.titolo)}" enterkeyhint="done"></label>
        <label class="campo largo"><span>Note (contesto, cosa manca, collegamenti)</span><textarea id="mod-corpo">${esc(c.corpo)}</textarea></label>
      </div></div>
      <div class="azioni"><div class="azioni-dentro due"><button class="tasto" type="button" data-azione="annulla-modifica">Annulla</button><button class="tasto primo" type="button" data-azione="salva-modifica">Salva</button></div></div>`;

  const persone = S.persone.map((p) => [p.id, p.nome]);
  if (f.responsabile && !persone.some(([id]) => id === f.responsabile)) persone.push([f.responsabile, maiuscola(f.responsabile)]);
  const storia = sezioni(c.corpo).find((s) => s.titolo === 'Storia')?.righe.filter((r) => r.trim()) || [];
  const nota = finito
    ? `<p class="nota-claude">Fatto e finito${f['chiuso-da'] ? `: lo ha detto ${esc(nomePersona(f['chiuso-da']))}` : ''}${f['chiuso-il'] ? ` il ${esc(f['chiuso-il'])}` : ''}.</p>`
    : f.proposta === 'finito'
      ? '<p class="nota-claude"><strong>Claude pensa che sia finito.</strong> Decidi tu: finché non lo dici, resta tra le cose da fare.</p>'
      : f.stato === 'da-smistare' && f['proposta-progetto']
        ? `<p class="nota-claude"><strong>Claude propone il progetto ${esc(nomeProgetto(f['proposta-progetto']))}.</strong> <button class="tasto" type="button" data-azione="accetta-progetto" style="margin-top:8px;width:100%">Sì, mettilo lì</button></p>`
        : '';
  const azioni = finito
    ? `<div class="azioni-dentro due"><button class="tasto" type="button" data-azione="riprendi">Riapri</button><button class="tasto" type="button" data-azione="claude">${archivio.puoAprireClaude ? 'Manda a Claude' : 'Copia per Claude'}</button></div>`
    : `<div class="azioni-dentro"><button class="tasto primo" type="button" data-azione="finisci">Fatto e finito</button>${
        f.stato === 'li-per-ora' ? '<button class="tasto" type="button" data-azione="riprendi">Riprendi</button>' : '<button class="tasto" type="button" data-azione="parcheggia">Lì per ora</button>'
      }<button class="tasto" type="button" data-azione="claude">${archivio.puoAprireClaude ? 'Manda a Claude' : 'Copia per Claude'}</button></div>`;

  return `<div class="foglio-dentro">${testa('<button class="tasto-testo" type="button" data-azione="modifica">Modifica</button>')}
    ${nota}
    <h2 class="grande">${esc(f.titolo || c.id)}</h2>
    <div class="campi">
      ${scelta('stato', 'Stato', f.stato, STATI.map((s) => [s.id, s.nome]))}
      ${scelta('progetto', 'Progetto', f.progetto, [['', 'Nessuno'], ...S.progetti.map((p) => [p.id, p.nome])])}
      ${scelta('priorita', 'Importanza', f.priorita, [['', 'Non detta'], ...LIVELLI.map((l) => [l, maiuscola(l)])])}
      ${scelta('responsabile', 'Di chi è', f.responsabile || S.io, persone)}
      ${f.stato === 'aspetta' ? `<label class="campo largo"><span>Chi stai aspettando</span><input data-campo="aspetta" list="lista-persone" value="${esc(f.aspetta)}" placeholder="Una persona, un cliente…" enterkeyhint="done"><datalist id="lista-persone">${S.persone.map((p) => `<option value="${esc(p.id)}">`).join('')}</datalist></label>` : ''}
      ${finito || f.stato === 'li-per-ora' ? '' : scelta('oggi', 'Nella vista Oggi', f.oggi ? 'sì' : '', [['', 'Solo se importante e urgente'], ['sì', 'Sì, tienilo in Oggi']], true)}
    </div>
    <div class="corpo">${htmlCorpo(c.corpo) || '<p class="vuoto">Nessuna nota. Tocca Modifica per aggiungere contesto.</p>'}</div>
    ${storia.length ? `<details class="storia"><summary>Storia (${storia.length})</summary><ul>${storia.map((r) => `<li>${esc(r.replace(/^\s*[-*]\s+/, '').replace(/ \| /g, ' · '))}</li>`).join('')}</ul></details>` : ''}
  </div>
  <div class="azioni">${azioni}</div>`;
}

function foglioNuovo() {
  const proposto = S.vista.nome === 'progetto' && S.vista.arg !== '-' ? S.vista.arg : '';
  return `<div class="foglio-dentro cattura">
    <div class="foglio-testa"><button class="tasto-testo" type="button" data-azione="chiudi">‹ Annulla</button></div>
    <h2 class="grande">Cosa c'è da fare?</h2>
    <textarea id="nuovo-testo" placeholder="Scrivi o detta. La prima riga diventa il titolo, il resto il contesto."></textarea>
    <div class="campi" style="margin-top:12px">${scelta('nuovo-progetto', 'Progetto', proposto, [['', 'Non so: lo smisto dopo'], ...S.progetti.map((p) => [p.id, p.nome])], true)}</div>
  </div>
  <div class="azioni"><div class="azioni-dentro due"><button class="tasto" type="button" data-azione="chiudi">Annulla</button><button class="tasto primo" type="button" data-azione="crea">Aggiungi</button></div></div>`;
}

function foglioConferma() {
  const lista = ordina(S.compiti.filter((c) => c.campi.proposta === 'finito' && c.campi.stato !== 'finito'));
  const schede = lista.map((c) => {
    const manca = (sezioni(c.corpo).find((s) => s.titolo === 'Cosa manca')?.righe || []).map((r) => r.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
    return `<li class="scheda-conferma"><a href="#c/${esc(c.id)}">${esc(c.campi.titolo || c.id)}</a>
      <p>${esc(nomeProgetto(c.campi.progetto))}${manca.length ? ` · resta: ${esc(manca.slice(0, 2).join('; '))}${manca.length > 2 ? '…' : ''}` : ''}</p>
      <div class="coppia"><button class="tasto" type="button" data-azione="parcheggia" data-id="${esc(c.id)}">Non è finito</button><button class="tasto primo" type="button" data-azione="finisci" data-id="${esc(c.id)}">Fatto e finito</button></div></li>`;
  });
  return `<div class="foglio-dentro">
    <div class="foglio-testa"><button class="tasto-testo" type="button" data-azione="chiudi">‹ Indietro</button></div>
    <h2 class="grande">Sembrano finite. Lo sono?</h2>
    <p style="margin:0 4px 14px;color:var(--tenue)">Claude le propone come finite. "Non è finito" le lascia in Lì per ora, da dove puoi riprenderle.</p>
    ${lista.length ? `<ul class="elenco">${schede.join('')}</ul>` : '<p class="vuoto">Nessuna proposta in attesa.</p>'}
  </div>`;
}

// ---- disegno e spostamenti ----

function rotta() {
  const [nome, ...resto] = (decodeURIComponent(location.hash.slice(1)) || 'oggi').split('/');
  return { nome, arg: resto.join('/') };
}

function disegna() {
  const r = rotta();
  const sopra = ['c', 'nuovo', 'conferma'].includes(r.nome);
  if (!sopra) S.vista = VISTE[r.nome] || r.nome === 'progetto' ? r : { nome: 'oggi', arg: '' };

  const vista = $('#vista');
  const titolo = $('#titolo-vista');
  document.body.classList.toggle('fuori', !archivio);
  if (!archivio) {
    titolo.textContent = 'Compiti';
    if (!$('#accesso')) vista.innerHTML = vistaAccesso();
    $('#foglio').hidden = true;
    return;
  }
  if (S.errore) {
    titolo.textContent = 'Compiti';
    vista.innerHTML = `<p class="vuoto">${esc(S.errore)}</p><p class="vuoto"><button class="tasto" type="button" data-azione="ricarica">Riprova</button></p>`;
  } else if (!S.caricato) {
    vista.innerHTML = '<p class="vuoto">Carico i compiti…</p>';
  } else if (S.vista.nome === 'progetto') {
    titolo.textContent = nomeProgetto(S.vista.arg === '-' ? '' : S.vista.arg);
    vista.innerHTML = vistaProgetto(S.vista.arg);
  } else {
    const [nome, fn] = VISTE[S.vista.nome];
    titolo.textContent = nome;
    vista.innerHTML = fn();
  }
  for (const a of document.querySelectorAll('.barra a')) {
    const qui = a.dataset.vista === S.vista.nome || (a.dataset.vista === 'progetti' && S.vista.nome === 'progetto');
    if (qui) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }

  const foglio = $('#foglio');
  const prima = foglio.dataset.rotta;
  const adesso = sopra && S.caricato ? `${r.nome}/${r.arg}` : '';
  if (!adesso) {
    foglio.hidden = true;
    foglio.innerHTML = '';
    S.modifica = null;
  } else {
    const alto = prima === adesso ? foglio.scrollTop : 0;
    foglio.innerHTML = r.nome === 'c' ? foglioCompito(S.compiti.find((c) => c.id === r.arg)) : r.nome === 'nuovo' ? foglioNuovo() : foglioConferma();
    foglio.hidden = false;
    foglio.scrollTop = alto;
    if (prima !== adesso && r.nome === 'nuovo') $('#nuovo-testo').focus();
  }
  foglio.dataset.rotta = adesso;
  $('#nuovo').hidden = Boolean(adesso);
}

function chiudi() {
  if (S.passi > 0) history.back();
  else location.hash = `#${S.vista.nome}${S.vista.arg ? '/' + S.vista.arg : ''}`;
}

let orologio;
function avvisa(testo, grave = false) {
  const a = $('#avviso');
  a.textContent = testo;
  a.classList.toggle('grave', grave);
  a.hidden = false;
  clearTimeout(orologio);
  orologio = setTimeout(() => (a.hidden = true), grave ? 7000 : 3500);
}

async function copia(testo, messaggio) {
  try {
    await navigator.clipboard.writeText(testo);
    avvisa(messaggio);
  } catch {
    avvisa('Non sono riuscito a copiare: selezionalo a mano.', true);
  }
}

async function crea() {
  const testo = $('#nuovo-testo').value.trim();
  if (!testo) return avvisa('Scrivi o detta qualcosa prima di aggiungere.', true);
  const [prima, ...resto] = testo.split('\n');
  const titolo = titoloDa(prima);
  const contesto = [titolo === prima.trim() ? '' : prima.trim(), ...resto].join('\n').trim();
  const progetto = $('[data-campo="nuovo-progetto"]').value;
  const id = nuovoId(titolo);
  const campi = { compito: 1, titolo, progetto, stato: progetto ? 'da-fare' : 'da-smistare', priorita: 'media', responsabile: S.io, origine: 'a mano', creato: oggi(), aggiornato: oggi() };
  const corpo = `${contesto ? `## Contesto\n${contesto}\n\n` : ''}## Storia\n- ${oggi()} | ${S.io} | creato`;
  try {
    const percorso = `compiti/${id}.md`;
    const { versione } = await archivio.salva(percorso, scrivi({ campi, corpo }), null);
    S.compiti.push({ id, percorso, versione, campi, corpo });
    avvisa(progetto ? `Aggiunto a ${nomeProgetto(progetto)}.` : 'Aggiunto tra le cose da smistare.');
    chiudi();
  } catch (e) {
    avvisa(e.message, true);
  }
}

document.addEventListener('click', async (evento) => {
  const tasto = evento.target.closest('[data-azione]');
  if (!tasto) return;
  const r = rotta();
  const c = S.compiti.find((x) => x.id === (tasto.dataset.id || (r.nome === 'c' ? r.arg : '')));
  switch (tasto.dataset.azione) {
    case 'chiudi':
      return chiudi();
    case 'ricarica':
      return carica();
    case 'copia':
      return copia(tasto.dataset.testo, 'Copiato.');
    case 'crea':
      return crea();
    case 'modifica':
      S.modifica = c?.id || null;
      return disegna();
    case 'annulla-modifica':
      S.modifica = null;
      return disegna();
    case 'salva-modifica': {
      const titolo = $('#mod-titolo').value.trim() || c.campi.titolo;
      const corpo = $('#mod-corpo').value;
      S.modifica = null;
      return cambia(c, { titolo }, 'note modificate', corpo);
    }
    case 'finisci':
      if (c && (await finisci(c))) {
        avvisa('Fatto e finito.');
        if (r.nome === 'c') chiudi();
      }
      return;
    case 'parcheggia':
      if (c && (await parcheggia(c))) {
        avvisa('Resta lì per ora.');
        if (r.nome === 'c') chiudi();
      }
      return;
    case 'riprendi':
      if (c && (await riprendi(c))) avvisa('Tornato tra le cose da fare.');
      return;
    case 'accetta-progetto': {
      const progetto = c?.campi['proposta-progetto'];
      if (progetto && (await cambia(c, { progetto, 'proposta-progetto': '', stato: 'da-fare' }, `progetto: ${nomeProgetto(progetto)}`))) avvisa(`Messo in ${nomeProgetto(progetto)}.`);
      return;
    }
    case 'esci':
      return esci();
    case 'claude':
      if (!c) return;
      if (!archivio.puoAprireClaude) return copia(richiestaPerClaude(c), 'Copiato: incollalo in una conversazione di Claude.');
      try {
        await archivio.mandaAClaude(c.percorso);
        avvisa('Si apre Claude nella cartella del progetto, con la richiesta pronta: premi Invio lì.');
      } catch (e) {
        avvisa(e.message, true);
      }
      return;
  }
});

document.addEventListener('change', (evento) => {
  const campo = evento.target.dataset?.campo;
  const r = rotta();
  if (!campo || campo === 'nuovo-progetto' || r.nome !== 'c') return;
  const c = S.compiti.find((x) => x.id === r.arg);
  if (!c) return;
  const valore = evento.target.value.trim();
  if (campo === 'stato') {
    if (valore === 'finito') return finisci(c);
    if (valore === 'li-per-ora') return parcheggia(c);
    return cambia(c, { stato: valore, 'chiuso-da': '', 'chiuso-il': '', ...(valore === 'aspetta' ? {} : { aspetta: '' }) }, `stato: ${nomeStato(valore).toLowerCase()}`);
  }
  if (campo === 'progetto') return cambia(c, { progetto: valore, 'proposta-progetto': '', ...(c.campi.stato === 'da-smistare' && valore ? { stato: 'da-fare' } : {}) }, `progetto: ${nomeProgetto(valore)}`);
  if (campo === 'aspetta') return cambia(c, { aspetta: valore }, `aspetta ${valore || 'qualcuno'}`);
  cambia(c, { [campo]: valore });
});

document.addEventListener(
  'toggle',
  (evento) => {
    const chiave = evento.target.dataset?.chiave;
    if (!chiave) return;
    if (evento.target.open) S.aperte.add(chiave);
    else S.aperte.delete(chiave);
  },
  true,
);

document.addEventListener('submit', (evento) => {
  if (evento.target.id === 'accesso') entra(evento);
});
$('#nuovo').addEventListener('click', () => (location.hash = '#nuovo'));
$('#ricarica').addEventListener('click', async () => {
  await carica();
  if (!S.errore) avvisa('Aggiornato.');
});
window.addEventListener('hashchange', () => {
  S.passi++;
  const prima = `${S.vista.nome}/${S.vista.arg}`;
  disegna();
  // Si torna in cima solo cambiando vista, non chiudendo un compito: così non si perde il punto nell'elenco.
  if (prima !== `${S.vista.nome}/${S.vista.arg}`) window.scrollTo(0, 0);
});
// Quando si torna sulla pagina si rileggono i compiti, a meno che si stia scrivendo.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !S.modifica && rotta().nome !== 'nuovo') carica(true);
});

carica();
