// La logica della pagina del telefono, senza DOM: si prova con `node --test prove/*.test.mjs`.
//
// Il telefono legge una sola fotografia scritta dal PC (`istantanea.json`) e, per ogni tocco,
// scrive una richiesta (`richieste/<AAAAMMGG-HHMMSS>-<4 lettere>.json`) che il PC applica.
// Finché il PC non ha mandato una fotografia che le contiene, le richieste si vedono già
// applicate sullo schermo: qui c'è lo stesso calcolo che fa il PC, in piccolo.
//
// Le regole sono quelle del PC: al massimo 5 voci aperte, una sola principale; la prima voce
// scelta diventa principale se non ce n'è un'altra aperta; nulla passa da solo al giorno dopo.

export const TETTO = 5;
export const LIMITE_TESTO = 300;
// Dopo quanto una richiesta mandata si considera vista dal PC: il PC scarica da GitHub
// al massimo una volta al minuto e applica le richieste prima di scrivere la fotografia.
export const MARGINE_PC_MS = 90_000;
export const TIPI = ['fatta', 'domani', 'torna', 'via', 'principale', 'scegli', 'togli', 'aggiungi'];

const STATI = ['aperta', 'fatta', 'domani', 'tornata', 'via'];
const ORIGINI = ['overseer', 'nova', 'libera', 'ieri'];
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;
const due = (n) => String(n).padStart(2, '0');
const copia = (x) => JSON.parse(JSON.stringify(x));
const testo = (v) => (typeof v === 'string' ? v : '');
const forseTesto = (v) => (typeof v === 'string' && v !== '' ? v : null);
export const piano = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// ---- giorni e ore ----

export const giornoDi = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
};

export const spostaGiorno = (giorno, quanti) => new Date(Date.parse(`${giorno}T00:00:00Z`) + quanti * 86_400_000).toISOString().slice(0, 10);

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

// «venerdì 11 dicembre»
export function dataLunga(giorno) {
  if (!GIORNO.test(giorno || '')) return '';
  const d = new Date(`${giorno}T12:00:00Z`);
  return `${GIORNI[d.getUTCDay()]} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]}`;
}

export const oraDi = (ms) => {
  const d = new Date(ms);
  return `${due(d.getHours())}:${due(d.getMinutes())}`;
};

// La riga in fondo alla pagina: da quanto il PC non manda una fotografia.
export function etaFoto(fatta, adessoMs) {
  const ms = Date.parse(fatta || '');
  if (Number.isNaN(ms)) return { testo: '', vecchia: false };
  const giorno = giornoDi(ms);
  const oggi = giornoDi(adessoMs);
  if (adessoMs - ms >= 86_400_000) return { testo: `Il PC non aggiorna da ${dataLunga(giorno)} alle ${oraDi(ms)}.`, vecchia: true };
  if (giorno === oggi || ms > adessoMs) return { testo: `Aggiornato alle ${oraDi(ms)} dal PC.`, vecchia: false };
  return { testo: `Aggiornato ieri alle ${oraDi(ms)} dal PC.`, vecchia: false };
}

// «mosso oggi», «ieri», «3 giorni fa», «ultima mossa il 18 novembre»
export function mosso(aggiornato, oggi) {
  if (!GIORNO.test(aggiornato || '') || !GIORNO.test(oggi || '')) return '';
  const giorni = Math.round((Date.parse(`${oggi}T00:00:00Z`) - Date.parse(`${aggiornato}T00:00:00Z`)) / 86_400_000);
  if (giorni <= 0) return 'mosso oggi';
  if (giorni === 1) return 'mosso ieri';
  if (giorni < 14) return `mosso ${giorni} giorni fa`;
  const d = new Date(`${aggiornato}T12:00:00Z`);
  return `ultima mossa il ${d.getUTCDate()} ${MESI[d.getUTCMonth()]}`;
}

// ---- la fotografia ----

