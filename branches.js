/* Ngèyeen — branches familiales (« famille par famille »).
 * Une branche est une vue calculée : elle ne copie ni ne modifie aucune personne.
 * Une même personne peut appartenir à plusieurs branches avec son identifiant unique.
 * Les définitions de branches sont rangées dans les préférences (settings.branches), jamais dans les données familiales. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GenBranches = factory(root.GenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';
  const { fullName } = Core;

  // Branche « lignée » : un ancêtre ou un couple de référence et toute sa descendance.
  // Branche « groupe » : une liste de membres choisie à la main.
  function normalize(b) {
    return Object.assign({ id: Core.uid('br'), name: 'Branche', kind: 'lineage', rootIds: [], includeSpouses: true, extraIds: [], excludeIds: [], photoPersonId: null }, b || {});
  }

  // Membres d'une branche : Map id -> rôle ('root' | 'descendant' | 'spouse' | 'member')
  function members(G, b) {
    b = normalize(b);
    const out = new Map();
    const roots = b.rootIds.filter((r) => G.isActive(r));
    if (b.kind === 'lineage' && roots.length) {
      for (const r of roots) out.set(r, 'root');
      let start;
      if (roots.length === 2) start = G.childrenOfCouple(roots[0], roots[1]);
      else start = G.children(roots[0]);
      for (const c of start) {
        if (!out.has(c)) out.set(c, 'descendant');
        for (const d of G.descendants(c).keys()) if (!out.has(d)) out.set(d, 'descendant');
      }
      if (b.includeSpouses) {
        for (const id of [...out.keys()]) for (const u of G.unionsOf(id)) {
          const p = G.partnerIn(u, id);
          if (out.has(p)) continue;
          // conjoints de l'ancêtre de référence : seulement l'autre parent de ses enfants dans la branche
          if (out.get(id) === 'root' && (roots.length === 2 || !G.children(p).some((c) => out.has(c)))) continue;
          out.set(p, 'spouse');
        }
      }
    }
    for (const id of b.extraIds || []) if (G.isActive(id) && !out.has(id)) out.set(id, 'member');
    for (const id of b.excludeIds || []) if (out.get(id) !== 'root') out.delete(id);
    return out;
  }

  function stats(G, b) {
    b = normalize(b);
    const m = members(G, b);
    const ids = [...m.keys()];
    const persons = ids.map((id) => G.person(id));
    const blood = ids.filter((id) => m.get(id) === 'descendant');
    let generations = 0, multiGen = 0;
    if (b.kind === 'lineage' && b.rootIds.length) {
      const gf = G.generationsFrom(b.rootIds.filter((r) => G.isActive(r)));
      for (const [id, v] of gf) { if (!m.has(id)) continue; generations = Math.max(generations, v.max + 1); if (v.min !== v.max) multiGen++; }
    } else if (ids.length) {
      const gens = G.generations();
      const levels = new Set(ids.map((id) => gens.get(id)));
      generations = levels.size;
    }
    const unions = new Set();
    for (const id of ids) for (const u of G.unionsOf(id)) if (m.has(G.partnerIn(u, id))) unions.add(u);
    return {
      members: ids.length,
      descendants: blood.length,
      spouses: ids.filter((id) => m.get(id) === 'spouse').length,
      generations,
      multiGen,
      alive: persons.filter((p) => p.status === 'alive').length,
      deceased: persons.filter((p) => p.status === 'deceased').length,
      unknown: persons.filter((p) => p.status !== 'alive' && p.status !== 'deceased').length,
      unions: unions.size,
      divorces: [...unions].filter((u) => u.endReason === 'divorce').length,
    };
  }

  // Création automatique à partir d'un ancêtre : une branche par union (par conjoint) ou par enfant.
  function autoFromAncestor(G, ancestorId, by) {
    const A = G.person(ancestorId);
    if (!A) return [];
    const out = [];
    if (by === 'union') {
      for (const u of G.unionsOf(ancestorId)) {
        const p = G.partnerIn(u, ancestorId);
        if (!G.childrenOfCouple(ancestorId, p).length) continue;
        out.push(normalize({ name: 'Famille ' + (G.person(p).givenNames || fullName(G.person(p))) + ' (' + (A.givenNames || fullName(A)) + ')', kind: 'lineage', rootIds: [ancestorId, p], photoPersonId: p }));
      }
      // enfants sans union enregistrée avec l'autre parent
      const covered = new Set(out.flatMap((b) => G.childrenOfCouple(b.rootIds[0], b.rootIds[1])));
      const rest = G.children(ancestorId).filter((c) => !covered.has(c));
      if (rest.length) out.push(normalize({ name: 'Autres enfants de ' + fullName(A), kind: 'group', extraIds: [ancestorId, ...rest.flatMap((c) => [c, ...G.descendants(c).keys()])], photoPersonId: ancestorId }));
    } else {
      for (const c of G.children(ancestorId)) {
        out.push(normalize({ name: 'Branche de ' + fullName(G.person(c)), kind: 'lineage', rootIds: [c], photoPersonId: c }));
      }
    }
    return out;
  }

  // Branches auxquelles appartient une personne
  function membership(G, branches, id) {
    return (branches || []).filter((b) => members(G, b).has(id));
  }

  // Branches citées dans une question : d'abord par leur nom complet, sinon par un mot distinctif
  function find(branches, text) {
    const q = Core.normalizeText(text), qt = q.split(' ');
    const list = branches || [];
    const full = list.map((b) => ({ b, at: q.indexOf(Core.normalizeText(b.name)) })).filter((x) => x.at >= 0 && Core.normalizeText(x.b.name)).sort((x, y) => x.at - y.at).map((x) => x.b);
    if (full.length) return full;
    const freq = new Map();
    for (const b of list) for (const t of new Set(Core.normalizeText(b.name).split(' '))) freq.set(t, (freq.get(t) || 0) + 1);
    const res = [];
    for (const b of list) {
      const toks = Core.normalizeText(b.name).split(' ').filter((t) => t.length > 2 && !['branche', 'famille', 'les', 'des'].includes(t) && freq.get(t) <= Math.max(1, list.length / 2));
      const at = Math.min(...toks.map((t) => qt.indexOf(t)).filter((i) => i >= 0));
      if (isFinite(at)) res.push({ b, at });
    }
    return res.sort((x, y) => x.at - y.at).map((x) => x.b);
  }

  return { normalize, members, stats, autoFromAncestor, membership, find };
});
