// Tests de la version 2 : moteur de parenté, assistant familial, branches, modes d'affichage.
// node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');
const Layout = require('../layout.js');
const Branches = require('../branches.js');
const Assistant = require('../assistant.js');
const Demo = require('../demo.js');
const { FamilyGraph, fullName } = Core;

function demo() { const G = new FamilyGraph(); const id = Demo.buildDemo(G); return { G, id }; }
const text = (G, a) => Assistant.toText(G, a.lines);
function chat(G, refId, questions, branches) {
  const as = Assistant.createAssistant(G, { refId, branches });
  let ctx = {};
  return questions.map((q) => { const r = as.ask(q, ctx); ctx = r.ctx; return r.answer; });
}

test('Assistant : l’assistant ne modifie jamais les données', () => {
  const { G, id } = demo();
  const before = JSON.stringify(G.snapshot());
  const undo = G.undoStack.length;
  chat(G, id.marieme, ['Qui est Mamadou ?', 'Combien a-t-il d’enfants ?', 'Quel est mon lien avec son premier fils ?', 'statistiques', 'informations manquantes',
    'incohérences', 'mariages entre apparentés', 'qui est décédé ?', 'génération 3', 'descendance de Mamadou', 'ancêtres de Mouhamed', 'cousins de Lamine',
    'compare les descendances de Ousmane et Ibrahima', 'divorces', 'remariages', 'unions multiples', 'Qui est Aminata ?']);
  assert.equal(JSON.stringify(G.snapshot()), before);
  assert.equal(G.undoStack.length, undo);
});

test('Assistant : questions successives avec contexte (exemple du cahier des charges)', () => {
  const { G, id } = demo();
  // Aminata fictive avec deux fils pour rejouer l'exemple
  const am = G.createPerson({ givenNames: 'Aminata', surname: 'Sy', sex: 'F', status: 'alive', birth: { date: '1950' } }).id;
  const h = G.createPerson({ givenNames: 'Omar', surname: 'Ba', sex: 'M', status: 'alive' }).id;
  G.addUnion({ partners: [h, am], status: 'ongoing' });
  const f2 = G.createPerson({ givenNames: 'Pape', surname: 'Ba', sex: 'M', birth: { date: '1980' } }).id;
  const f1 = G.createPerson({ givenNames: 'Samba', surname: 'Ba', sex: 'M', birth: { date: '1975' } }).id;
  const d = G.createPerson({ givenNames: 'Rama', surname: 'Ba', sex: 'F', birth: { date: '1972' } }).id;
  for (const c of [f1, f2, d]) { G.addFiliation(am, c); G.addFiliation(h, c); }
  G.addFiliation(am, id.marieme); // Marième devient fille d'Aminata Sy (pour le test)
  const as = Assistant.createAssistant(G, { refId: id.marieme });
  let r = as.ask('Qui est Aminata Sy ?', {});
  assert.match(text(G, r.answer), /Aminata Sy/);
  r = as.ask('Combien a-t-elle d’enfants ?', r.ctx);
  assert.match(text(G, r.answer), /4 enfants/);
  r = as.ask('Quel est mon lien de parenté avec son premier fils ?', r.ctx);
  const t = text(G, r.answer);
  // premier fils = Samba (1975), pas Rama (fille aînée) ni Pape
  assert.match(t, /^Samba Ba est, pour vous/);
  assert.match(t, /demi-frère/);
  assert.match(t, /Chemin :/);
  assert.ok(r.answer.actions.some((a) => a.kind === 'path'));
});

test('Assistant : homonymes → demande de précision, puis réponse', () => {
  const { G, id } = demo();
  const as = Assistant.createAssistant(G, { refId: id.marieme });
  const r = as.ask('Qui est Aminata ?', {});
  assert.equal(r.answer.choices.length, 2);
  assert.deepEqual(r.answer.choices.map((c) => c.pid).sort(), [id.aminata1, id.aminata2].sort());
  assert.notEqual(r.answer.choices[0].detail, r.answer.choices[1].detail);
  const c = r.answer.choices.find((x) => x.pid === id.aminata2);
  const r2 = as.ask(c.redo.text, r.ctx, c.redo.forced);
  assert.match(text(G, r2.answer), /22 juil\. 1998/);
  assert.equal(r2.ctx.last[0], id.aminata2);
});

test('Assistant : ne jamais inventer une personne', () => {
  const { G, id } = demo();
  const [a] = chat(G, id.marieme, ['Qui est Xavier Dupont ?']);
  assert.match(text(G, a), /Je ne trouve personne/);
  assert.equal(a.ids.size, 0);
  const [b] = chat(G, null, ['Quel est mon lien avec Lamine ?']);
  assert.match(text(G, b), /qui vous êtes/);
});

