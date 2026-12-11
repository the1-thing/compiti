// Prove delle due fonti con un `fetch` finto: nessuna rete vera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fonteGitHub, fonteLocale } from '../fonte.js';

function finto(risposte) {
  const chiamate = [];
  globalThis.fetch = async (indirizzo, opzioni = {}) => {
    chiamate.push({ indirizzo, opzioni });
    const r = risposte.shift();
    if (r === 'rete') throw new TypeError('Failed to fetch');
    return new Response(r.corpo ?? null, { status: r.stato, headers: r.intestazioni || {} });
  };
  return chiamate;
}

const gh = () => fonteGitHub({ repository: 'utente/dati', codice: 'prova', api: 'https://api.esempio' });

test('GitHub: una sola richiesta, con l\'etichetta di versione', async () => {
  const chiamate = finto([{ stato: 200, corpo: '{"giorno":"2030-03-10"}', intestazioni: { etag: '"v1"' } }, { stato: 304 }]);
  const prima = await gh().leggi('');
  assert.deepEqual(prima, { foto: { giorno: '2030-03-10' }, etichetta: '"v1"' });
  assert.deepEqual(await gh().leggi('"v1"'), { invariata: true });
  assert.equal(chiamate.length, 2);
  assert.equal(chiamate[0].indirizzo, 'https://api.esempio/repos/utente/dati/contents/istantanea.json?ref=main');
  assert.equal(chiamate[0].opzioni.headers['if-none-match'], undefined);
  assert.equal(chiamate[1].opzioni.headers['if-none-match'], '"v1"');
  assert.equal(chiamate[1].opzioni.headers.accept, 'application/vnd.github.raw+json');
  assert.equal(chiamate[1].opzioni.headers.authorization, 'Bearer prova');
});

test('GitHub: codice scaduto, repository sbagliato, fotografia che manca, rete assente', async () => {
  finto([{ stato: 401 }]);
  await assert.rejects(gh().leggi(''), { tipo: 'codice' });
  finto([{ stato: 404 }, { stato: 404 }]);
  await assert.rejects(gh().leggi(''), { tipo: 'repository' });
  finto([{ stato: 404 }, { stato: 200, corpo: '{}' }]);
  await assert.rejects(gh().leggi(''), { tipo: 'mancante' });
  finto(['rete']);
  await assert.rejects(gh().leggi(''), { tipo: 'rete' });
  finto([{ stato: 403, intestazioni: { 'x-ratelimit-remaining': '0' } }]);
  await assert.rejects(gh().leggi(''), { tipo: 'limite' });
});

test('GitHub: una richiesta scrive solo in richieste/, e un doppione non è un errore', async () => {
  const chiamate = finto([{ stato: 201, corpo: '{}' }, { stato: 422, corpo: '{"message":"Invalid request.\\n\\n\\"sha\\" wasn\'t supplied."}' }, { stato: 409 }]);
  const testo = '{"tipo":"fatta"}';
  await gh().manda('20300310-090507-abcd.json', testo);
  assert.equal(chiamate[0].indirizzo, 'https://api.esempio/repos/utente/dati/contents/richieste/20300310-090507-abcd.json');
  assert.equal(chiamate[0].opzioni.method, 'PUT');
  const corpo = JSON.parse(chiamate[0].opzioni.body);
  assert.equal(Buffer.from(corpo.content, 'base64').toString('utf8'), testo);
  assert.equal(corpo.sha, undefined, 'mai sopra un file che c\'è già');
  await gh().manda('20300310-090508-abcd.json', testo);
  await assert.rejects(gh().manda('20300310-090509-abcd.json', testo), { tipo: 'riprova' });
  await assert.rejects(gh().manda('../progetti.json', testo), { tipo: 'altro' });
});

test('locale: le stesse due operazioni sul server del PC', async () => {
  const chiamate = finto([{ stato: 304 }, { stato: 404 }, { stato: 200, corpo: '{"ok":true}' }]);
  assert.deepEqual(await fonteLocale().leggi('"v"'), { invariata: true });
  await assert.rejects(fonteLocale().leggi(''), { tipo: 'mancante' });
  await fonteLocale().manda('20300310-090507-abcd.json', '{}');
  assert.equal(chiamate[2].indirizzo, '/api/richiesta');
  assert.deepEqual(JSON.parse(chiamate[2].opzioni.body), { nome: '20300310-090507-abcd.json', testo: '{}' });
});