const scelta = (s) =>
  s && typeof s === 'object' && typeof s.id === 'string' && typeof s.testo === 'string'
    ? {
        id: s.id,
        testo: s.testo,
        progetto: forseTesto(s.progetto),
        nomeProgetto: forseTesto(s.nomeProgetto),
        origine: ORIGINI.includes(s.origine) ? s.origine : 'libera',
        rif: forseTesto(s.rif),
        principale: s.principale === true,
        stato: STATI.includes(s.stato) ? s.stato : 'aperta',
        quando: testo(s.quando),
      }
    : null;

const proposta = (p) =>
  p && typeof p === 'object' && typeof p.id === 'string' && typeof p.testo === 'string'
    ? { id: p.id, testo: p.testo, progetto: forseTesto(p.progetto), nomeProgetto: forseTesto(p.nomeProgetto), origine: ORIGINI.includes(p.origine) ? p.origine : 'libera', rif: forseTesto(p.rif) }
    : null;

const lista = (v, fn) => (Array.isArray(v) ? v.map(fn).filter(Boolean) : []);

// La fotografia com'è arrivata, ripulita: quello che manca diventa vuoto, mai un errore a metà disegno.
export function leggiFoto(dato) {
  if (!dato || typeof dato !== 'object' || !GIORNO.test(dato.giorno || '')) return null;
  const oggi = dato.oggi && typeof dato.oggi === 'object' ? dato.oggi : {};
  const chat = typeof dato.nova?.chat === 'string' && /^(https:\/\/|tg:\/\/)/i.test(dato.nova.chat) ? dato.nova.chat : null;
  return {
    fatta: testo(dato.fatta),
    giorno: dato.giorno,
    oggi: { giorno: GIORNO.test(oggi.giorno || '') ? oggi.giorno : dato.giorno, pianificato: forseTesto(oggi.pianificato), scelte: lista(oggi.scelte, scelta) },
    rimasteIeri: lista(dato.rimasteIeri, scelta),
    impegni: lista(dato.impegni, (i) =>
      i && typeof i === 'object' && GIORNO.test(i.giorno || '')
        ? { giorno: i.giorno, ora: forseTesto(i.ora), fine: forseTesto(i.fine), titolo: testo(i.titolo), fonte: testo(i.fonte), progetto: forseTesto(i.progetto) }
        : null,
    ),
    proposte: lista(dato.proposte, proposta),
    progetti: lista(dato.progetti, (p) =>
      p && typeof p === 'object' && typeof p.id === 'string'
        ? { id: p.id, nome: testo(p.nome) || p.id, stato: testo(p.stato), prossima: forseTesto(p.prossima), aperte: Number(p.aperte) || 0, aggiornato: testo(p.aggiornato) }
        : null,
    ),
    // Il nome con cui chiamare l'assistente sul tasto, se la fotografia lo dice.
    nova: { chat, nome: chat && typeof dato.nova?.nome === 'string' ? piano(dato.nova.nome).slice(0, 40) : null },
  };
}

const comeProposta = (s, origine = s.origine) => ({ id: s.id, testo: s.testo, progetto: s.progetto, nomeProgetto: s.nomeProgetto, origine, rif: s.rif });

// La fotografia portata al giorno del telefono. Se il PC è rimasto spento dopo mezzanotte, la
// fotografia è di un giorno prima: il telefono fa lo stesso conto che farà il PC. Oggi parte con
// le voci spostate a «Domani»; le voci rimaste aperte diventano «rimaste».
export function fotoDelGiorno(foto, giorno) {
  const f = copia(foto);
  if (!(f.giorno < giorno)) return f;
  const aperte = f.oggi.scelte.filter((s) => s.stato === 'aperta');
  const aDomani = f.oggi.scelte.filter((s) => s.stato === 'domani').map((s) => ({ ...s, stato: 'aperta', principale: false }));
  let scelte = [];
  let rimaste;
  if (giorno === spostaGiorno(f.giorno, 1)) {
    scelte = aDomani;
    rimaste = aperte.length ? aperte : f.rimasteIeri;
  } else {
    rimaste = aDomani.length ? aDomani : aperte.length ? aperte : f.rimasteIeri;
  }
  const prese = new Set(scelte.map((s) => s.id));
  rimaste = rimaste.filter((s) => !prese.has(s.id));
  const delleRimaste = new Set(rimaste.map((s) => s.id));
  return {
    ...f,
    giorno,
    oggi: { giorno, pianificato: null, scelte },
    rimasteIeri: rimaste,
    proposte: [...rimaste.map((s) => comeProposta(s, 'ieri')), ...f.proposte.filter((p) => p.origine !== 'ieri' && !prese.has(p.id) && !delleRimaste.has(p.id))],
  };
}

