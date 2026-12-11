// La pagina del telefono: «Oggi» in tasca.
//
// Legge una sola fotografia scritta dal PC e, per ogni tocco, scrive una richiesta che il PC
// applica. Prima la memoria del telefono, poi la rete: la pagina si disegna subito con l'ultima
// fotografia, anche senza rete, e le richieste aspettano in coda finché non si possono mandare.
//
// Sul PC (localhost) parla con il server locale; ovunque altro con il repository dei dati su
// GitHub, con il nome del repository e il codice di accesso salvati solo su questo dispositivo.

import { TETTO, LIMITE_TESTO, aperteDi, quanteAncora, applica, vistaDi, pulisciCoda, leggiFoto, giornoDi, spostaGiorno, dataLunga, etaFoto, mosso, nomeRichiesta, idVoceAMano, richiesta, piano } from './stato.js';
import { fonteLocale, fonteGitHub } from './fonte.js';

// Un indirizzo della pagina vecchia (`#c/<id>`, lo apre il PC) porta all'arretrato.
if (/^#c\//.test(location.hash)) location.replace(`arretrato.html${location.hash}`);

const ACCESSO = 'compiti-accesso'; // la stessa chiave della pagina di prima: chi è già entrato non rientra
const parametri = new URLSearchParams(location.search);
const sulPC = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const inLocale = sulPC && !parametri.has('github');
// Solo sul PC, per le prove: un altro indirizzo al posto di quello di GitHub.
const API = (sulPC && parametri.get('api')) || 'https://api.github.com';
const ATTESA_ANNULLA_MS = 5000;
const OGNI_QUANTO_MS = 60_000;

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const oggi = () => giornoDi(Date.now());

// ---- memoria del telefono ----

const memoria = {
  leggi(chiave, predefinito) {
    try {
      const v = JSON.parse(localStorage.getItem(chiave) || 'null');
      return v ?? predefinito;
    } catch {
      return predefinito;
    }
  },
  scrivi(chiave, valore) {
    try {
      localStorage.setItem(chiave, JSON.stringify(valore));
      return true;
    } catch {
      return false;
    }
  },
  togli(chiave) {
    try {
      localStorage.removeItem(chiave);
    } catch {
      /* niente da fare */
    }
  },
};

function fonteSalvata() {
  if (inLocale) return fonteLocale();
  const a = memoria.leggi(ACCESSO, null);
  return a?.repository && a?.codice ? fonteGitHub({ repository: a.repository, codice: a.codice, api: API }) : null;
}

const S = {
  fonte: null,
  grezza: null, // la fotografia com'è arrivata, salvata sul telefono
  foto: null, // la stessa, ripulita
  etichetta: '',
  coda: [], // [{ nome, richiesta, prontaDa, mandata }]
  ultimo: '', // il segno di tempo dell'ultima richiesta: i nomi vanno in ordine
  erroreLettura: null,
  erroreInvio: null,
  letta: false, // almeno una risposta (anche 304) in questa apertura
  schermo: 'oggi',
  accesso: false, // il modulo per il codice è aperto
  annullabili: [],
  bozza: null, // la scelta della giornata in corso
  voce: null, // l'id della voce aperta nel foglio
};

const chiaveMemoria = () => `compiti-oggi:${S.fonte.chiave}`;

function carica() {
  const m = memoria.leggi(chiaveMemoria(), {});
  S.grezza = m.foto ?? null;
  S.foto = leggiFoto(S.grezza);
  S.etichetta = S.foto ? m.etichetta || '' : '';
  S.coda = Array.isArray(m.coda) ? m.coda.filter((v) => v && typeof v.nome === 'string' && v.richiesta) : [];
  S.ultimo = typeof m.ultimo === 'string' ? m.ultimo : '';
}

function salva() {
  if (!S.fonte) return;
  if (!memoria.scrivi(chiaveMemoria(), { foto: S.grezza, etichetta: S.etichetta, coda: S.coda, ultimo: S.ultimo })) avvisa('La memoria del telefono è piena: le ultime modifiche potrebbero perdersi se chiudi la pagina.');
}

const vista = () => (S.foto ? vistaDi(S.foto, S.coda, oggi()) : null);

// ---- rete ----

let leggendo = false;
async function aggiorna() {
  if (!S.fonte || leggendo) return;
  leggendo = true;
  try {
    const r = await S.fonte.leggi(S.foto ? S.etichetta : '');
    if (!r.invariata) {
      const foto = leggiFoto(r.foto);
      if (!foto) throw Object.assign(new Error('La fotografia mandata dal PC non si legge.'), { tipo: 'altro' });
      S.grezza = r.foto;
      S.foto = foto;
      S.etichetta = r.etichetta;
      S.coda = pulisciCoda(S.coda, foto, oggi());
      salva();
    }
    S.erroreLettura = null;
    S.letta = true;
  } catch (e) {
    S.erroreLettura = { tipo: e.tipo || 'altro', messaggio: e.message };
    if (e.tipo === 'mancante') S.letta = true;
  } finally {
    leggendo = false;
    disegna();
  }
}

let inviando = false;
let prossimoInvio;
async function invia() {
  if (!S.fonte || inviando) return;
  inviando = true;
  clearTimeout(prossimoInvio);
  try {
    for (;;) {
      const voce = S.coda.find((v) => !v.mandata);
      if (!voce) break;
      const manca = voce.prontaDa - Date.now();
      if (manca > 0) {
        prossimoInvio = setTimeout(invia, manca + 50);
        break;
      }
      await S.fonte.manda(voce.nome, `${JSON.stringify(voce.richiesta, null, 2)}\n`);
      voce.mandata = new Date().toISOString();
      S.erroreInvio = null;
      salva();
      disegna();
    }
  } catch (e) {
    S.erroreInvio = { tipo: e.tipo || 'altro', messaggio: e.message };
    if (['rete', 'riprova', 'limite'].includes(e.tipo)) prossimoInvio = setTimeout(invia, 30_000);
  } finally {
    inviando = false;
    disegna();
  }
}

// Nuove richieste in coda: si vedono subito applicate, partono dopo qualche secondo se non si annullano.
async function chiedi(lista, messaggio) {
  const v = vista();
  if (!v) return;
  const adesso = Date.now();
  const nomi = [];
  const sostituiti = new Map(); // gli id provvisori delle voci scritte a mano nella bozza
  for (const una of lista) {
    const { nome, segno } = nomeRichiesta(adesso, S.ultimo);
    S.ultimo = segno;
    let id = una.id ?? null;
    if (sostituiti.has(id)) id = sostituiti.get(id);
    if (una.tipo === 'aggiungi') {
      const vero = await idVoceAMano(nome);
      if (id) sostituiti.set(id, vero);
      id = vero;
    }
    S.coda.push({ nome, richiesta: richiesta({ tipo: una.tipo, giorno: v.giorno, quandoMs: adesso, id, proposta: una.proposta, testo: una.testo }), prontaDa: adesso + ATTESA_ANNULLA_MS, mandata: null });
    nomi.push(nome);
  }
  salva();
  disegna();
  avvisa(messaggio, nomi);
  prossimoInvio = setTimeout(invia, ATTESA_ANNULLA_MS + 50);
}

function annulla() {
  const via = new Set(S.annullabili);
  S.coda = S.coda.filter((v) => !(via.has(v.nome) && !v.mandata));
  S.annullabili = [];
  salva();
  nascondiAvviso();
  disegna();
}

// ---- pezzi di pagina ----

const nomeTorna = (s) => (s.progetto ? 'Torna al progetto' : 'Non oggi');
const testa = (s) =>
  s.nomeProgetto ? `<span class="di">${esc(s.nomeProgetto)}</span>` : `<span class="di">${s.origine === 'libera' ? 'Scritta da te' : 'Personale'}</span>`;
const FONTI = { google: 'calendario', promemoria: 'promemoria', agenda: 'agenda', scadenza: 'scadenza' };

function righeImpegni(lista) {
  if (!lista.length) return '<p class="tenue">Nessun impegno.</p>';
  const ordinati = [...lista].sort((a, b) => (a.ora || '').localeCompare(b.ora || ''));
  return `<ul class="impegni">${ordinati
    .map(
      (i) => `<li><span class="ora">${i.ora ? esc(i.ora) + (i.fine ? `<small>–${esc(i.fine)}</small>` : '') : '<small>tutto il giorno</small>'}</span>
        <span class="titolo"><span class="taglia due" data-azione="intero">${esc(i.titolo)}</span>${FONTI[i.fonte] ? `<small>${FONTI[i.fonte]}</small>` : ''}</span></li>`,
    )
    .join('')}</ul>`;
}

function avvisoErrore() {
  const e = S.erroreLettura?.tipo === 'rete' ? null : S.erroreLettura || (S.erroreInvio?.tipo === 'rete' ? null : S.erroreInvio);
  if (!e || (e.tipo === 'mancante' && !S.foto)) return '';
  const cambia = !inLocale && ['codice', 'repository', 'altro'].includes(e.tipo);
  return `<div class="nota ${e.tipo === 'mancante' ? '' : 'seria'}" role="alert"><p>${esc(e.messaggio)}</p>${cambia ? '<button class="tasto" type="button" data-azione="cambia-codice">Cambia codice</button>' : ''}</div>`;
}

function senzaFoto() {
  if (S.erroreLettura && S.erroreLettura.tipo !== 'mancante')
    return `<div class="vuoto"><p>${S.erroreLettura.tipo === 'rete' ? 'Senza rete, e su questo telefono non c\'è ancora una fotografia della giornata.' : 'Non riesco a leggere la fotografia della giornata.'}</p><button class="tasto" type="button" data-azione="aggiorna">Riprova</button></div>`;
  if (!S.letta) return '<div class="vuoto"><p>Leggo la giornata…</p></div>';
  return `<div class="vuoto"><h2>Qui compare la tua giornata</h2>
    <p>La fotografia la manda il PC: la cosa di oggi, le altre scelte, gli impegni. Non è ancora arrivata.</p>
    <p>Arriva da sola quando il PC è acceso con il suo programma, al massimo dieci minuti dopo.</p>
    <button class="tasto" type="button" data-azione="aggiorna">Controlla di nuovo</button></div>`;
}

function schermoOggi(v) {
  const titolo = `<h1 class="data">${esc(dataLunga(v ? v.giorno : oggi()))}</h1>`;
  if (!v) return titolo + avvisoErrore() + senzaFoto();
  const scelte = v.oggi.scelte.filter((s) => ['aperta', 'fatta'].includes(s.stato));
  const principale = scelte.find((s) => s.principale);
  const altre = [...scelte.filter((s) => s !== principale && s.stato === 'aperta'), ...scelte.filter((s) => s !== principale && s.stato === 'fatta')];
  const rimaste = v.rimasteIeri.length;
  let corpo = '';
  if (!scelte.length) {
    corpo = `<div class="invito">
      <p class="grande">Oggi è ancora vuoto.</p>
      <p>Scegli al massimo ${TETTO} cose e indica la principale.${rimaste ? ` Prima guardi ${rimaste === 1 ? 'la voce rimasta' : `le ${rimaste} voci rimaste`}.` : ''}</p>
      <button class="tasto primo largo" type="button" data-azione="scegli">Scegli per oggi</button></div>`;
  } else {
    if (principale)
      corpo += `<button class="principale${principale.stato === 'fatta' ? ' fatta' : ''}" type="button" data-azione="voce" data-id="${esc(principale.id)}">
        <span class="etichetta">La cosa di oggi${principale.stato === 'fatta' ? ' · fatta' : ''}</span>${testa(principale)}
        <span class="testo taglia cinque">${esc(principale.testo)}</span></button>`;
    else if (aperteDi(v).length) corpo += '<p class="tenue nessuna">Nessuna è la cosa di oggi: tocca una voce per sceglierla.</p>';
    if (altre.length)
      corpo += `<ul class="altre">${altre
        .map((s) => `<li><button class="riga${s.stato === 'fatta' ? ' fatta' : ''}" type="button" data-azione="voce" data-id="${esc(s.id)}">${testa(s)}<span class="taglia due">${esc(s.testo)}</span></button></li>`)
        .join('')}</ul>`;
    const ancora = quanteAncora(v);
    const link = [rimaste ? `${rimaste === 1 ? '1 rimasta' : `${rimaste} rimaste`} da guardare` : '', ancora ? 'Aggiungi' : ''].filter(Boolean);
    if (link.length) corpo += `<div class="sotto"><button class="tasto-testo" type="button" data-azione="scegli">${esc(link.join(' · '))}</button></div>`;
  }
  const domani = spostaGiorno(v.giorno, 1);
  const impegni = `<section class="blocco"><h2>Impegni di oggi</h2>${righeImpegni(v.impegni.filter((i) => i.giorno === v.giorno))}
    <h2>Domani</h2>${righeImpegni(v.impegni.filter((i) => i.giorno === domani))}</section>`;
  const chat = v.nova.chat ? `<a class="tasto largo chat" href="${esc(v.nova.chat)}" target="_blank" rel="noopener">Dillo ${v.nova.nome ? `a ${esc(v.nova.nome)}` : 'all\'assistente'}</a>` : '';
  return titolo + avvisoErrore() + corpo + impegni + chat;
}

function rigaProgetto(p, giorno) {
  const sotto = [mosso(p.aggiornato, giorno), p.aperte ? `${p.aperte} ${p.aperte === 1 ? 'aperta' : 'aperte'}` : ''].filter(Boolean).join(' · ');
  const stato = p.stato && p.stato !== 'attivo' ? `<span class="stato${p.stato === 'bloccato' ? ' bloccato' : ''}">${esc(p.stato)}</span>` : '';
  return `<li class="progetto"><p class="nome">${esc(p.nome)}${stato}</p>
    <p class="prossima taglia due" data-azione="intero">${p.prossima ? esc(p.prossima) : '<span class="tenue">Nessuna prossima azione.</span>'}</p>
    ${sotto ? `<p class="tenue piccolo">${esc(sotto)}</p>` : ''}</li>`;
}

function schermoProgetti(v) {
  const titolo = '<h1 class="data">Progetti</h1>';
  if (!v) return titolo + avvisoErrore() + senzaFoto();
  const attivo = (p) => ['attivo', 'bloccato'].includes(p.stato);
  const attivi = v.progetti.filter(attivo);
  const fermi = v.progetti.filter((p) => !attivo(p));
  if (!v.progetti.length) return `${titolo}${avvisoErrore()}<p class="tenue vuoto">La fotografia non ha progetti.</p>`;
  return `${titolo}${avvisoErrore()}<p class="tenue conto">Attivi ${attivi.length}. Una riga per progetto, con la sua prossima azione.</p>
    ${attivi.length ? `<ul class="progetti">${attivi.map((p) => rigaProgetto(p, v.giorno)).join('')}</ul>` : ''}
    ${fermi.length ? `<details class="fermi"><summary>Fermi (${fermi.length})</summary><ul class="progetti">${fermi.map((p) => rigaProgetto(p, v.giorno)).join('')}</ul></details>` : ''}`;
}

function piede() {
  const righe = [];
  if (S.foto) {
    const eta = etaFoto(S.foto.fatta, Date.now());
    if (eta.testo) righe.push(`<p class="${eta.vecchia ? 'vecchia' : ''}">${esc(eta.testo)}</p>`);
  }
  const daMandare = S.coda.filter((v) => !v.mandata).length;
  const inAttesa = S.coda.length - daMandare;
  if (S.erroreLettura?.tipo === 'rete' || S.erroreInvio?.tipo === 'rete') righe.push('<p>Senza rete: mostro l\'ultima fotografia.</p>');
  if (daMandare) righe.push(`<p>${daMandare === 1 ? '1 cambio da mandare' : `${daMandare} cambi da mandare`}${S.erroreInvio?.tipo === 'rete' ? ': parte quando torna la rete' : ''}.</p>`);
  if (inAttesa) righe.push(`<p>${inAttesa === 1 ? '1 cambio aspetta' : `${inAttesa} cambi aspettano`} il PC.</p>`);
  // Senza fotografia il tasto per riprovare sta già nella pagina.
  const tasti = `<div class="tasti-piede">${S.foto ? '<button class="tasto-testo" type="button" data-azione="aggiorna">Aggiorna</button>' : ''}${inLocale ? '' : '<button class="tasto-testo" type="button" data-azione="cambia-codice">Cambia codice</button>'}</div>`;
  return righe.join('') + tasti;
}

// ---- accesso ----

function schermoAccesso() {
  const a = memoria.leggi(ACCESSO, null);
  const repo = a?.repository || parametri.get('repo') || '';
  return `<h1 class="data">Compiti</h1>
  <form id="accesso" class="accesso">
    <p>Per leggere la tua giornata da questo telefono servono due cose. Restano salvate solo qui.</p>
    <label><span>Repository dei dati</span><input id="acc-repo" placeholder="utente/nome" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(repo)}"></label>
    <label><span>Codice di accesso personale di GitHub</span><input id="acc-codice" type="password" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go"></label>
    <p id="acc-esito" class="esito" role="alert"></p>
    <button class="tasto primo largo" type="submit">Entra</button>
    ${S.fonte ? '<button class="tasto largo" type="button" data-azione="chiudi-accesso">Lascia com\'è</button>' : ''}
    <p class="tenue piccolo">Il codice si crea su GitHub, in Settings › Developer settings › Fine-grained tokens: accesso al solo repository dei dati, permesso «Contents» in lettura e scrittura. Se è scaduto, se ne crea uno nuovo e si incolla qui.</p>
  </form>`;
}

async function entra(evento) {
  evento.preventDefault();
  const esito = $('#acc-esito');
  const repository = $('#acc-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
  const codice = $('#acc-codice').value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !codice) {
    esito.textContent = 'Servono il repository (utente/nome) e il codice di accesso.';
    return;
  }
  esito.textContent = 'Controllo l\'accesso…';
  const prova = fonteGitHub({ repository, codice, api: API });
  try {
    await prova.leggi('');
  } catch (e) {
    if (e.tipo !== 'mancante') {
      esito.textContent = e.tipo === 'rete' ? 'Senza rete non posso controllare il codice: riprova quando c\'è la rete.' : e.message;
      return;
    }
  }
  const prima = memoria.leggi(ACCESSO, null);
  // La memoria della pagina di prima (tutti i compiti letti) non serve più.
  if (prima?.repository) memoria.togli(`compiti-letti:${prima.repository}`);
  memoria.scrivi(ACCESSO, { repository, codice });
  S.fonte = prova;
  S.accesso = false;
  S.erroreLettura = null;
  S.erroreInvio = null;
  carica();
  disegna();
  await aggiorna();
  invia();
}

// ---- la voce aperta ----

function foglioVoce() {
  const d = $('#voce');
  const v = vista();
  const s = v?.oggi.scelte.find((x) => x.id === S.voce && ['aperta', 'fatta'].includes(x.stato));
  if (!s) {
    if (d.open) d.close();
    return;
  }
  const tasti =
    s.stato === 'aperta'
      ? `<button class="tasto primo largo" type="button" data-azione="fai" data-tipo="fatta">Fatta</button>
         <div class="coppia"><button class="tasto" type="button" data-azione="fai" data-tipo="domani">Domani</button><button class="tasto" type="button" data-azione="fai" data-tipo="torna">${nomeTorna(s)}</button></div>
         ${s.principale ? '' : '<button class="tasto largo" type="button" data-azione="fai" data-tipo="principale">È la principale</button>'}`
      : '<p class="tenue">Fatta. Se è stata segnata per sbaglio, si riapre sul PC.</p>';
  d.innerHTML = `<div class="dentro">${s.principale ? '<p class="etichetta">La cosa di oggi</p>' : ''}${testa(s)}
    <p class="intero">${esc(s.testo)}</p>${tasti}
    <button class="tasto-testo largo" type="button" data-azione="chiudi-voce">Chiudi</button></div>`;
}

const DETTO = { fatta: 'Fatta.', domani: 'Spostata a domani.', torna: 'Tolta da oggi.', principale: 'È la cosa di oggi.' };

// ---- la scelta della giornata ----

function nuovaBozza() {
  S.bozza = { passo: 1, richieste: [], principale: null, conta: 0 };
}

const vistaBozza = () => S.bozza.richieste.reduce(applica, vista());

function listeBozza() {
  const v = vistaBozza();
  const aperte = aperteDi(v);
  const ancora = quanteAncora(v);
  const pieno = ancora === 0;
  $('#scegli-conto').textContent = pieno ? `Ne hai ${TETTO}` : `Ancora ${ancora}`;
  const corpo = $('#scegli-liste');
  const fondo = $('#scegli-fondo');
  if (S.bozza.passo === 2) {
    const scelta = S.bozza.principale ?? aperte.find((s) => s.principale)?.id ?? aperte[0]?.id ?? null;
    S.bozza.principale = scelta;
    corpo.innerHTML = aperte.length
      ? `<h2 class="domanda">Qual è la cosa di oggi?</h2><ul class="scelte">${aperte
          .map((s) => `<li><button class="riga scelta${s.id === scelta ? ' presa' : ''}" type="button" data-azione="principale-bozza" data-id="${esc(s.id)}" aria-pressed="${s.id === scelta}">${testa(s)}<span class="taglia tre">${esc(s.testo)}</span></button></li>`)
          .join('')}</ul>`
      : '<p class="tenue vuoto">Non hai scelto niente: Oggi resta vuoto.</p>';
    fondo.innerHTML = `<button class="tasto" type="button" data-azione="indietro-bozza">Indietro</button><button class="tasto primo" type="button" data-azione="conferma-bozza">Conferma</button>`;
    $('#scegli-scrivi').hidden = true;
    return;
  }
  $('#scegli-scrivi').hidden = false;
  const scelte = aperte.length
    ? `<section><h2>Scelte</h2><ul class="scelte">${aperte
        .map((s) => `<li class="con-tasto">${testa(s)}<span class="taglia due" data-azione="intero">${esc(s.testo)}</span><button class="tasto piccolo" type="button" data-azione="togli-bozza" data-id="${esc(s.id)}">Togli</button></li>`)
        .join('')}</ul></section>`
    : '';
  const rimaste = v.rimasteIeri.length
    ? `<section><h2>Rimaste</h2><p class="tenue piccolo">Non passano da sole a oggi: per ognuna decidi tu.</p><ul class="scelte">${v.rimasteIeri
        .map(
          (s) => `<li>${testa(s)}<span class="taglia due" data-azione="intero">${esc(s.testo)}</span>
          <div class="tre-tasti"><button class="tasto piccolo" type="button" data-azione="rimasta" data-tipo="scegli" data-id="${esc(s.id)}"${pieno ? ' disabled' : ''}>Oggi</button><button class="tasto piccolo" type="button" data-azione="rimasta" data-tipo="torna" data-id="${esc(s.id)}">${nomeTorna(s)}</button><button class="tasto piccolo" type="button" data-azione="rimasta" data-tipo="via" data-id="${esc(s.id)}">Via</button></div></li>`,
        )
        .join('')}</ul></section>`
    : '';
  const proposte = v.proposte.filter((p) => p.origine !== 'ieri');
  const elenco = proposte.length
    ? `<section><h2>Proposte</h2><p class="tenue piccolo">Una per progetto, più le tue cose personali.</p><ul class="scelte">${proposte
        .map((p) => `<li class="con-tasto">${testa(p)}<span class="taglia due" data-azione="intero">${esc(p.testo)}</span><button class="tasto piccolo" type="button" data-azione="proposta" data-id="${esc(p.id)}"${pieno ? ' disabled' : ''}>Oggi</button></li>`)
        .join('')}</ul></section>`
    : '';
  corpo.innerHTML = `${pieno ? `<p class="nota">Ne hai già ${TETTO}: togline una per sceglierne un'altra.</p>` : ''}${scelte}${rimaste}${elenco}`;
  $('#scegli-aggiungi').disabled = pieno;
  fondo.innerHTML = `<button class="tasto" type="button" data-azione="chiudi-bozza">Lascia stare</button><button class="tasto primo" type="button" data-azione="avanti-bozza">Avanti</button>`;
}

function apriBozza() {
  if (!vista()) return;
  nuovaBozza();
  const d = $('#scegli');
  d.innerHTML = `<div class="testa-foglio"><h2>Scegli per oggi</h2><span id="scegli-conto" class="conto" aria-live="polite"></span></div>
    <div class="corpo-foglio"><div id="scegli-liste"></div>
      <form id="scegli-scrivi" class="scrivi"><label for="scegli-testo">Scrivi tu</label>
        <div class="riga-scrivi"><input id="scegli-testo" maxlength="${LIMITE_TESTO}" autocomplete="off" enterkeyhint="done" placeholder="Una cosa da fare oggi"><button id="scegli-aggiungi" class="tasto" type="submit">Aggiungi</button></div></form></div>
    <div id="scegli-fondo" class="fondo-foglio"></div>`;
  listeBozza();
  d.showModal();
  d.querySelector('.corpo-foglio').scrollTop = 0;
}

function bozza(una) {
  S.bozza.richieste.push(una);
  listeBozza();
}

function togliDallaBozza(id) {
  const prima = S.bozza.richieste.length;
  S.bozza.richieste = S.bozza.richieste.filter((r) => !(['scegli', 'aggiungi'].includes(r.tipo) && (r.id === id || r.proposta?.id === id)));
  if (S.bozza.richieste.length === prima) S.bozza.richieste.push({ tipo: 'togli', id });
  if (S.bozza.principale === id) S.bozza.principale = null;
  listeBozza();
}

async function confermaBozza() {
  const v = vistaBozza();
  const lista = S.bozza.richieste.map((r) => ({ tipo: r.tipo, id: r.id ?? null, proposta: r.proposta ?? null, testo: r.testo ?? null }));
  const scelta = S.bozza.principale;
  if (scelta && aperteDi(v).some((s) => s.id === scelta) && !aperteDi(v).find((s) => s.id === scelta).principale) lista.push({ tipo: 'principale', id: scelta });
  $('#scegli').close();
  S.bozza = null;
  if (lista.length) await chiedi(lista, aperteDi(v).length ? 'Giornata scelta.' : 'Fatto.');
}

// ---- disegno ----

function disegna() {
  document.body.classList.toggle('fuori', !S.fonte || S.accesso);
  const schermo = $('#schermo');
  if (!S.fonte || S.accesso) {
    if (!$('#accesso')) schermo.innerHTML = schermoAccesso();
    $('#piede').innerHTML = '';
    return;
  }
  const v = vista();
  schermo.innerHTML = S.schermo === 'progetti' ? schermoProgetti(v) : schermoOggi(v);
  $('#piede').innerHTML = piede();
  for (const a of document.querySelectorAll('.barra a')) {
    if (a.dataset.schermo === S.schermo) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if ($('#voce').open) foglioVoce();
  if (S.bozza && $('#scegli').open) listeBozza();
}

// ---- avvisi ----

let orologio;
function avvisa(testo, annullabili = []) {
  const a = $('#avviso');
  S.annullabili = annullabili;
  a.innerHTML = `<span>${esc(testo)}</span>${annullabili.length ? '<button class="tasto-testo" type="button" data-azione="annulla">Annulla</button>' : ''}`;
  a.hidden = false;
  clearTimeout(orologio);
  orologio = setTimeout(nascondiAvviso, annullabili.length ? ATTESA_ANNULLA_MS : 3500);
}
function nascondiAvviso() {
  $('#avviso').hidden = true;
  S.annullabili = [];
}

// ---- tocchi ----

document.addEventListener('click', async (evento) => {
  const t = evento.target.closest('[data-azione]');
  if (!t || t.disabled) return;
  const v = vista();
  switch (t.dataset.azione) {
    case 'intero':
      return t.classList.toggle('aperto');
    case 'aggiorna':
      await aggiorna();
      return invia();
    case 'cambia-codice':
      S.accesso = true;
      $('#schermo').innerHTML = '';
      return disegna();
    case 'chiudi-accesso':
      S.accesso = false;
      $('#schermo').innerHTML = '';
      return disegna();
    case 'annulla':
      return annulla();
    case 'voce':
      S.voce = t.dataset.id;
      foglioVoce();
      return $('#voce').open || $('#voce').showModal();
    case 'chiudi-voce':
      return $('#voce').close();
    case 'fai': {
      const id = S.voce;
      $('#voce').close();
      if (v && id) await chiedi([{ tipo: t.dataset.tipo, id }], DETTO[t.dataset.tipo]);
      return;
    }
    case 'scegli':
      return apriBozza();
    case 'proposta': {
      const p = vistaBozza().proposte.find((x) => x.id === t.dataset.id);
      if (p) bozza({ tipo: 'scegli', id: p.id, proposta: p });
      return;
    }
    case 'rimasta': {
      const s = vistaBozza().rimasteIeri.find((x) => x.id === t.dataset.id);
      if (!s) return;
      if (t.dataset.tipo === 'scegli') bozza({ tipo: 'scegli', id: s.id, proposta: { id: s.id, testo: s.testo, progetto: s.progetto, nomeProgetto: s.nomeProgetto, origine: 'ieri', rif: s.rif } });
      else bozza({ tipo: t.dataset.tipo, id: s.id });
      return;
    }
    case 'togli-bozza':
      return togliDallaBozza(t.dataset.id);
    case 'avanti-bozza':
      S.bozza.passo = 2;
      listeBozza();
      $('#scegli .corpo-foglio').scrollTop = 0;
      return;
    case 'indietro-bozza':
      S.bozza.passo = 1;
      return listeBozza();
    case 'principale-bozza':
      S.bozza.principale = t.dataset.id;
      return listeBozza();
    case 'conferma-bozza':
      return confermaBozza();
    case 'chiudi-bozza':
      S.bozza = null;
      return $('#scegli').close();
  }
});

document.addEventListener('submit', (evento) => {
  if (evento.target.id === 'accesso') return entra(evento);
  if (evento.target.id === 'scegli-scrivi') {
    evento.preventDefault();
    const campo = $('#scegli-testo');
    const detto = piano(campo.value).slice(0, LIMITE_TESTO);
    if (!detto || !S.bozza || quanteAncora(vistaBozza()) === 0) return;
    S.bozza.conta += 1;
    bozza({ tipo: 'aggiungi', id: `bozza-${S.bozza.conta}`, testo: detto });
    campo.value = '';
  }
});

// Chiudere la scelta con il tasto Indietro del telefono o con Esc vale come «Lascia stare».
$('#scegli').addEventListener('close', () => (S.bozza = null));
// Un tocco fuori dal foglio della voce lo chiude.
$('#voce').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
});

function vaiA() {
  S.schermo = location.hash === '#progetti' ? 'progetti' : 'oggi';
  disegna();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', vaiA);
window.addEventListener('online', () => {
  invia();
  aggiorna();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  aggiorna();
  invia();
});
setInterval(() => {
  if (document.visibilityState === 'visible') aggiorna();
}, OGNI_QUANTO_MS);

// ---- partenza: prima la memoria, poi la rete ----

S.fonte = fonteSalvata();
S.schermo = location.hash === '#progetti' ? 'progetti' : 'oggi';
if (S.fonte) {
  carica();
  const a = memoria.leggi(ACCESSO, null);
  if (a?.repository) memoria.togli(`compiti-letti:${a.repository}`);
}
disegna();
if (S.fonte) {
  aggiorna();
  invia();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
