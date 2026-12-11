// Tests indispensables (point 14 du cahier des charges) — node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');
const Layout = require('../layout.js');
const Ged = require('../gedcom.js');
const Demo = require('../demo.js');
const { FamilyGraph, fullName } = Core;

function demo() { const G = new FamilyGraph(); const id = Demo.buildDemo(G); return { G, id }; }
const labels = (G, x, y) => G.relationships(x, y).map((r) => r.label + (r.side ? ' ' + r.side : ''));

test('1. Un homme ayant cinq épouses et des enfants avec chacune', () => {
  const { G, id } = demo();
  const unions = G.unionsOf(id.mamadou);
  assert.equal(unions.length, 5);
  const wives = new Set(unions.map((u) => G.partnerIn(u, id.mamadou)));
  assert.equal(wives.size, 5);
  for (const w of wives) assert.ok(G.childrenOfCouple(id.mamadou, w).length >= 1, 'enfant avec ' + fullName(G.person(w)));
  assert.equal(G.counts(id.mamadou).children, 9);
  // chaque enfant est rattaché à l'union de sa mère
  assert.equal(G.unionForChild(id.cheikh).partners.includes(id.mariama), true);
  // coépouses
  assert.ok(labels(G, id.awa, id.khady).includes('coépouse'));
  // la mise en page place un nœud d'union par épouse
  const vis = Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true });
  const L = Layout.layout(G, vis, { showEx: true });
  assert.equal(L.unionNodes.filter((n) => n.union.partners.includes(id.mamadou)).length, 5);
});

test('2. Deux cousins germains qui se marient', () => {
  const { G, id } = demo();
  const r = labels(G, id.lamine, id.sokhna);
  assert.ok(r.includes('épouse'), r.join(' | '));
  assert.ok(r.some((l) => l.startsWith('cousine germaine')), r.join(' | '));
  // l'enfant a le même arrière-grand-père par ses deux parents : deux chemins
  const anc = G.relationships(id.mouhamed, id.mamadou).filter((x) => x.kind === 'sang');
  assert.equal(anc.length, 2);
  assert.ok(anc.every((x) => x.label === 'arrière-grand-père'));
  // aucune interdiction des mariages entre apparentés, mais la statistique les repère
  assert.equal(G.stats().consanguineUnions >= 1, true);
});

test('3. Une femme divorce puis épouse un autre membre déjà présent', () => {
  const { G, id } = demo();
  const us = G.unionsOf(id.astou);
  assert.equal(us.length, 2);
  const ex = us.find((u) => G.partnerIn(u, id.astou) === id.ibrahima);
  assert.equal(ex.status, 'ended'); assert.equal(ex.endReason, 'divorce');
  // le divorce ne supprime pas la filiation
  assert.deepEqual(G.parents(id.fallou).sort(), [id.ibrahima, id.astou].sort());
  const r = labels(G, id.ibrahima, id.astou);
  assert.ok(r.includes('ancienne épouse (divorce)'), r.join(' | '));
  assert.ok(r.some((l) => l.startsWith('belle-sœur')), r.join(' | '));
  // Fallou et Dieynaba : demi-frère/sœur ET cousins (pères demi-frères)
  const fd = labels(G, id.fallou, id.dieynaba);
  assert.ok(fd.includes('demi-sœur'), fd.join(' | '));
  assert.ok(fd.some((l) => l.includes('cousine germaine')), fd.join(' | '));
});