// ---- le richieste ----

export const aperteDi = (v) => v.oggi.scelte.filter((s) => s.stato === 'aperta');
export const quanteAncora = (v) => Math.max(0, TETTO - aperteDi(v).length);

// Una richiesta applicata alla vista, come la applicherà il PC. Restituisce la stessa vista
// (lo stesso oggetto) se la richiesta non cambia nulla: così si sa quando il PC l'ha già fatta.
export function applica(v, r) {
  if (!r || !TIPI.includes(r.tipo)) return v;
  // Una richiesta di un altro giorno: il PC la applica al file di quel giorno. Di un giorno dopo
  // non si vede ancora; di un giorno prima tocca solo le rimaste.
  if (GIORNO.test(r.giorno || '') && r.giorno > v.giorno) return v;
  const diPrima = GIORNO.test(r.giorno || '') && r.giorno < v.giorno;
  if (diPrima && !['fatta', 'domani', 'torna', 'via'].includes(r.tipo)) return v;
  const n = copia(v);
  const quando = testo(r.quando);
  const trova = (id) => (diPrima ? undefined : n.oggi.scelte.find((s) => s.id === id));
  const togliRimasta = (id) => {
    const prima = n.rimasteIeri.length;
    n.rimasteIeri = n.rimasteIeri.filter((s) => s.id !== id);
    n.proposte = n.proposte.filter((p) => !(p.id === id && p.origine === 'ieri'));
    return n.rimasteIeri.length !== prima;
  };
  // Una voce che esce dalla giornata torna tra le proposte, come la proporrà il PC.
  const riproponi = (s) => {
    if (n.proposte.some((p) => p.id === s.id)) return;
    if (s.progetto && s.rif) n.proposte.push(comeProposta(s, 'overseer'));
    else if (s.origine === 'nova') n.proposte.push(comeProposta(s, 'nova'));
  };
  const metti = (voce) => {
    const c = trova(voce.id);
    if (c && ['aperta', 'fatta'].includes(c.stato)) return false;
    if (aperteDi(n).length >= TETTO) return false;
    const nuova = { id: voce.id, testo: voce.testo, progetto: voce.progetto ?? null, nomeProgetto: voce.nomeProgetto ?? null, origine: voce.origine, rif: voce.rif ?? null, principale: false, stato: 'aperta', quando };
    n.oggi.scelte = c ? n.oggi.scelte.map((s) => (s.id === voce.id ? nuova : s)) : [...n.oggi.scelte, nuova];
    if (!n.oggi.scelte.some((s) => s.principale && s.stato === 'aperta')) n.oggi.scelte = n.oggi.scelte.map((s) => ({ ...s, principale: s.id === nuova.id }));
    n.oggi.pianificato ??= quando;
    n.proposte = n.proposte.filter((p) => p.id !== voce.id);
    return true;
  };

  let cambiato = false;
  switch (r.tipo) {
    case 'scegli': {
      const p = proposta(r.proposta) || n.proposte.find((x) => x.id === r.id);
      if (!p) break;
      cambiato = metti(p);
      if (cambiato && p.origine === 'ieri') togliRimasta(p.id);
      break;
    }
    case 'aggiungi': {
      const detto = piano(r.testo).slice(0, LIMITE_TESTO);
      if (detto && typeof r.id === 'string') cambiato = metti({ id: r.id, testo: detto, progetto: null, nomeProgetto: null, origine: 'libera', rif: null });
      break;
    }
    case 'togli': {
      const c = trova(r.id);
      if (!c) break;
      n.oggi.scelte = n.oggi.scelte.filter((s) => s.id !== r.id);
      riproponi(c);
      cambiato = true;
      break;
    }
    case 'principale': {
      const c = trova(r.id);
      if (!c || c.stato !== 'aperta' || n.oggi.scelte.every((s) => s.principale === (s.id === r.id))) break;
      n.oggi.scelte = n.oggi.scelte.map((s) => ({ ...s, principale: s.id === r.id }));
      cambiato = true;
      break;
    }
    case 'fatta': {
      const c = trova(r.id);
      if (c) {
        if (c.stato === 'fatta') break;
        Object.assign(c, { stato: 'fatta', quando });
        cambiato = true;
      } else cambiato = togliRimasta(r.id);
      break;
    }
    case 'domani':
    case 'torna':
    case 'via': {
      const c = trova(r.id);
      if (c) {
        if (c.stato !== 'aperta') break;
        Object.assign(c, { stato: { domani: 'domani', torna: 'tornata', via: 'via' }[r.tipo], principale: false, quando });
        riproponi(c);
        cambiato = true;
      } else cambiato = togliRimasta(r.id);
      break;
    }
  }
  return cambiato ? n : v;
}

