/* Ngèyeen — vues hiérarchiques de l'arbre (cellules familiales, dépliage progressif, références entre branches).
 * Pur JavaScript, sans DOM, en lecture seule : ce module ne modifie jamais le graphe familial.
 * Le graphe (personnes, unions, filiations) reste la seule source ; on en dérive ici :
 *  - une « place principale » pour chaque personne (sous un seul de ses parents), qui évite les doublons de sous-arbres ;
 *  - des références visuelles (même fiche, même identifiant) partout où la personne apparaît aussi : conjoint d'une
 *    autre branche, enfant rangé chez l'autre parent… au lieu de longues lignes qui traversent l'arbre. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GenFamilyTree = factory(root.GenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  const SIZE = { CARD_W: 184, CARD_H: 78, GHOST_W: 70, REF_W: 150, REF_H: 50, SPOUSE_GAP: 44, SIB_GAP: 24, CELL_GAP: 56, ROW_H: 196, ROOT_GAP_X: 110, ROOT_GAP_Y: 150, MAX_ROW_W: 2600 };
  const isEx = (u) => u.status === 'ended' && u.endReason !== 'death';

  /* ------------------------------------------------------------------ analyse du graphe */
  // Calcule, pour tout le graphe, les branches (racines), la place principale de chaque personne et ses autres places.
  function analyze(G) {
    const persons = G.activePersons();
    const ids = persons.map((p) => p.id);
    const birth = new Map(persons.map((p) => [p.id, keyOf(p.birth && p.birth.date)]));
    const hasParents = (id) => G.parents(id).length > 0;
    const descCache = new Map();
    const descCount = (id) => { if (!descCache.has(id)) descCache.set(id, G.descendants(id).size); return descCache.get(id); };

    const topCache = new Map();
    const topSize = (id) => {
      if (topCache.has(id)) return topCache.get(id);
      let best = 0;
      for (const a of [id, ...G.ancestors(id).keys()]) if (!hasParents(a)) best = Math.max(best, descCount(a));
      topCache.set(id, best);
      return best;
    };
    // 1. Racines : personnes sans parents connus qui ne sont pas seulement « conjoint de quelqu'un de l'arbre ».
    const roots = new Set();
    const allChildrenHaveOtherParent = (id) => G.children(id).every((c) => G.parents(c).some((q) => q !== id));
    const parentless = ids.filter((id) => !hasParents(id));
    const parentlessSet = new Set(parentless);
    const seen = new Set();
    for (const id of parentless) {
      if (seen.has(id)) continue;
      // composante de conjoints sans parents
      const comp = [], stack = [id]; seen.add(id);
      while (stack.length) {
        const x = stack.pop(); comp.push(x);
        for (const u of G.unionsOf(x)) { const q = G.partnerIn(u, x); if (parentlessSet.has(q) && !seen.has(q)) { seen.add(q); stack.push(q); } }
      }
      // conjoint « venu d'ailleurs » : sans parents, marié à quelqu'un de l'arbre dont la famille est plus grande que sa propre descendance
      // (un fondateur dont l'épouse a des parents connus reste ainsi à la tête de sa propre branche)
      const marriedIn = (x) => G.unionsOf(x).some((u) => { const q = G.partnerIn(u, x); return hasParents(q) && topSize(q) - descCount(x) > descCount(x); });
      const cands = comp.filter((x) => !(marriedIn(x) && allChildrenHaveOtherParent(x)));
      if (!cands.length) continue;
      // pivot : le plus d'unions, puis le plus de descendants, puis l'homme, puis le plus ancien
      const score = (x) => [G.unionsOf(x).filter((u) => parentlessSet.has(G.partnerIn(u, x))).length, descCount(x), G.person(x).sex === 'M' ? 1 : 0, -(birth.get(x) || 9e8)];
      cands.sort((a, b) => cmpArr(score(b), score(a)));
      const hub = cands[0];
      roots.add(hub);
      for (const x of cands.slice(1)) {
        const partnerOfHub = G.unionsOf(x).some((u) => G.partnerIn(u, hub) === x || G.partnerIn(u, x) === hub);
        if (!partnerOfHub || !allChildrenHaveOtherParent(x)) roots.add(x);
      }
    }

    // 2. Place principale : sous le parent rattaché à la plus grande branche (à égalité : le père, puis lien biologique).
    let home = new Map(), rootOf = new Map(), depth = new Map();
    const resolve = () => {
      home = new Map(); rootOf = new Map(); depth = new Map();
      const visiting = new Set();
      const anchor = (id) => {
        if (rootOf.has(id)) return rootOf.get(id);
        if (roots.has(id)) { rootOf.set(id, id); depth.set(id, 0); home.set(id, null); return id; }
        if (visiting.has(id)) return null;
        visiting.add(id);
        const links = G.parentLinks(id);
        let best = null;
        const cands = [];
        for (const f of links) {
          const r = anchor(f.parent);
          if (r == null) continue;
          cands.push({ p: f.parent, r, bio: !f.kind || f.kind === 'biological' || f.kind === 'unknown' ? 1 : 0, male: G.person(f.parent).sex === 'M' ? 1 : 0 });
        }
        // le père (lignée paternelle), sauf si la famille de l'autre parent est nettement plus grande
        const top = Math.max(0, ...cands.map((c) => descCount(c.r)));
        for (const c of cands) {
          const s = [c.bio, descCount(c.r) * 2 >= top ? 1 : 0, c.male, descCount(c.r)];
          if (!best || cmpArr(s, best.s) > 0) best = Object.assign(c, { s });
        }
        visiting.delete(id);
        if (!best) { rootOf.set(id, null); return null; }
        home.set(id, best.p); rootOf.set(id, best.r); depth.set(id, depth.get(best.p) + 1);
        return best.r;
      };
      for (const id of ids) anchor(id);
      return ids.filter((id) => rootOf.get(id) == null && !isSpouseOnly(id));
    };
    // personne sans place : conjoint uniquement (sans parents, rattaché par une union)
    const isSpouseOnly = (id) => !hasParents(id) && !roots.has(id);
    for (let guard = 0; guard < 50; guard++) {
      const lost = resolve();
      if (!lost.length) break;
      // promouvoir l'ancêtre sans parents le plus haut de la première personne sans place
      let cur = lost[0];
      for (let i = 0; i < 80 && hasParents(cur); i++) cur = (G.father(cur) || G.person(G.parents(cur)[0])).id;
      roots.add(cur);
    }

    // 3. Toutes les places d'une personne : place principale + chaque cellule où elle figure comme conjoint.
    const hasNode = (id) => rootOf.get(id) != null;
    function places(id) {
      const out = [];
      if (hasNode(id)) out.push({ kind: home.get(id) ? 'child' : 'root', id, host: home.get(id), root: rootOf.get(id) });
      for (const u of G.unionsOf(id)) {
        const q = G.partnerIn(u, id);
        if (hasNode(q)) out.push({ kind: 'spouse', id, host: q, union: u.id, root: rootOf.get(q) });
      }
      return out;
    }
    // chaîne des places principales, de la racine jusqu'à la personne
    function chain(id) {
      const out = [];
      let cur = id;
      for (let i = 0; i < 200 && cur; i++) { out.unshift(cur); cur = home.get(cur); }
      return out;
    }
    const rootList = [...roots].filter((r) => G.isActive(r)).sort((a, b) => descCount(b) - descCount(a) || (birth.get(a) || 9e8) - (birth.get(b) || 9e8));
    return { G, roots: rootList, home, rootOf, depth, descCount, places, chain, hasNode, birth };
  }

  function keyOf(date) { const k = Core.dateKey(date); return k == null ? null : k; }
  function cmpArr(a, b) { for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1; } return 0; }

  /* ------------------------------------------------------------------ cellules familiales d'une personne */
  // Une cellule par union (y compris les unions terminées), plus une cellule « autre parent inconnu » si besoin.
  function cellsOf(G, id, o) {
    o = o || {};
    const us = G.unionsOf(id);
    const kids = G.children(id);
    const cellOfKid = new Map();
    for (const c of kids) {
      const u0 = G.unionForChild(c);
      let u = u0 && u0.partners.includes(id) ? u0 : null;
      if (!u) { const ps = new Set(G.parents(c)); u = us.find((x) => ps.has(G.partnerIn(x, id))) || null; }
      cellOfKid.set(c, u ? u.id : null);
    }
    const bk = (c) => { const p = G.person(c); const k = keyOf(p.birth && p.birth.date); return k == null ? 9e8 : k; };
    const cells = [];
    for (const u of us) {
      const ch = kids.filter((c) => cellOfKid.get(c) === u.id).sort((a, b) => bk(a) - bk(b));
      if (o.showEx === false && isEx(u) && !ch.length) continue;
      if (o.hideEnded && u.status === 'ended' && !ch.length) continue;
      cells.push({ key: id + '|' + u.id, union: u, spouse: G.partnerIn(u, id), state: G.unionState(u), children: ch });
    }
    const solo = kids.filter((c) => cellOfKid.get(c) == null).sort((a, b) => bk(a) - bk(b));
    if (solo.length) cells.push({ key: id + '|solo', union: null, spouse: null, state: 'unknown', children: solo });
    return cells;
  }

  /* ------------------------------------------------------------------ vue descendante */
  // o : { roots:[ids], expanded:Set, collapsedCells:Set, forceExpand:Set, scope:'all'|Set (descendants autorisés), showEx, maxNodes }
  function buildDescendantView(M, o) {
    const G = M.G;
    const expanded = o.expanded || new Set(), collapsedCells = o.collapsedCells || new Set(), force = o.forceExpand || new Set();
    const scope = o.scope instanceof Set ? o.scope : null;
    // parent sous lequel l'enfant est entièrement affiché dans cette vue
    const viewHome = (c) => {
      const h = M.home.get(c);
      if (!scope) return h;
      if (h && scope.has(h)) return h;
      const ps = G.parents(c).filter((p) => scope.has(p));
      return (ps.find((p) => G.person(p).sex === 'M') || ps[0]) || null;
    };
    const placed = new Set();
    let count = 0;
    const mk = (pid, depth, parentKey) => {
      placed.add(pid);
      count++;
      const node = { kind: 'node', pid, key: 'n:' + pid, depth, parentKey, cells: [], hasKids: G.children(pid).length > 0, count: M.descCount(pid) };
      node.expanded = (expanded.has(pid) || force.has(pid)) && (node.hasKids || G.unionsOf(pid).length > 0);
      if (!node.expanded) return node;
      for (const c of cellsOf(G, pid, o)) {
        const cell = { key: c.key, union: c.union, spouse: c.spouse, state: c.state, host: pid, collapsed: collapsedCells.has(c.key), total: c.children.length, items: [] };
        if (!cell.collapsed) for (const k of c.children) {
          if (!placed.has(k) && viewHome(k) === pid) cell.items.push(mk(k, depth + 1, node.key));
          else cell.items.push({ kind: 'ref', pid: k, key: 'r:' + c.key + ':' + k, target: viewHome(k) || M.home.get(k) });
        }
        node.cells.push(cell);
      }
      return node;
    };
    const roots = o.roots.filter((r) => G.isActive(r)).map((r) => mk(r, 0, null));
    return { roots, count };
  }

  // Placement : renvoie cartes, badges d'union, pastilles, lignes et cadres en coordonnées du monde.
  function layoutDescendants(G, view, o) {
    o = o || {};
    const Z = Object.assign({}, SIZE, o.size || {});
    const out = { cards: [], badges: [], pills: [], lines: [], bands: [], labels: [] };
    const measure = (n) => {
      if (n.kind === 'ref') { n.w = Z.REF_W; n.h = Z.REF_H; return; }
      n.h = Z.CARD_H;
      if (!n.expanded || !n.cells.length) { n.w = Z.CARD_W; return; }
      let top = Z.CARD_W, kidsRow = 0, nonEmpty = 0, maxH = 0;
      for (const c of n.cells) {
        c.spW = c.spouse ? Z.CARD_W : Z.GHOST_W;
        top += Z.SPOUSE_GAP + c.spW;
        for (const it of c.items) { measure(it); maxH = Math.max(maxH, it.h); }
        c.kidsW = c.items.reduce((t, it) => t + it.w, 0) + Math.max(0, c.items.length - 1) * Z.SIB_GAP;
        if (c.items.length) { kidsRow += c.kidsW; nonEmpty++; }
      }
      kidsRow += Math.max(0, nonEmpty - 1) * Z.CELL_GAP;
      n.topW = top; n.kidsRow = kidsRow;
      n.w = Math.max(top, kidsRow);
      n.h = maxH ? Z.ROW_H + maxH : Z.CARD_H + (n.cells.some((c) => c.collapsed && c.total) ? 40 : 0);
    };
    const seg = (cls, d) => out.lines.push({ cls, d });
    const place = (n, x, y, ctx) => {
      if (n.kind === 'ref') {
        n.cx = x + n.w / 2;
        out.cards.push({ kind: 'ref', key: n.key, pid: n.pid, x, y, w: n.w, h: n.h, target: n.target, host: ctx.host, cell: ctx.cell });
        return;
      }
      const P = G.person(n.pid);
      if (!n.expanded || !n.cells.length) {
        n.cx = x + Z.CARD_W / 2;
        out.cards.push({ kind: 'node', key: n.key, pid: n.pid, x, y, w: Z.CARD_W, h: Z.CARD_H, depth: n.depth, expanded: n.expanded, hasKids: n.hasKids, count: n.count, parentKey: n.parentKey, host: ctx.host, cell: ctx.cell });
        return;
      }
      const k = n.cells.length;
      const fem = P.sex === 'F';
      let nL = k === 1 ? (fem && n.cells[0].spouse && G.person(n.cells[0].spouse).sex === 'M' ? 1 : 0) : Math.floor(k / 2);
      const L = n.cells.slice(0, nL), R = n.cells.slice(nL);
      // rangée du haut : conjoints de gauche, la personne, conjoints de droite
      let cx = x + (n.w - n.topW) / 2;
      const midY = y + Z.CARD_H / 2;
      const slots = [];
      L.forEach((c) => { slots.push({ c, x: cx }); cx += c.spW + Z.SPOUSE_GAP; });
      const px = cx; cx += Z.CARD_W + Z.SPOUSE_GAP;
      R.forEach((c) => { slots.push({ c, x: cx }); cx += c.spW + Z.SPOUSE_GAP; });
      n.cx = px + Z.CARD_W / 2;
      out.cards.push({ kind: 'node', key: n.key, pid: n.pid, x: px, y, w: Z.CARD_W, h: Z.CARD_H, depth: n.depth, expanded: true, hasKids: n.hasKids, count: n.count, parentKey: n.parentKey, host: ctx.host, cell: ctx.cell });
      // colonnes d'enfants, dans le même ordre que les conjoints (pas de croisement)
      let kx = x + (n.w - n.kidsRow) / 2;
      const ordered = [...L, ...R];
      ordered.forEach((c, i) => {
        const s = slots.find((z) => z.c === c);
        const left = s.x < px;
        const dist = left ? L.length - L.indexOf(c) : R.indexOf(c) + 1;
        const hueIdx = n.cells.indexOf(c);
        // carte du conjoint (ou emplacement « autre parent inconnu »)
        if (c.spouse) out.cards.push({ kind: 'spouse', key: 's:' + c.key, pid: c.spouse, x: s.x, y, w: c.spW, h: Z.CARD_H, host: n.pid, union: c.union && c.union.id, cell: c.key, hue: hueIdx, multi: k > 1 });
        else out.cards.push({ kind: 'ghost', key: 'g:' + c.key, x: s.x, y: y + (Z.CARD_H - Z.GHOST_W) / 2, w: c.spW, h: Z.GHOST_W, host: n.pid, cell: c.key, hue: hueIdx });
        // lien d'union : de la personne au conjoint, décalé en hauteur pour les conjoints éloignés
        const ry = midY + (dist === 1 ? 0 : (dist % 2 ? 1 : -1) * Math.ceil((dist - 1) / 2) * 12);
        const a = left ? s.x + c.spW : px + Z.CARD_W, b = left ? px : s.x;
        seg('rail st-' + (c.union ? c.state : 'unknown'), `M${a} ${ry}H${b}`);
        // badge d'union dans l'espace voisin du conjoint, côté personne
        const bx = left ? s.x + c.spW + Z.SPOUSE_GAP / 2 : s.x - Z.SPOUSE_GAP / 2;
        out.badges.push({ key: 'b:' + c.key, x: bx, y: ry, union: c.union && c.union.id, state: c.union ? c.state : 'unknown', host: n.pid, cell: c.key, hue: hueIdx, collapsed: c.collapsed, total: c.total, index: k > 1 ? hueIdx + 1 : 0 });
        const bus = y + Z.CARD_H + 30 + i * 7;
        if (c.collapsed && c.total) {
          out.pills.push({ key: 'p:' + c.key, x: bx, y: y + Z.CARD_H + 22, cell: c.key, total: c.total, hue: hueIdx });
          seg('desc h' + (hueIdx % 6), `M${bx} ${ry + 9}V${y + Z.CARD_H + 10}`);
          return;
        }
        if (!c.items.length) return;
        // enfants
        const ky = y + Z.ROW_H;
        let ix = kx;
        for (const it of c.items) { place(it, ix, ky, { host: n.pid, cell: c.key }); ix += it.w + Z.SIB_GAP; }
        const colMid = kx + c.kidsW / 2;
        const barY = ky - 30;
        const first = c.items[0].cx, last = c.items[c.items.length - 1].cx;
        const cls = 'desc h' + (hueIdx % 6);
        let d = `M${bx} ${ry + 10}V${bus}H${colMid}V${barY}`;
        d += `M${Math.min(first, colMid)} ${barY}H${Math.max(last, colMid)}`;
        for (const it of c.items) d += `M${it.cx} ${barY}V${ky}`;
        seg(cls, d);
        out.bands.push({ key: 'band:' + c.key, x: kx - 12, y: ky - 12, w: c.kidsW + 24, h: Z.CARD_H + 24, hue: hueIdx, cell: c.key, host: n.pid, spouse: c.spouse, state: c.state });
        kx += c.kidsW + Z.CELL_GAP;
      });
    };
    for (const r of view.roots) measure(r);
    // rangement des branches en étagères (les grandes d'abord)
    const maxRow = o.maxRowWidth || Z.MAX_ROW_W;
    let x = 0, y = 0, rowH = 0;
    for (const r of view.roots) {
      if (x > 0 && x + r.w > maxRow) { x = 0; y += rowH + Z.ROOT_GAP_Y; rowH = 0; }
      place(r, x, y, { host: null, cell: null });
      if (o.rootLabels) out.labels.push({ key: 'lab:' + r.pid, pid: r.pid, x: r.cx, y: y - 16, count: r.count });
      x += r.w + Z.ROOT_GAP_X; rowH = Math.max(rowH, r.h);
    }
    out.bounds = bounds(out);
    return out;
  }

  /* ------------------------------------------------------------------ ascendance (arbre des ancêtres) */
  // Père à gauche, mère à droite ; un ancêtre déjà affiché (mariage entre cousins) devient une référence.
  function buildAncestorView(G, id, o) {
    o = o || {};
    const maxDepth = o.depth || 4, more = o.expandedUp || new Set();
    const shown = new Set();
    const mk = (pid, d, key) => {
      const n = { pid, key, depth: d, parents: [], ref: shown.has(pid) };
      shown.add(pid);
      const ps = G.parents(pid);
      n.hasParents = ps.length > 0;
      if (n.ref) return n;
      if (d < maxDepth || more.has(pid)) {
        const f = G.father(pid), m = G.mother(pid);
        const ordered = [f && f.id, m && m.id, ...ps.filter((p) => p !== (f && f.id) && p !== (m && m.id))].filter(Boolean);
        n.parents = ordered.map((p, i) => mk(p, d + 1, key + '.' + i));
        n.open = true;
      }
      return n;
    };
    return mk(id, 0, 'a');
  }
  function layoutAncestors(G, tree, o) {
    o = o || {};
    const Z = Object.assign({}, SIZE, o.size || {});
    const out = { cards: [], badges: [], pills: [], lines: [], bands: [], labels: [] };
    const measure = (n) => { n.parents.forEach(measure); n.w = n.parents.length ? n.parents.reduce((t, p) => t + p.w, 0) + (n.parents.length - 1) * Z.SIB_GAP : Z.CARD_W; };
    measure(tree);
    const place = (n, x, y) => {
      let px = x;
      for (const p of n.parents) { place(p, px, y - Z.ROW_H); px += p.w + Z.SIB_GAP; }
      const cx = n.parents.length ? (n.parents[0].cx + n.parents[n.parents.length - 1].cx) / 2 : x + n.w / 2;
      n.cx = cx;
      out.cards.push({ kind: n.ref ? 'aref' : 'anc', key: 'a:' + n.key, pid: n.pid, x: cx - Z.CARD_W / 2, y, w: Z.CARD_W, h: Z.CARD_H, depth: n.depth, canUp: !n.ref && n.hasParents && !n.open, open: !!n.open });
      if (n.parents.length) {
        const barY = y - (Z.ROW_H - Z.CARD_H) / 2;
        let d = `M${cx} ${y}V${barY}`;
        const xs = n.parents.map((p) => p.cx);
        d += `M${Math.min(...xs, cx)} ${barY}H${Math.max(...xs, cx)}`;
        for (const p of n.parents) d += `M${p.cx} ${barY}V${y - Z.ROW_H + Z.CARD_H}`;
        out.lines.push({ cls: 'desc anc', d });
        if (n.parents.length === 2) {
          const [a, b] = n.parents.map((p) => p.pid);
          const u = G.unionsOf(a).find((x) => G.partnerIn(x, a) === b);
          if (u) out.badges.push({ key: 'ab:' + n.key, x: cx, y: barY, union: u.id, state: G.unionState(u), host: a, cell: null, hue: 0, index: 0, total: 0 });
        }
      }
    };
    place(tree, 0, 0);
    if (o.sideLabels && tree.parents.length) {
      const f = G.father(tree.pid);
      const top = Math.min(...out.cards.map((c) => c.y)) - 22;
      tree.parents.forEach((p) => out.labels.push({ key: 'side:' + p.pid, side: f && p.pid === f.id ? 'paternal' : 'maternal', x: p.cx, y: top }));
    }
    out.bounds = bounds(out);
    return out;
  }

  // Arbre classique : ancêtres au-dessus de la personne, ses unions et ses enfants en dessous.
  function layoutHourglass(M, id, o) {
    const G = M.G;
    const view = buildDescendantView(M, { roots: [id], expanded: o.expanded, collapsedCells: o.collapsedCells, forceExpand: new Set([id]), scope: new Set([id, ...G.descendants(id).keys()]), showEx: o.showEx });
    const down = layoutDescendants(G, view, o);
    const focusCard = down.cards.find((c) => c.key === 'n:' + id);
    const up = layoutAncestors(G, buildAncestorView(G, id, { depth: o.upDepth || 2, expandedUp: o.expandedUp }), o);
    const root = up.cards.find((c) => c.key === 'a:a');
    const dx = focusCard.x - root.x, dy = focusCard.y - root.y;
    for (const arr of ['cards', 'badges', 'pills', 'labels']) for (const it of up[arr]) { it.x += dx; it.y += dy; }
    for (const l of up.lines) l.d = shiftPath(l.d, dx, dy);
    up.cards = up.cards.filter((c) => c.key !== 'a:a');
    const out = { cards: [...down.cards, ...up.cards], badges: [...down.badges, ...up.badges], pills: down.pills, lines: [...down.lines, ...up.lines], bands: down.bands, labels: up.labels };
    out.bounds = bounds(out);
    return out;
  }
  function shiftPath(d, dx, dy) {
    return d.replace(/([MLHV])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g, (m, c, a, b) => c === 'H' ? 'H' + (+a + dx) : c === 'V' ? 'V' + (+a + dy) : c + (+a + dx) + ' ' + (+b + dy));
  }
  function bounds(out) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const c of [...out.cards, ...out.bands]) { x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.w); y2 = Math.max(y2, c.y + c.h); }
    for (const l of out.labels) { y1 = Math.min(y1, l.y - 30); }
    if (!isFinite(x1)) return { x1: 0, y1: 0, x2: 0, y2: 0, w: 0, h: 0 };
    return { x1, y1, x2, y2, w: x2 - x1, h: y2 - y1 };
  }

  /* ------------------------------------------------------------------ navigation */
  // Personnes à déplier pour montrer une place donnée dans la vue d'ensemble.
  function revealPlan(M, place) {
    const target = place.kind === 'spouse' ? place.host : (place.host || place.id);
    const ids = place.kind === 'spouse' ? M.chain(place.host) : M.chain(place.id).slice(0, -1);
    return { expand: ids, cardKey: place.kind === 'spouse' ? 's:' + place.host + '|' + place.union : 'n:' + place.id, root: M.rootOf.get(target) };
  }

  return { SIZE, analyze, cellsOf, buildDescendantView, layoutDescendants, buildAncestorView, layoutAncestors, layoutHourglass, revealPlan };
});
