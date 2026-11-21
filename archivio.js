// L'archivio dei compiti visto dalla pagina. Ne esistono due, con le stesse operazioni:
//
//   carica()                          → { file: [{ percorso, versione, testo }] }
//   salva(percorso, testo, versione)  → { versione }   (rifiuta con .conflitto se il file è cambiato)
//   mandaAClaude(percorso)            → apre Claude sul compito (solo dove puoAprireClaude è vero)
//
// - locale: il server sul PC, che lavora sui file della cartella `dati`.
// - GitHub: un repository privato, letto e scritto direttamente dal browser con un codice di accesso
//   personale. È quello che si usa dal telefono.

// ---------- locale ----------

async function chiama(indirizzo, dati) {
  let risposta;
  try {
    risposta = await fetch(indirizzo, dati ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dati) } : undefined);
  } catch {
    throw new Error('L\'archivio non risponde: controlla che il server dei compiti sia acceso.');
  }
  const esito = await risposta.json().catch(() => ({}));
  if (risposta.ok) return esito;
  const errore = new Error(esito.errore || `Errore ${risposta.status}`);
  if (risposta.status === 409) errore.conflitto = esito;
  throw errore;
}

export function archivioLocale() {
  return {
    nome: 'locale',
    puoAprireClaude: true,
    carica: () => chiama('/api/tutto'),
    salva: (percorso, testo, versione) => chiama('/api/salva', { percorso, testo, versione }),
    mandaAClaude: (percorso) => chiama('/api/claude', { percorso }),
  };
}

// ---------- GitHub ----------

const RAW = 'application/vnd.github.raw+json';

function inBase64(testo) {
  const byte = new TextEncoder().encode(testo);
  let s = '';
  for (let i = 0; i < byte.length; i += 0x8000) s += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  return btoa(s);
}
const daBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const via = (percorso) => percorso.split('/').map(encodeURIComponent).join('/');

// Come la pagina parla con GitHub dal browser. Il codice di accesso resta su questo dispositivo.
export function trasportoGitHub(codice) {
  return async (metodo, percorso, { corpo, accetta } = {}) => {
    let r;
    try {
      r = await fetch('https://api.github.com' + percorso, {
        method: metodo,
        cache: 'no-store', // senza, il browser riusa per un minuto l'elenco vecchio
        headers: { authorization: `Bearer ${codice}`, accept: accetta || 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(corpo ? { 'content-type': 'application/json' } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    } catch {
      throw new Error('GitHub non risponde: controlla la connessione.');
    }
    return { stato: r.status, testo: await r.text() };
  };
}

// Ricorda i file già letti, per non riscaricarli: si chiede a GitHub solo ciò che è cambiato.
function memoriaDelBrowser(chiave) {
  return {
    leggi() {
      try {
        return JSON.parse(localStorage.getItem(chiave) || '{}');
      } catch {
        return {};
      }
    },
    scrivi(oggetto) {
      try {
        localStorage.setItem(chiave, JSON.stringify(oggetto));
      } catch {
        /* memoria piena o non disponibile: si riscarica la volta dopo */
      }
    },
  };
}

export function archivioGitHub({ repository, ramo = 'main', trasporto, memoria = memoriaDelBrowser(`compiti-letti:${repository}`) }) {
  const base = `/repos/${repository}`;
  const utile = (p) => p === 'progetti.json' || p === 'persone.json' || /^compiti\/[^/]+\.md$/.test(p);

  async function chiedi(metodo, percorso, opzioni) {
    const r = await trasporto(metodo, base + percorso, opzioni);
    if (r.stato === 401) throw new Error('Il codice di accesso non è valido o è scaduto.');
    return r;
  }

  async function carica() {
    const albero = await chiedi('GET', `/git/trees/${encodeURIComponent(ramo)}?recursive=1`);
    if (albero.stato === 404 || albero.stato === 403) throw new Error('Non riesco a leggere il repository: controlla il nome e che il codice di accesso abbia il permesso sui contenuti.');
    if (albero.stato === 409) throw new Error('Il repository è vuoto.');
    if (albero.stato !== 200) throw new Error(`GitHub ha risposto con l'errore ${albero.stato}.`);
    const voci = JSON.parse(albero.testo).tree.filter((v) => v.type === 'blob' && utile(v.path));
    const letti = memoria.leggi();
    const nuovi = {};
    const file = new Array(voci.length);
    let prossimo = 0;
    // Pochi alla volta: la prima volta i file sono tanti, poi quasi tutti arrivano dalla memoria.
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (prossimo < voci.length) {
          const i = prossimo++;
          const v = voci[i];
          let testo = letti[v.sha];
          if (testo === undefined) {
            const r = await chiedi('GET', `/git/blobs/${v.sha}`, { accetta: RAW });
            if (r.stato !== 200) throw new Error(`Non riesco a leggere ${v.path} (errore ${r.stato}).`);
            testo = r.testo;
          }
          nuovi[v.sha] = testo;
          file[i] = { percorso: v.path, versione: v.sha, testo };
        }
      }),
    );
    memoria.scrivi(nuovi);
    return { archivio: 'github', file };
  }

  async function salva(percorso, testo, versione) {
    const titolo = /^titolo:\s*(.+)$/m.exec(testo)?.[1] || percorso;
    const r = await chiedi('PUT', `/contents/${via(percorso)}`, { corpo: { message: `${versione ? 'Aggiorna' : 'Nuovo'}: ${titolo}`.slice(0, 120), content: inBase64(testo), branch: ramo, ...(versione ? { sha: versione } : {}) } });
    if (r.stato === 200 || r.stato === 201) {
      const nuova = JSON.parse(r.testo).content.sha;
      memoria.scrivi({ ...memoria.leggi(), [nuova]: testo });
      return { versione: nuova };
    }
    if (r.stato === 409 || r.stato === 422) {
      // Qualcun altro (Claude dal PC, un altro dispositivo) ha cambiato il file: si restituisce com'è ora.
      const ora = await chiedi('GET', `/contents/${via(percorso)}?ref=${encodeURIComponent(ramo)}`);
      const errore = new Error('Il compito è stato cambiato nel frattempo.');
      errore.conflitto = ora.stato === 200 ? ((j) => ({ versione: j.sha, testo: daBase64(j.content) }))(JSON.parse(ora.testo)) : {};
      throw errore;
    }
    if (r.stato === 403 || r.stato === 404) throw new Error('GitHub ha rifiutato il salvataggio: il codice di accesso deve poter scrivere nei contenuti del repository.');
    throw new Error(`GitHub ha risposto con l'errore ${r.stato}.`);
  }

  return { nome: 'github', puoAprireClaude: false, carica, salva };
}
