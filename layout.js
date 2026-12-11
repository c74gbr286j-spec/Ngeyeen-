/* Généalogie — sélection des personnes visibles selon le mode, et placement en couches.
 * Pur JavaScript, sans DOM : utilisé par la vue Cytoscape et par les tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GenLayout = factory(root.GenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  const MODES = {
    all: 'Arbre familial général',
    focus: 'Vue centrée sur une personne',
    ancestors: 'Ascendance',
    descendants: 'Descendance',
    close: 'Famille proche',
    paternal: 'Branche paternelle',
    maternal: 'Branche maternelle',
    byUnion: 'Descendance par union',
    marriages: 'Relations matrimoniales',
  };

  /* ---------- personnes visibles ---------- */
  function visibleSet(G, o) {
    const focus = o.focus && G.isActive(o.focus) ? o.focus : null;
    const N = o.generations || 99;
    let set = new Set();
    const addPartners = (ids, filterEx) => {
      for (const id of [...ids]) for (const u of G.unionsOf(id)) {
        if (filterEx && isEx(u)) continue;
        set.add(G.partnerIn(u, id));
      }
    };
    const isEx = (u) => u.status === 'ended' && u.endReason !== 'death';
    switch (focus ? o.mode : 'all') {
      case 'ancestors':
        set = new Set([focus, ...G.ancestors(focus, N).keys()]);
        break;
      case 'descendants':
        set = new Set([focus, ...G.descendants(focus, N).keys()]);
        addPartners(set, !o.showEx);
        break;
      case 'close': {
        set.add(focus);
        for (const p of G.parents(focus)) { set.add(p); for (const gp of G.parents(p)) set.add(gp); }
        const s = G.siblings(focus);
        for (const x of [...s.full, ...s.half]) set.add(x.id);
        for (const { partnerId } of G.partners(focus)) set.add(partnerId);
        for (const c of G.children(focus)) { set.add(c); for (const gc of G.children(c)) set.add(gc); }
        break;
      }
      case 'paternal': case 'maternal': {
        set.add(focus);
        const par = o.mode === 'paternal' ? G.father(focus) : G.mother(focus);
        if (par) {
          const anc = [par.id, ...G.ancestors(par.id, N - 1).keys()];
          for (const a of anc) {
            set.add(a);
            for (const d of G.descendants(a, N).keys()) set.add(d);
          }
          addPartners(new Set(anc), !o.showEx);
        }
        break;
      }
      case 'byUnion': {
        set.add(focus);
        const us = G.unionsOf(focus);
        const u = us.find((x) => x.id === o.unionId) || us[0];
        if (u) {
          const partner = G.partnerIn(u, focus);
          set.add(partner);
          for (const c of G.childrenOfCouple(focus, partner)) {
            set.add(c);
            for (const d of G.descendants(c, N - 1).keys()) set.add(d);
          }
          const desc = [...set].filter((x) => x !== focus && x !== partner);
          addPartners(new Set(desc), !o.showEx);
        }
        break;
      }
      case 'focus': {
        set = new Set([focus, ...G.ancestors(focus, N).keys(), ...G.descendants(focus, N).keys()]);
        const s = G.siblings(focus);
        for (const x of [...s.full, ...s.half]) set.add(x.id);
        addPartners(set, !o.showEx);
        break;
      }
      case 'marriages':
        for (const u of G.activeUnions()) { if (!o.showEx && isEx(u)) continue; u.partners.forEach((x) => set.add(x)); }
        break;
      default:
        for (const p of G.activePersons()) set.add(p.id);
    }
    // filtres d'affichage (ne modifient jamais les données)
    if (!o.showDeceased) for (const id of [...set]) { const p = G.person(id); if (p.status === 'deceased' && id !== focus) set.delete(id); }
    if (!o.showEx) {
      // retirer les personnes présentes uniquement en tant qu'anciens partenaires (divorce / séparation)
      for (const id of [...set]) {
        if (id === focus) continue;
        const us = G.unionsOf(id).filter((u) => set.has(G.partnerIn(u, id)));
        const onlyEx = us.length && us.every(isEx);
        const hasBlood = G.parents(id).some((p) => set.has(p)) || G.children(id).some((c) => set.has(c));
        if (onlyEx && !hasBlood) set.delete(id);
      }
    }
    // branches repliées : masquer les descendants (et leurs conjoints)
    if (o.collapsed && o.collapsed.size) {
      const hidden = new Set();
      for (const c of o.collapsed) {
        if (!set.has(c)) continue;
        for (const d of G.descendants(c).keys()) if (d !== focus && !G.isAncestor(d, focus || '')) hidden.add(d);
      }
      // conjoints des descendants masqués qui n'ont pas d'autre attache
      for (const id of [...hidden]) for (const u of G.unionsOf(id)) {
        const p = G.partnerIn(u, id);
        if (hidden.has(p) || o.collapsed.has(p)) continue;
        const anchored = G.parents(p).some((x) => set.has(x) && !hidden.has(x)) || G.unionsOf(p).some((v) => { const q = G.partnerIn(v, p); return set.has(q) && !hidden.has(q); });
        if (!anchored) hidden.add(p);
      }
      for (const h of hidden) set.delete(h);
    }
    return set;
  }

  /* ---------- placement en couches ---------- */
  function layout(G, ids, o) {
    o = o || {};
    const W = o.nodeWidth || 120, H = o.rowHeight || 190, GAP = o.gap || 26, FAM_GAP = o.familyGap || 60;
    const set = ids instanceof Set ? ids : new Set(ids);
    const gen = G.generations([...set]);
    const unions = G.activeUnions().filter((u) => set.has(u.partners[0]) && set.has(u.partners[1]) && (o.showEx !== false || !(u.status === 'ended' && u.endReason !== 'death')));
    const partnersOf = new Map();
    for (const u of unions) for (const id of u.partners) { if (!partnersOf.has(id)) partnersOf.set(id, []); partnersOf.get(id).push(G.partnerIn(u, id)); }
    const layers = new Map();
    for (const id of set) { const l = gen.get(id) || 0; if (!layers.has(l)) layers.set(l, []); layers.get(l).push(id); }
    const levels = [...layers.keys()].sort((a, b) => a - b);

    // Blocs familiaux : composantes connexes d'unions dans une même couche
    const blockOf = new Map(); const blocks = [];
    for (const l of levels) {
      for (const id of layers.get(l)) {
        if (blockOf.has(id)) continue;
        const comp = [];
        const stack = [id]; const seen = new Set([id]);
        while (stack.length) {
          const x = stack.pop(); comp.push(x);
          for (const p of partnersOf.get(x) || []) if (!seen.has(p) && (gen.get(p) || 0) === l) { seen.add(p); stack.push(p); }
        }
        const b = { id: blocks.length, level: l, members: orderBlock(comp), x: 0, key: 0 };
        blocks.push(b);
        for (const m of comp) blockOf.set(m, b);
      }
    }
    // Ordre interne : la personne la plus connectée au centre, partenaires alternés à gauche/droite
    function orderBlock(comp) {
      if (comp.length <= 2) return sortBySex(comp);
      const deg = (x) => (partnersOf.get(x) || []).filter((p) => comp.includes(p)).length;
      const hub = comp.slice().sort((a, b) => deg(b) - deg(a))[0];
      const left = [], right = [];
      const seen = new Set([hub]);
      let side = 0;
      const queue = [hub];
      while (queue.length) {
        const x = queue.shift();
        const ps = (partnersOf.get(x) || []).filter((p) => comp.includes(p) && !seen.has(p));
        for (const p of ps) { seen.add(p); (side++ % 2 ? left : right).push(p); queue.push(p); }
      }
      return [...left.reverse(), hub, ...right];
    }
    function sortBySex(c) { return c.slice().sort((a, b) => (G.person(a).sex === 'M' ? 0 : 1) - (G.person(b).sex === 'M' ? 0 : 1)); }

    const blocksAt = (l) => blocks.filter((b) => b.level === l);
    const memberIndex = new Map();
    const width = (b) => b.members.length * W + (b.members.length - 1) * GAP;
    const parentsIn = (id) => G.parents(id).filter((p) => set.has(p));
    const childrenIn = (id) => G.children(id).filter((c) => set.has(c));

    // ordre initial : parcours en profondeur depuis les racines
    let order = new Map(levels.map((l) => [l, []]));
    const placed = new Set();
    const visit = (b) => {
      if (placed.has(b)) return; placed.add(b);
      order.get(b.level).push(b);
      const kids = [];
      for (const m of b.members) for (const c of childrenIn(m)) kids.push(blockOf.get(c));
      for (const k of kids) visit(k);
    };
    for (const l of levels) for (const b of blocksAt(l)) visit(b);

    const assignX = () => {
      for (const l of levels) {
        let x = 0;
        for (const b of order.get(l)) { b.x = x; x += width(b) + FAM_GAP; }
        const total = x - FAM_GAP;
        for (const b of order.get(l)) b.x -= total / 2;
        for (const b of order.get(l)) b.members.forEach((m, i) => memberIndex.set(m, b.x + i * (W + GAP) + W / 2));
      }
    };
    assignX();
    // Barycentres : descente puis remontée
    const bary = (b, dir) => {
      const xs = [];
      for (const m of b.members) for (const r of dir === 'down' ? parentsIn(m) : childrenIn(m)) xs.push(memberIndex.get(r));
      return xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : null;
    };
    for (let it = 0; it < 6; it++) {
      const seq = it % 2 === 0 ? levels : levels.slice().reverse();
      for (const l of seq) {
        const arr = order.get(l);
        arr.forEach((b, i) => { const v = bary(b, it % 2 === 0 ? 'down' : 'up'); b.key = v == null ? (memberIndex.get(b.members[0]) || i) : v; });
        arr.sort((a, b) => a.key - b.key);
      }
      assignX();
    }
    // Relaxation : rapprocher chaque bloc de ses parents/enfants sans chevauchement
    for (let it = 0; it < 12; it++) {
      const seq = it % 2 === 0 ? levels : levels.slice().reverse();
      for (const l of seq) {
        const arr = order.get(l);
        for (const b of arr) {
          const v = bary(b, it % 2 === 0 ? 'down' : 'up');
          if (v != null) b.x = v - width(b) / 2;
        }
        // résoudre les chevauchements (balayage gauche→droite puis recentrage)
        for (let i = 1; i < arr.length; i++) {
          const min = arr[i - 1].x + width(arr[i - 1]) + FAM_GAP;
          if (arr[i].x < min) arr[i].x = min;
        }
        for (let i = arr.length - 2; i >= 0; i--) {
          const max = arr[i + 1].x - width(arr[i]) - FAM_GAP;
          if (arr[i].x > max) arr[i].x = Math.max(max, i > 0 ? arr[i - 1].x + width(arr[i - 1]) + FAM_GAP : -Infinity);
        }
        for (const b of arr) b.members.forEach((m, i) => memberIndex.set(m, b.x + i * (W + GAP) + W / 2));
      }
    }

    const minLevel = levels[0] || 0;
    const pos = new Map();
    for (const id of set) pos.set(id, { x: memberIndex.get(id), y: ((gen.get(id) || 0) - minLevel) * H });

    // Nœuds d'union : sous le milieu des deux partenaires, décalés si plusieurs unions
    const unionNodes = [];
    const unionCount = new Map();
    for (const u of unions) {
      const [a, b] = u.partners.map((x) => pos.get(x));
      const k = Math.max(unionCount.get(u.partners[0]) || 0, unionCount.get(u.partners[1]) || 0);
      u.partners.forEach((x) => unionCount.set(x, (unionCount.get(x) || 0) + 1));
      const sameRow = Math.abs(a.y - b.y) < 1;
      unionNodes.push({ id: 'U:' + u.id, union: u, x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) + (sameRow ? H * 0.42 + (k % 4) * 14 : H * 0.5) });
    }
    const unionPos = new Map(unionNodes.map((n) => [n.union.id, n]));

    // Arêtes
    const edges = [];
    for (const n of unionNodes) for (const pid of n.union.partners) edges.push({ id: 'E:' + n.union.id + ':' + pid, source: pid, target: n.id, kind: 'partner', union: n.union });
    for (const id of set) {
      const links = G.parentLinks(id).filter((f) => set.has(f.parent));
      const u = G.unionForChild(id);
      const viaUnion = u && unionPos.has(u.id) && u.partners.every((p) => links.some((f) => f.parent === p));
      for (const f of links) {
        if (viaUnion && u.partners.includes(f.parent)) continue;
        edges.push({ id: 'F:' + f.id, source: f.parent, target: id, kind: 'child', filiation: f });
      }
      if (viaUnion) {
        const f = links.find((x) => x.parent === u.partners[0]);
        edges.push({ id: 'C:' + u.id + ':' + id, source: 'U:' + u.id, target: id, kind: 'child', filiation: f, kindLabel: links.filter((x) => u.partners.includes(x.parent)).every((x) => x.kind === 'biological') ? 'biological' : 'other' });
      }
    }
    if (o.orientation === 'horizontal') {
      for (const p of pos.values()) { const t = p.x; p.x = p.y * 1.35; p.y = t * 0.62; }
      for (const n of unionNodes) { const t = n.x; n.x = n.y * 1.35; n.y = t * 0.62; }
    }
    return { positions: pos, unionNodes, edges, generations: gen, levels: levels.length };
  }

  return { MODES, visibleSet, layout };
});
