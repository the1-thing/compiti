// Prove della logica della pagina del telefono. Senza dipendenze: `node --test prove/*.test.mjs` dalla cartella della pagina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TETTO, MARGINE_PC_MS, leggiFoto, applica, vistaDi, fotoDelGiorno, pulisciCoda, aperteDi, quanteAncora, nomeRichiesta, idVoceAMano, richiesta, etaFoto, mosso, dataLunga, spostaGiorno } from '../stato.js';

const proposta = (n, altro = {}) => ({ id: `o-${n}`, testo: `Voce ${n}`, progetto: `p${n}`, nomeProgetto: `Progetto ${n}`, origine: 'overseer', rif: `Voce ${n}`, ...altro });
const scelta = (n, altro = {}) => ({ ...proposta(n), principale: false, stato: 'aperta', quando: '2030-03-10T08:00:00.000Z', ...altro });

function foto(altro = {}) {
  return leggiFoto({
    fatta: '2030-03-10T08:00:00.000Z',
    giorno: '2030-03-10',
    oggi: { giorno: '2030-03-10', pianificato: null, scelte: [] },
    rimasteIeri: [],
    impegni: [{ giorno: '2030-03-10', ora: '10:00', fine: null, titolo: 'Telefonata', fonte: 'promemoria', progetto: null }],
    proposte: [1, 2, 3, 4, 5, 6, 7].map((n) => proposta(n)),
    progetti: [{ id: 'p1', nome: 'Progetto 1', stato: 'attivo', prossima: 'Voce 1', aperte: 3, aggiornato: '2030-03-09' }],
    nova: { chat: null },
    ...altro,
  });
}

const chiedi = (tipo, altro = {}) => ({ quando: '2030-03-10T09:00:00.000Z', giorno: '2030-03-10', tipo, id: null, proposta: null, testo: null, ...altro });
const scegli = (n) => chiedi('scegli', { id: `o-${n}`, proposta: proposta(n) });

test('la fotografia si legge senza errori anche se manca qualcosa', () => {
  assert.equal(leggiFoto(null), null);
  assert.equal(leggiFoto({ giorno: 'ieri' }), null);
  const f = leggiFoto({ giorno: '2030-03-10' });
  assert.deepEqual(f.oggi.scelte, []);
  assert.deepEqual(f.proposte, []);
  assert.equal(f.nova.chat, null);
  // Solo indirizzi https o tg per il tasto della chat.
  assert.equal(leggiFoto({ giorno: '2030-03-10', nova: { chat: 'javascript:alert(1)' } }).nova.chat, null);
  assert.equal(leggiFoto({ giorno: '2030-03-10', nova: { chat: 'https://t.me/x' } }).nova.chat, 'https://t.me/x');
});

test('la prima scelta diventa la principale, la sesta aperta non entra', () => {
  let v = foto();
  for (const n of [1, 2, 3, 4, 5]) v = applica(v, scegli(n));
  assert.equal(aperteDi(v).length, TETTO);
  assert.deepEqual(v.oggi.scelte.filter((s) => s.principale).map((s) => s.id), ['o-1']);
  assert.equal(v.oggi.pianificato, '2030-03-10T09:00:00.000Z');
  assert.equal(v.proposte.some((p) => p.id === 'o-1'), false, 'una proposta scelta esce dalle proposte');
  const prima = v;
  assert.equal(applica(v, scegli(6)), prima, 'la sesta non cambia niente');
  assert.equal(applica(v, chiedi('aggiungi', { id: 'l-x', testo: 'a mano' })), prima);
  assert.equal(quanteAncora(v), 0);
  // Una fatta lascia il posto a un'altra: il tetto conta solo le aperte.
  v = applica(v, chiedi('fatta', { id: 'o-2' }));
  v = applica(v, scegli(6));
  assert.equal(aperteDi(v).length, TETTO);
  assert.equal(v.oggi.scelte.length, 6);
});

test('una richiesta che non cambia niente restituisce la stessa vista', () => {
  let v = applica(foto(), scegli(1));
  assert.equal(applica(v, scegli(1)), v);
  assert.equal(applica(v, chiedi('principale', { id: 'o-1' })), v);
  v = applica(v, chiedi('fatta', { id: 'o-1' }));
  assert.equal(applica(v, chiedi('fatta', { id: 'o-1' })), v);
  assert.equal(applica(v, chiedi('togli', { id: 'o-9' })), v);
  assert.equal(applica(v, { tipo: 'sconosciuto' }), v);
});