test('Parenté : cousins germains mariés, deux chemins et ancêtres communs', () => {
  const { G, id } = demo();
  const [rel, anc, gen] = chat(G, id.marieme, ['lien entre Lamine et Sokhna', 'ancêtres communs de Lamine et Sokhna', 'lien entre Mouhamed et Mamadou']);
  const t = text(G, rel);
  assert.match(t, /épouse — union/);
  assert.match(t, /cousine germaine du côté paternel — lien de sang/);
  assert.equal(rel.actions.filter((a) => a.kind === 'path').length, 2);
  const ta = text(G, anc);
  assert.match(ta, /Mamadou Diallo/); assert.match(ta, /Awa Ndiaye/);
  assert.deepEqual(G.closestCommonAncestors(id.lamine, id.sokhna).sort(), [id.mamadou, id.awa].sort());
  // Mouhamed descend de Mamadou par son père ET par sa mère
  assert.equal((text(G, gen).match(/arrière-grand-père/g) || []).length, 2);
  // chemin à afficher : toutes les personnes nécessaires, rien de plus
  const r = G.relationships(id.lamine, id.sokhna).find((x) => x.kind === 'sang');
  assert.deepEqual([...G.relationshipPathIds(r)].sort(), [id.lamine, id.ousmane, id.mamadou, id.awa, id.binta, id.sokhna].sort());
  // consanguinité détectée sans énumérer les chemins
  assert.equal(G.bloodRelated(id.lamine, id.sokhna), true);
  assert.equal(G.bloodRelated(id.ousmane, id.rokhaya), false);
});

test('Parenté : union oncle-nièce, niveaux de génération multiples, pas de boucle', () => {
  const G = new FamilyGraph();
  const P = (n, sex) => G.createPerson({ givenNames: n, surname: 'Test', sex, status: 'alive' }).id;
  const A = P('Ancêtre', 'M'), B = P('Oncle', 'M'), C = P('Mère', 'F'), D = P('Nièce', 'F'), E = P('Ndiogou', 'M');
  G.addFiliation(A, B); G.addFiliation(A, C); G.addFiliation(C, D);
  G.addUnion({ partners: [B, D], status: 'ongoing' });
  G.addFiliation(B, E); G.addFiliation(D, E);
  const lv = G.generationsFrom([A]).get(E);
  assert.deepEqual([lv.min, lv.max], [2, 3]);
  const L = Layout.generationLevels(G, A);
  assert.equal(L.get(E).multi, true);
  const t0 = Date.now();
  const labels = G.relationships(B, D).map((r) => r.label);
  assert.ok(labels.includes('nièce') && labels.includes('épouse'), labels.join(' | '));
  const ea = G.relationships(E, A).filter((r) => r.kind === 'sang').map((r) => r.label);
  assert.deepEqual(ea.sort(), ['arrière-grand-père', 'grand-père']);
  assert.ok(Date.now() - t0 < 500);
  const [ans] = chat(G, null, ['génération de Ndiogou']);
  assert.match(text(G, ans), /à la fois à 2 et 3 générations/);
});

test('Parenté : endogamie sur 14 générations sans explosion du calcul', () => {
  // deux lignées qui se marient entre elles à chaque génération (effondrement d'ascendance)
  const G = new FamilyGraph();
  let pair = [G.createPerson({ givenNames: 'H0', sex: 'M' }).id, G.createPerson({ givenNames: 'F0', sex: 'F' }).id, G.createPerson({ givenNames: 'H0b', sex: 'M' }).id, G.createPerson({ givenNames: 'F0b', sex: 'F' }).id];
  G.addUnion({ partners: [pair[0], pair[1]] }); G.addUnion({ partners: [pair[2], pair[3]] });
  for (let g = 1; g < 14; g++) {
    const a = G.createPerson({ givenNames: 'H' + g, sex: 'M' }).id, b = G.createPerson({ givenNames: 'F' + g, sex: 'F' }).id;
    const c = G.createPerson({ givenNames: 'H' + g + 'b', sex: 'M' }).id, d = G.createPerson({ givenNames: 'F' + g + 'b', sex: 'F' }).id;
    for (const k of [a, d]) { G.addFiliation(pair[0], k); G.addFiliation(pair[1], k); }
    for (const k of [c, b]) { G.addFiliation(pair[2], k); G.addFiliation(pair[3], k); }
    G.addUnion({ partners: [a, b] }); G.addUnion({ partners: [c, d] });
    pair = [a, b, c, d];
  }
  const t0 = Date.now();
  const rels = G.relationships(pair[0], pair[2]);
  const stats = G.stats();
  const ms = Date.now() - t0;
  assert.ok(rels.length > 0);
  assert.ok(stats.consanguineUnions > 10);
  assert.ok(ms < 3000, ms + ' ms');
});

