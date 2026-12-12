/* Généalogie — sélection des personnes visibles selon le mode, et placement en couches.
 * Pur JavaScript, sans DOM : utilisé par la vue Cytoscape et par les tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GenLayout = factory(root.GenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  // Ordre d'affichage dans le sélecteur ; les clés historiques sont conservées (préférences existantes).
  const MODES = {
    all: 'Arbre général',
    branch: 'Famille par famille',
    unions: 'Vue par union',
    circle: 'Vue centrée',
    generation: 'Par génération',
    ancestors: 'Ascendance',
    descendants: 'Descendance',
    path: 'Chemin de parenté',
    focus: 'Lignée directe',
    close: 'Famille proche',
    paternal: 'Branche paternelle',
    maternal: 'Branche maternelle',
    byUnion: 'Descendance d’une union',
    marriages: 'Relations matrimoniales',
    subset: 'Réponse de l’assistant',
  };
  const isEnded = (u) => u.status === 'ended';
  const isExUnion = (u) => u.status === 'ended' && u.endReason !== 'death';

  // Cercle familial : parents, partenaires, enfants, frères et sœurs, puis on élargit d'un cran à chaque niveau.
  function circleSet(G, focus, radius) {
    const dist = new Map([[focus, 0]]);
    let frontier = [focus];
    for (let r = 1; r <= radius; r++) {
      const next = [];
      const add = (id) => { if (!dist.has(id) && G.isActive(id)) { dist.set(id, r); next.push(id); } };
      for (const x of frontier) {
        for (const p of G.parents(x)) add(p);
        for (const c of G.children(x)) add(c);
        for (const u of G.unionsOf(x)) add(G.partnerIn(u, x));
        for (const p of G.parents(x)) for (const c of G.children(p)) add(c);
      }
      frontier = next;
    }
    return dist;
  }

  // Niveaux de génération par rapport à un ancêtre de référence (conjoints alignés sur leur partenaire)
  function generationLevels(G, rootId) {
    const gf = G.generationsFrom([rootId]);
    const levels = new Map();
    for (const [id, v] of gf) levels.set(id, { level: v.min, min: v.min, max: v.max, multi: v.min !== v.max, blood: true });
    for (const [id, v] of gf) for (const u of G.unionsOf(id)) {
      const p = G.partnerIn(u, id);
      if (!levels.has(p)) levels.set(p, { level: v.min, min: v.min, max: v.min, multi: false, blood: false });
    }
    return levels;
  }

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
    const keep = new Set([focus, ...(o.mode === 'path' || o.mode === 'subset' ? (o.mode === 'path' ? o.pathIds : o.subsetIds) || [] : [])]);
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
      case 'circle':
        set = new Set(circleSet(G, focus, o.radius || 1).keys());
        break;
      case 'unions': {
        set.add(focus);
        for (const u of G.unionsOf(focus)) {
          if (!o.showEx && isEx(u)) continue;
          set.add(G.partnerIn(u, focus));
        }
        for (const c of G.children(focus)) set.add(c);
        break;
      }
      case 'generation': {
        const lv = generationLevels(G, o.genRoot && G.isActive(o.genRoot) ? o.genRoot : focus);
        for (const [id, v] of lv) if (o.genLevel == null || o.genLevel === '' || v.min === +o.genLevel || v.max === +o.genLevel) set.add(id);
        break;
      }
      case 'branch': case 'path': case 'subset': {
        const src = o.mode === 'branch' ? o.branchIds : o.mode === 'path' ? o.pathIds : o.subsetIds;
        for (const id of src || []) if (G.isActive(id)) set.add(id);
        if (!set.size) set.add(focus);
        break;
      }
      default:
        for (const p of G.activePersons()) set.add(p.id);
    }
    // filtres d'affichage (ne modifient jamais les données)
    if (!o.showDeceased) for (const id of [...set]) { const p = G.person(id); if (p.status === 'deceased' && !keep.has(id)) set.delete(id); }
    if (!o.showEx && o.mode !== 'path') {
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
    // générations masquées (numérotation globale, 0 = plus ancienne)
    if (o.genFrom != null || o.genTo != null) {
      const gens = G.generations();
      for (const id of [...set]) { const l = gens.get(id); if (keep.has(id)) continue; if ((o.genFrom != null && l < o.genFrom) || (o.genTo != null && l > o.genTo)) set.delete(id); }
    }
    // branches masquées
    if (o.hideIds && o.hideIds.size) for (const id of [...set]) if (o.hideIds.has(id) && !keep.has(id)) set.delete(id);
    return set;
  }

  /* ---------- placement en couches ---------- */
  function layout(G, ids, o) {
    o = o || {};
    const W = o.nodeWidth || 120, H = o.rowHeight || 190, GAP = o.gap || 26, FAM_GAP = o.familyGap || 60;
    const set = ids instanceof Set ? ids : new Set(ids);
    let gen = G.generations([...set]);
    if (o.genOverride) { const g2 = new Map(gen); for (const id of set) if (o.genOverride.has(id)) g2.set(id, o.genOverride.get(id)); gen = g2; }
    const unions = o.hideUnions ? [] : G.activeUnions().filter((u) => set.has(u.partners[0]) && set.has(u.partners[1]) && (o.showEx !== false || !isExUnion(u)) && !(o.hideEndedUnions && isEnded(u)));
    const birthKey = (id) => { const p = G.person(id); const k = Core.dateKey(p.birth && p.birth.date); return k == null ? 1e9 : k; };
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
      // frères et sœurs regroupés et rangés par ordre de naissance
      for (const m of b.members) for (const c of childrenIn(m).sort((x, y) => birthKey(x) - birthKey(y))) kids.push(blockOf.get(c));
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
      const links = G.parentLinks(id).filter((f) => set.has(f.parent) && !(o.hideSecondary && f.kind && f.kind !== 'biological' && f.kind !== 'unknown'));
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
    } else if (o.orientation === 'radial') radialize(G, set, gen, pos, unionNodes, H, W + GAP);
    return { positions: pos, unionNodes, edges, generations: gen, levels: levels.length };
  }

  // Vue radiale (éventail) : les plus anciens au centre, chaque génération sur un cercle plus grand.
  // Chaque personne reçoit un secteur proportionnel à sa descendance visible : les descendants restent
  // dans le secteur de leurs ancêtres, ce qui évite les longs traits qui traversent le cercle.
  function radialize(G, set, gen, pos, unionNodes, H, slot) {
    const ids = [...set].filter((id) => pos.has(id));
    if (!ids.length) return;
    const lvl = (id) => gen.get(id) || 0;
    const birth = (id) => { const p = G.person(id); const k = Core.dateKey(p.birth && p.birth.date); return k == null ? 1e9 : k; };
    const kids = new Map(ids.map((id) => [id, []]));
    const attached = new Set();
    // parent « d'arbre » : le parent visible le plus ancien
    for (const id of ids) {
      const ps = G.parents(id).filter((p) => set.has(p)).sort((a, b) => lvl(a) - lvl(b) || (pos.get(a).x - pos.get(b).x));
      if (ps.length) { kids.get(ps[0]).push(id); attached.add(id); }
    }
    for (const arr of kids.values()) arr.sort((a, b) => birth(a) - birth(b) || pos.get(a).x - pos.get(b).x);
    // conjoints sans parents visibles : placés juste à côté de leur conjoint
    const spouseOf = new Map();
    for (const id of ids) {
      if (attached.has(id)) continue;
      const host = G.unionsOf(id).map((u) => G.partnerIn(u, id)).find((p) => set.has(p) && attached.has(p));
      if (host) { spouseOf.set(id, host); attached.add(id); }
    }
    for (const [sp, host] of spouseOf) {
      for (const arr of kids.values()) { const i = arr.indexOf(host); if (i >= 0) { arr.splice(i + 1, 0, sp); break; } }
    }
    const roots = ids.filter((id) => !attached.has(id)).sort((a, b) => pos.get(a).x - pos.get(b).x);
    const weight = new Map();
    const w = (id) => { if (weight.has(id)) return weight.get(id); weight.set(id, 1); const v = Math.max(1, kids.get(id).reduce((t, c) => t + w(c), 0)); weight.set(id, v); return v; };
    const total = roots.reduce((t, r) => t + w(r), 0);
    const levels = [...new Set(ids.map(lvl))].sort((a, b) => a - b);
    const minR = (slot * total) / (2 * Math.PI);
    const radius = new Map();
    let r = roots.length <= 1 && lvl(roots[0]) === levels[0] ? 0 : Math.max(H, minR * 0.5);
    for (const l of levels) { radius.set(l, r); r = Math.max(r + H * 0.95, minR * (l === levels[0] ? 0.75 : 1)); }
    const place = (id, a0, a1) => {
      const ang = (a0 + a1) / 2 - Math.PI / 2;
      const rr = radius.get(lvl(id));
      pos.set(id, Object.assign(pos.get(id), { x: Math.cos(ang) * rr, y: Math.sin(ang) * rr }));
      let a = a0;
      const sum = kids.get(id).reduce((t, c) => t + w(c), 0) || 1;
      for (const c of kids.get(id)) { const da = (a1 - a0) * w(c) / sum; place(c, a, a + da); a += da; }
    };
    let a = 0;
    for (const rt of roots) { const da = 2 * Math.PI * w(rt) / total; place(rt, a, a + da); a += da; }
    // points d'union : entre les deux partenaires, légèrement vers l'extérieur (côté des enfants)
    for (const n of unionNodes) {
      const [pa, pb] = n.union.partners.map((id) => pos.get(id));
      if (!pa || !pb) continue;
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2, d = Math.hypot(mx, my);
      if (d < 1) { n.x = mx; n.y = my + H * 0.3; continue; }
      n.x = mx + (mx / d) * H * 0.3; n.y = my + (my / d) * H * 0.3;
    }
  }

  /* ---------- vue par union : chaque union dans son propre espace ---------- */
  function unionsLayout(G, focus, o) {
    o = o || {};
    const W = o.nodeWidth || 120, H = o.rowHeight || 190, GAP = o.gap || 26;
    const positions = new Map(), unionNodes = [], edges = [], groups = [];
    positions.set(focus, { x: 0, y: 0 });
    const us = G.unionsOf(focus).filter((u) => (o.showEx !== false || !isExUnion(u)) && !(o.hideEndedUnions && isEnded(u)));
    const birthKey = (id) => { const p = G.person(id); const k = Core.dateKey(p.birth && p.birth.date); return k == null ? 1e9 : k; };
    const used = new Set();
    const cols = [];
    us.forEach((u, i) => {
      const partner = G.partnerIn(u, focus);
      const kids = G.childrenOfUnion(u).filter((k) => !used.has(k)).sort((a, b) => birthKey(a) - birthKey(b));
      kids.forEach((k) => used.add(k));
      cols.push({ u, partner, kids, i });
    });
    const rest = G.children(focus).filter((k) => !used.has(k)).sort((a, b) => birthKey(a) - birthKey(b));
    if (rest.length) cols.push({ u: null, partner: null, kids: rest, i: cols.length });
    const colW = (c) => Math.max(2, c.kids.length) * (W + GAP);
    const total = cols.reduce((t, c) => t + colW(c), 0) + Math.max(0, cols.length - 1) * GAP * 2;
    let x = -total / 2;
    const placedPartner = new Set();
    for (const c of cols) {
      const w = colW(c), cx = x + w / 2;
      const yDot = H * 1.3, yKids = H * 2.3;
      const gid = 'G:' + (c.u ? c.u.id : 'rest');
      const members = [];
      if (c.u) {
        const nid = 'U:' + c.u.id;
        unionNodes.push({ id: nid, union: c.u, x: cx, y: yDot, parent: gid });
        if (!placedPartner.has(c.partner)) { positions.set(c.partner, { x: x + W / 2, y: yDot, parent: gid }); placedPartner.add(c.partner); members.push(c.partner); }
        edges.push({ id: 'E:' + c.u.id + ':' + focus, source: focus, target: nid, kind: 'partner', union: c.u });
        edges.push({ id: 'E:' + c.u.id + ':' + c.partner, source: c.partner, target: nid, kind: 'partner', union: c.u });
      }
      c.kids.forEach((k, j) => {
        positions.set(k, { x: x + (j + 0.5) * (W + GAP) + (w - Math.max(1, c.kids.length) * (W + GAP)) / 2, y: yKids, parent: gid });
        members.push(k);
        const f = G.parentLinks(k).find((l) => l.parent === focus);
        edges.push({ id: 'C:' + (c.u ? c.u.id : 'rest') + ':' + k, source: c.u ? 'U:' + c.u.id : focus, target: k, kind: 'child', filiation: f, kindLabel: f && f.kind !== 'biological' && f.kind !== 'unknown' && f.kind ? 'other' : 'biological' });
      });
      groups.push({ id: gid, union: c.u, index: c.i, partner: c.partner, members, kids: c.kids });
      x += w + GAP * 2;
    }
    return { positions, unionNodes, edges, groups, generations: new Map(), levels: 3 };
  }

  return { MODES, visibleSet, layout, unionsLayout, circleSet, generationLevels };
});