test('4. Deux personnes portant exactement le même nom', () => {
  const { G, id } = demo();
  const res = G.search('aminata diallo');
  const ids = res.map((r) => r.person.id);
  assert.ok(ids.includes(id.aminata1) && ids.includes(id.aminata2));
  assert.notEqual(id.aminata1, id.aminata2);
  // descriptions distinctes (date + parents) pour les départager
  assert.notEqual(G.describe(id.aminata1), G.describe(id.aminata2));
  assert.match(G.describe(id.aminata1), /Ibrahima/);
  // tolérance aux accents, à la casse, à l'ordre et à l'orthographe
  for (const q of ['DIALLO aminata', 'Aminatta Dialo', 'amin']) assert.ok(G.search(q).some((r) => r.person.id === id.aminata2), q);
  assert.ok(G.search('ndeye').some((r) => r.person.id === id.ndeye));
  assert.ok(G.search('Aissatou').some((r) => r.person.id === id.aissatou));
  // détecteur de doublons : jamais de fusion automatique, les dates différentes les écartent
  const before = G.activePersons().length;
  const cands = G.duplicateCandidates();
  assert.ok(!cands.some((c) => [c.a, c.b].sort().join() === [id.aminata1, id.aminata2].sort().join()));
  assert.equal(G.activePersons().length, before);
  // fusion manuelle avec aperçu
  const dup = G.createPerson({ givenNames: 'Aminata', surname: 'Diallo', sex: 'F', birth: { date: '1985', place: '' } });
  G.addFiliation(id.astou, dup.id);
  assert.ok(G.duplicateCandidates().some((c) => [c.a, c.b].includes(dup.id)));
  const pv = G.previewMerge(id.aminata1, dup.id);
  assert.equal(pv.errors.length, 0);
  assert.ok(pv.moved.some((m) => m.includes('Astou')));
  G.mergePersons(id.aminata1, dup.id);
  assert.deepEqual(G.parents(id.aminata1).sort(), [id.ibrahima, id.astou].sort());
  assert.ok(G.person(dup.id).deletedAt);
});

test('5. Une personne décédée ayant plusieurs anciennes unions', () => {
  const { G, id } = demo();
  const B = G.person(id.babacar);
  assert.equal(B.status, 'deceased');
  const us = G.unionsOf(id.babacar);
  assert.equal(us.length, 3);
  assert.deepEqual(us.map((u) => u.endReason).sort(), ['death', 'divorce', 'separation']);
  // divorcés puis remariés ensemble : deux unions distinctes
  assert.equal(us.filter((u) => u.partners.includes(id.coumba)).length, 2);
  const r = labels(G, id.coumba, id.babacar);
  assert.ok(r.some((l) => l.includes('divorce')) && r.some((l) => l.includes('défunt')), r.join(' | '));
  // une seule union EN COURS par couple
  assert.throws(() => G.addUnion({ partners: [id.lamine, id.sokhna], status: 'ongoing' }), /union en cours existe déjà/);
  // chronologie : remariage détecté
  assert.ok(G.timeline().some((e) => e.type === 'remarriage' && e.persons.includes(id.babacar)));
});

test('6. Demi-frères et demi-sœurs', () => {
  const { G, id } = demo();
  const s = G.siblings(id.cheikh);
  assert.ok(s.half.some((x) => x.id === id.saliou), 'même mère, pères différents');
  assert.ok(s.half.some((x) => x.id === id.ousmane), 'même père, mères différentes');
  assert.equal(s.full.length, 0);
  assert.ok(G.siblings(id.ousmane).full.some((x) => x.id === id.binta));
  assert.deepEqual(labels(G, id.cheikh, id.saliou), ['demi-frère']);
  assert.deepEqual(labels(G, id.ousmane, id.binta), ['sœur']);
  // quasi-frère : Saliou et Ibrahima n'ont aucun parent commun
  assert.ok(!labels(G, id.saliou, id.ibrahima).includes('demi-frère'));
});

test('7. Deux personnes ayant plusieurs liens de parenté simultanés', () => {
  const { G, id } = demo();
  const rels = G.relationships(id.lamine, id.sokhna);
  const kinds = new Set(rels.map((r) => r.kind));
  assert.ok(kinds.has('union') && kinds.has('sang'));
  // chaque lien a son chemin explicatif
  assert.ok(rels.every((r) => r.explain && r.explain.length));
  const blood = rels.find((r) => r.kind === 'sang');
  assert.deepEqual(new Set(blood.link.ancestors), new Set([id.mamadou, id.awa]));
  // Mouhamed : fils et petit-neveu de… vérification du double lien côté paternel/maternel
  const mm = G.relationships(id.mouhamed, id.awa).filter((r) => r.kind === 'sang');
  assert.deepEqual(mm.map((r) => r.side).sort(), ['du côté maternel', 'du côté paternel']);
});