test('la principale si cambia, e chi esce dalla giornata torna tra le proposte', () => {
  let v = foto();
  for (const n of [1, 2]) v = applica(v, scegli(n));
  v = applica(v, chiedi('principale', { id: 'o-2' }));
  assert.deepEqual(v.oggi.scelte.map((s) => s.principale), [false, true]);
  v = applica(v, chiedi('domani', { id: 'o-2' }));
  const due = v.oggi.scelte.find((s) => s.id === 'o-2');
  assert.equal(due.stato, 'domani');
  assert.equal(due.principale, false);
  assert.ok(v.proposte.some((p) => p.id === 'o-2'));
  // Nessuna diventa principale da sola.
  assert.equal(v.oggi.scelte.some((s) => s.principale), false);
  v = applica(v, chiedi('togli', { id: 'o-1' }));
  assert.equal(v.oggi.scelte.some((s) => s.id === 'o-1'), false);
  assert.ok(v.proposte.some((p) => p.id === 'o-1'));
  // Una voce scritta a mano che esce non torna tra le proposte.
  v = applica(v, chiedi('aggiungi', { id: 'l-1', testo: '  Comprare   il pane ' }));
  assert.equal(v.oggi.scelte.find((s) => s.id === 'l-1').testo, 'Comprare il pane');
  v = applica(v, chiedi('via', { id: 'l-1' }));
  assert.equal(v.proposte.some((p) => p.id === 'l-1'), false);
});

test('le rimaste: Oggi, Torna al progetto, Via, Fatta', () => {
  const rimaste = [scelta(1), scelta(2), scelta(3), scelta(4)];
  let v = foto({ rimasteIeri: rimaste, proposte: [...rimaste.map((s) => ({ ...proposta(Number(s.id.slice(2))), origine: 'ieri' })), proposta(5)] });
  v = applica(v, chiedi('scegli', { id: 'o-1', proposta: { ...proposta(1), origine: 'ieri' } }));
  assert.equal(v.oggi.scelte[0].origine, 'ieri');
  assert.equal(v.rimasteIeri.some((s) => s.id === 'o-1'), false);
  v = applica(v, chiedi('torna', { id: 'o-2' }));
  v = applica(v, chiedi('via', { id: 'o-3' }));
  v = applica(v, chiedi('fatta', { id: 'o-4' }));
  assert.deepEqual(v.rimasteIeri, []);
  assert.deepEqual(v.proposte.map((p) => p.id), ['o-5']);
});

test('una richiesta di un altro giorno tocca solo quello che le spetta', () => {
  const v = applica(foto({ rimasteIeri: [scelta(8)] }), scegli(1));
  // Di domani: non si vede ancora.
  assert.equal(applica(v, chiedi('fatta', { id: 'o-1', giorno: '2030-03-11' })), v);
  // Di ieri: scegliere o togliere riguardava il file di ieri; Fatta tocca solo le rimaste.
  assert.equal(applica(v, chiedi('togli', { id: 'o-1', giorno: '2030-03-09' })), v);
  assert.equal(applica(v, chiedi('fatta', { id: 'o-1', giorno: '2030-03-09' })), v);
  assert.deepEqual(applica(v, chiedi('fatta', { id: 'o-8', giorno: '2030-03-09' })).rimasteIeri, []);
});

test('dopo mezzanotte senza fotografia nuova: le spostate a domani sono oggi, le aperte sono rimaste', () => {
  const ieri = foto({ oggi: { giorno: '2030-03-10', pianificato: 'x', scelte: [scelta(1, { principale: true }), scelta(2, { stato: 'domani' }), scelta(3, { stato: 'fatta' })] }, proposte: [proposta(4)] });
  const v = fotoDelGiorno(ieri, '2030-03-11');
  assert.equal(v.giorno, '2030-03-11');
  assert.equal(v.oggi.pianificato, null);
  assert.deepEqual(v.oggi.scelte.map((s) => [s.id, s.stato, s.principale]), [['o-2', 'aperta', false]]);
  assert.deepEqual(v.rimasteIeri.map((s) => s.id), ['o-1']);
  assert.deepEqual(v.proposte.map((p) => [p.id, p.origine]), [['o-1', 'ieri'], ['o-4', 'overseer']]);
  // Due giorni dopo, le spostate a domani sono a loro volta rimaste.
  const dopo = fotoDelGiorno(ieri, '2030-03-12');
  assert.deepEqual(dopo.oggi.scelte, []);
  assert.deepEqual(dopo.rimasteIeri.map((s) => s.id), ['o-2']);
  // Lo stesso giorno: niente cambia.
  assert.deepEqual(fotoDelGiorno(ieri, '2030-03-10'), ieri);
});

