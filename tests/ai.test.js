// Tests des outils de l'assistant IA (ai.js) : lecture seule, pseudonymisation, exactitude.
// node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');
const AI = require('../ai.js');
const Demo = require('../demo.js');
const { FamilyGraph, fullName } = Core;

function demo() { const G = new FamilyGraph(); const id = Demo.buildDemo(G); return { G, id }; }
function allNames(G) {
  const out = new Set();
  for (const p of G.activePersons()) for (const x of [p.givenNames, p.surname, ...(p.nicknames || [])]) if (x && x.length > 2) out.add(x);
  return [...out];
}
function runAll(tb, id, codes) {
  const r = [];
  const c = (k) => codes.code(id[k]);
  const calls = [
    ['search_persons', { sex: 'femme', status: 'vivant', born_after: 1950 }], ['search_persons', { query: 'Aminata' }], ['search_persons', { place: 'Dakar' }],
    ['get_person', { ref: c('mamadou'), include_notes: true }], ['get_person', { ref: c('coumba'), include_notes: true }], ['get_person', { ref: c('cheikh') }],
    ['get_relationship', { a: c('lamine'), b: c('sokhna') }], ['get_relationship', { a: c('marieme'), b: c('mamadou') }], ['get_relationship', { a: c('saliou'), b: c('cheikh') }],
    ['common_ancestors', { a: c('lamine'), b: c('sokhna') }], ['get_ancestors', { ref: c('mouhamed'), max_generations: 5 }], ['get_descendants', { ref: c('mamadou'), max_generations: 4 }],
    ['get_relatives', { ref: c('lamine'), up: 2, down: 2 }], ['find_unions', { kind: 'divorces' }], ['find_unions', { kind: 'unions_multiples' }], ['find_unions', { kind: 'entre_apparentes' }],
    ['family_stats', {}], ['list_branches', {}], ['check_consistency', {}],
  ];
  for (const [n, inp] of calls) r.push([n, tb.run(n, inp)]);
  return r;
}

test('IA : les outils ne modifient jamais les données', () => {
  const { G, id } = demo();
  const before = JSON.stringify(G.snapshot());
  const undo = G.undoStack.length;
  for (const pseudo of [true, false]) {
    const tb = AI.createToolbox(G, { pseudo, refId: id.marieme, branches: [{ id: 'b1', name: 'Famille Diallo', rootIds: [id.mamadou] }] });
    const res = runAll(tb, id, tb.codes);
    for (const [n, r] of res) assert.ok(!r.error, n + ' : ' + r.content);
  }
  assert.equal(JSON.stringify(G.snapshot()), before);
  assert.equal(G.undoStack.length, undo);
});

test('IA : avec la pseudonymisation, aucun nom ne sort de l’appareil', () => {
  const { G, id } = demo();
  const tb = AI.createToolbox(G, { pseudo: true, refId: id.marieme, branches: [{ id: 'b1', name: 'Famille Diallo', rootIds: [id.mamadou] }] });
  const sent = [tb.systemPrompt(), JSON.stringify(tb.definitions)];
  for (const [, r] of runAll(tb, id, tb.codes)) sent.push(r.content);
  const q = tb.prepareUserText('Quel est le lien entre Lamine Diallo et Sokhna ? Et Mimi, que sait-on de Mamadou ?');
  sent.push(q.text, q.block);
  const all = sent.join('\n');
  for (const n of allNames(G)) assert.ok(!all.includes(n), 'nom transmis : ' + n);
  // la question garde son sens avec des codes
  assert.match(q.text, /«P\d+»/);
  assert.equal(q.ids.length, 4);
});

test('IA : les noms tapés par l’utilisatrice deviennent des codes, puis redeviennent des noms à l’affichage', () => {
  const { G, id } = demo();
  const tb = AI.createToolbox(G, { pseudo: true });
  const q = tb.prepareUserText('Quel est le lien entre lamine et Sokhna Thiam ?');
  const cl = tb.codes.code(id.lamine), cs = tb.codes.code(id.sokhna);
  assert.equal(q.text, 'Quel est le lien entre «' + cl + '» et «' + cs + '» ?');
  // une réponse du modèle avec des codes est réaffichée avec les vrais noms
  const segs = AI.decodeRefs('[[' + cl + ']] a épousé sa cousine [[' + cs + ']].', AI.createCodes(tb.codes.map), G);
  assert.deepEqual(segs, [{ p: id.lamine }, ' a épousé sa cousine ', { p: id.sokhna }, '.']);
});

