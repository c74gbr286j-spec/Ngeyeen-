/* Ngèyeen — affichage de l'arbre en cartes (vue d'ensemble, arbre classique, famille par famille, par ancêtre,
 * par union, ascendance). Lecture seule : ce fichier ne modifie jamais les données familiales.
 * Utilise les fonctions de l'interface définies dans app.js (S, esc, fullName, openPerson…) au moment de l'appel. */
window.createTreeUI = function (A) {
  'use strict';
  // fonctions et état partagés par app.js
  const { S, $, $$, esc, I, C, LY, fullName, yearOf, photoThumb, hue, initials, avatar, lifeSpan, statusText, shortRel, STATE_SYMBOL, STATE_LABEL,
    openSheet, confirmDialog, saveSettings, renderTree, topAncestor, branchesList, openBranches, pickPerson, openPerson, openPersonForm, openUnionForm, wireOpenOnce, toast } = A;
  const main = A.main;
  const FT = window.GenFamilyTree;
  const MODES = {
    overview: 'Vue d’ensemble',
    classic: 'Arbre classique',
    families: 'Famille par famille',
    descendants: 'Vue par ancêtre',
    unions: 'Vue par union',
    ancestors: 'Mon ascendance',
  };
  const HELP = {
    overview: 'Les grandes branches de la famille. Touchez ▾ sous une personne pour déplier la génération suivante.',
    classic: 'Parents et grands-parents au-dessus, conjoints et enfants en dessous.',
    families: 'Chaque famille (un couple et ses enfants) dans son propre cadre.',
    descendants: 'Uniquement la descendance de la personne choisie.',
    unions: 'Chaque union de la personne, avec les enfants et descendants qui en sont issus.',
    ancestors: 'Côté paternel à gauche, côté maternel à droite.',
  };
  const SVG = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5V12M5 16.5V12h14v4.5"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>',
    fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  };
  // symboles d'union dessinés (les polices de l'iPhone n'ont pas toutes ⚭ et ⚮)
  const RING = {
    current: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/></svg>',
    divorce: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="7.5" cy="12" r="4.5"/><circle cx="16.5" cy="12" r="4.5"/><path d="M14 3 10 21"/></svg>',
    separation: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="6.5" cy="12" r="4"/><circle cx="17.5" cy="12" r="4"/></svg>',
    death: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 4v16M7 9h10"/></svg>',
  };
  const T = () => S.settings.tree;
  const V = { el: null, view: null, world: null, svg: null, layer: null, cam: { tx: 0, ty: 0, s: 1 }, L: null, M: null, mounted: new Map(), byKey: new Map(), sel: null, hist: [], saveTimer: 0, cullRaf: 0, anim: 0, lod: '' };
  const isFT = (mode) => Object.prototype.hasOwnProperty.call(MODES, mode);

  /* ---------------------------------------------------------------- état mémorisé (préférences d'affichage seulement) */
  function st() {
    const t = T();
    if (!Array.isArray(t.expanded)) t.expanded = [];
    if (!Array.isArray(t.collapsedCells)) t.collapsedCells = [];
    if (!Array.isArray(t.expandedUp)) t.expandedUp = [];
    if (!S.tree.ft) S.tree.ft = { expanded: new Set(t.expanded), collapsedCells: new Set(t.collapsedCells), expandedUp: new Set(t.expandedUp) };
    return S.tree.ft;
  }
  function persist() {
    const s = st(), t = T();
    t.expanded = [...s.expanded]; t.collapsedCells = [...s.collapsedCells]; t.expandedUp = [...s.expandedUp];
    clearTimeout(V.saveTimer);
    V.saveTimer = setTimeout(saveSettings, 1200);
  }
  function focusId() {
    const G = S.G;
    let f = S.tree.focus;
    if (!f || !G.isActive(f)) f = (S.settings.refId && G.isActive(S.settings.refId)) ? S.settings.refId : (V.M && V.M.roots[0]) || null;
    return f;
  }

  /* ---------------------------------------------------------------- page */
  function render() {
    if (S.cy) { S.cy.destroy(); S.cy = null; }
    const t = T();
    const ft = st();
    const G = S.G;
    V.M = FT.analyze(G);
    const f = focusId();
    const usesFocus = !['overview', 'families'].includes(t.mode);
    const fp = f && G.person(f);
    main.innerHTML = `<div class="treewrap ftw mode-${esc(t.mode)}" id="tw">
      <div class="ftbar">
        <label class="sr" for="t-mode">Mode d’affichage</label>
        <select id="t-mode" class="ftmode">${modeOptions(t.mode)}</select>
        <div class="ftsearch" role="search"><span aria-hidden="true">${I.search}</span><label class="sr" for="ft-q">Rechercher un membre</label><input id="ft-q" type="search" placeholder="Rechercher un membre" autocomplete="off" enterkeyhint="search"><div class="ftres hide" id="ft-res" role="listbox"></div></div>
        <button class="icon-btn" id="ft-more" aria-label="Options de l’arbre">${SVG.more}</button>
      </div>
      <div class="ftsub">
        ${usesFocus ? `<button class="ftwho" id="ft-who" aria-label="Changer de personne">${fp ? cardAvatar(fp, 24) : I.user}<span>${fp ? esc(fullName(fp)) : 'Choisir une personne'}</span><i>Changer</i></button>` : ''}
        <nav class="ftcrumb" id="ft-crumb" aria-label="Position dans l’arbre"></nav>
      </div>
      <div class="ftview" id="ft-view" tabindex="0" aria-label="Arbre généalogique : glissez pour vous déplacer, pincez pour zoomer">
        <div class="ftworld" id="ft-world"><svg class="ftlines" id="ft-svg" aria-hidden="true"></svg><div class="ftlayer" id="ft-layer"></div></div>
      </div>
      <div class="ftctl" role="toolbar" aria-label="Navigation">
        <button class="icon-btn" id="ft-back" aria-label="Revenir à la vue précédente" disabled>${SVG.back}</button>
        <button class="icon-btn" id="ft-home" aria-label="Revenir aux ancêtres principaux">${SVG.home}</button>
        <button class="icon-btn" id="ft-zin" aria-label="Zoomer">${I.zin}</button>
        <button class="icon-btn" id="ft-zout" aria-label="Dézoomer">${I.zout}</button>
        <button class="icon-btn" id="ft-fit" aria-label="Tout voir">${SVG.fit}</button>
      </div>
      <div class="sel hide" id="t-sel"></div>
      <div class="ftpop hide" id="ft-pop"></div>
      <div class="treeempty hide" id="t-empty"></div>
    </div>`;
    V.el = $('#tw'); V.view = $('#ft-view'); V.world = $('#ft-world'); V.svg = $('#ft-svg'); V.layer = $('#ft-layer');
    V.mounted = new Map(); V.lod = '';
    $('#t-mode').onchange = (e) => setMode(e.target.value);
    $('#ft-more').onclick = openMenu;
    const who = $('#ft-who'); if (who) who.onclick = () => pickPerson({ title: t.mode === 'ancestors' ? 'Ascendance de…' : 'Personne choisie', allowCreate: false, onPick: (id) => { pushHist(); S.tree.focus = id; S.tree.selected = id; V.cam = null; render(); } });
    $('#ft-back').onclick = back;
    $('#ft-home').onclick = goHome;
    $('#ft-zin').onclick = () => zoomAt(1.35);
    $('#ft-zout').onclick = () => zoomAt(1 / 1.35);
    $('#ft-fit').onclick = () => fit(true);
    wireSearch();
    wireGestures();
    updateBack();
    draw(S.tree.ftCam && S.tree.ftCam.mode === t.mode ? 'keep' : 'initial');
  }
  function modeOptions(cur) {
    const other = Object.entries(LY.MODES).filter(([k]) => !isFT(k) && k !== 'all' && (k !== 'subset' || cur === 'subset'));
    const label = (k, v) => ({ branch: 'Branches enregistrées', circle: 'Vue centrée (cercle)' }[k] || v);
    return `<optgroup label="Arbre">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${v}</option>`).join('')}<option value="all" ${cur === 'all' ? 'selected' : ''}>Vue complète (toutes les connexions)</option></optgroup>
      <optgroup label="Autres vues">${other.map(([k, v]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(label(k, v))}</option>`).join('')}</optgroup>`;
  }
  function setMode(m, opts) {
    pushHist();
    const t = T();
    t.mode = m; S.tree.collapsed.clear(); S.tree.autoCollapsed = false;
    if (m === 'all') { S.tree.collapsed.clear(); S.tree.autoCollapsed = true; }
    if (m === 'path' && !t.pathA) t.pathA = S.settings.refId || S.tree.focus;
    if (m === 'generation' && !t.genRoot) t.genRoot = topAncestor(S.tree.focus);
    if (S.tree.selected && ['classic', 'descendants', 'unions', 'ancestors'].includes(m) && !(opts && opts.keepFocus)) S.tree.focus = S.tree.selected;
    if (m === 'ancestors' && !S.tree.selected && !(opts && opts.keepFocus) && S.settings.refId && S.G.isActive(S.settings.refId)) S.tree.focus = S.settings.refId;
    S.tree.ftCam = null;
    saveSettings();
    renderTree();
    if (m === 'path' && !t.pathB) setTimeout(() => $('#t-pb') && $('#t-pb').click(), 50);
    if (m === 'branch' && !branchesList().length) setTimeout(openBranches, 50);
  }

  /* ---------------------------------------------------------------- calcul de la vue */
  function compute() {
    const G = S.G, t = T(), ft = st(), M = V.M = FT.analyze(G);
    const f = focusId();
    const o = { expanded: ft.expanded, collapsedCells: ft.collapsedCells, showEx: t.showEx !== false };
    let L;
    if (t.mode === 'overview' || t.mode === 'families') {
      const W = (V.view && V.view.clientWidth) || 400;
      L = FT.layoutDescendants(G, FT.buildDescendantView(M, Object.assign({ roots: M.roots }, o)), { rootLabels: true, maxRowWidth: Math.max(620, W / 0.6), size: t.mode === 'families' ? { CELL_GAP: 90, SIB_GAP: 30, ROW_H: 214 } : null });
    } else if (t.mode === 'descendants' || t.mode === 'unions') {
      if (!f) return null;
      const scope = new Set([f, ...G.descendants(f).keys()]);
      L = FT.layoutDescendants(G, FT.buildDescendantView(M, Object.assign({ roots: [f], forceExpand: new Set([f]), scope }, o)), { size: t.mode === 'unions' ? { CELL_GAP: 110, SIB_GAP: 30, ROW_H: 214 } : null });
    } else if (t.mode === 'classic') {
      if (!f) return null;
      L = FT.layoutHourglass(M, f, Object.assign({ upDepth: 2, expandedUp: ft.expandedUp }, o));
    } else if (t.mode === 'ancestors') {
      if (!f) return null;
      L = FT.layoutAncestors(G, FT.buildAncestorView(G, f, { depth: Math.min(t.gens && t.gens < 99 ? Math.max(3, t.gens) : 4, 8), expandedUp: ft.expandedUp }), { sideLabels: true });
    }
    if (L) {
      L.focus = f;
      // liens entre branches : de chaque apparition secondaire vers la carte principale de la même personne
      L.xlinks = [];
      if (t.crossLinks) {
        const main = new Map();
        for (const c of L.cards) if (c.kind === 'node' || c.kind === 'anc') main.set(c.pid, c);
        for (const c of L.cards) {
          if (!['spouse', 'ref', 'aref'].includes(c.kind)) continue;
          const m = main.get(c.pid);
          if (!m) continue;
          const ax = c.x + c.w / 2, ay = c.y, bx = m.x + m.w / 2, by = m.y;
          const lift = Math.min(420, 80 + Math.abs(ax - bx) * 0.18);
          L.xlinks.push(`M${ax} ${ay}C${ax} ${ay - lift} ${bx} ${by - lift} ${bx} ${by}`);
        }
      }
    }
    return L;
  }

  function draw(cameraMode, anchorKey) {
    if (!V.view || !document.body.contains(V.view)) return;
    const G = S.G;
    const empty = $('#t-empty');
    if (!G.activePersons().length) {
      empty.classList.remove('hide');
      empty.innerHTML = '<div><p>L’arbre est vide.</p><button class="btn primary" id="te-add">Ajouter une personne</button></div>';
      $('#te-add').onclick = () => openPersonForm(null, { setRef: true });
      return;
    }
    empty.classList.add('hide');
    const before = anchorKey && V.byKey.get(anchorKey);
    const L = compute();
    if (!L) { empty.classList.remove('hide'); empty.innerHTML = '<div><p>Choisissez une personne pour cette vue.</p></div>'; return; }
    V.L = L;
    V.byKey = new Map();
    for (const arr of ['cards', 'badges', 'pills', 'bands', 'labels']) for (const it of L[arr]) { it.type = arr; V.byKey.set(it.key, it); }
    // lignes
    const paths = new Map();
    for (const l of L.lines) paths.set(l.cls, (paths.get(l.cls) || '') + l.d);
    let svg = '';
    for (const [cls, d] of paths) svg += `<path class="${esc(cls)}" d="${d}"/>`;
    for (const d of L.xlinks) svg += `<path class="xlink" d="${d}"/>`;
    V.svg.innerHTML = svg;
    // vider les éléments montés : ils seront recréés à la demande (seulement ceux visibles à l'écran)
    V.layer.textContent = '';
    V.mounted = new Map();
    // caméra
    const W = V.view.clientWidth || 360, H = V.view.clientHeight || 600;
    if (before && V.byKey.get(anchorKey)) {
      const after = V.byKey.get(anchorKey);
      V.cam.tx -= (after.x - before.x) * V.cam.s; V.cam.ty -= (after.y - before.y) * V.cam.s;
    } else if (cameraMode === 'keep' && S.tree.ftCam && S.tree.ftCam.mode === T().mode) {
      V.cam = Object.assign({}, S.tree.ftCam);
    } else if (cameraMode !== 'stay' || !V.cam) {
      initialCamera(W, H);
    }
    if (!V.cam) initialCamera(W, H);
    apply();
    cull(true);
    renderCrumb();
    if (S.tree.pendingReveal) { const p = S.tree.pendingReveal; S.tree.pendingReveal = null; setTimeout(() => revealPerson(p, { noHist: true }), 30); }
    else if (V.sel && V.byKey.get(V.sel)) select(V.sel, true);
    else hideSel();
  }
  function initialCamera(W, H) {
    const L = V.L, b = L.bounds, t = T();
    const fitS = Math.min((W - 40) / Math.max(b.w, 1), (H - 150) / Math.max(b.h, 1));
    let s = Math.max(0.42, Math.min(1, fitS));
    if (b.w * s <= W - 30 && b.h * s <= H - 140) { V.cam = { tx: (W - b.w * s) / 2 - b.x1 * s, ty: 120 + (H - 140 - b.h * s) / 2 - b.y1 * s, s }; return; }
    // trop grand pour l'écran : on part de la personne choisie ou de la première branche, lisible
    s = Math.max(s, W < 500 ? 0.62 : 0.8);
    const focusKey = t.mode === 'ancestors' ? 'a:a' : t.mode === 'classic' || t.mode === 'descendants' || t.mode === 'unions' ? 'n:' + L.focus : null;
    const c = (focusKey && V.byKey.get(focusKey)) || L.cards[0];
    if (t.mode === 'ancestors') V.cam = { s, tx: W / 2 - (c.x + c.w / 2) * s, ty: H - 120 - (c.y + c.h) * s };
    else if (t.mode === 'classic') V.cam = { s, tx: W / 2 - (c.x + c.w / 2) * s, ty: H * 0.45 - (c.y + c.h / 2) * s };
    else V.cam = { s, tx: Math.min(20 - b.x1 * s, W / 2 - (c.x + c.w / 2) * s), ty: 150 - b.y1 * s };
  }

  /* ---------------------------------------------------------------- éléments à l'écran */
  function apply() {
    const c = V.cam;
    V.world.style.transform = `translate3d(${c.tx}px,${c.ty}px,0) scale(${c.s})`;
    const lod = c.s < 0.3 ? 'lod2' : c.s < 0.55 ? 'lod1' : '';
    if (lod !== V.lod) { V.world.classList.remove('lod1', 'lod2'); if (lod) V.world.classList.add(lod); V.lod = lod; }
    S.tree.ftCam = Object.assign({ mode: T().mode }, c);
    if (!V.cullRaf) V.cullRaf = requestAnimationFrame(() => { V.cullRaf = 0; cull(); });
  }
  function cull(force) {
    if (!V.L) return;
    const W = V.view.clientWidth, H = V.view.clientHeight, c = V.cam;
    const m = Math.max(W, H) * 0.6;
    const x1 = (-c.tx - m) / c.s, y1 = (-c.ty - m) / c.s, x2 = (W - c.tx + m) / c.s, y2 = (H - c.ty + m) / c.s;
    const want = new Set();
    for (const it of V.byKey.values()) {
      const w = it.w || 40, h = it.h || 30;
      if (it.x + w < x1 || it.x - 120 > x2 || it.y + h < y1 || it.y - 60 > y2) continue;
      want.add(it.key);
    }
    let html = '';
    for (const [k, el] of V.mounted) if (!want.has(k)) { el.remove(); V.mounted.delete(k); }
    const frag = document.createDocumentFragment();
    const tmp = document.createElement('div');
    for (const k of want) {
      if (V.mounted.has(k)) continue;
      tmp.innerHTML = itemHtml(V.byKey.get(k));
      const el = tmp.firstElementChild;
      if (!el) continue;
      V.mounted.set(k, el);
      frag.appendChild(el);
    }
    // les cadres de famille passent derrière les cartes
    const bands = [...frag.children].filter((e) => e.classList.contains('fband'));
    for (const b of bands) V.layer.insertBefore(b, V.layer.firstChild);
    V.layer.appendChild(frag);
    if (V.sel) markSelected();
    void html; void force;
  }

  /* ---------------------------------------------------------------- rendu d'un élément */
  function cardAvatar(p, size) {
    const src = photoThumb(p);
    return `<span class="fav ${p.status === 'deceased' ? 'dec' : ''}" style="--s:${size}px;${src ? '' : `background:hsl(${hue(p.id)},30%,${p.status === 'deceased' ? 60 : 48}%)`}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : esc(initials(p))}</span>`;
  }
  function years(p) {
    const b = yearOf(p.birth && p.birth.date), d = yearOf(p.death && p.death.date);
    const q = p.birth && p.birth.qual === 'vers' ? 'v. ' : '';
    if (p.status === 'deceased' || d) return `${b ? q + b : '?'} – ${d || '?'}`;
    return b ? q + b : '';
  }
  function placesOf(pid) { return V.M ? V.M.places(pid) : []; }
  function itemHtml(it) {
    const G = S.G;
    const pos = `transform:translate(${it.x}px,${it.y}px)`;
    if (it.type === 'bands') {
      const a = G.person(it.host), b = it.spouse && G.person(it.spouse);
      const title = b ? `${firstName(a)} & ${firstName(b)}` : `${firstName(a)}`;
      return `<div class="fband h${it.hue % 6} st-${esc(it.state)}" style="${pos};width:${it.w}px;height:${it.h}px"><span>Enfants ${esc(de(title))}</span></div>`;
    }
    if (it.type === 'labels') {
      if (it.side) return `<div class="flabel side" style="${pos}"><span>${it.side === 'paternal' ? 'Côté paternel' : 'Côté maternel'}</span></div>`;
      const p = G.person(it.pid);
      return `<div class="flabel" style="${pos}"><span><b>Famille ${esc(p.surname || fullName(p))}</b> · ${it.count} descendant${it.count > 1 ? 's' : ''}</span></div>`;
    }
    if (it.type === 'badges') {
      const sym = RING[it.state] || (it.state === 'unknown' ? '?' : STATE_SYMBOL[it.state] || '?');
      const lab = it.union ? (STATE_LABEL[it.state] || 'Union') : 'Autre parent non renseigné';
      return `<button class="fbadge st-${esc(it.state)} h${it.hue % 6}" data-act="union" data-k="${esc(it.key)}" style="${pos}" aria-label="${esc(lab)}"><span>${sym}</span>${it.index ? `<i>${it.index}</i>` : ''}</button>`;
    }
    if (it.type === 'pills') return `<button class="fpill h${it.hue % 6}" data-act="cell" data-k="${esc(it.key)}" style="${pos}">▸ ${it.total} enfant${it.total > 1 ? 's' : ''}</button>`;
    // cartes
    if (it.kind === 'ghost') return `<div class="fghost h${it.hue % 6}" style="${pos};width:${it.w}px;height:${it.h}px" title="Autre parent non renseigné"><span>?</span></div>`;
    const p = G.person(it.pid);
    if (!p) return '';
    const others = placesOf(it.pid).length - 1;
    const sex = p.sex === 'M' ? 'm' : p.sex === 'F' ? 'f' : 'x';
    const name = `${esc(p.givenNames || p.provisional || '?')}`;
    const sur = esc(p.surname || '');
    if (it.kind === 'ref') {
      const tgt = it.target && G.person(it.target);
      return `<button class="fc ref sex-${sex} st-${esc(p.status || 'unknown')}" data-act="goto" data-k="${esc(it.key)}" style="${pos};width:${it.w}px;height:${it.h}px" title="${esc(fullName(p))} est affiché${C.g(p, '', 'e', '·e')} avec ${esc(tgt ? fullName(tgt) : 'son autre parent')}">${cardAvatar(p, 30)}<span class="ftx"><b>${name}</b><small>${tgt ? 'avec ' + esc(firstName(tgt)) : 'autre branche'}</small></span><span class="fgo">${SVG.go}</span></button>`;
    }
    const yrs = years(p);
    let btn = '';
    if (it.kind === 'node' && (it.hasKids || G.unionsOf(it.pid).length)) {
      btn = it.expanded ? `<button class="fexp open" data-act="toggle" data-k="${esc(it.key)}" aria-label="Replier la descendance de ${esc(fullName(p))}">▴</button>`
        : `<button class="fexp" data-act="toggle" data-k="${esc(it.key)}" aria-label="Déplier : ${it.count} descendant${it.count > 1 ? 's' : ''}">▾${it.count ? ' ' + it.count : ''}</button>`;
    }
    if (it.kind === 'anc' && it.canUp) btn = `<button class="fexp up" data-act="up" data-k="${esc(it.key)}" aria-label="Afficher les parents de ${esc(fullName(p))}">▴ parents</button>`;
    const link = others > 0 ? `<button class="flink" data-act="links" data-k="${esc(it.key)}" aria-label="${esc(fullName(p))} apparaît aussi dans ${others} autre${others > 1 ? 's' : ''} endroit${others > 1 ? 's' : ''}">${SVG.link}<span>${others + 1}</span></button>` : '';
    const cls = ['fc', 'k-' + it.kind, 'sex-' + sex, 'st-' + (p.status || 'unknown'), it.multi ? 'h' + (it.hue % 6) + ' multi' : '', it.kind === 'aref' ? 'ref2' : '', S.settings.refId === it.pid ? 'me' : ''].join(' ');
    return `<div class="${cls}" data-act="card" data-k="${esc(it.key)}" data-pid="${esc(it.pid)}" role="button" tabindex="0" style="${pos};width:${it.w}px;height:${it.h}px" aria-label="${esc(fullName(p) + (yrs ? ', ' + yrs : '') + ', ' + statusText(p))}">
      <span class="fava">${cardAvatar(p, 50)}<i class="fdot" title="${esc(statusText(p))}"></i></span>
      <span class="ftx"><b>${name}</b><span class="fsn">${sur}</span>${yrs ? `<small>${esc(yrs)}${p.status === 'deceased' ? ' †' : ''}</small>` : p.status === 'deceased' ? '<small>†</small>' : ''}</span>${link}${btn}</div>`;
  }
  // « de Assane » → « d’Assane »
  const de = (name) => (/^[aeiouyhàâéèêëîïôöûüœ]/i.test(name) ? 'd’' : 'de ') + name;
  function firstName(p) { return p ? (p.givenNames || p.provisional || '?').split(/\s+/)[0] : '?'; }

  /* ---------------------------------------------------------------- interactions */
  function act(el, ev) {
    const a = el.dataset.act, k = el.dataset.k, it = V.byKey.get(k);
    if (!it) return;
    if (a === 'toggle') return toggle(it);
    if (a === 'up') { st().expandedUp.add(it.pid); persist(); return draw('stay', k); }
    if (a === 'cell') { st().collapsedCells.delete(it.cell); persist(); return draw('stay', k); }
    if (a === 'union') return unionPanel(it);
    if (a === 'links') return linksPopover(it, el);
    if (a === 'goto') { const pl = placesOf(it.pid).find((x) => x.kind !== 'spouse') || placesOf(it.pid)[0]; return revealPlace(pl); }
    if (a === 'card') { if (V.sel === k && ev && ev.detail === 2) return openPerson(it.pid); return select(k); }
  }
  function toggle(it) {
    const ft = st();
    if (it.expanded) {
      ft.expanded.delete(it.pid);
      // replier aussi tout ce qui est en dessous pour que la prochaine ouverture soit progressive
      for (const d of S.G.descendants(it.pid).keys()) ft.expanded.delete(d);
    } else ft.expanded.add(it.pid);
    persist();
    draw('stay', it.key);
    if (!it.expanded) setTimeout(() => ensureVisibleBelow(it.key), 40);
  }
  // après un dépliage : faire glisser doucement pour voir la génération suivante
  function ensureVisibleBelow(key) {
    const it = V.byKey.get(key); if (!it) return;
    const H = V.view.clientHeight, c = V.cam;
    const bottom = (it.y + FT.SIZE.ROW_H + FT.SIZE.CARD_H) * c.s + c.ty;
    if (bottom > H - 30) animateTo({ tx: c.tx, ty: c.ty - (bottom - H + 60), s: c.s }, 320);
  }
  function select(key, quiet) {
    const it = V.byKey.get(key);
    if (!it || !it.pid) return;
    V.sel = key; S.tree.selected = it.pid;
    markSelected();
    selPanel(it);
    renderCrumb();
    // garder la carte visible au-dessus du panneau
    const box = $('#t-sel');
    if (box && !box.classList.contains('hide') && !quiet) {
      const vr = V.view.getBoundingClientRect(), br = box.getBoundingClientRect();
      const bottom = (it.y + it.h + 20) * V.cam.s + V.cam.ty + vr.top;
      if (bottom > br.top) animateTo({ s: V.cam.s, tx: V.cam.tx, ty: V.cam.ty - (bottom - br.top) - 16 }, 260);
    }
    if (!quiet) { /* rien d'autre : la carte reste à sa place */ }
  }
  function markSelected() {
    const it = V.byKey.get(V.sel);
    for (const el of V.layer.querySelectorAll('.fc.sel, .fc.same')) el.classList.remove('sel', 'same');
    if (!it) return;
    for (const el of V.layer.querySelectorAll('.fc[data-pid="' + CSS.escape(it.pid) + '"]')) el.classList.add(el.dataset.k === V.sel ? 'sel' : 'same');
  }
  function hideSel() { const b = $('#t-sel'); if (b) b.classList.add('hide'); }
  function selPanel(it) {
    const G = S.G, p = G.person(it.pid), box = $('#t-sel');
    if (!p || !box) return;
    const ref = S.settings.refId && S.settings.refId !== it.pid && G.isActive(S.settings.refId) ? shortRel(S.settings.refId, it.pid).replace('Pour vous : ', '') : '';
    const node = V.byKey.get('n:' + it.pid);
    const canToggle = it.kind === 'node' && (it.hasKids || G.unionsOf(it.pid).length);
    box.classList.remove('hide');
    box.innerHTML = `<div class="card ftsel"><div class="row" style="flex-wrap:nowrap">${avatar(p, 46)}<div class="grow"><b>${esc(fullName(p))}</b><div class="small muted">${esc([lifeSpan(p), ref].filter(Boolean).join(' · '))}</div></div><button class="icon-btn" id="ts-x" aria-label="Fermer">${I.x}</button></div>
      <div class="ftacts"><button class="btn small primary" data-open="${esc(it.pid)}">Fiche</button><button class="btn small" data-go="classic">Famille proche</button><button class="btn small" data-go="ancestors">Ascendance</button><button class="btn small" data-go="descendants">Descendance</button>${canToggle ? `<button class="btn small" id="ts-tg">${it.expanded ? 'Replier' : 'Déplier'}</button>` : ''}${!node && it.kind !== 'anc' && V.M.hasNode(it.pid) ? `<button class="btn small" id="ts-main">${SVG.go} Sa branche</button>` : ''}</div></div>`;
    wireOpenOnce(box);
    $('#ts-x').onclick = () => { V.sel = null; S.tree.selected = null; markSelected(); hideSel(); renderCrumb(); };
    $$('[data-go]', box).forEach((b) => (b.onclick = () => { S.tree.focus = it.pid; S.tree.selected = it.pid; setMode(b.dataset.go, { keepFocus: true }); }));
    const tg = $('#ts-tg'); if (tg) tg.onclick = () => toggle(it);
    const mn = $('#ts-main'); if (mn) mn.onclick = () => revealPlace(placesOf(it.pid).find((x) => x.kind !== 'spouse'));
  }
  function unionPanel(it) {
    const G = S.G, box = $('#t-sel');
    const host = G.person(it.host);
    const u = it.union && G.unions.get(it.union);
    const ft = st();
    const cellKey = it.cell;
    const collapsed = cellKey && ft.collapsedCells.has(cellKey);
    const kids = u ? G.childrenOfUnion(u).length : (it.total || 0);
    box.classList.remove('hide');
    if (!u) {
      box.innerHTML = `<div class="card ftsel"><div class="row"><b class="grow">Enfants ${esc(de(fullName(host)))}</b><button class="icon-btn" id="ts-x" aria-label="Fermer">${I.x}</button></div><p class="small muted" style="margin:4px 0 8px">L’autre parent n’est pas encore renseigné.</p><div class="ftacts">${cellKey ? `<button class="btn small" id="ts-cell">${collapsed ? 'Déplier' : 'Replier'} cette famille</button>` : ''}</div></div>`;
    } else {
      const [a, b] = u.partners.map((x) => G.person(x));
      box.innerHTML = `<div class="card ftsel"><div class="row" style="flex-wrap:nowrap"><b class="grow">${STATE_SYMBOL[G.unionState(u)]} ${esc(fullName(a))} et ${esc(fullName(b))}</b><button class="icon-btn" id="ts-x" aria-label="Fermer">${I.x}</button></div><p class="small" style="margin:4px 0">${esc(C.unionDescription(u))}${G.unionIsConsanguine(u) ? ' · union entre apparentés' : ''}</p><p class="small muted" style="margin:0 0 8px">${kids} enfant${kids > 1 ? 's' : ''} de cette union</p>
        <div class="ftacts">${cellKey && it.total ? `<button class="btn small" id="ts-cell">${collapsed ? 'Déplier' : 'Replier'} cette famille</button>` : ''}<button class="btn small" id="ts-ue">${I.edit} Modifier l’union</button></div></div>`;
      $('#ts-ue').onclick = () => openUnionForm(u.id);
    }
    $('#ts-x').onclick = hideSel;
    const cb = $('#ts-cell');
    if (cb) cb.onclick = () => { if (collapsed) ft.collapsedCells.delete(cellKey); else ft.collapsedCells.add(cellKey); persist(); hideSel(); draw('stay', it.key); };
  }
  function placeLabel(pl) {
    const G = S.G, p = G.person(pl.id), host = pl.host && G.person(pl.host), root = pl.root && G.person(pl.root);
    const br = root ? 'branche ' + (root.surname || fullName(root)) + (root.id !== pl.id ? ' (' + firstName(root) + ')' : '') : '';
    if (pl.kind === 'root') return { t: 'Ancêtre de sa branche', s: br, main: true };
    if (pl.kind === 'child') return { t: C.g(p, 'Fils', 'Fille', 'Enfant') + ' ' + de(fullName(host)), s: br + ' · place principale', main: true };
    const u = G.unions.get(pl.union);
    const st2 = u ? G.unionState(u) : 'current';
    return { t: C.g(p, 'Époux', 'Épouse', 'Conjoint·e') + ' ' + de(fullName(host)) + (st2 !== 'current' ? ' (' + (STATE_LABEL[st2] || '').toLowerCase() + ')' : ''), s: br };
  }
  function linksPopover(it) {
    const G = S.G, p = G.person(it.pid), pop = $('#ft-pop');
    const pls = placesOf(it.pid);
    pop.classList.remove('hide');
    pop.innerHTML = `<div class="card"><div class="row" style="flex-wrap:nowrap">${avatar(p, 36)}<div class="grow"><b>${esc(fullName(p))}</b><div class="small muted">apparaît à ${pls.length} endroits de l’arbre (une seule fiche)</div></div><button class="icon-btn" id="fp-x" aria-label="Fermer">${I.x}</button></div>
      <ul class="ftplaces">${pls.map((pl, i) => { const l = placeLabel(pl); return `<li><button class="pitem" data-pl="${i}"><span class="grow"><span class="nm">${esc(l.t)}</span><br><span class="ds">${esc(l.s)}</span></span>${SVG.go}</button></li>`; }).join('')}</ul></div>`;
    $('#fp-x').onclick = () => pop.classList.add('hide');
    $$('[data-pl]', pop).forEach((b) => (b.onclick = () => { pop.classList.add('hide'); revealPlace(pls[+b.dataset.pl]); }));
  }

  /* ---------------------------------------------------------------- retrouver une personne */
  function revealPlace(pl) {
    if (!pl) return;
    const t = T();
    pushHist();
    const plan = FT.revealPlan(V.M, pl);
    // dans la vue actuelle si la carte y est déjà
    if (V.byKey.get(plan.cardKey) && ['overview', 'families', 'descendants', 'unions', 'classic'].includes(t.mode)) { centerKey(plan.cardKey); return; }
    if (!['overview', 'families'].includes(t.mode)) { t.mode = 'overview'; S.tree.ftCam = null; saveSettings(); renderTree(); }
    const ft = st();
    for (const id of plan.expand) { ft.expanded.add(id); for (const k of [...ft.collapsedCells]) if (k.startsWith(id + '|')) ft.collapsedCells.delete(k); }
    persist();
    draw('stay');
    centerKey(plan.cardKey);
  }
  function revealPerson(id, o) {
    const G = S.G;
    if (!G.isActive(id)) return;
    const t = T();
    const pls = V.M ? V.M.places(id) : [];
    // vues centrées sur une personne : si la personne y figure, on s'y rend
    const here = [...V.byKey.values()].find((c) => c.pid === id && c.type === 'cards' && c.kind !== 'ref');
    if (here && !['overview', 'families'].includes(t.mode)) { if (!(o && o.noHist)) pushHist(); centerKey(here.key); return; }
    revealPlace(pls.find((x) => x.kind !== 'spouse') || pls[0]);
  }
  function centerKey(key) {
    const it = V.byKey.get(key);
    if (!it) return;
    const W = V.view.clientWidth, H = V.view.clientHeight;
    const s = Math.max(V.cam.s, W < 500 ? 0.75 : 0.85);
    animateTo({ s, tx: W / 2 - (it.x + it.w / 2) * s, ty: H * 0.42 - (it.y + it.h / 2) * s }, 420, () => { select(key); flash(key); });
  }
  function flash(key) { const el = V.mounted.get(key); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }

  /* ---------------------------------------------------------------- recherche */
  function wireSearch() {
    const q = $('#ft-q'), res = $('#ft-res');
    let items = [];
    const show = () => {
      const v = q.value.trim();
      if (!v) { res.classList.add('hide'); res.innerHTML = ''; return; }
      items = S.G.search(v, { limit: 8, min: 0.5 });
      res.classList.remove('hide');
      res.innerHTML = items.length ? items.map((r, i) => `<button class="pitem" role="option" data-i="${i}">${avatar(r.person, 36)}<span class="grow"><span class="nm">${esc(fullName(r.person))}</span><br><span class="ds">${esc([lifeSpan(r.person), S.G.describe(r.person.id).replace(/^né[^·]*·?\s*/, '')].filter(Boolean).join(' · '))}</span></span></button>`).join('') : '<p class="small muted" style="padding:10px 12px;margin:0">Aucun membre trouvé</p>';
    };
    q.addEventListener('input', show);
    q.addEventListener('focus', show);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && items[0]) { e.preventDefault(); choose(items[0].person.id); } if (e.key === 'Escape') { q.value = ''; show(); q.blur(); } });
    res.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) choose(items[+b.dataset.i].person.id); });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.ftsearch')) res.classList.add('hide'); }, { capture: true });
    function choose(id) { q.value = ''; res.classList.add('hide'); q.blur(); revealPerson(id); }
  }

  /* ---------------------------------------------------------------- fil d'Ariane */
  function renderCrumb() {
    const nav = $('#ft-crumb'); if (!nav) return;
    const G = S.G, t = T();
    const it = V.sel && V.byKey.get(V.sel);
    if (!it || !it.pid) {
      nav.innerHTML = `<span class="muted">${t.mode === 'overview' || t.mode === 'families' ? `${V.M.roots.length} branche${V.M.roots.length > 1 ? 's' : ''} · ${G.activePersons().length} membres · ` : ''}${esc(HELP[t.mode] || '')}</span>`;
      return;
    }
    const gens = G.generations();
    let chain;
    if (t.mode === 'ancestors') chain = [it.pid];
    else {
      const anchor = it.kind === 'spouse' ? it.host : it.pid;
      chain = V.M.hasNode(anchor) ? V.M.chain(anchor) : [anchor];
      if (it.kind === 'spouse') chain.push(it.pid);
    }
    const root = G.person(chain[0]);
    const g = gens.get(it.pid);
    const parts = chain.map((id, i) => `<button data-cr="${esc(id)}" ${i === chain.length - 1 ? 'aria-current="true"' : ''}>${esc(i === 0 && chain.length > 1 ? 'Famille ' + (root.surname || firstName(root)) : firstName(G.person(id)))}</button>`);
    if (parts.length > 4) parts.splice(1, parts.length - 3, '<span>…</span>');
    nav.innerHTML = parts.join('<i>›</i>') + (g != null ? `<em>Génération ${g + 1}</em>` : '');
    $$('[data-cr]', nav).forEach((b) => (b.onclick = () => revealPerson(b.dataset.cr)));
    nav.scrollLeft = nav.scrollWidth;
  }

  /* ---------------------------------------------------------------- historique, accueil, menu */
  function pushHist() {
    const t = T();
    V.hist.push({ mode: t.mode, focus: S.tree.focus, cam: V.cam && Object.assign({}, V.cam), sel: V.sel });
    if (V.hist.length > 40) V.hist.shift();
    updateBack();
  }
  function updateBack() { const b = $('#ft-back'); if (b) b.disabled = !V.hist.length; }
  function back() {
    const h = V.hist.pop(); updateBack();
    if (!h) return;
    const t = T();
    if (h.mode !== t.mode || h.focus !== S.tree.focus) {
      t.mode = h.mode; S.tree.focus = h.focus; S.tree.ftCam = h.cam ? Object.assign({ mode: h.mode }, h.cam) : null; V.sel = h.sel;
      const keep = V.hist; saveSettings(); renderTree(); V.hist = keep; updateBack();
      return;
    }
    if (h.cam) animateTo(h.cam, 380);
    if (h.sel && V.byKey.get(h.sel)) select(h.sel); else { V.sel = null; markSelected(); hideSel(); renderCrumb(); }
  }
  function goHome() {
    const t = T();
    pushHist();
    V.sel = null; S.tree.selected = null; hideSel();
    if (t.mode !== 'overview' && t.mode !== 'families') { t.mode = 'overview'; S.tree.ftCam = null; saveSettings(); const keep = V.hist; renderTree(); V.hist = keep; updateBack(); return; }
    const W = V.view.clientWidth, H = V.view.clientHeight;
    const first = V.L.cards.filter((c) => c.kind === 'node' && c.depth === 0);
    const top = Math.min(...first.map((c) => c.y));
    const row = first.filter((c) => c.y === top);
    const x1 = Math.min(...row.map((c) => c.x)), x2 = Math.max(...row.map((c) => c.x + c.w));
    const s = Math.max(0.5, Math.min(1, (W - 40) / (x2 - x1)));
    animateTo({ s, tx: (W - (x2 - x1) * s) / 2 - x1 * s, ty: 150 - top * s }, 450);
    renderCrumb();
  }
  function openMenu() {
    const t = T(), ft = st();
    const s = openSheet({ title: 'Options de l’arbre', cls: 'dialog', body: `<p class="small muted">Ces réglages changent seulement l’affichage, jamais les données.</p>
      <div class="ftmenu">
        <button class="btn" id="fm-open">Tout déplier</button>
        <button class="btn" id="fm-close">Tout replier</button>
      </div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="fm-x" ${t.crossLinks ? 'checked' : ''}> Afficher les liens entre les branches</label>
      <p class="small muted" style="margin:0 0 8px 30px">Relie par un trait discret chaque personne à son autre place dans l’arbre (mariages entre branches).</p>
      <label class="check"><input type="checkbox" id="fm-ex" ${t.showEx !== false ? 'checked' : ''}> Afficher les anciennes unions sans enfant (divorce, séparation)</label>
      <h3 style="margin-top:14px">Légende</h3>${legend()}`, foot: `<button class="btn" id="fm-br">Branches enregistrées</button><button class="btn primary" data-close>Fermer</button>` });
    $('#fm-open', s.el).onclick = async () => {
      const all = S.G.activePersons().filter((p) => S.G.children(p.id).length || S.G.unionsOf(p.id).length);
      if (all.length > 1500 && !(await confirmDialog('Tout déplier ?', 'L’arbre contient ' + all.length + ' personnes avec une famille. L’affichage peut ralentir un peu.', 'Tout déplier'))) return;
      pushHist(); for (const p of all) ft.expanded.add(p.id); ft.collapsedCells.clear(); persist(); s.close(); draw('stay', V.sel || (V.L.cards[0] && V.L.cards[0].key)); toast('Tout est déplié. Pincez pour dézoomer.');
    };
    $('#fm-close', s.el).onclick = () => { pushHist(); ft.expanded.clear(); ft.collapsedCells.clear(); persist(); s.close(); draw('initial'); };
    $('#fm-x', s.el).onchange = (e) => { t.crossLinks = e.target.checked; saveSettings(); draw('stay'); };
    $('#fm-ex', s.el).onchange = (e) => { t.showEx = e.target.checked; saveSettings(); draw('stay'); };
    $('#fm-br', s.el).onclick = () => { s.close(); openBranches(); };
  }
  function legend() {
    return `<ul class="ftlegend">
      <li><span class="lg-card sex-m"></span>Homme <span class="lg-card sex-f"></span>Femme (liseré de couleur)</li>
      <li><i class="fdot st-alive"></i>Vivant·e <i class="fdot st-deceased"></i>Décédé·e (photo en gris) <i class="fdot st-unknown"></i>Statut inconnu</li>
      <li><span class="lg-b st-current">⚭</span>Union actuelle <span class="lg-b st-divorce">⚮</span>Divorce <span class="lg-b st-separation">≠</span>Séparation <span class="lg-b st-death">†</span>Terminée par un décès</li>
      <li><span class="lg-exp">▾ 12</span>Déplier : nombre de descendants</li>
      <li><span class="lg-link">${SVG.link}2</span>La même personne apparaît aussi ailleurs (une seule fiche) : touchez pour y aller</li>
      <li><span class="lg-ref">${SVG.go}</span>Enfant affiché avec son autre parent, dans l’autre branche</li></ul>`;
  }

  /* ---------------------------------------------------------------- caméra : glisser, pincer, molette */
  function animateTo(to, dur, done) {
    cancelAnimationFrame(V.anim);
    const from = Object.assign({}, V.cam), t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      V.cam = { tx: from.tx + (to.tx - from.tx) * e, ty: from.ty + (to.ty - from.ty) * e, s: from.s + (to.s - from.s) * e };
      apply();
      if (k < 1) V.anim = requestAnimationFrame(step); else if (done) done();
    };
    V.anim = requestAnimationFrame(step);
  }
  function zoomAt(k, px, py) {
    const W = V.view.clientWidth, H = V.view.clientHeight;
    if (px == null) { px = W / 2; py = H / 2; }
    const c = V.cam, s = clampS(c.s * k);
    animateTo({ s, tx: px - (px - c.tx) * (s / c.s), ty: py - (py - c.ty) * (s / c.s) }, 220);
  }
  const clampS = (s) => Math.max(0.1, Math.min(2.2, s));
  function fit(anim) {
    const W = V.view.clientWidth, H = V.view.clientHeight, b = V.L.bounds;
    let s = clampS(Math.min((W - 30) / Math.max(1, b.w), (H - 150) / Math.max(1, b.h), 1.1));
    let to = { s, tx: (W - b.w * s) / 2 - b.x1 * s, ty: 120 + (H - 140 - b.h * s) / 2 - b.y1 * s };
    // arbre trop large pour tenir à l'écran : vue des premières générations, à partir de la gauche
    if (b.w * s > W + 10) { s = Math.max(s, 0.22); to = { s, tx: 16 - b.x1 * s, ty: 130 - b.y1 * s }; }
    if (anim) animateTo(to, 380); else { V.cam = to; apply(); }
  }
  function wireGestures() {
    const el = V.view;
    const pts = new Map();
    let start = null, pinch = null, vel = { x: 0, y: 0, t: 0 }, lastTap = 0;
    el.addEventListener('gesturestart', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      cancelAnimationFrame(V.anim);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) start = { x: e.clientX, y: e.clientY, tx: V.cam.tx, ty: V.cam.ty, t: performance.now(), moved: false, target: e.target, id: e.pointerId };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const r = el.getBoundingClientRect();
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, cam: Object.assign({}, V.cam) };
        if (start) start.moved = true;
      }
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        const r = el.getBoundingClientRect();
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
        const s = clampS(pinch.cam.s * d / Math.max(10, pinch.d));
        V.cam = { s, tx: mx - (pinch.mx - pinch.cam.tx) * (s / pinch.cam.s), ty: my - (pinch.my - pinch.cam.ty) * (s / pinch.cam.s) };
        apply();
        return;
      }
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) > 7) start.moved = true;
      if (start.moved) {
        const now = performance.now(), dt = Math.max(1, now - vel.t);
        vel = { x: (e.clientX - prev.x) / dt, y: (e.clientY - prev.y) / dt, t: now };
        V.cam = { s: V.cam.s, tx: start.tx + dx, ty: start.ty + dy };
        apply();
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size === 1 && pinch) { pinch = null; const [p] = [...pts.values()]; start = { x: p.x, y: p.y, tx: V.cam.tx, ty: V.cam.ty, t: performance.now(), moved: true }; return; }
      if (pts.size) return;
      pinch = null;
      const s0 = start; start = null;
      if (!s0) return;
      if (!s0.moved && e.type === 'pointerup') {
        const a = s0.target.closest && s0.target.closest('[data-act]');
        const now = performance.now();
        if (a && V.view.contains(a)) { act(a, { detail: now - lastTap < 320 && a.dataset.act === 'card' ? 2 : 1 }); lastTap = now; return; }
        if (now - lastTap < 300) { const r = el.getBoundingClientRect(); zoomAt(1.6, e.clientX - r.left, e.clientY - r.top); lastTap = 0; return; }
        lastTap = now;
        $('#ft-pop').classList.add('hide');
        return;
      }
      // élan après un glissement
      if (performance.now() - vel.t < 60 && Math.hypot(vel.x, vel.y) > 0.25) {
        let vx = vel.x * 16, vy = vel.y * 16;
        const glide = () => { vx *= 0.92; vy *= 0.92; V.cam = { s: V.cam.s, tx: V.cam.tx + vx, ty: V.cam.ty + vy }; apply(); if (Math.hypot(vx, vy) > 0.6) V.anim = requestAnimationFrame(glide); };
        V.anim = requestAnimationFrame(glide);
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * 0.012); const c = V.cam, s = clampS(c.s * k), px = e.clientX - r.left, py = e.clientY - r.top; V.cam = { s, tx: px - (px - c.tx) * (s / c.s), ty: py - (py - c.ty) * (s / c.s) }; }
      else V.cam = { s: V.cam.s, tx: V.cam.tx - e.deltaX, ty: V.cam.ty - e.deltaY };
      apply();
    }, { passive: false });
    // clavier : Entrée sur une carte ou un bouton
    el.addEventListener('keydown', (e) => {
      const a = e.target.closest && e.target.closest('[data-act]');
      if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(a, { detail: 1 }); return; }
      const step = 80;
      const mv = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (mv && e.target === el) { e.preventDefault(); animateTo({ s: V.cam.s, tx: V.cam.tx + mv[0], ty: V.cam.ty + mv[1] }, 150); }
      if ((e.key === '+' || e.key === '=') && e.target === el) zoomAt(1.25);
      if (e.key === '-' && e.target === el) zoomAt(0.8);
    });
    window.addEventListener('resize', onResize);
  }
  function onResize() { if (V.view && document.body.contains(V.view)) cull(); }

  return { MODES, isFT, modeOptions, render, draw: (keep) => draw(keep === false ? 'initial' : 'keep'), reveal: (id) => { S.tree.pendingReveal = id; }, revealNow: revealPerson, active: () => isFT(T().mode) && !!V.view && document.body.contains(V.view) };
};