test('Unions multiples : enfants regroupés par union, vue par union', () => {
  const { G, id } = demo();
  const [a] = chat(G, id.marieme, ['Combien d’enfants a Mamadou ?']);
  const t = text(G, a);
  assert.match(t, /9 enfants/);
  assert.equal((t.match(/^• Avec /gm) || []).length, 5);
  const L = Layout.unionsLayout(G, id.mamadou, { showEx: true });
  assert.equal(L.groups.length, 5);
  const kids = L.groups.flatMap((g) => g.kids);
  assert.equal(kids.length, 9);
  assert.equal(new Set(kids).size, 9, 'chaque enfant dans un seul espace');
  const cheikhGroup = L.groups.find((g) => g.kids.includes(id.cheikh));
  assert.equal(cheikhGroup.partner, id.mariama);
  // sans les anciens conjoints (divorce), l'union avec Mariama disparaît de l'affichage, pas des données
  assert.equal(Layout.unionsLayout(G, id.mamadou, { showEx: false }).groups.filter((g) => g.union).length, 4);
  assert.equal(G.unionsOf(id.mamadou).length, 5);
});

test('Divorces et remariages', () => {
  const { G, id } = demo();
  const [astou, coumba, divs] = chat(G, id.marieme, ['épouses de Ibrahima', 'mariages de Coumba', 'divorces']);
  assert.match(text(G, astou), /divorce/);
  assert.match(text(G, coumba), /se sont unis 2 fois/);
  const td = text(G, divs);
  assert.match(td, /3 divorces/);
  assert.match(td, /Ibrahima Diallo et Astou Ndiaye/);
  // filtre « unions terminées » : nœuds d'union absents de l'affichage
  const vis = Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true });
  const all = Layout.layout(G, vis, { showEx: true });
  const noEnded = Layout.layout(G, vis, { showEx: true, hideEndedUnions: true });
  const noUnions = Layout.layout(G, vis, { showEx: true, hideUnions: true });
  assert.ok(noEnded.unionNodes.length < all.unionNodes.length);
  assert.ok(noEnded.unionNodes.every((n) => n.union.status !== 'ended'));
  assert.equal(noUnions.unionNodes.length, 0);
  // sans nœud d'union, chaque enfant reste relié à ses deux parents
  assert.equal(noUnions.edges.filter((e) => e.target === id.fallou && e.kind === 'child').length, 2);
});

test('Branches : création automatique, appartenance multiple sans duplication', () => {
  const { G, id } = demo();
  const before = G.persons.size;
  const byUnion = Branches.autoFromAncestor(G, id.mamadou, 'union');
  assert.equal(byUnion.length, 5);
  const awa = byUnion.find((b) => b.rootIds.includes(id.awa));
  const m = Branches.members(G, awa);
  assert.ok(m.has(id.lamine) && m.has(id.sokhna) && m.has(id.mouhamed));
  assert.equal(m.get(id.rokhaya), 'spouse');
  const byChild = Branches.autoFromAncestor(G, id.mamadou, 'child');
  assert.equal(byChild.length, 9);
  const ous = byChild.find((b) => b.rootIds[0] === id.ousmane), bin = byChild.find((b) => b.rootIds[0] === id.binta);
  // Mouhamed appartient aux branches de son grand-père ET de sa grand-mère
  const mem = Branches.membership(G, byChild, id.mouhamed).map((b) => b.id);
  assert.ok(mem.includes(ous.id) && mem.includes(bin.id));
  const st = Branches.stats(G, ous);
  assert.equal(st.generations, 3);
  assert.ok(st.alive >= 3);
  // groupe manuel + exclusion
  const grp = Branches.normalize({ kind: 'group', name: 'Les Sarr', extraIds: [id.babacar, id.serigne, id.khadija] });
  assert.equal(Branches.members(G, grp).size, 3);
  const ex = Object.assign({}, ous, { excludeIds: [id.rokhaya] });
  assert.ok(!Branches.members(G, ex).has(id.rokhaya));
  // l'assistant compare deux branches nommées
  const [cmp] = chat(G, id.marieme, ['compare la branche de Ousmane Diallo et la branche de Binta Diallo'], byChild);
  assert.match(text(G, cmp), /Branche de Ousmane Diallo/);
  assert.match(text(G, cmp), /appartiennent aux deux/);
  assert.equal(G.persons.size, before, 'aucune personne créée ou dupliquée');
});