test('IA : les homonymes sont signalés au modèle sans trancher à sa place', () => {
  const { G, id } = demo();
  const tb = AI.createToolbox(G, { pseudo: true });
  const q = tb.prepareUserText('Qui est Aminata Diallo ?');
  const a1 = tb.codes.code(id.aminata1), a2 = tb.codes.code(id.aminata2);
  assert.ok(q.text.includes(a1) && q.text.includes(a2));
  assert.match(q.block, /homonymes possibles/);
});

test('IA : les liens viennent du moteur (cousins mariés, demi-frères, cousins germains)', () => {
  const { G, id } = demo();
  const tb = AI.createToolbox(G, { pseudo: true });
  const c = (k) => tb.codes.code(id[k]);
  const rel = JSON.parse(tb.run('get_relationship', { a: c('lamine'), b: c('sokhna') }).content);
  const labels = rel.liens.map((l) => l.lien);
  assert.deepEqual(labels, G.relationships(id.lamine, id.sokhna).slice(0, 12).map((r) => r.label));
  assert.ok(labels.some((l) => /épouse/.test(l)) && labels.some((l) => /cousine germaine/.test(l)));
  const half = JSON.parse(tb.run('get_relationship', { a: c('cheikh'), b: c('saliou') }).content);
  assert.ok(half.liens.some((l) => /demi-frère/.test(l.lien)));
  const cous = JSON.parse(tb.run('get_relatives', { ref: c('lamine'), up: 2, down: 2 }).content);
  const ids = cous.personnes.map((p) => tb.codes.id(p.ref));
  assert.ok(ids.includes(id.sokhna) && ids.includes(id.fallou) && ids.includes(id.marieme));
  assert.ok(!ids.includes(id.lamine) && !ids.includes(id.ousmane));
  const none = JSON.parse(tb.run('get_relationship', { a: c('pathe'), b: c('khadija') }).content);
  assert.equal(none.liens.length, 0);
});

test('IA : une référence inconnue renvoie une erreur claire (pas d’invention)', () => {
  const { G } = demo();
  const tb = AI.createToolbox(G, {});
  const r = tb.run('get_person', { ref: 'P999' });
  assert.equal(r.error, true);
  assert.match(r.content, /inconnue/);
});

test('IA : sans pseudonymisation, les noms sont disponibles et la recherche par nom fonctionne', () => {
  const { G, id } = demo();
  const tb = AI.createToolbox(G, { pseudo: false });
  const r = JSON.parse(tb.run('search_persons', { query: 'Mamadou' }).content);
  assert.equal(tb.codes.id(r.personnes[0].ref), id.mamadou);
  assert.equal(r.personnes[0].nom, fullName(G.person(id.mamadou)));
});

test('IA : les codes restent stables d’un message à l’autre de la même conversation', () => {
  const { G, id } = demo();
  const map = {};
  const t1 = AI.createToolbox(G, { codes: map });
  const c1 = t1.codes.code(id.lamine);
  const t2 = AI.createToolbox(G, { codes: map });
  assert.equal(t2.codes.code(id.lamine), c1);
  assert.equal(t2.codes.id(c1), id.lamine);
});

test('IA : 3000 personnes, les outils restent rapides et limités en taille', () => {
  const G = new FamilyGraph();
  Demo.buildLarge(G, 3000, 7);
  const ps = G.activePersons();
  const tb = AI.createToolbox(G, { pseudo: true });
  const t0 = Date.now();
  const someone = ps.find((p) => G.children(p.id).length > 2) || ps[0];
  const big = tb.run('get_descendants', { ref: tb.codes.code(someone.id), max_generations: 12 });
  tb.run('family_stats', {});
  tb.run('search_persons', { status: 'vivant' });
  tb.prepareUserText('Quel est le lien entre ' + ps[10].givenNames + ' et ' + ps[2000].givenNames + ' ?');
  assert.ok(Date.now() - t0 < 3000);
  assert.ok(big.content.length < 20000);
});