test('la coda: le richieste da mandare restano, quelle viste dal PC escono', () => {
  const base = foto();
  const voce = (nome, r, mandata = null) => ({ nome, richiesta: r, prontaDa: 0, mandata });
  const coda = [voce('a', scegli(1), '2030-03-10T09:00:05.000Z'), voce('b', scegli(2)), voce('c', chiedi('fatta', { id: 'o-1' }), '2030-03-10T09:00:06.000Z')];
  // Fotografia vecchia: nulla esce, e sullo schermo si vede tutto applicato.
  assert.equal(pulisciCoda(coda, base, '2030-03-10').length, 3);
  const v = vistaDi(base, coda, '2030-03-10');
  assert.equal(v.oggi.scelte.find((s) => s.id === 'o-1').stato, 'fatta');
  // Il PC ha applicato la prima e la terza: escono perché non cambiano più niente.
  const nuova = foto({ fatta: '2030-03-10T09:00:30.000Z', oggi: { giorno: '2030-03-10', pianificato: 'x', scelte: [scelta(1, { principale: true, stato: 'fatta' })] } });
  assert.deepEqual(pulisciCoda(coda, nuova, '2030-03-10').map((x) => x.nome), ['b']);
  // Una mandata che la fotografia non contiene resta finché la fotografia non è molto più nuova.
  const sola = [voce('a', scegli(1), '2030-03-10T09:00:05.000Z')];
  const poco = foto({ fatta: new Date(Date.parse('2030-03-10T09:00:05.000Z') + 10_000).toISOString() });
  const molto = foto({ fatta: new Date(Date.parse('2030-03-10T09:00:05.000Z') + MARGINE_PC_MS + 1000).toISOString() });
  assert.equal(pulisciCoda(sola, poco, '2030-03-10').length, 1);
  assert.equal(pulisciCoda(sola, molto, '2030-03-10').length, 0);
  // Una ancora da mandare resta sempre.
  assert.equal(pulisciCoda([voce('b', scegli(2))], molto, '2030-03-10').length, 1);
});

test('i nomi delle richieste vanno in ordine anche nello stesso secondo', () => {
  const ms = new Date(2030, 2, 10, 9, 5, 7, 300).getTime();
  const a = nomeRichiesta(ms, '', 'zzzz');
  const b = nomeRichiesta(ms + 200, a.segno, 'aaaa');
  const c = nomeRichiesta(ms + 400, b.segno, 'mmmm');
  assert.equal(a.nome, '20300310-090507-zzzz.json');
  assert.equal(b.nome, '20300310-090508-aaaa.json');
  assert.equal(c.nome, '20300310-090509-mmmm.json');
  assert.ok([a.nome, b.nome, c.nome].every((n) => /^\d{8}-\d{6}-[a-z]{4}\.json$/.test(n)));
  assert.deepEqual([c.nome, a.nome, b.nome].sort(), [a.nome, b.nome, c.nome]);
  assert.match(nomeRichiesta(ms).nome, /^\d{8}-\d{6}-[a-z]{4}\.json$/);
});

test('l\'id di una voce scritta a mano è quello che darà il PC', async () => {
  const nome = '20300310-090507-abcd.json';
  assert.equal(await idVoceAMano(nome), `l-${createHash('sha1').update(nome).digest('hex').slice(0, 10)}`);
});

test('la richiesta ha esattamente le chiavi del contratto', () => {
  const r = richiesta({ tipo: 'scegli', giorno: '2030-03-10', quandoMs: Date.UTC(2030, 2, 10, 9), id: 'o-1', proposta: { ...proposta(1), extra: 1 } });
  assert.deepEqual(Object.keys(r), ['quando', 'giorno', 'tipo', 'id', 'proposta', 'testo']);
  assert.deepEqual(Object.keys(r.proposta), ['id', 'testo', 'progetto', 'nomeProgetto', 'origine', 'rif']);
  assert.equal(r.quando, '2030-03-10T09:00:00.000Z');
  assert.equal(richiesta({ tipo: 'fatta', giorno: '2030-03-10', quandoMs: 0, id: 'o-1' }).proposta, null);
});

test('le parole delle date', () => {
  assert.equal(dataLunga('2030-03-10'), 'domenica 10 marzo');
  assert.equal(spostaGiorno('2030-12-31', 1), '2031-01-01');
  const adesso = new Date(2030, 2, 10, 9, 30).getTime();
  assert.equal(etaFoto(new Date(2030, 2, 10, 8, 42).toISOString(), adesso).testo, 'Aggiornato alle 08:42 dal PC.');
  assert.equal(etaFoto(new Date(2030, 2, 9, 23, 10).toISOString(), adesso).testo, 'Aggiornato ieri alle 23:10 dal PC.');
  const vecchia = etaFoto(new Date(2030, 2, 8, 18, 0).toISOString(), adesso);
  assert.equal(vecchia.vecchia, true);
  assert.equal(vecchia.testo, 'Il PC non aggiorna da venerdì 8 marzo alle 18:00.');
  assert.equal(etaFoto('', adesso).testo, '');
  assert.equal(mosso('2030-03-10', '2030-03-10'), 'mosso oggi');
  assert.equal(mosso('2030-03-09', '2030-03-10'), 'mosso ieri');
  assert.equal(mosso('2030-03-05', '2030-03-10'), 'mosso 5 giorni fa');
  assert.equal(mosso('2030-02-01', '2030-03-10'), 'ultima mossa il 1 febbraio');
});