test('8. Modification d’une personne présente dans plusieurs branches', () => {
  const { G, id } = demo();
  // Mamadou est ancêtre par la branche paternelle ET maternelle de Mouhamed
  const pat = Layout.visibleSet(G, { mode: 'paternal', focus: id.mouhamed, showDeceased: true, showEx: true, generations: 6 });
  const mat = Layout.visibleSet(G, { mode: 'maternal', focus: id.mouhamed, showDeceased: true, showEx: true, generations: 6 });
  assert.ok(pat.has(id.mamadou) && mat.has(id.mamadou));
  const countBefore = G.activePersons().length;
  G.updatePerson(id.mamadou, { bio: 'Biographie mise à jour', birth: { date: '1920-01-01', qual: '', place: 'Kaolack' } });
  assert.equal(G.activePersons().length, countBefore, 'aucun doublon créé');
  assert.equal([...G.persons.values()].filter((p) => p.givenNames === 'Mamadou' && p.surname === 'Diallo').length, 1);
  assert.equal(G.person(id.mamadou).birth.date, '1920-01-01');
  // relations inchangées, vues depuis les deux branches
  assert.equal(G.relationships(id.mouhamed, id.mamadou).filter((r) => r.kind === 'sang').length, 2);
  // annulation / rétablissement
  G.undo(); assert.equal(G.person(id.mamadou).birth.date, '1921-04-02');
  G.redo(); assert.equal(G.person(id.mamadou).birth.date, '1920-01-01');
  // intégrité : pas d'ancêtre de soi-même, pas de propre parent
  assert.throws(() => G.addFiliation(id.mouhamed, id.mamadou), /propre ancêtre/);
  assert.throws(() => G.addFiliation(id.lamine, id.lamine), /propre parent/);
  assert.throws(() => G.addFiliation(id.awa, id.lamine), /deux parents biologiques/);
  // corbeille : suppression puis restauration avec tous les liens
  const links = G.parents(id.lamine).length + G.children(id.lamine).length + G.unionsOf(id.lamine).length;
  G.deletePerson(id.lamine);
  assert.equal(G.parents(id.mouhamed).includes(id.lamine), false);
  G.restorePerson(id.lamine);
  assert.equal(G.parents(id.lamine).length + G.children(id.lamine).length + G.unionsOf(id.lamine).length, links);
});

test('9. Exportation et restauration intégrale des données', () => {
  const { G, id } = demo();
  G.addGalleryPhoto(id.mamadou, 'data:image/png;base64,iVBORw0KGgo=', { caption: 'Kaolack, 1960' });
  G.setProfilePhoto(id.awa, 'data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB');
  const dump = JSON.parse(JSON.stringify(G.exportJSON()));
  FamilyGraph.validateImport(dump);
  const H = new FamilyGraph();
  H.replaceAll(dump);
  for (const s of Core.STORES) assert.equal(H[s].size, G[s].size, s);
  for (const p of G.persons.values()) {
    const q = H.person(p.id);
    assert.equal(fullName(q), fullName(p));
    assert.deepEqual(q.birth, p.birth);
    assert.equal(q.photoId, p.photoId);
  }
  assert.deepEqual(labels(H, id.lamine, id.sokhna), labels(G, id.lamine, id.sokhna));
  assert.equal(H.photos.get(H.person(id.mamadou).gallery[0]).caption, 'Kaolack, 1960');
  // import refusé si incohérent (cycle)
  const bad = JSON.parse(JSON.stringify(dump));
  bad.filiations.push({ id: 'f_x', parent: id.mouhamed, child: id.mamadou, kind: 'biological' });
  assert.throws(() => FamilyGraph.validateImport(bad), /Cycle/);
  // GEDCOM aller-retour
  const ged = Ged.exportGedcom(G);
  assert.match(ged.text, /0 TRLR/);
  assert.ok(ged.losses.some((l) => l.includes('photographies')));
  const back = Ged.importGedcom(ged.text);
  assert.equal(back.counts.persons, G.activePersons().length);
  assert.equal(back.counts.unions, G.activeUnions().length);
  assert.equal(back.counts.filiations, G.activeFiliations().length);
  const K = new FamilyGraph(back.snapshot);
  const lam = K.search('Lamine Diallo')[0].person.id, sok = K.search('Sokhna Thiam')[0].person.id;
  const kl = K.relationships(lam, sok).map((r) => r.label);
  assert.ok(kl.includes('épouse') && kl.some((l) => l.startsWith('cousine germaine')), kl.join(' | '));
  const bab = K.search('Babacar Sarr')[0].person.id;
  assert.deepEqual(K.unionsOf(bab).map((u) => u.endReason).sort(), ['death', 'divorce', 'separation']);
});

