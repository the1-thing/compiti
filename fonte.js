// Da dove la pagina del telefono legge la fotografia e dove scrive le richieste. Due fonti,
// con le stesse due operazioni:
//
//   leggi(etichetta)    → { foto, etichetta } | { invariata: true }   (una sola richiesta)
//   manda(nome, testo)  → scrive `richieste/<nome>` e nient'altro
//
// Gli errori hanno un `tipo`: 'rete' (nessuna risposta), 'codice' (codice scaduto o sbagliato),
// 'repository' (nome o permessi), 'mancante' (la fotografia non c'è ancora), 'riprova', 'altro'.
//
// - locale: il server sul PC, che lavora su una cartella di dati.
// - GitHub: il repository privato dei dati, letto e scritto dal browser con un codice di accesso
//   personale che resta su questo dispositivo.

const FOTO = 'istantanea.json';
const NOME = /^\d{8}-\d{6}-[a-z]{4}\.json$/;

const sbaglio = (tipo, messaggio) => Object.assign(new Error(messaggio), { tipo });
const MESSAGGI = {
  rete: 'Senza rete: mostro l\'ultima fotografia.',
  codice: 'Il codice di accesso non vale più: è scaduto o è sbagliato.',
  repository: 'Non riesco a leggere il repository: controlla il nome e che il codice abbia il permesso sui contenuti.',
  mancante: 'Il PC non ha ancora mandato la fotografia della giornata.',
  limite: 'GitHub chiede di aspettare qualche minuto prima di altre richieste.',
};
const errore = (tipo, altro) => sbaglio(tipo, MESSAGGI[tipo] || altro || 'Qualcosa non ha funzionato.');

async function chiama(indirizzo, opzioni) {
  try {
    return await fetch(indirizzo, { cache: 'no-store', ...opzioni });
  } catch {
    throw errore('rete');
  }
}

async function fotoDa(risposta) {
  const etichetta = risposta.headers.get('etag') || '';
  const testo = await risposta.text();
  try {
    return { foto: JSON.parse(testo), etichetta };
  } catch {
    throw errore('altro', 'La fotografia mandata dal PC non si legge.');
  }
}

// ---------- locale ----------

export function fonteLocale() {
  return {
    chiave: 'locale',
    async leggi(etichetta) {
      const r = await chiama('/api/istantanea', { headers: etichetta ? { 'if-none-match': etichetta } : {} });
      if (r.status === 304) return { invariata: true };
      if (r.status === 404) throw errore('mancante');
      if (!r.ok) throw errore('altro', `Il server ha risposto con l'errore ${r.status}.`);
      return fotoDa(r);
    },
    async manda(nome, testo) {
      if (!NOME.test(nome)) throw errore('altro', 'Nome della richiesta non valido.');
      const r = await chiama('/api/richiesta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nome, testo }) });
      if (!r.ok) throw errore(r.status >= 500 ? 'riprova' : 'altro', (await r.json().catch(() => ({}))).errore);
    },
  };
}

// ---------- GitHub ----------

function inBase64(testo) {
  const byte = new TextEncoder().encode(testo);
  let s = '';
  for (let i = 0; i < byte.length; i += 0x8000) s += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fonteGitHub({ repository, codice, api = 'https://api.github.com', ramo = 'main' }) {
  const base = `${api}/repos/${repository}`;
  const intestazioni = (altre = {}) => ({ authorization: `Bearer ${codice}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...altre });
  const finito = (r) => r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0';

  return {
    chiave: `github:${repository}`,
    async leggi(etichetta) {
      // Una sola richiesta: con l'etichetta di versione GitHub risponde 304 se non è cambiato nulla.
      const r = await chiama(`${base}/contents/${FOTO}?ref=${encodeURIComponent(ramo)}`, {
        headers: intestazioni({ accept: 'application/vnd.github.raw+json', ...(etichetta ? { 'if-none-match': etichetta } : {}) }),
      });
      if (r.status === 304) return { invariata: true };
      if (r.status === 200) return fotoDa(r);
      if (r.status === 401) throw errore('codice');
      if (finito(r)) throw errore('limite');
      if (r.status === 404) {
        // Manca il file o manca l'accesso al repository: GitHub risponde 404 in tutti e due i casi.
        const repo = await chiama(base, { headers: intestazioni() });
        if (repo.status === 401) throw errore('codice');
        throw errore(repo.status === 200 ? 'mancante' : 'repository');
      }
      if (r.status === 403) throw errore('repository');
      throw errore('altro', `GitHub ha risposto con l'errore ${r.status}.`);
    },
    async manda(nome, testo) {
      if (!NOME.test(nome)) throw errore('altro', 'Nome della richiesta non valido.');
      const tipo = (() => {
        try {
          return JSON.parse(testo).tipo;
        } catch {
          return '';
        }
      })();
      const r = await chiama(`${base}/contents/richieste/${nome}`, {
        method: 'PUT',
        headers: intestazioni({ 'content-type': 'application/json' }),
        body: JSON.stringify({ message: `Dal telefono: ${tipo || 'richiesta'}`, content: inBase64(testo), branch: ramo }),
      });
      if (r.status === 200 || r.status === 201) return;
      if (r.status === 401) throw errore('codice');
      if (finito(r)) throw errore('limite');
      // Il file c'è già: un invio di prima è arrivato anche se la risposta si è persa.
      if (r.status === 422 && /sha/i.test(await r.text().catch(() => ''))) return;
      if (r.status === 409 || r.status >= 500) throw errore('riprova', 'GitHub era occupato: riprovo tra poco.');
      if (r.status === 403 || r.status === 404) throw errore('altro', 'GitHub ha rifiutato la richiesta: il codice deve poter scrivere nei contenuti del repository.');
      throw errore('altro', `GitHub ha risposto con l'errore ${r.status}.`);
    },
  };
}