// Che cosa si vede: la fotografia, portata al giorno del telefono, con sopra le richieste in coda.
export function vistaDi(foto, coda, giorno) {
  let v = fotoDelGiorno(foto, giorno);
  for (const voce of coda) v = applica(v, voce.richiesta);
  return v;
}

// Arrivata una fotografia nuova, escono dalla coda le richieste già mandate che il PC ha visto:
// quelle che non cambiano più nulla, e quelle mandate ben prima che la fotografia fosse fatta.
// Quelle ancora da mandare restano sempre.
export function pulisciCoda(coda, foto, giorno) {
  const fatta = Date.parse(foto?.fatta || '');
  let v = fotoDelGiorno(foto, giorno);
  const resta = [];
  for (const voce of coda) {
    const dopo = applica(v, voce.richiesta);
    if (voce.mandata) {
      const vista = !Number.isNaN(fatta) && Date.parse(voce.mandata) + MARGINE_PC_MS < fatta;
      if (vista || dopo === v) continue;
    }
    v = dopo;
    resta.push(voce);
  }
  return resta;
}

// ---- i nomi dei file delle richieste ----

const stampa = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}${due(d.getMonth() + 1)}${due(d.getDate())}-${due(d.getHours())}${due(d.getMinutes())}${due(d.getSeconds())}`;
};

export const lettereACaso = (caso = Math.random) => Array.from({ length: 4 }, () => String.fromCharCode(97 + Math.floor(caso() * 26))).join('');

// Il PC applica le richieste in ordine di nome: due tocchi nello stesso secondo devono avere
// nomi in ordine. Se il secondo è già stato usato, si va al secondo dopo.
export function nomeRichiesta(adessoMs, ultimo = '', lettere = lettereACaso()) {
  let ms = Math.floor(adessoMs / 1000) * 1000;
  let segno = stampa(ms);
  for (let giri = 0; ultimo && segno <= ultimo && giri < 100_000; giri++) {
    ms += 1000;
    segno = stampa(ms);
  }
  return { nome: `${segno}-${lettere}.json`, segno };
}

// L'id che il PC darà a una voce scritta a mano: `l-` + i primi 10 caratteri dell'impronta SHA-1
// del nome del file della richiesta. Calcolarlo qui permette di toccare la voce prima che il PC
// l'abbia applicata.
export async function idVoceAMano(nome) {
  const impronta = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(nome));
  return `l-${Array.from(new Uint8Array(impronta), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 10)}`;
}

// La richiesta come la vuole il PC (contratto C3).
export function richiesta({ tipo, giorno, quandoMs, id = null, proposta: p = null, testo: t = null }) {
  return {
    quando: new Date(quandoMs).toISOString(),
    giorno,
    tipo,
    id: typeof id === 'string' ? id : null,
    proposta: p ? { id: p.id, testo: p.testo, progetto: p.progetto ?? null, nomeProgetto: p.nomeProgetto ?? null, origine: p.origine, rif: p.rif ?? null } : null,
    testo: typeof t === 'string' ? t : null,
  };
}