test('10. Un arbre contenant plusieurs centaines de personnes', () => {
  const G = new FamilyGraph();
  const n = Demo.buildLarge(G, 600, 11);
  assert.ok(n >= 500, 'personnes : ' + n);
  let t = Date.now();
  const vis = Layout.visibleSet(G, { mode: 'all', showDeceased: true, showEx: true });
  const L = Layout.layout(G, vis, { showEx: true });
  const layoutMs = Date.now() - t;
  assert.equal(L.positions.size, n);
  // pas de chevauchement de nœuds sur une même ligne
  const rows = new Map();
  for (const [pid, p] of L.positions) { const k = Math.round(p.y); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(p.x); }
  for (const xs of rows.values()) { xs.sort((a, b) => a - b); for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 119, 'chevauchement'); }
  // enfants toujours sous leurs parents
  for (const f of G.activeFiliations()) assert.ok(L.positions.get(f.child).y > L.positions.get(f.parent).y);
  t = Date.now();
  const people = G.activePersons();
  for (let i = 0; i < 50; i++) G.relationships(people[i].id, people[people.length - 1 - i].id);
  const relMs = Date.now() - t;
  t = Date.now();
  for (const q of ['diop', 'Ndeye Fall', 'mariama']) G.search(q);
  G.duplicateCandidates(); G.checkConsistency(); G.stats(); G.timeline();
  const miscMs = Date.now() - t;
  console.log(`   ${n} personnes · mise en page ${layoutMs} ms · 50 calculs de parenté ${relMs} ms · recherche+doublons+cohérence ${miscMs} ms`);
  assert.ok(layoutMs < 3000 && relMs < 3000 && miscMs < 5000);
});

test('Intégrité : divorce sans perte de filiation, suppression d’union sans perte d’enfants', () => {
  const { G, id } = demo();
  const u = G.unionsOf(id.lamine).find((x) => G.partnerIn(x, id.lamine) === id.sokhna);
  G.updateUnion(u.id, { status: 'ended', endReason: 'divorce', endDate: '2015' });
  assert.deepEqual(G.parents(id.mouhamed).sort(), [id.lamine, id.sokhna].sort());
  G.deleteUnion(u.id);
  assert.deepEqual(G.parents(id.mouhamed).sort(), [id.lamine, id.sokhna].sort());
  assert.throws(() => G.createPerson({}), /au moins un nom/);
  assert.ok(G.createPerson({ provisional: 'Grand-mère de Kaolack (?)' }).id);
  assert.throws(() => G.addUnion({ partners: [id.lamine, id.lamine] }), /elle-même/);
});

test('Dates partielles et libellés', () => {
  assert.deepEqual(Core.parseDateInput('vers 1950'), { date: '1950', qual: 'vers' });
  assert.deepEqual(Core.parseDateInput('12/03/1950'), { date: '1950-03-12', qual: '' });
  assert.deepEqual(Core.parseDateInput('mars 1950'), { date: '1950-03', qual: '' });
  assert.throws(() => Core.parseDateInput('31/02/1950'));
  assert.equal(Core.formatDate('1950-03-01', ''), '1er mars 1950');
  const { G, id } = demo();
  assert.ok(labels(G, id.marieme, id.ousmane).includes('demi-oncle du côté paternel'), labels(G, id.marieme, id.ousmane).join('|'));
  assert.ok(labels(G, id.mouhamed, id.coumba).some((l) => l.startsWith('arrière-grand-tante') || l.startsWith('grand-tante')), labels(G, id.mouhamed, id.coumba).join('|'));
  assert.ok(labels(G, id.lamine, id.rokhaya).includes('mère'));
  assert.ok(labels(G, id.rokhaya, id.sokhna).some((l) => l.startsWith('belle-fille')), labels(G, id.rokhaya, id.sokhna).join('|'));
  assert.ok(labels(G, id.cheikh, id.pathe).some((l) => l.startsWith('beau-père')), labels(G, id.cheikh, id.pathe).join('|'));
});