test('Côtés paternel et maternel', () => {
  const { G, id } = demo();
  const [anc, side] = chat(G, id.marieme, ['ancêtres de Mouhamed', 'oncles de Lamine']);
  const t = text(G, anc);
  assert.match(t, /côté paternel : Lamine Diallo/);
  assert.match(t, /côté maternel : Sokhna Thiam/);
  assert.match(t, /des deux côtés : Mamadou Diallo et Awa Ndiaye/);
  assert.match(text(G, side), /Du côté paternel/);
});

test('Modes d’affichage : cercle, chemin, réponse, filtres', () => {
  const { G, id } = demo();
  const base = { showDeceased: true, showEx: true, focus: id.lamine };
  const c1 = Layout.visibleSet(G, Object.assign({ mode: 'circle', radius: 1 }, base));
  for (const x of [id.ousmane, id.rokhaya, id.sokhna, id.mouhamed]) assert.ok(c1.has(x));
  assert.ok(!c1.has(id.mamadou));
  const c2 = Layout.visibleSet(G, Object.assign({ mode: 'circle', radius: 2 }, base));
  assert.ok(c2.has(id.mamadou) && c2.size > c1.size);
  const r = G.relationships(id.fallou, id.dieynaba).find((x) => x.label.includes('cousine'));
  const pv = Layout.visibleSet(G, Object.assign({ mode: 'path', pathIds: G.relationshipPathIds(r) }, base));
  assert.deepEqual([...pv].sort(), [id.fallou, id.ibrahima, id.mamadou, id.moussa, id.dieynaba].sort());
  const sv = Layout.visibleSet(G, Object.assign({ mode: 'subset', subsetIds: new Set([id.awa, id.khady]) }, base));
  assert.deepEqual([...sv].sort(), [id.awa, id.khady].sort());
  // personnes décédées masquées sauf si elles font partie du chemin demandé
  const pd = Layout.visibleSet(G, Object.assign({ mode: 'path', pathIds: G.relationshipPathIds(r) }, base, { showDeceased: false }));
  assert.ok(pd.has(id.mamadou));
  // filtre de générations
  const gens = G.generations();
  const g2 = Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true, genFrom: 2, genTo: 2 });
  assert.ok([...g2].every((x) => gens.get(x) === 2));
  // vue radiale et compacte : aucune position invalide
  const L = Layout.layout(G, Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true }), { orientation: 'radial', nodeWidth: 82, rowHeight: 130 });
  for (const p of L.positions.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('Performance : 3 000 personnes', () => {
  const G = new FamilyGraph();
  const n = Demo.buildLarge(G, 3000, 5);
  // quelques mariages entre cousins pour relier les branches
  const ps = G.activePersons().filter((p) => G.parents(p.id).length);
  for (let i = 0; i < 40; i++) {
    const a = ps[(i * 37) % ps.length], b = ps[(i * 91 + 13) % ps.length];
    if (a.id !== b.id && a.sex !== b.sex && !G.isAncestor(a.id, b.id) && !G.isAncestor(b.id, a.id)) G.addUnion({ partners: a.sex === 'M' ? [a.id, b.id] : [b.id, a.id], status: 'ongoing' });
  }
  let t = Date.now();
  const vis = Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true });
  Layout.layout(G, vis, { showEx: true });
  const layoutMs = Date.now() - t;
  t = Date.now();
  G.stats();
  const statsMs = Date.now() - t;
  const as = Assistant.createAssistant(G, { refId: ps[ps.length - 1].id });
  t = Date.now();
  let ctx = {};
  for (const q of ['statistiques', 'qui est décédé ?', 'informations manquantes', 'mariages entre apparentés', 'génération 4', 'Quels sont mes cousins ?', 'mes ancêtres']) ctx = as.ask(q, ctx).ctx;
  for (let i = 0; i < 20; i++) as.ask('lien entre ' + fullName(ps[i]) + ' et ' + fullName(ps[ps.length - 1 - i]), {}, null);
  const asstMs = Date.now() - t;
  console.log(`   ${n} personnes · mise en page ${layoutMs} ms · statistiques ${statsMs} ms · 27 questions ${asstMs} ms`);
  assert.ok(layoutMs < 8000 && statsMs < 3000 && asstMs < 15000);
});
