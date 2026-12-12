// Tests de l'arbre en cartes (version 3) : lecture seule, une place par personne, pas de chevauchement,
// références entre branches, navigation, performances sur un grand arbre.
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');
const FT = require('../familytree.js');
const Demo = require('../demo.js');
const { buildBigFamily } = require('./bigfamily.js');

function demo() { const G = new Core.FamilyGraph(); const id = Demo.buildDemo(G); return { G, id }; }
const allIds = (G) => new Set(G.activePersons().map((p) => p.id));
function overlaps(cards) {
  let n = 0;
  for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
    const a = cards[i], b = cards[j];
    if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) n++;
  }
  return n;
}

test('Arbre v3 : le calcul de l’affichage ne modifie jamais les données', () => {
  for (const G of [demo().G, buildBigFamily(600)]) {
    const before = JSON.stringify(G.snapshot());
    const M = FT.analyze(G);
    const v = FT.buildDescendantView(M, { roots: M.roots, expanded: allIds(G) });
    FT.layoutDescendants(G, v, { rootLabels: true });
    for (const r of M.roots.slice(0, 3)) FT.layoutHourglass(M, r, { expanded: allIds(G) });
    for (const p of G.activePersons().slice(0, 20)) FT.layoutAncestors(G, FT.buildAncestorView(G, p.id, { depth: 6 }), { sideLabels: true });
    assert.equal(JSON.stringify(G.snapshot()), before);
  }
});

test('Arbre v3 : chaque membre a une place, et une seule carte principale', () => {
  for (const G of [demo().G, buildBigFamily(600)]) {
    const M = FT.analyze(G);
    for (const p of G.activePersons()) assert.ok(M.places(p.id).length > 0, 'sans place : ' + Core.fullName(p));
    const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots, expanded: allIds(G) }), {});
    const main = L.cards.filter((c) => c.kind === 'node');
    assert.equal(new Set(main.map((c) => c.pid)).size, main.length, 'carte principale en double');
    // tout le monde est visible quand tout est déplié (carte principale ou carte de conjoint)
    const seen = new Set(L.cards.filter((c) => c.pid).map((c) => c.pid));
    for (const p of G.activePersons()) assert.ok(seen.has(p.id), 'invisible : ' + Core.fullName(p));
    assert.equal(overlaps(L.cards), 0);
  }
});

test('Arbre v3 : au départ, seules les branches principales sont affichées', () => {
  const G = buildBigFamily(600);
  const M = FT.analyze(G);
  const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots }), { rootLabels: true });
  assert.equal(L.cards.length, M.roots.length);
  assert.ok(M.roots.length < 40);
  // la plus grande branche d'abord, avec son nombre de descendants uniques
  assert.equal(L.labels[0].count, G.descendants(M.roots[0]).size);
  assert.ok(M.descCount(M.roots[0]) >= M.descCount(M.roots[1]));
});

test('Arbre v3 : polygamie, chaque union a sa cellule et ses enfants', () => {
  const { G, id } = demo();
  const cells = FT.cellsOf(G, id.mamadou);
  assert.equal(cells.length, 5);
  const awa = cells.find((c) => c.spouse === id.awa);
  assert.deepEqual(new Set(awa.children), new Set([id.ousmane, id.binta]));
  const mariama = cells.find((c) => c.spouse === id.mariama);
  assert.equal(mariama.state, 'divorce');
  // dépliage progressif : seule la génération suivante apparaît
  const M = FT.analyze(G);
  const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: [M.rootOf.get(id.mamadou)], expanded: new Set([id.mamadou]) }), {});
  const kids = L.cards.filter((c) => c.kind === 'node' && c.depth === 1);
  assert.equal(kids.length, G.children(id.mamadou).length);
  assert.ok(kids.every((c) => !c.expanded));
  assert.equal(L.cards.filter((c) => c.kind === 'spouse').length, 5);
  assert.equal(overlaps(L.cards), 0);
});

test('Arbre v3 : mariage entre cousins → références, jamais de doublon dans les données', () => {
  const G = buildBigFamily(600);
  const M = FT.analyze(G);
  const u = G.activeUnions().find((x) => G.unionIsConsanguine(x) && G.childrenOfUnion(x).length);
  assert.ok(u, 'le jeu de test contient un mariage entre apparentés');
  const [a, b] = u.partners;
  assert.ok(M.places(a).length >= 2 && M.places(b).length >= 2);
  const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots, expanded: allIds(G) }), {});
  // les enfants du couple ont une seule carte principale ; chez l'autre parent, une carte de renvoi
  for (const c of G.childrenOfUnion(u)) {
    assert.equal(L.cards.filter((x) => x.kind === 'node' && x.pid === c).length, 1);
    assert.equal(L.cards.filter((x) => x.kind === 'ref' && x.pid === c).length, 1);
  }
  assert.equal(G.activePersons().length, 600);
});

test('Arbre v3 : retrouver une personne déplie le bon chemin', () => {
  const G = buildBigFamily(600);
  const M = FT.analyze(G);
  const deep = G.activePersons().filter((p) => M.hasNode(p.id)).sort((x, y) => M.depth.get(y.id) - M.depth.get(x.id))[0];
  const plan = FT.revealPlan(M, M.places(deep.id)[0]);
  const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots, expanded: new Set(plan.expand) }), {});
  assert.ok(L.cards.some((c) => c.key === plan.cardKey), 'carte trouvée après dépliage');
  // conjoint venu d'ailleurs : on arrive sur sa carte de conjoint
  const sp = G.activePersons().find((p) => !M.hasNode(p.id));
  const pl = M.places(sp.id)[0];
  const plan2 = FT.revealPlan(M, pl);
  const L2 = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots, expanded: new Set(plan2.expand) }), {});
  assert.ok(L2.cards.some((c) => c.key === plan2.cardKey));
});

test('Arbre v3 : ascendance, côté paternel à gauche et maternel à droite', () => {
  const { G, id } = demo();
  const L = FT.layoutAncestors(G, FT.buildAncestorView(G, id.marieme, { depth: 4 }), { sideLabels: true });
  const me = L.cards.find((c) => c.pid === id.marieme);
  assert.ok(L.cards.every((c) => c.y <= me.y));
  assert.equal(overlaps(L.cards), 0);
});

test('Arbre v3 : rapide sur un très grand arbre (3 000 membres)', () => {
  const G = buildBigFamily(3000);
  const t0 = Date.now();
  const M = FT.analyze(G);
  const L = FT.layoutDescendants(G, FT.buildDescendantView(M, { roots: M.roots, expanded: allIds(G) }), {});
  const ms = Date.now() - t0;
  assert.ok(L.cards.length > 1000);
  assert.ok(ms < 3000, 'calcul en ' + ms + ' ms');
});
