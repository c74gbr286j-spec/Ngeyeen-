/* Généalogie familiale — interface. Toutes les vues lisent et écrivent le graphe persistant. */
{
'use strict';
const C = window.GenCore, LY = window.GenLayout, GED = window.GenGedcom, DEMO = window.GenDemo, ST = window.GenStore;
const { fullName, formatDate, formatDateInput, parseDateInput, dateKey, yearOf } = C;

/* =========================================================== état */
const DEFAULT_COLORS = { current: '#2e9e5b', divorce: '#d64545', death: '#8e5bc8', separation: '#e98b2a', other: '#9aa3ad', filiation: '#9aa3ad', alive: '#2e9e5b', deceased: '#8b9096', unknown: '#e98b2a' };
const DEFAULT_SETTINGS = { theme: 'auto', colors: DEFAULT_COLORS, refId: null, familyName: '', dismissedDup: [], tree: { mode: 'all', gens: 4, orientation: 'vertical', showEx: true, showDeceased: true, highlight: true, legend: false } };
const S = {
  G: new C.FamilyGraph(), local: new ST.LocalStore(), cloud: null, settings: structuredClone(DEFAULT_SETTINGS),
  history: [], view: 'accueil', tree: { focus: null, collapsed: new Set(), unionId: null, selected: null }, cy: null,
  members: { q: '', sort: 'name', sex: '', status: '', gen: '', branch: '', from: '', to: '', limit: 120 },
  chrono: { tab: 'events', types: new Set(['birth', 'union', 'remarriage', 'divorce', 'separation', 'death']) },
  downloads: null, ready: false,
};
const $ = (sel, el) => (el || document).querySelector(sel);
const $$ = (sel, el) => [...(el || document).querySelectorAll(sel)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main'), layer = $('#layer');

/* =========================================================== icônes */
const I = {
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  tree: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5V12M5 16.5V12h14v4.5"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.3-6.5 8-6.5s7 2 8 6.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  dup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8" cy="9" r="3.2"/><circle cx="16" cy="9" r="3.2"/><path d="M2.5 20c.6-3 2.7-4.8 5.5-4.8M21.5 20c-.6-3-2.7-4.8-5.5-4.8"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  center: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  zin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>',
  zout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h12"/></svg>',
  rot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>',
  hist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  ul: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20V9M7 14l5-5 5 5M5 4h14"/></svg>',
  legend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h3M10 6h10M4 12h3M10 12h10M4 18h3M10 18h10"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>',
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg>',
};

/* =========================================================== utilitaires d'affichage */
const STATE_LABEL = { current: 'Union actuelle', divorce: 'Divorce', death: 'Terminée par un décès', separation: 'Séparation', annulment: 'Annulation', other: 'Union terminée' };
const STATE_SYMBOL = { current: '⚭', divorce: '⚮', death: '†', separation: '≠', annulment: '∅', other: '–' };
const colorOf = (state) => S.settings.colors[state] || S.settings.colors.other;
const statusText = (p) => p.status === 'alive' ? C.g(p, 'Vivant', 'Vivante', 'Vivant·e') : p.status === 'deceased' ? C.g(p, 'Décédé', 'Décédée', 'Décédé·e') : 'Statut inconnu';
const statusSym = (p) => p.status === 'deceased' ? ' †' : p.status === 'unknown' || !p.status ? ' ?' : '';
function lifeSpan(p) {
  const b = yearOf(p.birth && p.birth.date), d = yearOf(p.death && p.death.date);
  if (!b && !d) return p.status === 'deceased' ? '†' : '';
  if (p.status === 'deceased' || d) return (b ? (p.birth.qual === 'vers' ? 'v. ' : '') + b : '?') + ' – ' + (d || '?');
  return (p.birth.qual === 'vers' ? 'vers ' : 'né' + C.g(p, '', 'e', '·e') + ' en ') + b;
}
function initials(p) {
  const a = (p.givenNames || p.provisional || '?').trim()[0] || '?', b = (p.surname || '').trim()[0] || '';
  return (a + b).toUpperCase();
}
function hue(id) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initialsSvg(p) {
  const h = hue(p.id);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="hsl(${h},32%,${p.status === 'deceased' ? 62 : 52}%)"/><text x="60" y="60" dy=".35em" text-anchor="middle" font-family="system-ui,sans-serif" font-size="46" font-weight="700" fill="#fff">${esc(initials(p))}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function photoThumb(p) {
  if (!p.photoId) return null;
  const ph = S.G.photos.get(p.photoId);
  return ph ? (ph.thumb || ph.dataUrl) : null;
}
function avatar(p, size, cls) {
  const src = photoThumb(p);
  const st = 'st-' + (p.status || 'unknown');
  const alt = 'Photo de ' + fullName(p);
  return `<span class="av ${st} ${p.status === 'deceased' ? 'deceased' : ''} ${cls || ''}" style="--s:${size || 44}px;${src ? '' : `background:hsl(${hue(p.id)},32%,52%)`}" aria-hidden="${src ? 'false' : 'true'}">${src ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : esc(initials(p))}</span>`;
}
function statusBadge(p) { return `<span class="badge ${esc(p.status || 'unknown')}">${p.status === 'deceased' ? '† ' : p.status === 'alive' ? '● ' : '? '}${statusText(p)}</span>`; }
function personItem(p, extra) {
  return `<button class="pitem" data-open="${esc(p.id)}">${avatar(p, 46)}<span class="grow"><span class="nm">${esc(fullName(p))}${statusSym(p) ? `<span class="muted">${statusSym(p)}</span>` : ''}</span><br><span class="ds">${esc(extra != null ? extra : [lifeSpan(p), S.G.describe(p.id).replace(/^né[^·]*·?\s*/, '')].filter(Boolean).join(' · '))}</span></span></button>`;
}
function chip(id, rel) {
  const p = S.G.person(id);
  if (!p) return '';
  return `<button class="chip" data-open="${esc(id)}">${avatar(p, 32)}<span>${esc(fullName(p))}${rel ? `<br><span class="rel">${esc(rel)}</span>` : ''}</span></button>`;
}
function dateField(ev) { return ev ? formatDateInput(ev.date, ev.qual) : ''; }

/* =========================================================== feuilles, dialogues, toasts */
const sheets = [];
function openSheet(o) {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="sheet ${o.cls || ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}"><header><h2>${esc(o.title)}</h2>${o.headExtra || ''}<button class="icon-btn" data-close aria-label="Fermer">${I.x}</button></header><div class="body">${o.body || ''}</div>${o.foot ? `<div class="foot">${o.foot}</div>` : ''}</div>`;
  layer.appendChild(bd);
  const api = { el: bd, close: () => { bd.remove(); const i = sheets.indexOf(api); if (i >= 0) sheets.splice(i, 1); o.onClose && o.onClose(); }, body: $('.body', bd) };
  sheets.push(api);
  bd.addEventListener('click', (e) => { if (e.target === bd || e.target.closest('[data-close]')) api.close(); });
  bd.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.close(); });
  wireOpen(bd);
  o.onMount && o.onMount(api);
  const f = $('input,select,textarea', $('.body', bd));
  if (f && o.autofocus !== false && matchMedia('(min-width:760px)').matches) f.focus(); else $('[data-close]', bd).focus({ preventScroll: true });
  return api;
}
function closeAllSheets() { while (sheets.length) sheets[sheets.length - 1].close(); }
function confirmDialog(title, text, ok, danger) {
  return new Promise((resolve) => {
    let done = false;
    const s = openSheet({ title, cls: 'dialog', body: `<p>${text}</p>`, foot: `<button class="btn" data-no>Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok || 'Confirmer')}</button>`, onClose: () => { if (!done) resolve(false); }, autofocus: false });
    $('[data-no]', s.el).onclick = () => { s.close(); };
    $('[data-yes]', s.el).onclick = () => { done = true; s.close(); resolve(true); };
  });
}
let toastTimer;
function toast(msg, undo) {
  $$('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Annuler</button>' : ''}`;
  document.body.appendChild(t);
  if (undo) $('button', t).onclick = () => { const c = S.G.undo(); t.remove(); if (c) toast('Modification annulée'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), undo ? 6000 : 3200);
}
// Exécute une mutation et affiche l'erreur de validation éventuelle
function act(fn, okMsg, errEl) {
  try {
    const r = fn();
    if (errEl) errEl.textContent = '';
    if (okMsg) toast(okMsg, true);
    return r === undefined ? true : r;
  } catch (e) {
    if (!(e instanceof C.GenError)) console.error(e);
    const m = e.message || String(e);
    if (errEl) errEl.textContent = m; else toast(m);
    return false;
  }
}
function wireOpen(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]');
    if (b && root.contains(b)) { e.preventDefault(); openPerson(b.dataset.open); }
  });
}

/* =========================================================== persistance */
const CFG = window.NGEYEEN_CONFIG || {};
const SB_ON = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase && window.supabase.createClient);
async function boot() {
  applyTheme();
  if (SB_ON) {
    S.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });
    S.sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'PASSWORD_RECOVERY') { renderAuth('newpass'); return; }
      if (ev === 'SIGNED_IN' && !S.ready && session && !S.recovering) { S.user = session.user; setTimeout(startApp, 0); }
      if (ev === 'SIGNED_OUT') location.reload();
    });
    S.recovering = /type=recovery/.test(location.href);
    const { data } = await S.sb.auth.getSession();
    if (!data.session) { if (!S.recovering) renderAuth('login'); return; }
    if (S.recovering) return;
    S.user = data.session.user;
  }
  await startApp();
}
let starting = false;
async function startApp() {
  if (starting) return; starting = true;
  document.body.classList.remove('auth');
  await S.local.open(S.user ? S.user.id : '');
  const { snapshot, history, meta } = await S.local.loadAll();
  S.G.load(snapshot);
  S.history = history;
  if (meta.settings) S.settings = mergeSettings(meta.settings);
  S.G.onChange(onGraphChange);
  applyTheme();
  S.ready = true;
  route();
  // capacités de la page (sauvegarde en ligne, téléchargements)
  if (S.sb) {
    S.cloud = new ST.SupabaseSync(S.sb, S.user.id, () => rerender(), (s, d) => renderSync(s, d));
    window.addEventListener('online', () => S.cloud.flush());
    await S.cloud.init();
    const remoteSettings = await S.cloud.readSettings();
    if (remoteSettings && (!meta.settings || (remoteSettings.savedAt || '') > (S.settings.savedAt || ''))) { S.settings = mergeSettings(remoteSettings); applyTheme(); S.local.setMeta('settings', S.settings); }
    const r = await S.cloud.reconcile(S.G, S.local);
    if (r.pulled) { toast(r.pulled + ' élément(s) récupéré(s) depuis votre compte'); rerender(); }
    return;
  }
  S.cloud = new ST.CloudSync(() => rerender(), (s, d) => renderSync(s, d));
  renderSync(S.local.available ? 'local' : 'nolocal');
  if (window.claude && window.claude.use) {
    window.claude.use('downloads').then((d) => { S.downloads = d; }).catch(() => {});
    if (await S.cloud.init()) {
      const remoteSettings = await S.cloud.readSettings();
      if (remoteSettings && (!meta.settings || (remoteSettings.savedAt || '') > (S.settings.savedAt || ''))) { S.settings = mergeSettings(remoteSettings); applyTheme(); S.local.setMeta('settings', S.settings); }
      const r = await S.cloud.reconcile(S.G, S.local);
      if (r.pulled) { toast(r.pulled + ' élément(s) récupéré(s) depuis votre sauvegarde en ligne'); rerender(); }
    } else renderSync(S.local.available ? 'local' : 'nolocal');
  }
}
function mergeSettings(s) {
  const o = Object.assign(structuredClone(DEFAULT_SETTINGS), s || {});
  o.colors = Object.assign({}, DEFAULT_COLORS, (s && s.colors) || {});
  o.tree = Object.assign({}, DEFAULT_SETTINGS.tree, (s && s.tree) || {});
  return o;
}
function saveSettings() {
  S.settings.savedAt = new Date().toISOString();
  S.local.setMeta('settings', S.settings).catch(() => {});
  if (S.cloud) S.cloud.pushSettings(S.settings);
}
function onGraphChange(change) {
  const entry = { id: change.id, at: change.at, summary: change.summary, count: change.ops.length, entities: change.ops.filter((o) => o.store === 'persons').map((o) => o.id).slice(0, 20) };
  S.history.unshift(entry);
  if (S.history.length > 1000) S.history.length = 1000;
  S.local.writeOps(change.ops, entry).then(() => { if (S.history.length % 50 === 0) S.local.trimHistory(1000); }).catch((e) => { console.error(e); toast('Échec de l’enregistrement local : ' + e.message); });
  if (S.cloud) { S.cloud.pushChange(change); S.cloud.pushHistory(S.history); }
  if (S.settings.refId && !S.G.isActive(S.settings.refId)) { /* la référence peut être restaurée : ne rien effacer */ }
  rerender();
}
function renderSync(state, detail) {
  const el = $('#sync');
  const map = { local: 'Sur cet appareil', nolocal: 'Stockage local indisponible', off: 'Sur cet appareil', connecting: 'Connexion…', syncing: 'Synchronisation…', ok: S.sb ? 'Synchronisé' : 'Sauvegardé en ligne', error: 'Erreur de sauvegarde' };
  el.className = 'sync ' + (state === 'ok' ? 'ok' : state === 'syncing' || state === 'connecting' ? 'syncing' : state === 'error' || state === 'nolocal' ? 'error' : '');
  $('span', el).textContent = map[state] || state;
  el.title = detail || '';
  if (S.view === 'parametres' && !sheets.length) { const box = $('#syncDetail'); if (box) box.textContent = syncSentence(); }
}
function syncSentence() {
  const st = S.cloud ? S.cloud.status : 'off';
  if (S.sb && (st === 'ok' || st === 'syncing')) return 'Vos données sont enregistrées sur cet appareil et dans votre compte Ngèyeen (' + (S.user.email || '') + '). Elles sont privées : seul votre compte peut les lire. Elles sont récupérées automatiquement après réinstallation ou sur un autre appareil.';
  if (st === 'ok' || st === 'syncing') return 'Vos données sont enregistrées sur cet appareil et copiées dans votre espace privé en ligne : elles sont récupérées automatiquement après réinstallation ou sur un autre appareil connecté à votre compte.';
  if (st === 'error') return 'Vos données sont enregistrées sur cet appareil. La copie en ligne a rencontré un problème : ' + (S.cloud.detail || '') + ' Exportez une sauvegarde complète par précaution.';
  return S.local.available ? 'Vos données sont enregistrées sur cet appareil uniquement. Exportez régulièrement une sauvegarde complète pour pouvoir les restaurer après une réinstallation.' : 'Le stockage local est indisponible dans ce navigateur : exportez une sauvegarde avant de fermer la page.';
}

/* =========================================================== thème */
function applyTheme() {
  const t = S.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const c = S.settings.colors;
  const r = document.documentElement.style;
  r.setProperty('--c-alive', c.alive); r.setProperty('--c-deceased', c.deceased); r.setProperty('--c-unknown', c.unknown);
  $('#appTitle').textContent = S.settings.familyName ? 'Ngèyeen · ' + S.settings.familyName : 'Ngèyeen';
}
const isDark = () => { const t = document.documentElement.getAttribute('data-theme'); return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.view === 'arbre') drawTree(true); });

/* =========================================================== routage */
const VIEWS = ['accueil', 'arbre', 'membres', 'chronologie', 'parametres'];
function route() {
  closeAllSheets();
  const v = location.hash.slice(1);
  S.view = VIEWS.includes(v) ? v : 'accueil';
  $$('.nav a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.v === S.view) || (a.dataset.v === S.view && a.setAttribute('aria-current', 'page')));
  $$('.nav a').forEach((a) => { if (a.dataset.v === S.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  render();
}
window.addEventListener('hashchange', route);
function go(v) { if (location.hash.slice(1) === v) route(); else location.hash = v; }
let rerenderPending = false;
function rerender() {
  if (rerenderPending) return;
  rerenderPending = true;
  requestAnimationFrame(() => {
    rerenderPending = false;
    if (S.view === 'arbre') drawTree(); else if (!main.contains(document.activeElement) || document.activeElement === document.body) render(); else renderSoft();
    for (const s of sheets) s.refresh && s.refresh();
  });
}
function renderSoft() { const list = $('#memberList'); if (list && S.view === 'membres') { list.innerHTML = memberListHtml(); return; } render(); }
function render() {
  if (!S.ready) return;
  if (S.view !== 'arbre' && S.cy) { S.cy.destroy(); S.cy = null; }
  main.classList.toggle('full', S.view === 'arbre');
  ({ accueil: renderHome, arbre: renderTree, membres: renderMembers, chronologie: renderChrono, parametres: renderSettings })[S.view]();
}
wireOpen(main);
$('#fab').onclick = () => openPersonForm(null);

/* =========================================================== accueil */
function renderHome() {
  const G = S.G, st = G.stats();
  const ref = S.settings.refId && G.isActive(S.settings.refId) ? G.person(S.settings.refId) : null;
  if (!st.persons) {
    main.innerHTML = `<div class="hero"><div><h1>Votre histoire familiale commence ici</h1><p>Ajoutez une première personne, vous-même par exemple, puis reliez-la à ses parents, ses unions et ses enfants. Chaque personne n’existe qu’une fois, quels que soient ses liens.</p><div class="row"><button class="btn accent" id="h-first">${I.plus} Créer la première personne</button><button class="btn" id="h-demo">Explorer une famille d’exemple</button><button class="btn" id="h-import">${I.ul} Restaurer une sauvegarde</button></div></div>${heroDeco()}</div>
    <section class="card" style="margin-top:16px"><h3>Où sont gardées les données ?</h3><p class="muted small" id="syncDetail">${esc(syncSentence())}</p></section>`;
    $('#h-first').onclick = () => openPersonForm(null, { setRef: true });
    $('#h-demo').onclick = loadDemo;
    $('#h-import').onclick = () => importJsonFlow();
    return;
  }
  const hist = S.history.slice(0, 6);
  main.innerHTML = `<div class="hero"><div class="row" style="align-items:center;gap:16px">${ref ? avatar(ref, 76) : ''}<div class="grow"><h1 style="margin:0">${ref ? 'Bonjour, ' + esc(ref.givenNames || fullName(ref)) : 'Votre famille'}</h1><p style="margin:4px 0 0">${st.persons} membres sur ${st.generations} générations${st.oldestBirth ? ', depuis ' + st.oldestBirth : ''}.</p></div></div>
    <div class="row">${ref ? `<button class="btn" data-open="${esc(ref.id)}">${I.user} Ma fiche</button>` : `<button class="btn" id="h-ref">${I.user} Indiquer qui je suis</button>`}<button class="btn" id="h-tree">${I.tree} Voir l’arbre</button><button class="btn accent" id="h-add">${I.plus} Ajouter une personne</button></div>${heroDeco()}</div>
  <div class="stats">
    ${[['Membres', st.persons], ['Générations', st.generations], ['Vivants', st.alive], ['Décédés', st.deceased], ['Unions', st.unions], ['Unions actuelles', st.currentUnions]].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}
  </div>
  <section><h2>Outils</h2><div class="actions">
    <button class="action" id="a-rel">${I.link}<span>Calculer un lien de parenté</span></button>
    <button class="action" id="a-dup">${I.dup}<span>Doublons possibles</span></button>
    <button class="action" id="a-chk">${I.check}<span>Vérifier la cohérence</span></button>
    <button class="action" id="a-hist">${I.hist}<span>Historique des modifications</span></button>
  </div></section>
  <section><h2>Dernières modifications</h2>${hist.length ? `<div class="card"><ul class="tl">${hist.map((h) => `<li><span class="when">${esc(new Date(h.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }))}</span><br>${esc(h.summary)}</li>`).join('')}</ul></div>` : '<p class="muted">Aucune modification pour l’instant.</p>'}</section>`;
  $('#h-tree').onclick = () => go('arbre');
  $('#h-add').onclick = () => openPersonForm(null);
  const hr = $('#h-ref'); if (hr) hr.onclick = () => pickPerson({ title: 'Qui êtes-vous ?', allowCreate: true, onPick: (id) => { S.settings.refId = id; saveSettings(); render(); } });
  $('#a-rel').onclick = () => openRelCalc(S.settings.refId);
  $('#a-dup').onclick = openDuplicates;
  $('#a-chk').onclick = openConsistency;
  $('#a-hist').onclick = openHistory;
}
function heroDeco() { return '<svg class="deco" viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="6"><circle cx="100" cy="40" r="18"/><circle cx="40" cy="150" r="18"/><circle cx="160" cy="150" r="18"/><circle cx="100" cy="150" r="18"/><path d="M100 58v40M40 132V98h120v34M100 98v34"/></svg>'; }

function loadDemo() {
  confirmDialog('Charger la famille d’exemple ?', 'Une famille fictive (32 personnes) sera ajoutée : un homme et ses cinq épouses, des cousins mariés, des divorces et remariages, des homonymes… Vous pourrez la supprimer ensuite depuis la corbeille ou en restaurant une sauvegarde.', 'Charger l’exemple').then((ok) => {
    if (!ok) return;
    const tmp = new C.FamilyGraph();
    const id = DEMO.buildDemo(tmp);
    // fusion dans le graphe réel comme une seule modification
    const snap = tmp.snapshot();
    const ops = [];
    for (const s of C.STORES) for (const r of snap[s]) ops.push({ store: s, id: r.id, before: null, after: Object.assign(r, { demo: true }) });
    S.G._commit('Ajout de la famille d’exemple', ops);
    if (!S.settings.refId) { S.settings.refId = id.marieme; saveSettings(); }
    toast('Famille d’exemple chargée', true);
    render();
  });
}

/* =========================================================== fiche personne */
function openPerson(id) {
  const G = S.G;
  if (!G.person(id)) return;
  const existing = sheets.find((s) => s.personId === id);
  if (existing) { existing.refresh(); return; }
  const s = openSheet({ title: fullName(G.person(id)), body: '', headExtra: `<button class="icon-btn" data-edit aria-label="Modifier">${I.edit}</button>` });
  s.personId = id;
  s.refresh = () => {
    const p = G.person(id);
    if (!p || p.deletedAt) { s.close(); return; }
    $('h2', s.el).textContent = fullName(p);
    s.body.innerHTML = personSheetHtml(p);
    wireSheet(s, p);
  };
  $('[data-edit]', s.el).onclick = () => openPersonForm(id);
  s.refresh();
}
function personSheetHtml(p) {
  const G = S.G, id = p.id;
  const cnt = G.counts(id);
  const sib = G.siblings(id);
  const pl = G.parentLinks(id);
  const ref = S.settings.refId;
  const unions = G.partners(id);
  const unionChildren = new Set();
  const unionsHtml = unions.map(({ union: u, partnerId, state }, i) => {
    const kids = G.childrenOfUnion(u); kids.forEach((k) => unionChildren.add(k));
    return `<div class="ucard" style="--uc:${colorOf(state)}"><div class="row"><span class="grow">${chip(partnerId, C.unionRoleLabel(u, G.person(partnerId), G))}</span><button class="btn small ghost" data-union="${esc(u.id)}">${I.edit} Modifier</button></div>
      <div class="small" style="margin-top:6px"><b>${STATE_SYMBOL[state]} ${esc(C.unionDescription(u))}</b>${u.place ? ' · ' + esc(u.place) : ''}${S.G.unionIsConsanguine(u) ? ' · <span class="badge">union entre apparentés</span>' : ''}</div>
      ${u.notes ? `<p class="small muted">${esc(u.notes)}</p>` : ''}
      ${kids.length ? `<div class="small muted" style="margin-top:6px">Enfants de cette union (${kids.length})</div><div class="chips" style="margin-top:4px">${kids.map((k) => chip(k)).join('')}</div>` : ''}
      <div class="row" style="margin-top:8px"><button class="btn small" data-addchild="${esc(partnerId)}">${I.plus} Enfant de cette union</button><button class="btn small ghost" data-byunion="${esc(u.id)}">${I.tree} Descendance</button></div></div>`;
  }).join('');
  const otherKids = G.children(id).filter((k) => !unionChildren.has(k));
  const gallery = (p.gallery || []).map((pid) => S.G.photos.get(pid)).filter(Boolean);
  const facts = [];
  if (p.birth && (p.birth.date || p.birth.place)) facts.push(['Naissance', [formatDate(p.birth.date, p.birth.qual), p.birth.place].filter(Boolean).join(', ')]);
  if (p.death && (p.death.date || p.death.place)) facts.push(['Décès', [formatDate(p.death.date, p.death.qual), p.death.place].filter(Boolean).join(', ')]);
  if (p.birthSurname) facts.push(['Nom de naissance', p.birthSurname]);
  if ((p.nicknames || []).length) facts.push(['Autres noms', p.nicknames.join(', ')]);
  facts.push(['Sexe', C.SEX_LABEL[p.sex] || 'Inconnu']);
  if (p.provisional && (p.givenNames || p.surname)) facts.push(['Identifiant provisoire', p.provisional]);
  const lifeEvents = personTimeline(p);
  return `<div class="fiche-head">${avatar(p, 96)}<div class="grow"><div class="row" style="gap:6px">${statusBadge(p)}${ref === id ? '<span class="badge">Moi</span>' : ''}</div><p style="margin:6px 0 0;font-size:17px">${esc(lifeSpan(p))}</p>${ref && ref !== id && S.G.isActive(ref) ? `<p class="small muted" style="margin:2px 0 0">${esc(shortRel(ref, id))}</p>` : ''}</div></div>
  <div class="counts"><span><b>${cnt.children}</b> enfant${cnt.children > 1 ? 's' : ''}</span><span><b>${cnt.grandchildren}</b> petit${cnt.grandchildren > 1 ? 's' : ''}-enfant${cnt.grandchildren > 1 ? 's' : ''}</span><span><b>${cnt.unions}</b> union${cnt.unions > 1 ? 's' : ''}</span><span><b>${cnt.descendants}</b> descendant${cnt.descendants > 1 ? 's' : ''}</span></div>
  <div class="row"><button class="btn primary small" data-addrel>${I.plus} Ajouter une relation</button><button class="btn small" data-showtree>${I.tree} Voir dans l’arbre</button><button class="btn small" data-relcalc>${I.link} Lien de parenté</button>${ref !== id ? `<button class="btn small ghost" data-setref>${I.user} C’est moi</button>` : ''}</div>
  <div class="block"><h3>Informations</h3><div class="card small">${facts.map(([k, v]) => `<div class="row" style="justify-content:space-between;padding:3px 0"><span class="muted">${esc(k)}</span><span style="text-align:right">${esc(v)}</span></div>`).join('')}</div></div>
  <div class="block"><h3>Parents</h3>${pl.length ? `<div class="chips">${pl.map((f) => `<span class="row" style="gap:4px">${chip(f.parent, (G.person(f.parent).sex === 'M' ? 'Père' : G.person(f.parent).sex === 'F' ? 'Mère' : 'Parent') + (f.kind !== 'biological' ? ' · ' + C.FILIATION_KIND_LABEL[f.kind] : ''))}<button class="icon-btn" style="width:36px;height:36px" data-unlink="${esc(f.id)}" aria-label="Retirer ce lien de filiation">${I.x}</button></span>`).join('')}</div>` : '<p class="muted small">Aucun parent enregistré.</p>'}<button class="btn small" data-add="parent" style="margin-top:8px">${I.plus} Ajouter un parent</button></div>
  <div class="block"><h3>Unions et partenaires</h3>${unionsHtml || '<p class="muted small">Aucune union enregistrée.</p>'}<button class="btn small" data-add="partner" style="margin-top:8px">${I.plus} Ajouter une union</button></div>
  ${otherKids.length ? `<div class="block"><h3>Enfants hors union enregistrée</h3><div class="chips">${otherKids.map((k) => `<span class="row" style="gap:4px">${chip(k, kidLabel(id, k))}</span>`).join('')}</div></div>` : ''}
  <div class="block"><h3>Enfants</h3>${G.children(id).length ? `<div class="chips">${G.childLinks(id).map((f) => `<span class="row" style="gap:4px">${chip(f.child, kidLabel(id, f.child))}<button class="icon-btn" style="width:36px;height:36px" data-unlink="${esc(f.id)}" aria-label="Retirer ce lien de filiation">${I.x}</button></span>`).join('')}</div>` : '<p class="muted small">Aucun enfant enregistré.</p>'}<button class="btn small" data-add="child" style="margin-top:8px">${I.plus} Ajouter un enfant</button></div>
  <div class="block"><h3>Frères et sœurs</h3>${sib.full.length + sib.half.length + sib.step.length ? `<div class="chips">${sib.full.map((x) => chip(x.id, C.g(G.person(x.id), 'Frère', 'Sœur', 'Frère/sœur') + (x.uncertain ? ' (autre parent inconnu)' : ''))).join('')}${sib.half.map((x) => chip(x.id, C.g(G.person(x.id), 'Demi-frère', 'Demi-sœur', 'Demi-frère/sœur') + ' par ' + fullName(G.person(x.via[0])))).join('')}${sib.step.map((x) => chip(x.id, C.g(G.person(x.id), 'Quasi-frère', 'Quasi-sœur', 'Quasi-frère/sœur'))).join('')}</div>` : '<p class="muted small">Aucun frère ni sœur connu.</p>'}<button class="btn small" data-add="sibling" style="margin-top:8px">${I.plus} Ajouter un frère ou une sœur</button></div>
  ${cnt.descendants ? `<div class="block"><h3>Descendance</h3>${descendanceHtml(id)}</div>` : ''}
  <div class="block"><h3>Galerie de photos</h3>${gallery.length ? `<div class="gallery">${gallery.map((ph) => `<figure><img src="${esc(ph.thumb || ph.dataUrl)}" alt="${esc(ph.caption || 'Photo')}" data-photo="${esc(ph.id)}">${ph.caption ? `<figcaption>${esc(ph.caption)}</figcaption>` : ''}</figure>`).join('')}</div>` : '<p class="muted small">Aucune photo dans la galerie.</p>'}<label class="btn small" style="margin-top:8px;display:inline-flex">${I.photo} Ajouter des photos<input type="file" accept="image/*" multiple class="sr" data-gallery></label></div>
  ${p.bio ? `<div class="block"><h3>Biographie</h3><div class="card" style="white-space:pre-wrap">${esc(p.bio)}</div></div>` : ''}
  ${p.notes || p.memories ? `<div class="block"><h3>Notes et souvenirs</h3><div class="card" style="white-space:pre-wrap">${esc([p.notes, p.memories].filter(Boolean).join('\n\n'))}</div></div>` : ''}
  <div class="block"><h3>Chronologie</h3>${lifeEvents.length ? `<ul class="tl">${lifeEvents.map((e) => `<li style="--ev:${e.color}"><span class="when">${esc(formatDate(e.date, e.qual))}${e.age != null ? ' · ' + e.age + ' ans' : ''}</span><br>${esc(e.label)}</li>`).join('')}</ul>` : '<p class="muted small">Ajoutez des dates pour voir sa chronologie.</p>'}</div>
  <div class="block row"><button class="btn danger small" data-del>${I.trash} Mettre à la corbeille</button></div>`;
}
function kidLabel(id, k) {
  const G = S.G, other = G.parents(k).filter((x) => x !== id).map((x) => fullName(G.person(x)));
  return (G.person(k).sex === 'M' ? 'Fils' : G.person(k).sex === 'F' ? 'Fille' : 'Enfant') + (other.length ? ' · avec ' + other.join(', ') : '');
}
function descendanceHtml(id) {
  const d = S.G.descendants(id);
  const byLevel = new Map();
  for (const [x, l] of d) { if (!byLevel.has(l)) byLevel.set(l, []); byLevel.get(l).push(x); }
  const names = ['', 'Enfants', 'Petits-enfants', 'Arrière-petits-enfants'];
  return [...byLevel.keys()].sort((a, b) => a - b).map((l) => `<details ${l <= 2 ? 'open' : ''}><summary>${esc(names[l] || ('Génération +' + l))} (${byLevel.get(l).length})</summary><div class="chips">${byLevel.get(l).slice(0, 80).map((x) => chip(x)).join('')}${byLevel.get(l).length > 80 ? '<span class="muted small">…</span>' : ''}</div></details>`).join('');
}
function personTimeline(p) {
  const G = S.G, ev = [];
  const by = dateKey(p.birth && p.birth.date);
  const age = (d) => (by != null && d ? Math.floor(dateKey(d) - by) : null);
  if (p.birth && p.birth.date) ev.push({ date: p.birth.date, qual: p.birth.qual, label: 'Naissance' + (p.birth.place ? ' à ' + p.birth.place : ''), color: colorOf('current') });
  for (const { union: u, partnerId, state } of G.partners(p.id)) {
    const q = fullName(G.person(partnerId));
    if (u.startDate) ev.push({ date: u.startDate, qual: u.startQual, label: (C.UNION_TYPE_LABEL[u.type] || 'Union') + ' avec ' + q, color: colorOf('current'), age: age(u.startDate) });
    if (u.status === 'ended' && u.endDate) ev.push({ date: u.endDate, qual: u.endQual, label: (u.endReason === 'death' ? 'Fin de l’union par décès (' + q + ')' : (C.END_REASON_LABEL[u.endReason] || 'Fin d’union') + ' avec ' + q), color: colorOf(state), age: age(u.endDate) });
  }
  for (const c of G.children(p.id)) { const k = G.person(c); if (k.birth && k.birth.date) ev.push({ date: k.birth.date, qual: k.birth.qual, label: 'Naissance de ' + C.g(k, 'son fils ', 'sa fille ', 'son enfant ') + fullName(k), color: colorOf('filiation'), age: age(k.birth.date) }); }
  for (const par of G.parents(p.id)) { const q = G.person(par); if (q.death && q.death.date && by != null && dateKey(q.death.date) > by) ev.push({ date: q.death.date, qual: q.death.qual, label: 'Décès de ' + C.g(q, 'son père ', 'sa mère ', 'son parent ') + fullName(q), color: colorOf('deceased'), age: age(q.death.date) }); }
  if (p.death && p.death.date) ev.push({ date: p.death.date, qual: p.death.qual, label: 'Décès' + (p.death.place ? ' à ' + p.death.place : ''), color: colorOf('deceased'), age: age(p.death.date) });
  return ev.sort((a, b) => dateKey(a.date) - dateKey(b.date));
}
function shortRel(a, b) {
  const r = S.G.relationships(a, b);
  if (!r.length) return 'Aucun lien connu avec vous';
  const best = r.slice(0, 2).map((x) => x.label + (x.side ? ' ' + x.side : ''));
  return 'Pour vous : ' + best.join(' · ') + (r.length > 2 ? ' · +' + (r.length - 2) : '');
}
function wireSheet(s, p) {
  const el = s.body, id = p.id;
  $$('[data-union]', el).forEach((b) => (b.onclick = () => openUnionForm(b.dataset.union)));
  $$('[data-add]', el).forEach((b) => (b.onclick = () => addRelationFlow(id, b.dataset.add)));
  $$('[data-addchild]', el).forEach((b) => (b.onclick = () => addRelationFlow(id, 'child', { otherParent: b.dataset.addchild })));
  $$('[data-byunion]', el).forEach((b) => (b.onclick = () => { closeAllSheets(); Object.assign(S.settings.tree, { mode: 'byUnion' }); S.tree.focus = id; S.tree.unionId = b.dataset.byunion; saveSettings(); go('arbre'); }));
  $$('[data-unlink]', el).forEach((b) => (b.onclick = async () => {
    const f = S.G.filiations.get(b.dataset.unlink);
    if (await confirmDialog('Retirer ce lien de filiation ?', esc(fullName(S.G.person(f.parent))) + ' ne sera plus enregistré·e comme parent de ' + esc(fullName(S.G.person(f.child))) + '. Les deux fiches sont conservées.', 'Retirer le lien', true)) act(() => S.G.deleteFiliation(f.id), 'Lien retiré');
  }));
  $('[data-addrel]', el).onclick = () => chooseRelationType(id);
  $('[data-showtree]', el).onclick = () => { closeAllSheets(); S.tree.focus = id; if (S.settings.tree.mode === 'all') S.tree.pendingCenter = id; else S.settings.tree.mode = 'focus'; S.tree.selected = id; go('arbre'); };
  $('[data-relcalc]', el).onclick = () => openRelCalc(S.settings.refId && S.settings.refId !== id ? S.settings.refId : null, id);
  const sr = $('[data-setref]', el); if (sr) sr.onclick = () => { S.settings.refId = id; saveSettings(); toast(fullName(p) + ' est maintenant votre personne de référence'); s.refresh(); };
  $('[data-del]', el).onclick = async () => {
    const imp = S.G.deletionImpact(id);
    if (await confirmDialog('Mettre ' + esc(fullName(p)) + ' à la corbeille ?', `Ses ${imp.filiations} lien(s) de filiation et ${imp.unions} union(s) seront masqués avec la fiche. Vous pourrez tout restaurer depuis la corbeille (Paramètres).`, 'Mettre à la corbeille', true)) {
      if (act(() => S.G.deletePerson(id), fullName(p) + ' est dans la corbeille')) s.close();
    }
  };
  $$('[data-photo]', el).forEach((img) => (img.onclick = () => openPhoto(id, img.dataset.photo)));
  const gi = $('[data-gallery]', el);
  gi.onchange = async () => {
    for (const f of gi.files) {
      try { const { full, thumb } = await processImage(f, 1400, 220000); act(() => S.G.addGalleryPhoto(id, full, { thumb, caption: '' })); } catch (e) { toast('Image illisible : ' + f.name); }
    }
    gi.value = '';
  };
}
function openPhoto(personId, photoId) {
  const ph = S.G.photos.get(photoId);
  const s = openSheet({ title: ph.caption || 'Photo', body: `<img src="${esc(ph.dataUrl)}" alt="${esc(ph.caption || 'Photo')}" style="width:100%;border-radius:14px"><label for="phc">Légende</label><input id="phc" value="${esc(ph.caption || '')}"><label for="phd">Date</label><input id="phd" value="${esc(ph.date || '')}" placeholder="ex. 1975">`, foot: `<button class="btn danger" data-rm>${I.trash} Retirer</button><button class="btn" data-prof>Utiliser comme photo de profil</button><button class="btn primary" data-save>Enregistrer</button>` });
  $('[data-save]', s.el).onclick = () => { act(() => S.G._commit('Légende de photo', [{ store: 'photos', id: ph.id, before: C.clone(ph), after: Object.assign(C.clone(ph), { caption: $('#phc', s.el).value.trim(), date: $('#phd', s.el).value.trim() }) }])); s.close(); };
  $('[data-prof]', s.el).onclick = () => { const p = S.G.person(personId); act(() => S.G._commit('Photo de profil de ' + fullName(p), [{ store: 'persons', id: p.id, before: C.clone(p), after: Object.assign(C.clone(p), { photoId: ph.id }) }]), 'Photo de profil mise à jour'); s.close(); };
  $('[data-rm]', s.el).onclick = async () => { if (await confirmDialog('Retirer cette photo ?', 'Elle sera retirée de la galerie.', 'Retirer', true)) { act(() => S.G.removeGalleryPhoto(personId, ph.id), 'Photo retirée'); s.close(); } };
}

/* =========================================================== images */
function loadImage(file) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image')); }; img.src = url; });
}
function drawTo(img, w, h, sx, sy, sw, sh) { const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d'); ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h); return c; }
function toJpeg(canvas, maxBytes) { let q = 0.86, url; do { url = canvas.toDataURL('image/jpeg', q); q -= 0.08; } while (url.length * 0.75 > maxBytes && q > 0.3); return url; }
async function processImage(file, maxSide, maxBytes) {
  const img = await loadImage(file);
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const full = toJpeg(drawTo(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k), 0, 0, img.naturalWidth, img.naturalHeight), maxBytes);
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const thumb = toJpeg(drawTo(img, 160, 160, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s), 30000);
  return { full, thumb };
}
async function processProfile(file) {
  const img = await loadImage(file);
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) / 2.6;
  return { full: toJpeg(drawTo(img, 512, 512, sx, Math.max(0, sy), s, s), 120000), thumb: toJpeg(drawTo(img, 160, 160, sx, Math.max(0, sy), s, s), 30000) };
}

/* =========================================================== formulaire personne */
function openPersonForm(id, opts) {
  opts = opts || {};
  const G = S.G;
  const p = id ? G.person(id) : Object.assign({ givenNames: '', surname: '', birthSurname: '', provisional: '', nicknames: [], sex: 'U', status: 'unknown', birth: {}, death: {}, bio: '', notes: '', memories: '' }, opts.prefill || {});
  const s = openSheet({
    title: id ? 'Modifier ' + fullName(p) : 'Nouvelle personne',
    body: `<form id="pf" novalidate>
      ${id ? `<div class="row" style="gap:14px">${avatar(p, 72)}<label class="btn small" style="margin:0">${I.photo} ${p.photoId ? 'Changer la photo' : 'Ajouter une photo'}<input type="file" accept="image/*" class="sr" id="pf-photo"></label>${p.photoId ? '<button type="button" class="btn small ghost" id="pf-nophoto">Retirer</button>' : ''}</div>` : ''}
      <div class="grid2"><div><label for="f-given">Prénom(s)</label><input id="f-given" autocomplete="off" value="${esc(p.givenNames)}"></div><div><label for="f-sur">Nom</label><input id="f-sur" autocomplete="off" value="${esc(p.surname)}"></div></div>
      <div id="f-sugg" class="suggest"></div>
      <div class="grid2"><div><label for="f-sex">Sexe</label><select id="f-sex">${Object.entries(C.SEX_LABEL).map(([k, v]) => `<option value="${k}" ${p.sex === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label for="f-status">Statut</label><select id="f-status">${[['alive', 'Vivant·e'], ['deceased', 'Décédé·e'], ['unknown', 'Inconnu']].map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
      <div class="grid2"><div><label for="f-bd">Date de naissance</label><input id="f-bd" inputmode="text" placeholder="ex. 12/03/1950, 1950, vers 1950" value="${esc(dateField(p.birth))}"></div><div><label for="f-bp">Lieu de naissance</label><input id="f-bp" value="${esc((p.birth && p.birth.place) || '')}"></div></div>
      <div class="grid2" id="f-death"><div><label for="f-dd">Date de décès</label><input id="f-dd" placeholder="ex. 2010" value="${esc(dateField(p.death))}"></div><div><label for="f-dp">Lieu de décès</label><input id="f-dp" value="${esc((p.death && p.death.place) || '')}"></div></div>
      <details ${id ? '' : ''}><summary>Autres noms, biographie, notes</summary>
      <div class="grid2"><div><label for="f-bs">Nom de naissance</label><input id="f-bs" value="${esc(p.birthSurname)}"></div><div><label for="f-nk">Surnoms et autres noms (séparés par des virgules)</label><input id="f-nk" value="${esc((p.nicknames || []).join(', '))}"></div></div>
      <label for="f-prov">Identifiant provisoire (si le nom est inconnu)</label><input id="f-prov" placeholder="ex. Grand-mère maternelle de Fatou" value="${esc(p.provisional)}">
      <label for="f-bio">Biographie</label><textarea id="f-bio">${esc(p.bio)}</textarea>
      <label for="f-notes">Notes</label><textarea id="f-notes">${esc(p.notes)}</textarea>
      <label for="f-mem">Souvenirs personnels</label><textarea id="f-mem">${esc(p.memories)}</textarea>
      </details>
      ${!id ? `<label class="check"><input type="checkbox" id="f-ref" ${opts.setRef ? 'checked' : ''}> C’est moi (personne de référence)</label>` : ''}
      <p class="err" id="f-err"></p></form>`,
    foot: `<button class="btn" data-close>Annuler</button><button class="btn primary" id="f-save">${id ? 'Enregistrer' : 'Créer la personne'}</button>`,
  });
  const el = s.el;
  const syncDeath = () => { $('#f-death', el).style.display = $('#f-status', el).value === 'alive' ? 'none' : ''; };
  $('#f-status', el).onchange = syncDeath; syncDeath();
  $('#f-dd', el).oninput = () => { if ($('#f-dd', el).value.trim() && $('#f-status', el).value !== 'deceased') $('#f-status', el).value = 'deceased'; };
  let forceNew = false;
  if (!id) {
    const sugg = () => {
      const q = [$('#f-given', el).value, $('#f-sur', el).value].join(' ').trim();
      const box = $('#f-sugg', el);
      if (q.length < 2) { box.innerHTML = ''; return; }
      const res = S.G.search(q, { limit: 5, min: 0.75 });
      box.innerHTML = res.length ? `<div class="notice">Personnes déjà enregistrées avec un nom proche : touchez-en une pour ouvrir sa fiche au lieu de créer un doublon.</div>${res.map((r) => personItem(r.person)).join('')}` : '';
    };
    $('#f-given', el).oninput = sugg; $('#f-sur', el).oninput = sugg;
    $('#f-sugg', el).addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b && opts.onCreated) { e.stopPropagation(); s.close(); opts.onCreated(b.dataset.open); } });
  }
  const fileIn = $('#pf-photo', el);
  if (fileIn) fileIn.onchange = async () => { const f = fileIn.files[0]; if (!f) return; try { const { full, thumb } = await processProfile(f); act(() => S.G.setProfilePhoto(id, full, thumb), 'Photo mise à jour'); s.close(); openPersonForm(id); } catch (e) { $('#f-err', el).textContent = 'Image illisible.'; } };
  const np = $('#pf-nophoto', el); if (np) np.onclick = () => { act(() => S.G.removeProfilePhoto(id), 'Photo retirée'); s.close(); openPersonForm(id); };
  $('#f-save', el).onclick = (e) => {
    e.preventDefault();
    const err = $('#f-err', el);
    let b, d;
    try { b = parseDateInput($('#f-bd', el).value); d = parseDateInput($('#f-dd', el).value); } catch (x) { err.textContent = x.message; return; }
    const status = $('#f-status', el).value;
    const fields = {
      givenNames: $('#f-given', el).value.trim(), surname: $('#f-sur', el).value.trim(), sex: $('#f-sex', el).value, status,
      birth: { date: b.date, qual: b.qual, place: $('#f-bp', el).value.trim() },
      death: status === 'alive' ? { date: '', qual: '', place: '' } : { date: d.date, qual: d.qual, place: $('#f-dp', el).value.trim() },
      birthSurname: $('#f-bs', el).value.trim(), nicknames: $('#f-nk', el).value.split(',').map((x) => x.trim()).filter(Boolean),
      provisional: $('#f-prov', el).value.trim(), bio: $('#f-bio', el).value, notes: $('#f-notes', el).value, memories: $('#f-mem', el).value,
    };
    if (id) { if (act(() => S.G.updatePerson(id, fields), 'Fiche enregistrée', err)) s.close(); return; }
    // création : vérifier les homonymes avant
    const name = [fields.givenNames, fields.surname].join(' ').trim();
    const close = name ? S.G.search(name, { limit: 5, min: 0.85 }) : [];
    if (close.length && !forceNew) {
      err.innerHTML = '';
      const box = $('#f-sugg', el);
      box.innerHTML = `<div class="notice"><b>${close.length} personne(s) au nom très proche existe(nt) déjà.</b> Vérifiez qu’il ne s’agit pas de la même personne. Touchez « Créer la personne » à nouveau pour confirmer qu’il s’agit bien d’une nouvelle personne.</div>${close.map((r) => personItem(r.person)).join('')}`;
      forceNew = true;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const p2 = act(() => S.G.createPerson(fields), null, err);
    if (!p2) return;
    if ($('#f-ref', el) && $('#f-ref', el).checked) { S.settings.refId = p2.id; saveSettings(); }
    s.close();
    toast(fullName(p2) + ' a été ajouté' + C.g(p2, '', 'e', '·e'), true);
    if (opts.onCreated) opts.onCreated(p2.id); else openPerson(p2.id);
  };
}

/* =========================================================== sélection d'une personne (anti-doublons) */
function pickPerson(o) {
  const s = openSheet({
    title: o.title || 'Choisir une personne',
    body: `${o.intro ? `<p class="muted small">${o.intro}</p>` : ''}<label for="pk-q">Rechercher par nom (accents, ordre et orthographe tolérés)</label><input id="pk-q" autocomplete="off" placeholder="Tapez un nom…"><div id="pk-res" class="plist" style="margin-top:10px"></div>${o.allowCreate !== false ? '<div id="pk-new" style="margin-top:12px"></div>' : ''}`,
  });
  const q = $('#pk-q', s.el), res = $('#pk-res', s.el), nw = $('#pk-new', s.el);
  const exclude = o.exclude || [];
  const run = () => {
    const v = q.value.trim();
    let list = v ? S.G.search(v, { exclude, limit: 15, min: 0.6 }).map((r) => r.person) : (o.suggest || []).map((x) => S.G.person(x)).filter(Boolean);
    if (!v && !list.length) list = S.G.activePersons().filter((p) => !exclude.includes(p.id)).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 8);
    res.innerHTML = (v ? '' : (list.length ? '<p class="small muted" style="margin:0">Suggestions</p>' : '')) + (list.length ? list.map((p) => personItem(p)).join('') : `<p class="muted small">Aucune personne enregistrée ne correspond à « ${esc(v)} ».</p>`);
    if (nw) nw.innerHTML = `<button class="btn ${v && !list.length ? 'primary' : ''}" id="pk-create">${I.plus} Créer ${v ? '« ' + esc(v) + ' » comme nouvelle personne' : 'une nouvelle personne'}</button>`;
    if (nw) $('#pk-create', s.el).onclick = () => {
      const parts = v.split(/\s+/);
      const prefill = Object.assign({}, o.prefill || {}, parts.length > 1 ? { givenNames: parts.slice(0, -1).join(' '), surname: parts[parts.length - 1] } : { givenNames: v });
      openPersonForm(null, { prefill, onCreated: (id) => { s.close(); o.onPick(id); } });
    };
  };
  res.addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) { e.stopPropagation(); e.preventDefault(); s.close(); o.onPick(b.dataset.open); } }, true);
  q.oninput = run; run();
  setTimeout(() => q.focus(), 60);
  return s;
}

/* =========================================================== ajout de relations */
function chooseRelationType(id) {
  const p = S.G.person(id);
  const s = openSheet({ title: 'Ajouter une relation à ' + fullName(p), cls: 'dialog', body: `<div class="actions">${[['parent', 'Un parent'], ['partner', 'Une union (époux, épouse, partenaire)'], ['child', 'Un enfant'], ['sibling', 'Un frère ou une sœur']].map(([k, l]) => `<button class="action" data-k="${k}">${I.plus}<span>${l}</span></button>`).join('')}</div>` });
  $$('[data-k]', s.el).forEach((b) => (b.onclick = () => { s.close(); addRelationFlow(id, b.dataset.k); }));
}
function addRelationFlow(id, kind, opts) {
  opts = opts || {};
  const G = S.G, p = G.person(id), N = fullName(p);
  const titles = { parent: 'Parent de ' + N, partner: 'Union de ' + N, child: 'Enfant de ' + N, sibling: 'Frère ou sœur de ' + N };
  const exclude = [id];
  if (kind === 'parent') exclude.push(...G.parents(id), ...G.descendants(id).keys());
  if (kind === 'child') exclude.push(...G.children(id), ...G.ancestors(id).keys());
  const suggest = [];
  if (kind === 'parent') for (const par of G.parents(id)) for (const { partnerId } of G.partners(par)) if (!exclude.includes(partnerId)) suggest.push(partnerId);
  if (kind === 'child') for (const { partnerId } of G.partners(id)) for (const c of G.children(partnerId)) if (!exclude.includes(c)) suggest.push(c);
  if (kind === 'sibling') for (const par of G.parents(id)) for (const { partnerId } of G.partners(par)) for (const c of G.children(partnerId)) if (c !== id && !suggest.includes(c)) suggest.push(c);
  const prefill = {};
  if (kind === 'child' || kind === 'sibling') { prefill.surname = kind === 'child' ? (p.sex === 'M' ? p.surname : '') : p.surname; }
  if (kind === 'partner') prefill.sex = p.sex === 'M' ? 'F' : p.sex === 'F' ? 'M' : 'U';
  pickPerson({ title: titles[kind], exclude, suggest, prefill, intro: 'Cherchez d’abord la personne parmi les membres existants. Ne créez une nouvelle fiche que si elle n’existe pas encore.', onPick: (other) => {
    if (kind === 'partner') return openUnionForm(null, { partners: [id, other] });
    if (kind === 'parent') return filiationForm({ parent: other, child: id });
    if (kind === 'child') return filiationForm({ parent: id, child: other, otherParent: opts.otherParent });
    if (kind === 'sibling') return siblingForm(id, other);
  } });
}
function filiationForm(o) {
  const G = S.G, par = G.person(o.parent), ch = G.person(o.child);
  const partners = G.partners(o.parent).map((x) => x.partnerId).filter((x, i, a) => a.indexOf(x) === i && x !== o.child && !G.parents(o.child).includes(x));
  const s = openSheet({ title: 'Lien de filiation', cls: 'dialog', body: `<p><b>${esc(fullName(par))}</b> est parent de <b>${esc(fullName(ch))}</b>.</p>
    <label for="fl-k">Type de filiation</label><select id="fl-k">${Object.entries(C.FILIATION_KIND_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
    ${partners.length ? `<label for="fl-o">Autre parent</label><select id="fl-o"><option value="">Aucun ou inconnu</option>${partners.map((x) => `<option value="${esc(x)}" ${o.otherParent === x ? 'selected' : ''}>${esc(fullName(G.person(x)))}</option>`).join('')}</select>` : ''}
    <p class="small muted">La filiation est indépendante des unions : un divorce ne la modifie jamais.</p><p class="err" id="fl-err"></p>`, foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="fl-ok">Enregistrer</button>' });
  if (!partners.length || G.parents(o.child).length) { const sel = $('#fl-o', s.el); if (sel && G.parents(o.child).length >= 1) sel.value = ''; }
  $('#fl-ok', s.el).onclick = () => {
    const kind = $('#fl-k', s.el).value, other = $('#fl-o', s.el) ? $('#fl-o', s.el).value : '';
    const err = $('#fl-err', s.el);
    try {
      const ops = [];
      const mk = (parent) => { const f = { id: C.uid('f'), parent, child: o.child, kind, notes: '' }; G._validateFiliation(f); for (const x of ops) if (x.after.parent === parent) throw new C.GenError('dup', 'Doublon'); ops.push({ store: 'filiations', id: f.id, before: null, after: f }); };
      mk(o.parent);
      if (other) {
        // valider le second lien comme s'il était ajouté après le premier
        const f2 = { id: C.uid('f'), parent: other, child: o.child, kind, notes: '' };
        const bioCount = G.parentLinks(o.child).filter((x) => x.kind === 'biological').length + (kind === 'biological' ? 1 : 0);
        if (kind === 'biological' && bioCount >= 2) throw new C.GenError('filiation', fullName(ch) + ' aurait plus de deux parents biologiques.');
        G._validateFiliation(f2);
        ops.push({ store: 'filiations', id: f2.id, before: null, after: f2 });
      }
      G._commit(fullName(ch) + ' : filiation ajoutée', ops);
      s.close(); toast('Lien de filiation enregistré', true);
    } catch (e) { err.textContent = e.message; }
  };
}
function siblingForm(id, other) {
  const G = S.G, ps = G.parents(id);
  if (!ps.length) {
    const s = openSheet({ title: 'Frère ou sœur', cls: 'dialog', body: `<p>La fratrie se déduit des parents communs. ${esc(fullName(G.person(id)))} n’a encore aucun parent enregistré.</p><p class="small muted">Vous pouvez créer un parent provisoire (par exemple « Père de ${esc(fullName(G.person(id)))} »), à compléter plus tard.</p><p class="err" id="sb-err"></p>`, foot: `<button class="btn" data-close>Annuler</button><button class="btn primary" id="sb-prov">Créer un parent provisoire commun</button>` });
    $('#sb-prov', s.el).onclick = () => {
      try {
        const par = { id: C.uid('p'), givenNames: '', surname: '', birthSurname: '', provisional: 'Parent de ' + fullName(G.person(id)), nicknames: [], sex: 'U', status: 'unknown', birth: { date: '', qual: '', place: '' }, death: { date: '', qual: '', place: '' }, photoId: null, gallery: [], bio: '', notes: '', memories: '' };
        G._commit('Parent provisoire commun', [{ store: 'persons', id: par.id, before: null, after: par }]);
        G.addSibling(id, other, [par.id]);
        s.close(); toast('Fratrie enregistrée via un parent provisoire', true);
      } catch (e) { $('#sb-err', s.el).textContent = e.message; }
    };
    return;
  }
  const s = openSheet({ title: 'Parents communs', cls: 'dialog', body: `<p>Quels parents ${esc(fullName(G.person(other)))} partage-t-il ou elle avec ${esc(fullName(G.person(id)))} ?</p>${ps.map((x) => `<label class="check"><input type="checkbox" value="${esc(x)}" checked> ${esc(fullName(G.person(x)))}</label>`).join('')}<p class="small muted">Un seul parent commun : demi-frère ou demi-sœur.</p><p class="err" id="sb-err"></p>`, foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="sb-ok">Enregistrer</button>' });
  $('#sb-ok', s.el).onclick = () => {
    const sel = $$('input[type=checkbox]:checked', s.el).map((x) => x.value);
    if (!sel.length) { $('#sb-err', s.el).textContent = 'Cochez au moins un parent commun.'; return; }
    if (act(() => G.addSibling(id, other, sel), 'Fratrie enregistrée', $('#sb-err', s.el))) s.close();
  };
}

/* =========================================================== union */
function openUnionForm(unionId, init) {
  const G = S.G;
  const u = unionId ? G.unions.get(unionId) : Object.assign({ type: 'marriage', status: 'ongoing', startDate: '', startQual: '', place: '', endDate: '', endQual: '', endReason: '', notes: '' }, init);
  const [a, b] = u.partners.map((x) => G.person(x));
  const s = openSheet({ title: unionId ? 'Modifier l’union' : 'Nouvelle union', body: `<div class="chips">${chip(a.id)}${chip(b.id)}</div>
    <div class="grid2"><div><label for="u-type">Type</label><select id="u-type">${Object.entries(C.UNION_TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${u.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label for="u-st">Statut</label><select id="u-st"><option value="ongoing" ${u.status === 'ongoing' ? 'selected' : ''}>En cours</option><option value="ended" ${u.status === 'ended' ? 'selected' : ''}>Terminée</option></select></div></div>
    <div class="grid2"><div><label for="u-sd">Date de l’union</label><input id="u-sd" placeholder="ex. 1972" value="${esc(formatDateInput(u.startDate, u.startQual))}"></div><div><label for="u-pl">Lieu</label><input id="u-pl" value="${esc(u.place)}"></div></div>
    <div id="u-end" class="grid2"><div><label for="u-er">Motif de fin</label><select id="u-er">${Object.entries(C.END_REASON_LABEL).map(([k, v]) => `<option value="${k}" ${u.endReason === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div><div><label for="u-ed">Date de fin</label><input id="u-ed" placeholder="ex. 1990" value="${esc(formatDateInput(u.endDate, u.endQual))}"></div></div>
    <label for="u-n">Notes</label><textarea id="u-n">${esc(u.notes)}</textarea>
    ${unionId ? `<p class="small muted">Les enfants restent rattachés à leurs deux parents quel que soit le statut de l’union.</p>` : ''}
    <p class="err" id="u-err"></p>`,
    foot: `${unionId ? `<button class="btn danger" id="u-del">${I.trash} Supprimer l’union</button>` : ''}<button class="btn" data-close>Annuler</button><button class="btn primary" id="u-ok">Enregistrer</button>` });
  const el = s.el;
  const sync = () => { $('#u-end', el).style.display = $('#u-st', el).value === 'ended' ? '' : 'none'; };
  $('#u-st', el).onchange = sync; sync();
  // suggestion : un partenaire décédé → fin par décès
  if (!unionId && (a.status === 'deceased' || b.status === 'deceased')) $('#u-er', el).value = 'death';
  $('#u-ok', el).onclick = () => {
    const err = $('#u-err', el);
    let sd, ed;
    try { sd = parseDateInput($('#u-sd', el).value); ed = parseDateInput($('#u-ed', el).value); } catch (x) { err.textContent = x.message; return; }
    const ended = $('#u-st', el).value === 'ended';
    const f = { type: $('#u-type', el).value, status: ended ? 'ended' : 'ongoing', startDate: sd.date, startQual: sd.qual, place: $('#u-pl', el).value.trim(), endReason: ended ? $('#u-er', el).value : '', endDate: ended ? ed.date : '', endQual: ended ? ed.qual : '', notes: $('#u-n', el).value };
    const ok = unionId ? act(() => G.updateUnion(unionId, f), 'Union enregistrée', err) : act(() => G.addUnion(Object.assign({ partners: u.partners }, f)), 'Union enregistrée', err);
    if (ok) s.close();
  };
  const del = $('#u-del', el);
  if (del) del.onclick = async () => {
    const kids = G.childrenOfCouple(a.id, b.id).length;
    if (await confirmDialog('Supprimer cette union ?', `L’union entre ${esc(fullName(a))} et ${esc(fullName(b))} sera supprimée. ${kids ? kids + ' enfant(s) commun(s) resteront rattaché(s) à leurs deux parents.' : ''} Pour un divorce, préférez « Terminée » avec le motif « Divorce ».`, 'Supprimer l’union', true)) { act(() => G.deleteUnion(unionId), 'Union supprimée'); s.close(); }
  };
}

/* =========================================================== calcul de parenté */
function openRelCalc(a, b) {
  const s = openSheet({ title: 'Lien de parenté', body: `<p class="muted small">Choisissez deux personnes : tous les liens déductibles des données sont affichés, avec le chemin qui les explique.</p><div class="cmp"><div><div class="small muted">Personne A</div><div id="rc-a"></div></div><div><div class="small muted">Personne B</div><div id="rc-b"></div></div></div><div class="row" style="margin-top:8px"><button class="btn small ghost" id="rc-swap">⇄ Inverser</button></div><div id="rc-out"></div>` });
  const st = { a: a || S.settings.refId, b };
  const slot = (k) => {
    const box = $('#rc-' + k, s.el), id = st[k];
    box.innerHTML = id && S.G.person(id) ? `<button class="pitem" data-pick="${k}">${avatar(S.G.person(id), 40)}<span class="grow"><span class="nm">${esc(fullName(S.G.person(id)))}</span><br><span class="ds">${esc(lifeSpan(S.G.person(id)))}</span></span></button>` : `<button class="btn" data-pick="${k}">${I.search} Choisir</button>`;
    $('[data-pick]', box).onclick = () => pickPerson({ title: 'Personne ' + k.toUpperCase(), allowCreate: false, onPick: (id2) => { st[k] = id2; draw(); } });
  };
  const draw = () => {
    slot('a'); slot('b');
    const out = $('#rc-out', s.el);
    if (!st.a || !st.b) { out.innerHTML = ''; return; }
    const A = S.G.person(st.a), B = S.G.person(st.b);
    const rels = S.G.relationships(st.a, st.b);
    out.innerHTML = rels.length ? `<p style="margin-top:14px"><b>${esc(fullName(B))}</b> est, pour <b>${esc(fullName(A))}</b> :</p>` + rels.map((r) => `<div class="relres"><div class="lab">${esc(r.label)}${r.side ? ` <span class="muted" style="font-weight:600;font-size:15px">${esc(r.side)}</span>` : ''}</div><div class="small muted">${{ sang: 'Lien de sang', union: 'Union', alliance: 'Lien par alliance', self: '' }[r.kind]}${r.degree && r.kind === 'sang' ? ' · degré civil ' + r.degree : ''}${r.link && r.link.uncertain ? ' · un seul parent commun connu' : ''}</div>${(r.explain || []).length ? `<ol>${r.explain.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}</div>`).join('') : `<div class="relres"><div class="lab">Aucun lien trouvé</div><p class="small muted">Aucun lien de sang ou d’alliance n’est déductible des données enregistrées (jusqu’à 10 générations).</p></div>`;
  };
  $('#rc-swap', s.el).onclick = () => { [st.a, st.b] = [st.b, st.a]; draw(); };
  s.refresh = draw;
  draw();
  if (!st.b) setTimeout(() => $('[data-pick=b]', s.el).click(), 50);
}

/* =========================================================== doublons */
function openDuplicates() {
  const s = openSheet({ title: 'Doublons possibles', body: '' });
  s.refresh = () => {
    const dismissed = new Set(S.settings.dismissedDup || []);
    const list = S.G.duplicateCandidates().filter((c) => !dismissed.has([c.a, c.b].sort().join('|')));
    s.body.innerHTML = `<p class="muted small">Personnes aux noms proches et aux dates compatibles. Rien n’est jamais fusionné automatiquement : comparez puis décidez.</p>${list.length ? list.slice(0, 60).map((c) => `<div class="card" style="margin-top:10px"><div class="cmp">${personItem(S.G.person(c.a))}${personItem(S.G.person(c.b))}</div><p class="small muted" style="margin:8px 0">${esc(c.reasons.join(' · '))}</p><div class="row"><button class="btn small primary" data-merge="${esc(c.a)}|${esc(c.b)}">Comparer et fusionner</button><button class="btn small" data-notdup="${esc([c.a, c.b].sort().join('|'))}">Ce sont deux personnes différentes</button></div></div>`).join('') : '<div class="empty">Aucun doublon probable détecté.</div>'}
    <div class="block"><button class="btn small" id="dp-manual">Fusionner deux fiches choisies manuellement</button></div>`;
    $$('[data-merge]', s.el).forEach((b) => (b.onclick = () => { const [x, y] = b.dataset.merge.split('|'); openMerge(x, y); }));
    $$('[data-notdup]', s.el).forEach((b) => (b.onclick = () => { S.settings.dismissedDup = [...(S.settings.dismissedDup || []), b.dataset.notdup]; saveSettings(); s.refresh(); }));
    $('#dp-manual', s.el).onclick = () => pickPerson({ title: 'Première fiche', allowCreate: false, onPick: (x) => pickPerson({ title: 'Seconde fiche (doublon)', allowCreate: false, exclude: [x], onPick: (y) => openMerge(x, y) }) });
  };
  s.refresh();
}
function openMerge(x, y) {
  const st = { keep: x, drop: y };
  const s = openSheet({ title: 'Fusionner deux fiches', body: '' });
  const draw = () => {
    let pv;
    try { pv = S.G.previewMerge(st.keep, st.drop); } catch (e) { s.body.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    s.body.innerHTML = `<p class="small muted">Choisissez la fiche conservée. L’autre ira à la corbeille et tous ses liens seront transférés.</p>
    <div class="cmp">${[st.keep, st.drop].map((id, i) => `<label class="check card" style="margin:0"><input type="radio" name="mk" value="${esc(id)}" ${i === 0 ? 'checked' : ''}><span>${avatar(S.G.person(id), 36)} <b>${esc(fullName(S.G.person(id)))}</b><br><span class="small muted">${esc(lifeSpan(S.G.person(id)))} ${i === 0 ? '· conservée' : '· fusionnée'}</span></span></label>`).join('')}</div>
    ${pv.conflicts.length ? `<div class="block"><h3>Informations différentes</h3>${pv.conflicts.map((c) => `<div class="card small" style="margin-top:6px"><b>${esc(c.label)}</b><label class="check"><input type="radio" name="c-${c.field}" value="keep" checked> ${esc(c.keep)}</label><label class="check"><input type="radio" name="c-${c.field}" value="drop"> ${esc(c.drop)}</label></div>`).join('')}</div>` : ''}
    <div class="block"><h3>Conséquences</h3><ul class="small">${pv.moved.map((m) => `<li>Transféré : ${esc(m)}</li>`).join('')}${pv.removed.map((m) => `<li>${esc(m)}</li>`).join('')}<li>Les noms de la fiche fusionnée sont ajoutés aux « autres noms ».</li><li>Les photos sont regroupées.</li></ul></div>
    ${pv.errors.length ? `<div class="notice" style="border-color:var(--danger)"><b>Fusion impossible :</b> ${esc(pv.errors.join(' '))}</div>` : ''}
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn" data-close>Annuler</button><button class="btn primary" id="mg-ok" ${pv.errors.length ? 'disabled' : ''}>Fusionner</button></div>`;
    $$('input[name=mk]', s.el).forEach((r) => (r.onchange = () => { if (r.value !== st.keep) { [st.keep, st.drop] = [st.drop, st.keep]; draw(); } }));
    $('#mg-ok', s.el).onclick = async () => {
      const choices = {};
      for (const c of pv.conflicts) { const v = $(`input[name=c-${c.field}]:checked`, s.el); choices[c.field] = v ? v.value : 'keep'; }
      if (!(await confirmDialog('Confirmer la fusion ?', 'La fiche « ' + esc(fullName(pv.drop)) + ' » sera fusionnée dans « ' + esc(fullName(pv.keep)) + ' ». Vous pourrez annuler juste après.', 'Fusionner'))) return;
      if (act(() => S.G.mergePersons(st.keep, st.drop, choices), 'Fiches fusionnées')) { s.close(); if (S.settings.refId === st.drop) { S.settings.refId = st.keep; saveSettings(); } }
    };
  };
  draw();
}

/* =========================================================== cohérence, historique, corbeille */
function openConsistency() {
  const s = openSheet({ title: 'Vérification de la cohérence', body: '' });
  s.refresh = () => {
    const issues = S.G.checkConsistency();
    const lv = { error: 'Incohérence', warn: 'À vérifier', info: 'Suggestion' };
    s.body.innerHTML = `<p class="muted small">Les mariages entre personnes apparentées sont autorisés. Les cycles de filiation (être son propre ancêtre) sont bloqués à la saisie.</p>${issues.length ? issues.map((i) => `<div class="issue ${i.level}"><b class="small">${lv[i.level]}</b><br>${esc(i.msg)}<div class="chips" style="margin-top:6px">${i.ids.map((x) => chip(x)).join('')}</div></div>`).join('') : '<div class="empty">Aucune incohérence détectée.</div>'}`;
  };
  s.refresh();
}
function openHistory() {
  const s = openSheet({ title: 'Historique des modifications', body: '' });
  s.refresh = () => {
    const last = S.G.undoStack[S.G.undoStack.length - 1];
    s.body.innerHTML = `${last ? `<div class="row" style="margin-bottom:10px"><button class="btn small" id="hs-undo">${I.rot} Annuler « ${esc(last.summary.slice(0, 60))} »</button></div>` : ''}${S.history.length ? `<ul class="tl">${S.history.slice(0, 300).map((h) => `<li><span class="when">${esc(new Date(h.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }))}</span><br>${esc(h.summary)}</li>`).join('')}</ul>` : '<div class="empty">Aucune modification enregistrée.</div>'}`;
    const u = $('#hs-undo', s.el); if (u) u.onclick = () => { S.G.undo(); toast('Modification annulée'); };
  };
  s.refresh();
}
function openTrash() {
  const s = openSheet({ title: 'Corbeille', body: '' });
  s.refresh = () => {
    const t = S.G.trash();
    s.body.innerHTML = t.length ? t.map((p) => `<div class="card row" style="margin-top:8px">${avatar(p, 40)}<span class="grow"><b>${esc(fullName(p))}</b><br><span class="small muted">${p.mergedInto ? 'Fusionnée dans ' + esc(fullName(S.G.person(p.mergedInto))) : 'Supprimée'} le ${esc(new Date(p.deletedAt).toLocaleDateString('fr-FR'))}</span></span><button class="btn small" data-restore="${esc(p.id)}">Restaurer</button><button class="btn small danger" data-purge="${esc(p.id)}">Supprimer définitivement</button></div>`).join('') : '<div class="empty">La corbeille est vide.</div>';
    $$('[data-restore]', s.el).forEach((b) => (b.onclick = () => act(() => S.G.restorePerson(b.dataset.restore), 'Fiche restaurée avec ses liens')));
    $$('[data-purge]', s.el).forEach((b) => (b.onclick = async () => { const p = S.G.person(b.dataset.purge); if (await confirmDialog('Supprimer définitivement ?', esc(fullName(p)) + ', ses liens et ses photos seront effacés. Cette action ne peut pas être annulée après la fermeture de l’application.', 'Supprimer définitivement', true)) act(() => S.G.purgePerson(p.id), 'Supprimé définitivement'); }));
  };
  s.refresh();
}

/* =========================================================== arbre (Cytoscape) */
function renderTree() {
  if (S.cy) { S.cy.destroy(); S.cy = null; }
  const T = S.settings.tree;
  const G = S.G;
  if (!S.tree.focus || !G.isActive(S.tree.focus)) S.tree.focus = (S.settings.refId && G.isActive(S.settings.refId)) ? S.settings.refId : (G.activePersons()[0] || {}).id || null;
  const f = S.tree.focus ? G.person(S.tree.focus) : null;
  main.innerHTML = `<div class="treewrap" id="tw">
    <div class="tbar">
      <label class="sr" for="t-mode">Mode de visualisation</label>
      <select id="t-mode">${Object.entries(LY.MODES).map(([k, v]) => `<option value="${k}" ${T.mode === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button class="btn small" id="t-focus" title="Personne centrale">${f ? avatar(f, 26) : I.user}<span>${f ? esc(fullName(f)) : 'Choisir'}</span></button>
      <label class="sr" for="t-gen">Générations visibles</label>
      <select id="t-gen">${[1, 2, 3, 4, 5, 6, 8, 10, 99].map((n) => `<option value="${n}" ${T.gens === n ? 'selected' : ''}>${n === 99 ? 'Toutes générations' : n + ' génération' + (n > 1 ? 's' : '')}</option>`).join('')}</select>
      <button class="btn small" id="t-find" aria-label="Localiser un membre">${I.search}<span class="wide">Localiser</span></button>
      <button class="btn small" id="t-filters" aria-expanded="false">Filtres</button>
    </div>
    <div id="cy" role="img" aria-label="Arbre généalogique interactif. Utilisez la liste des membres pour une navigation au clavier."></div>
    <div class="tctl"><button class="icon-btn" id="t-zin" aria-label="Zoomer">${I.zin}</button><button class="icon-btn" id="t-zout" aria-label="Dézoomer">${I.zout}</button><button class="icon-btn" id="t-center" aria-label="Recentrer">${I.center}</button><button class="icon-btn" id="t-orient" aria-label="Basculer vertical / horizontal">${I.rot}</button><button class="icon-btn" id="t-full" aria-label="Plein écran">${I.full}</button><button class="icon-btn" id="t-leg" aria-label="Légende">${I.legend}</button></div>
    <div class="legend card ${T.legend ? '' : 'hide'}" id="t-legend">${legendHtml()}</div>
    <div class="sel hide" id="t-sel"></div>
    <div class="treeempty hide" id="t-empty"></div>
  </div>`;
  $('#t-mode').onchange = (e) => { T.mode = e.target.value; S.tree.collapsed.clear(); saveSettings(); drawTree(true); };
  $('#t-gen').onchange = (e) => { T.gens = +e.target.value; saveSettings(); drawTree(true); };
  $('#t-focus').onclick = () => pickPerson({ title: 'Personne centrale', allowCreate: false, onPick: (id) => { S.tree.focus = id; S.tree.unionId = null; renderTree(); } });
  $('#t-find').onclick = () => pickPerson({ title: 'Localiser un membre', allowCreate: false, onPick: locate });
  $('#t-filters').onclick = openTreeFilters;
  $('#t-zin').onclick = () => S.cy && S.cy.animate({ zoom: { level: S.cy.zoom() * 1.3, renderedPosition: { x: S.cy.width() / 2, y: S.cy.height() / 2 } } }, { duration: 200 });
  $('#t-zout').onclick = () => S.cy && S.cy.animate({ zoom: { level: S.cy.zoom() / 1.3, renderedPosition: { x: S.cy.width() / 2, y: S.cy.height() / 2 } } }, { duration: 200 });
  $('#t-center').onclick = () => centerOn(S.tree.selected || S.tree.focus, true);
  $('#t-orient').onclick = () => { T.orientation = T.orientation === 'vertical' ? 'horizontal' : 'vertical'; saveSettings(); drawTree(true); };
  $('#t-leg').onclick = () => { T.legend = !T.legend; saveSettings(); $('#t-legend').classList.toggle('hide', !T.legend); };
  $('#t-full').onclick = toggleFull;
  S.tree.wrapped = false;
  drawTree(true);
}
function legendHtml() {
  const c = S.settings.colors;
  const line = (col, dash) => `<svg viewBox="0 0 38 14"><line x1="1" y1="7" x2="37" y2="7" stroke="${col}" stroke-width="3.5" ${dash ? `stroke-dasharray="${dash}"` : ''}/></svg>`;
  const ring = (col, dash) => `<svg viewBox="0 0 38 14"><circle cx="19" cy="7" r="5.5" fill="none" stroke="${col}" stroke-width="2.6" ${dash ? `stroke-dasharray="${dash}"` : ''}/></svg>`;
  return `<ul>
    <li>${line(c.current)}⚭ Union actuelle</li><li>${line(c.divorce, '6 4')}⚮ Divorce</li><li>${line(c.death, '2 3')}† Union terminée par un décès</li><li>${line(c.separation, '9 4')}≠ Séparation</li><li>${line(c.filiation)}Filiation (pointillé : adoption, accueil)</li>
    <li>${ring(c.alive)}Vivant·e</li><li>${ring(c.deceased)}† Décédé·e (photo grisée)</li><li>${ring(c.unknown, '3 2')}? Statut inconnu</li>
    <li><svg viewBox="0 0 38 14"><circle cx="19" cy="7" r="5.5" fill="#e0b040" opacity=".55"/></svg>Union entre apparentés (liens entre branches)</li></ul>`;
}
function openTreeFilters() {
  const T = S.settings.tree;
  const G = S.G, f = S.tree.focus;
  const us = f ? G.unionsOf(f) : [];
  const s = openSheet({ title: 'Filtres d’affichage', cls: 'dialog', body: `<p class="small muted">Ces filtres changent seulement l’affichage, jamais les données.</p>
    <label class="check"><input type="checkbox" id="ff-ex" ${T.showEx ? 'checked' : ''}> Afficher les anciens conjoints (divorce, séparation)</label>
    <label class="check"><input type="checkbox" id="ff-dec" ${T.showDeceased ? 'checked' : ''}> Afficher les personnes décédées</label>
    <label class="check"><input type="checkbox" id="ff-hl" ${T.highlight ? 'checked' : ''}> Mettre en évidence les connexions entre branches</label>
    ${us.length > 1 ? `<label for="ff-u">Union affichée en mode « Descendance par union »</label><select id="ff-u">${us.map((u) => `<option value="${esc(u.id)}" ${S.tree.unionId === u.id ? 'selected' : ''}>${esc(fullName(G.person(G.partnerIn(u, f))))}</option>`).join('')}</select>` : ''}
    ${S.tree.collapsed.size ? `<button class="btn small" id="ff-exp" style="margin-top:10px">Déplier toutes les branches (${S.tree.collapsed.size})</button>` : ''}`, foot: '<button class="btn primary" data-close>Appliquer</button>', onClose: () => {
    T.showEx = $('#ff-ex', s.el).checked; T.showDeceased = $('#ff-dec', s.el).checked; T.highlight = $('#ff-hl', s.el).checked;
    const fu = $('#ff-u', s.el); if (fu) S.tree.unionId = fu.value;
    saveSettings(); drawTree(true);
  } });
  const ex = $('#ff-exp', s.el); if (ex) ex.onclick = () => { S.tree.collapsed.clear(); ex.remove(); };
}
async function toggleFull() {
  const tw = $('#tw');
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    if (tw.requestFullscreen) { await tw.requestFullscreen(); setTimeout(() => S.cy && S.cy.resize(), 200); return; }
    throw new Error('no');
  } catch (e) { tw.classList.toggle('fs'); setTimeout(() => { S.cy && S.cy.resize(); centerOn(S.tree.selected || S.tree.focus, false); }, 60); }
}
const grayCache = new Map();
function grayUrl(ph) {
  if (grayCache.has(ph.id)) return grayCache.get(ph.id);
  grayCache.set(ph.id, null);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const y = a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11; a[i] = a[i + 1] = a[i + 2] = y * 0.9 + 20; }
    ctx.putImageData(d, 0, 0);
    grayCache.set(ph.id, c.toDataURL('image/jpeg', 0.85));
    if (S.cy) { const n = S.cy.$('node[photo = "' + ph.id + '"]'); n.data('img', grayCache.get(ph.id)); }
  };
  img.src = ph.thumb || ph.dataUrl;
  return null;
}
function nodeImage(p) {
  if (p.photoId) {
    const ph = S.G.photos.get(p.photoId);
    if (ph) { if (p.status === 'deceased') return grayUrl(ph) || initialsSvg(p); return ph.thumb || ph.dataUrl; }
  }
  return initialsSvg(p);
}
function cyStyle() {
  const c = S.settings.colors, dark = isDark();
  const ink = dark ? '#edf1f5' : '#1c2530', bg = dark ? '#0f1419' : '#f6f3ef';
  return [
    { selector: 'node.person', style: { width: 62, height: 62, shape: 'ellipse', 'background-color': '#9ab', 'background-image': 'data(img)', 'background-fit': 'cover', 'background-clip': 'node', 'border-width': 4, 'border-color': c.unknown, 'border-style': 'dashed', label: 'data(label)', 'text-valign': 'bottom', 'text-halign': 'center', 'text-margin-y': 7, 'font-size': 12, 'font-weight': 600, 'font-family': 'Figtree, system-ui, sans-serif', color: ink, 'text-wrap': 'wrap', 'text-max-width': 118, 'line-height': 1.2, 'text-background-color': bg, 'text-background-opacity': 0.85, 'text-background-padding': 2, 'text-background-shape': 'roundrectangle', 'min-zoomed-font-size': 7, 'overlay-opacity': 0 } },
    { selector: 'node.alive', style: { 'border-color': c.alive, 'border-style': 'solid' } },
    { selector: 'node.deceased', style: { 'border-color': c.deceased, 'border-style': 'double', 'border-width': 6, 'background-image-opacity': 0.8 } },
    { selector: 'node.focus', style: { width: 76, height: 76, 'font-size': 13, 'font-weight': 800 } },
    { selector: 'node.collapsed', style: { 'outline-width': 3, 'outline-color': c.filiation, 'outline-offset': 3 } },
    { selector: 'node.person:selected', style: { 'underlay-color': dark ? '#7cc0d4' : '#22566b', 'underlay-opacity': 0.35, 'underlay-padding': 9, 'underlay-shape': 'ellipse' } },
    { selector: 'node.union', style: { width: 18, height: 18, shape: 'ellipse', 'background-color': 'data(color)', 'border-width': 2, 'border-color': bg, label: 'data(sym)', 'font-size': 11, color: '#fff', 'text-valign': 'center', 'text-halign': 'center', 'font-weight': 700, 'overlay-opacity': 0 } },
    { selector: 'node.union.cons.hl', style: { 'underlay-color': '#e0b040', 'underlay-opacity': 0.55, 'underlay-padding': 8, 'underlay-shape': 'ellipse', width: 22, height: 22 } },
    { selector: 'node.person.pivot.hl', style: { 'underlay-color': '#e0b040', 'underlay-opacity': 0.35, 'underlay-padding': 7, 'underlay-shape': 'ellipse' } },
    { selector: 'node.union:selected', style: { 'underlay-color': ink, 'underlay-opacity': 0.25, 'underlay-padding': 6 } },
    { selector: 'edge', style: { 'curve-style': 'taxi', 'taxi-direction': 'downward', 'taxi-turn': '50%', width: 2, 'line-color': c.filiation, 'target-arrow-shape': 'none', 'overlay-opacity': 0 } },
    { selector: 'edge.horizontal', style: { 'taxi-direction': 'rightward' } },
    { selector: 'edge.child.nonbio', style: { 'line-style': 'dashed', 'line-dash-pattern': [5, 4] } },
    { selector: 'edge.partner', style: { 'curve-style': 'straight', width: 3, 'line-color': 'data(color)' } },
    { selector: 'edge.partner.divorce', style: { 'line-style': 'dashed', 'line-dash-pattern': [7, 5] } },
    { selector: 'edge.partner.death', style: { 'line-style': 'dashed', 'line-dash-pattern': [2, 4], 'line-cap': 'round' } },
    { selector: 'edge.partner.separation', style: { 'line-style': 'dashed', 'line-dash-pattern': [10, 5] } },
    { selector: 'edge.partner.other, edge.partner.annulment', style: { 'line-style': 'dashed', 'line-dash-pattern': [4, 4] } },
    { selector: 'edge.partner.cons.hl', style: { width: 5 } },
    { selector: 'edge.marriagesmode', style: { 'curve-style': 'bezier' } },
    { selector: '.faded', style: { opacity: 0.18 } },
  ];
}
function drawTree(refit) {
  if (S.view !== 'arbre' || !$('#cy')) return;
  const G = S.G, T = S.settings.tree;
  const empty = $('#t-empty');
  if (!G.activePersons().length) { empty.classList.remove('hide'); empty.innerHTML = '<div><p>L’arbre est vide.</p><button class="btn primary" id="te-add">Ajouter une personne</button></div>'; $('#te-add').onclick = () => openPersonForm(null, { setRef: true }); if (S.cy) { S.cy.destroy(); S.cy = null; } return; }
  empty.classList.add('hide');
  if (typeof cytoscape !== 'function') { empty.classList.remove('hide'); empty.textContent = 'La bibliothèque de visualisation n’a pas pu être chargée.'; return; }
  const opts = { mode: T.mode, focus: S.tree.focus, generations: T.gens, showEx: T.showEx, showDeceased: T.showDeceased, collapsed: S.tree.collapsed, unionId: S.tree.unionId };
  const vis = LY.visibleSet(G, opts);
  const marriages = T.mode === 'marriages';
  const L = LY.layout(G, vis, { orientation: T.orientation, showEx: T.showEx });
  const horiz = T.orientation === 'horizontal';
  const els = [];
  const pivots = new Set();
  for (const n of L.unionNodes) if (T.highlight && G.unionIsConsanguine(n.union)) n.union.partners.forEach((x) => pivots.add(x));
  for (const id of vis) {
    const p = G.person(id);
    const hiddenKids = S.tree.collapsed.has(id) ? [...G.descendants(id).keys()].filter((d) => !vis.has(d)).length : 0;
    const label = fullName(p) + statusSym(p) + (lifeSpan(p) ? '\n' + lifeSpan(p) : '') + (hiddenKids ? '\n⊕ ' + hiddenKids + ' masqué' + (hiddenKids > 1 ? 's' : '') : '');
    const pos = L.positions.get(id);
    els.push({ group: 'nodes', data: { id, label, img: nodeImage(p), photo: p.photoId || '' }, position: { x: pos.x, y: pos.y }, classes: ['person', p.status || 'unknown', id === S.tree.focus ? 'focus' : '', hiddenKids ? 'collapsed' : '', pivots.has(id) ? 'pivot' : '', T.highlight ? 'hl' : ''].join(' ') });
  }
  for (const n of L.unionNodes) {
    const state = G.unionState(n.union);
    const cons = G.unionIsConsanguine(n.union);
    els.push({ group: 'nodes', data: { id: n.id, union: n.union.id, sym: STATE_SYMBOL[state], color: colorOf(state) }, position: { x: n.x, y: n.y }, classes: ['union', state, cons ? 'cons' : '', T.highlight ? 'hl' : ''].join(' ') });
  }
  for (const e of L.edges) {
    if (marriages && e.kind === 'child') continue;
    if (e.kind === 'partner') {
      const state = G.unionState(e.union);
      els.push({ group: 'edges', data: { id: e.id, source: e.source, target: e.target, color: colorOf(state) }, classes: ['partner', state, G.unionIsConsanguine(e.union) ? 'cons' : '', T.highlight ? 'hl' : '', marriages ? 'marriagesmode' : ''].join(' ') });
    } else {
      const nonbio = e.kindLabel === 'other' || (e.filiation && e.filiation.kind !== 'biological' && e.filiation.kind !== 'unknown');
      els.push({ group: 'edges', data: { id: e.id, source: e.source, target: e.target }, classes: ['child', nonbio ? 'nonbio' : '', horiz ? 'horizontal' : ''].join(' ') });
    }
  }
  const prevZoom = S.cy && !refit ? { zoom: S.cy.zoom(), pan: S.cy.pan() } : null;
  if (!S.cy) {
    S.cy = cytoscape({ container: $('#cy'), elements: [], style: cyStyle(), minZoom: 0.08, maxZoom: 3, wheelSensitivity: 0.25, boxSelectionEnabled: false, autoungrabify: false, selectionType: 'single', pixelRatio: 'auto', textureOnViewport: false, hideEdgesOnViewport: G.activePersons().length > 400 });
    bindCy(S.cy);
  } else S.cy.style(cyStyle());
  S.cy.batch(() => { S.cy.elements().remove(); S.cy.add(els); });
  if (marriages) {
    S.cy.layout({ name: 'cose', animate: false, nodeRepulsion: () => 9000, idealEdgeLength: () => 60, randomize: false, componentSpacing: 80, fit: true, padding: 40 }).run();
  }
  if (prevZoom) { S.cy.zoom(prevZoom.zoom); S.cy.pan(prevZoom.pan); }
  else if (S.tree.pendingCenter && vis.has(S.tree.pendingCenter)) { const c = S.tree.pendingCenter; S.tree.pendingCenter = null; S.cy.zoom(1); centerOn(c, false); selectNode(c); }
  else if (S.tree.focus && vis.has(S.tree.focus) && T.mode !== 'all' && !marriages) { S.cy.fit(S.cy.elements(), 50); if (S.cy.zoom() < 0.45) { S.cy.zoom(0.6); centerOn(S.tree.focus, false); } }
  else { S.cy.fit(S.cy.elements(), 40); if (S.cy.zoom() < 0.3 && S.tree.focus && vis.has(S.tree.focus)) { S.cy.zoom(0.55); centerOn(S.tree.focus, false); } }
  if (S.tree.selected && S.cy.$id(S.tree.selected).length) selectNode(S.tree.selected, true); else hideSel();
}
function bindCy(cy) {
  cy.on('tap', 'node.person', (e) => selectNode(e.target.id()));
  cy.on('dbltap', 'node.person', (e) => openPerson(e.target.id()));
  cy.on('tap', 'node.union', (e) => showUnionSel(e.target.data('union')));
  cy.on('tap', (e) => { if (e.target === cy) { hideSel(); cy.elements().removeClass('faded'); } });
}
function centerOn(id, animate) {
  if (!S.cy || !id) return;
  const n = S.cy.$id(id);
  if (!n.length) { if (S.G.isActive(id)) locate(id); return; }
  if (animate) S.cy.animate({ center: { eles: n }, zoom: Math.max(S.cy.zoom(), 0.85) }, { duration: 350, easing: 'ease-in-out-cubic' });
  else S.cy.center(n);
}
function locate(id) {
  if (!S.cy || !S.cy.$id(id).length) {
    // la personne n'est pas visible dans ce mode : on la prend comme centre
    S.tree.focus = id;
    if (S.settings.tree.mode !== 'all') S.settings.tree.mode = 'focus';
    if (!S.settings.tree.showDeceased && S.G.person(id).status === 'deceased') S.settings.tree.showDeceased = true;
    S.tree.selected = id;
    renderTree();
    setTimeout(() => centerOn(id, true), 50);
    return;
  }
  S.tree.selected = id;
  selectNode(id);
  centerOn(id, true);
}
function selectNode(id, quiet) {
  const G = S.G, p = G.person(id);
  if (!p || !S.cy) return;
  S.tree.selected = id;
  S.cy.$(':selected').unselect(); S.cy.$id(id).select();
  const us = G.unionsOf(id);
  const idx = Math.max(0, us.findIndex((u) => u.id === S.tree.unionCursor));
  const collapsed = S.tree.collapsed.has(id);
  const box = $('#t-sel');
  box.classList.remove('hide');
  box.innerHTML = `<div class="card"><div class="row" style="flex-wrap:nowrap">${avatar(p, 48)}<div class="grow"><b>${esc(fullName(p))}</b><div class="small muted">${esc(lifeSpan(p))}${S.settings.refId && S.settings.refId !== id && G.isActive(S.settings.refId) ? ' · ' + esc(shortRel(S.settings.refId, id).replace('Pour vous : ', '')) : ''}</div></div><button class="icon-btn" id="ts-x" aria-label="Fermer">${I.x}</button></div>
  ${us.length ? `<div class="row" style="margin-top:8px;flex-wrap:nowrap"><button class="icon-btn" id="ts-up" aria-label="Union précédente" ${us.length < 2 ? 'disabled' : ''}>${I.prev}</button><span class="grow small" style="text-align:center">Union ${idx + 1}/${us.length} : <b>${esc(fullName(G.person(G.partnerIn(us[idx], id))))}</b><br><span class="muted">${STATE_SYMBOL[G.unionState(us[idx])]} ${esc(STATE_LABEL[G.unionState(us[idx])])}</span></span><button class="icon-btn" id="ts-un" aria-label="Union suivante" ${us.length < 2 ? 'disabled' : ''}>${I.next}</button></div>` : ''}
  <div class="row" style="margin-top:8px"><button class="btn small primary" data-open="${esc(id)}">Fiche</button><button class="btn small" id="ts-c">${I.center} Centrer ici</button>${G.children(id).length ? `<button class="btn small" id="ts-col">${collapsed ? 'Déplier' : 'Replier'} la descendance</button>` : ''}${us.length ? `<button class="btn small" id="ts-bu">Descendance de cette union</button>` : ''}</div></div>`;
  wireOpenOnce(box);
  $('#ts-x').onclick = () => { hideSel(); S.cy.$(':selected').unselect(); };
  $('#ts-c').onclick = () => { S.tree.focus = id; renderTree(); };
  const col = $('#ts-col'); if (col) col.onclick = () => { if (collapsed) S.tree.collapsed.delete(id); else S.tree.collapsed.add(id); drawTree(false); };
  const step = (d) => { const u = us[(idx + d + us.length) % us.length]; S.tree.unionCursor = u.id; highlightUnion(u.id); selectNode(id, true); };
  const up = $('#ts-up'); if (up) up.onclick = () => step(-1);
  const un = $('#ts-un'); if (un) un.onclick = () => step(1);
  const bu = $('#ts-bu'); if (bu) bu.onclick = () => { S.tree.focus = id; S.tree.unionId = us[idx].id; S.settings.tree.mode = 'byUnion'; saveSettings(); renderTree(); };
  if (!quiet && us.length) highlightUnion(us[idx].id, true);
}
function wireOpenOnce(el) { if (!el._wired) { wireOpen(el); el._wired = true; } }
function highlightUnion(uid, soft) {
  if (!S.cy) return;
  const n = S.cy.$id('U:' + uid);
  S.cy.elements().removeClass('faded');
  if (!n.length) return;
  if (!soft) {
    const keep = n.closedNeighborhood().union(n.outgoers());
    S.cy.elements().not(keep).addClass('faded');
    S.cy.animate({ center: { eles: n } }, { duration: 300 });
  }
}
function showUnionSel(uid) {
  const G = S.G, u = G.unions.get(uid);
  if (!u) return;
  const [a, b] = u.partners.map((x) => G.person(x));
  const kids = G.childrenOfUnion(u);
  const box = $('#t-sel'); box.classList.remove('hide');
  box.innerHTML = `<div class="card"><div class="row"><b class="grow">${STATE_SYMBOL[G.unionState(u)]} ${esc(fullName(a))} et ${esc(fullName(b))}</b><button class="icon-btn" id="ts-x" aria-label="Fermer">${I.x}</button></div><p class="small" style="margin:4px 0">${esc(C.unionDescription(u))}${G.unionIsConsanguine(u) ? ' · union entre apparentés' : ''}</p><p class="small muted" style="margin:0 0 8px">${kids.length} enfant(s) de cette union</p><div class="row"><button class="btn small primary" id="ts-ue">${I.edit} Modifier l’union</button><button class="btn small" data-open="${esc(a.id)}">${esc(a.givenNames || fullName(a))}</button><button class="btn small" data-open="${esc(b.id)}">${esc(b.givenNames || fullName(b))}</button></div></div>`;
  wireOpenOnce(box);
  $('#ts-x').onclick = hideSel;
  $('#ts-ue').onclick = () => openUnionForm(uid);
  highlightUnion(uid);
}
function hideSel() { const b = $('#t-sel'); if (b) b.classList.add('hide'); }
document.addEventListener('fullscreenchange', () => setTimeout(() => S.cy && S.cy.resize(), 100));

/* =========================================================== membres */
function branchSets() {
  const G = S.G, ref = S.settings.refId;
  if (!ref || !G.isActive(ref)) return null;
  const side = (par) => { const set = new Set(); if (!par) return set; const anc = [par.id, ...G.ancestors(par.id).keys()]; for (const a of anc) { set.add(a); for (const d of G.descendants(a).keys()) set.add(d); } return set; };
  return { pat: side(G.father(ref)), mat: side(G.mother(ref)) };
}
function renderMembers() {
  const m = S.members, G = S.G;
  const gens = G.generations();
  const maxGen = Math.max(0, ...gens.values());
  const surnames = {};
  for (const p of G.activePersons()) if (p.surname) surnames[p.surname] = (surnames[p.surname] || 0) + 1;
  const topSurnames = Object.entries(surnames).sort((a, b) => b[1] - a[1]).slice(0, 30);
  main.innerHTML = `<h1>Membres</h1>
  <div class="card" style="padding:12px"><label for="m-q" class="sr">Rechercher</label><input id="m-q" type="search" placeholder="Rechercher un nom, un surnom…" value="${esc(m.q)}" autocomplete="off">
  <details style="margin-top:6px"><summary>Trier et filtrer</summary><div class="grid2">
    <div><label for="m-sort">Trier par</label><select id="m-sort">${[['name', 'Nom'], ['given', 'Prénom'], ['birth', 'Année de naissance'], ['gen', 'Génération'], ['recent', 'Modifiés récemment']].map(([k, v]) => `<option value="${k}" ${m.sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label for="m-sex">Sexe</label><select id="m-sex"><option value="">Tous</option>${Object.entries(C.SEX_LABEL).map(([k, v]) => `<option value="${k}" ${m.sex === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label for="m-status">Statut de vie</label><select id="m-status"><option value="">Tous</option><option value="alive" ${m.status === 'alive' ? 'selected' : ''}>Vivant·e</option><option value="deceased" ${m.status === 'deceased' ? 'selected' : ''}>Décédé·e</option><option value="unknown" ${m.status === 'unknown' ? 'selected' : ''}>Inconnu</option></select></div>
    <div><label for="m-gen">Génération</label><select id="m-gen"><option value="">Toutes</option>${Array.from({ length: maxGen + 1 }, (_, i) => `<option value="${i}" ${m.gen === String(i) ? 'selected' : ''}>Génération ${i + 1}</option>`).join('')}</select></div>
    <div><label for="m-branch">Branche familiale</label><select id="m-branch"><option value="">Toutes</option>${S.settings.refId ? `<option value="pat" ${m.branch === 'pat' ? 'selected' : ''}>Côté paternel (par rapport à moi)</option><option value="mat" ${m.branch === 'mat' ? 'selected' : ''}>Côté maternel (par rapport à moi)</option>` : ''}${topSurnames.map(([sn, n]) => `<option value="sn:${esc(sn)}" ${m.branch === 'sn:' + sn ? 'selected' : ''}>Nom ${esc(sn)} (${n})</option>`).join('')}</select></div>
    <div><label>Née entre</label><div class="row" style="flex-wrap:nowrap"><input id="m-from" inputmode="numeric" placeholder="1900" value="${esc(m.from)}" aria-label="Année minimale"><input id="m-to" inputmode="numeric" placeholder="2025" value="${esc(m.to)}" aria-label="Année maximale"></div></div>
  </div></details></div>
  <div id="memberList" class="plist" style="margin-top:12px">${memberListHtml()}</div>`;
  const upd = () => { $('#memberList').innerHTML = memberListHtml(); };
  $('#m-q').oninput = (e) => { m.q = e.target.value; m.limit = 120; upd(); };
  for (const k of ['sort', 'sex', 'status', 'gen', 'branch', 'from', 'to']) $('#m-' + k).addEventListener(k === 'from' || k === 'to' ? 'input' : 'change', (e) => { m[k] = e.target.value; m.limit = 120; upd(); });
  $('#memberList').addEventListener('click', (e) => { if (e.target.id === 'm-more') { m.limit += 200; upd(); } });
}
function memberListHtml() {
  const m = S.members, G = S.G, gens = G.generations();
  let list;
  if (m.q.trim()) list = G.search(m.q, { limit: 1000, min: 0.6 }).map((r) => r.person);
  else list = G.activePersons();
  const bs = m.branch === 'pat' || m.branch === 'mat' ? branchSets() : null;
  list = list.filter((p) => (!m.sex || p.sex === m.sex) && (!m.status || (p.status || 'unknown') === m.status) && (m.gen === '' || String(gens.get(p.id)) === m.gen)
    && (!m.branch || (m.branch.startsWith('sn:') ? p.surname === m.branch.slice(3) : bs && bs[m.branch].has(p.id)))
    && (!m.from || (yearOf(p.birth && p.birth.date) || -1) >= +m.from) && (!m.to || (yearOf(p.birth && p.birth.date) || 1e9) <= +m.to));
  const cmp = {
    name: (a, b) => (a.surname || '').localeCompare(b.surname || '', 'fr') || (a.givenNames || '').localeCompare(b.givenNames || '', 'fr'),
    given: (a, b) => fullName(a).localeCompare(fullName(b), 'fr'),
    birth: (a, b) => (dateKey(a.birth && a.birth.date) || 9999) - (dateKey(b.birth && b.birth.date) || 9999),
    gen: (a, b) => gens.get(a.id) - gens.get(b.id) || (dateKey(a.birth && a.birth.date) || 9999) - (dateKey(b.birth && b.birth.date) || 9999),
    recent: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  }[m.sort];
  if (!m.q.trim() || m.sort !== 'name') list.sort(cmp);
  if (!list.length) return `<div class="empty">${G.activePersons().length ? 'Aucun membre ne correspond.' : 'Aucun membre pour l’instant.'}</div>`;
  return `<p class="small muted" style="margin:0">${list.length} membre${list.length > 1 ? 's' : ''}</p>` + list.slice(0, m.limit).map((p) => personItem(p, [lifeSpan(p), 'génération ' + (gens.get(p.id) + 1), S.G.parents(p.id).length ? C.g(p, 'fils', 'fille', 'enfant') + ' de ' + S.G.parents(p.id).map((x) => fullName(S.G.person(x))).join(' et ') : ''].filter(Boolean).join(' · '))).join('') + (list.length > m.limit ? `<button class="btn" id="m-more">Afficher plus (${list.length - m.limit})</button>` : '');
}

/* =========================================================== chronologie et statistiques */
const EV = { birth: ['Naissances', 'current'], union: ['Mariages et unions', 'current'], remarriage: ['Remariages', 'current'], divorce: ['Divorces', 'divorce'], separation: ['Séparations', 'separation'], death: ['Décès', 'deceased'] };
function renderChrono() {
  const ch = S.chrono;
  main.innerHTML = `<h1>${ch.tab === 'events' ? 'Chronologie' : 'Statistiques'}</h1><div class="seg" role="group" aria-label="Section"><button aria-pressed="${ch.tab === 'events'}" data-tab="events">Chronologie</button><button aria-pressed="${ch.tab === 'stats'}" data-tab="stats">Statistiques</button></div><div id="chronoBody" style="margin-top:14px"></div>`;
  $$('[data-tab]').forEach((b) => (b.onclick = () => { ch.tab = b.dataset.tab; renderChrono(); }));
  if (ch.tab === 'events') renderEvents(); else renderStats();
}
function renderEvents() {
  const ch = S.chrono, body = $('#chronoBody');
  const all = S.G.timeline();
  const ev = all.filter((e) => ch.types.has(e.type));
  let decade = null;
  const items = ev.map((e) => {
    const d = Math.floor(yearOf(e.date) / 10) * 10;
    const head = d !== decade ? (decade = d, `</ul><div class="decade">Années ${d}</div><ul class="tl">`) : '';
    return head + `<li style="--ev:${colorOf(EV[e.type][1])}"><span class="when">${esc(formatDate(e.date, e.qual))}${e.place ? ' · ' + esc(e.place) : ''}</span><br>${esc(e.label)}<div class="chips" style="margin-top:4px">${e.persons.map((x) => chip(x)).join('')}</div></li>`;
  }).join('');
  body.innerHTML = `<div class="chips" role="group" aria-label="Types d’événements">${Object.entries(EV).map(([k, [l]]) => `<button class="chip plain" aria-pressed="${ch.types.has(k)}" data-ev="${k}">${l} (${all.filter((e) => e.type === k).length})</button>`).join('')}</div>${ev.length ? `<ul class="tl">${items}</ul>` : '<div class="empty">Aucun événement daté. Ajoutez des dates de naissance, d’union ou de décès dans les fiches.</div>'}`;
  $$('[data-ev]', body).forEach((b) => (b.onclick = () => { const k = b.dataset.ev; if (ch.types.has(k)) ch.types.delete(k); else ch.types.add(k); renderEvents(); }));
}
function renderStats() {
  const G = S.G, st = G.stats(), body = $('#chronoBody');
  const gens = G.generations();
  const perGen = new Map();
  for (const v of gens.values()) perGen.set(v, (perGen.get(v) || 0) + 1);
  const maxG = Math.max(1, ...perGen.values());
  const sn = {};
  for (const p of G.activePersons()) if (p.surname) sn[p.surname] = (sn[p.surname] || 0) + 1;
  const topSn = Object.entries(sn).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxSn = Math.max(1, ...topSn.map((x) => x[1]));
  const ps = G.activePersons();
  const withKids = ps.filter((p) => G.children(p.id).length);
  const avgKids = withKids.length ? (withKids.reduce((a, p) => a + G.children(p.id).length, 0) / withKids.length).toFixed(1) : '–';
  const multi = ps.filter((p) => G.unionsOf(p.id).length > 1).length;
  body.innerHTML = `<div class="stats">${[['Membres', st.persons], ['Générations', st.generations], ['Vivants', st.alive], ['Décédés', st.deceased], ['Statut inconnu', st.unknown], ['Hommes', st.men], ['Femmes', st.women], ['Unions', st.unions], ['Unions actuelles', st.currentUnions], ['Divorces', st.divorces], ['Personnes à plusieurs unions', multi], ['Unions entre apparentés', st.consanguineUnions], ['Enfants par parent (moy.)', avgKids], ['Photos', st.photos]].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
  <section class="card"><h3>Membres par génération</h3><div class="bars">${[...perGen.keys()].sort((a, b) => a - b).map((g) => `<div class="bar"><span>Génération ${g + 1}</span><div><i style="width:${(perGen.get(g) / maxG) * 100}%"></i></div><b>${perGen.get(g)}</b></div>`).join('')}</div></section>
  <section class="card"><h3>Noms de famille les plus présents</h3><div class="bars">${topSn.map(([n, c]) => `<div class="bar"><span>${esc(n)}</span><div><i style="width:${(c / maxSn) * 100}%"></i></div><b>${c}</b></div>`).join('') || '<p class="muted">Aucun nom renseigné.</p>'}</div></section>`;
}

/* =========================================================== paramètres */
function renderSettings() {
  const st = S.settings, G = S.G;
  const ref = st.refId && G.isActive(st.refId) ? G.person(st.refId) : null;
  const colorRows = [['current', 'Mariage actuel'], ['divorce', 'Divorce'], ['death', 'Union terminée par un décès'], ['separation', 'Séparation'], ['filiation', 'Filiation'], ['alive', 'Personne vivante'], ['deceased', 'Personne décédée'], ['unknown', 'Statut inconnu']];
  main.innerHTML = `<h1>Paramètres</h1>
  ${S.sb ? `<section class="card stack"><h2>Compte</h2><p class="small">Connecté·e en tant que <b>${esc(S.user.email || '')}</b></p><div class="row"><button class="btn" id="s-pass">Changer le mot de passe</button><button class="btn" id="s-out">Se déconnecter</button></div></section>` : ''}
  <section class="card stack"><h2>Profil</h2>
    <div><label>Personne de référence (moi)</label><div class="row">${ref ? chip(ref.id) : '<span class="muted">Non définie</span>'}<button class="btn small" id="s-ref">Choisir</button></div></div>
    <div><label for="s-fam">Nom de la famille (titre de l’application)</label><input id="s-fam" value="${esc(st.familyName)}" placeholder="ex. Diallo"></div>
  </section>
  <section class="card stack"><h2>Apparence</h2>
    <div class="seg" role="group" aria-label="Thème">${[['auto', 'Automatique'], ['light', 'Clair'], ['dark', 'Sombre']].map(([k, l]) => `<button data-theme-btn="${k}" aria-pressed="${st.theme === k}">${l}</button>`).join('')}</div>
    <div><h3 style="margin-top:12px">Couleurs des relations et des statuts</h3><div class="colors">${colorRows.map(([k, l]) => `<label><input type="color" data-color="${k}" value="${esc(st.colors[k])}"> ${l}</label>`).join('')}</div><button class="btn small" id="s-reset-col" style="margin-top:8px">Couleurs par défaut</button></div>
  </section>
  <section class="card stack"><h2>Sauvegarde et confidentialité</h2>
    <p class="small" id="syncDetail">${esc(syncSentence())}</p>
    <p class="small muted">L’arbre n’est jamais public : il est privé à votre compte. Les fichiers exportés contiennent toutes vos données et photos, gardez-les en lieu sûr.</p>
    <div class="row"><button class="btn primary" id="s-exp">${I.dl} Sauvegarde complète (JSON avec photos)</button><button class="btn" id="s-imp">${I.ul} Restaurer une sauvegarde</button></div>
    <div class="row"><button class="btn" id="s-ged">${I.dl} Exporter en GEDCOM</button><button class="btn" id="s-gedi">${I.ul} Importer un GEDCOM</button></div>
    <p class="small muted">${S.local.available ? (S.local.persisted ? 'Stockage persistant accordé par le navigateur.' : 'Stockage local actif.') : 'Stockage local indisponible.'}</p>
  </section>
  <section class="card stack"><h2>Outils</h2><div class="actions">
    <button class="action" id="s-dup">${I.dup}<span>Doublons et fusion</span></button><button class="action" id="s-chk">${I.check}<span>Vérifier la cohérence</span></button>
    <button class="action" id="s-hist">${I.hist}<span>Historique</span></button><button class="action" id="s-trash">${I.trash}<span>Corbeille (${G.trash().length})</span></button></div></section>
  <section class="card stack"><h2>Données d’exemple</h2><p class="small muted">Une famille fictive qui couvre les cas complexes : polygamie, cousins mariés, divorces et remariages, homonymes, demi-frères.</p><div class="row"><button class="btn" id="s-demo">Ajouter la famille d’exemple</button>${[...G.persons.values()].some((p) => p.demo && !p.deletedAt) ? '<button class="btn danger" id="s-undemo">Retirer la famille d’exemple</button>' : ''}<button class="btn" id="s-big">Générer 400 personnes fictives (test)</button></div></section>
  <section class="card stack"><h2>Installer l’application</h2><p class="small">Sur iPhone : ouvrez l’application dans Safari, touchez le bouton Partager puis « Sur l’écran d’accueil ». Sur Android : menu ⋮ puis « Installer l’application ». Sur ordinateur : icône d’installation dans la barre d’adresse de Chrome ou Edge. </p></section>
  <section class="card stack"><h2>Zone sensible</h2><button class="btn danger" id="s-wipe">Tout effacer (appareil et compte)</button></section>`;
  if (S.sb) {
    $('#s-out').onclick = async () => { if (await confirmDialog('Se déconnecter ?', 'Vos données restent dans votre compte. Sur cet appareil, elles restent en cache pour la prochaine connexion.', 'Se déconnecter')) await S.sb.auth.signOut(); };
    $('#s-pass').onclick = () => renderAuth('newpass', true);
  }
  $('#s-ref').onclick = () => pickPerson({ title: 'Qui êtes-vous ?', onPick: (id) => { st.refId = id; saveSettings(); renderSettings(); } });
  $('#s-fam').onchange = (e) => { st.familyName = e.target.value.trim(); saveSettings(); applyTheme(); };
  $$('[data-theme-btn]').forEach((b) => (b.onclick = () => { st.theme = b.dataset.themeBtn; saveSettings(); applyTheme(); renderSettings(); }));
  $$('[data-color]').forEach((i) => (i.onchange = () => { st.colors[i.dataset.color] = i.value; saveSettings(); applyTheme(); }));
  $('#s-reset-col').onclick = () => { st.colors = Object.assign({}, DEFAULT_COLORS); saveSettings(); applyTheme(); renderSettings(); };
  $('#s-exp').onclick = exportJson;
  $('#s-imp').onclick = () => importJsonFlow();
  $('#s-ged').onclick = exportGed;
  $('#s-gedi').onclick = importGedFlow;
  $('#s-dup').onclick = openDuplicates; $('#s-chk').onclick = openConsistency; $('#s-hist').onclick = openHistory; $('#s-trash').onclick = openTrash;
  $('#s-demo').onclick = loadDemo;
  const ud = $('#s-undemo'); if (ud) ud.onclick = async () => {
    if (!(await confirmDialog('Retirer la famille d’exemple ?', 'Toutes les fiches, unions et filiations de l’exemple seront supprimées. Vos propres données sont conservées (y compris les liens que vous auriez ajoutés vers ces personnes, qui seront retirés).', 'Retirer', true))) return;
    const ops = [];
    for (const s of C.STORES) for (const r of S.G[s].values()) {
      const demoP = (pid) => { const p = S.G.person(pid); return p && p.demo; };
      const isDemo = r.demo || (s === 'filiations' && (demoP(r.parent) || demoP(r.child))) || (s === 'unions' && r.partners.some(demoP));
      if (isDemo) ops.push({ store: s, id: r.id, before: C.clone(r), after: null });
    }
    if (st.refId && demoP2(st.refId)) { st.refId = null; saveSettings(); }
    S.G._commit('Retrait de la famille d’exemple', ops); toast('Famille d’exemple retirée', true);
    function demoP2(pid) { const p = S.G.persons.get(pid); return p && p.demo; }
  };
  $('#s-big').onclick = async () => {
    if (!(await confirmDialog('Générer 400 personnes fictives ?', 'Utile pour tester la fluidité de l’arbre. Elles seront marquées comme données d’exemple et retirables d’un geste.', 'Générer'))) return;
    const tmp = new C.FamilyGraph(); DEMO.buildLarge(tmp, 400, Date.now() % 1000);
    const snap = tmp.snapshot(), ops = [];
    for (const s of C.STORES) for (const r of snap[s]) ops.push({ store: s, id: r.id, before: null, after: Object.assign(r, { demo: true }) });
    S.G._commit('Génération de 400 personnes fictives', ops); toast('400 personnes générées', true);
  };
  $('#s-wipe').onclick = async () => {
    if (!(await confirmDialog('Tout effacer ?', 'Toutes les personnes, unions, filiations et photos seront supprimées sur cet appareil et dans votre sauvegarde en ligne. Exportez d’abord une sauvegarde complète si vous souhaitez pouvoir revenir en arrière.', 'Tout effacer', true))) return;
    if (!(await confirmDialog('Confirmer une seconde fois', 'Cette action est irréversible après la fermeture de l’application.', 'Oui, tout effacer', true))) return;
    S.G.replaceAll({ format: 'genealogie-familiale', schemaVersion: C.SCHEMA_VERSION, persons: [], unions: [], filiations: [], photos: [] }, 'Effacement complet');
    st.refId = null; saveSettings(); toast('Toutes les données ont été effacées', true);
  };
  $$('[data-theme-btn]').forEach((b) => b.setAttribute('aria-pressed', String(st.theme === b.dataset.themeBtn)));
}

/* =========================================================== export / import */
const stamp = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
async function saveFile(filename, text, mime) {
  if (S.downloads) {
    try { await S.downloads.save({ filename, data: new Blob([text], { type: mime }) }); toast('Fichier enregistré : ' + filename); return true; } catch (e) {
      if (e && e.code === 'declined') { toast('Enregistrement annulé'); return false; }
      if (e && e.code === 'rate_limited') { toast('Une demande d’enregistrement est déjà ouverte'); return false; }
    }
  }
  try {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('Téléchargement lancé : ' + filename); return true;
  } catch (e) { toast('Téléchargement impossible ici'); return false; }
}
function exportJson() {
  const data = S.G.exportJSON({ settings: S.settings, history: S.history.slice(0, 1000) });
  const n = data.persons.filter((p) => !p.deletedAt).length;
  saveFile('genealogie-sauvegarde-' + stamp() + '.json', JSON.stringify(data), 'application/json').then((ok) => { if (ok) { S.settings.lastExport = new Date().toISOString(); saveSettings(); } });
  toast('Préparation de la sauvegarde : ' + n + ' personnes, ' + data.photos.length + ' photos');
}
function pickFile(accept) {
  return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });
}
const readText = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(f); });
async function importJsonFlow() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  let obj, counts;
  try { obj = JSON.parse(await readText(f)); counts = C.FamilyGraph.validateImport(obj); } catch (e) { toast('Import impossible : ' + e.message); return; }
  const cur = S.G.activePersons().length;
  if (!(await confirmDialog('Restaurer cette sauvegarde ?', `La sauvegarde contient ${counts.persons} personne(s), ${counts.unions} union(s), ${counts.filiations} filiation(s) et ${counts.photos} photo(s).${cur ? ` Elle remplacera les ${cur} personne(s) actuelle(s). Vous pourrez annuler juste après.` : ''}`, 'Restaurer'))) return;
  if (act(() => S.G.replaceAll(obj, 'Restauration de ' + f.name), null)) {
    if (obj.settings) { S.settings = mergeSettings(Object.assign({}, obj.settings)); saveSettings(); applyTheme(); }
    if (Array.isArray(obj.history)) { for (const h of obj.history) S.local.writeOps([], h).catch(() => {}); S.history = [...S.history, ...obj.history].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 1000); }
    toast('Sauvegarde restaurée', true); render();
  }
}
async function exportGed() {
  const { text, losses } = GED.exportGedcom(S.G);
  const s = openSheet({ title: 'Export GEDCOM', body: `<p>Le format GEDCOM est lisible par la plupart des logiciels de généalogie. Certaines informations ne peuvent pas y être conservées :</p><ul class="small">${losses.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p class="small muted">Pour une sauvegarde sans aucune perte, utilisez la sauvegarde complète JSON.</p>`, foot: `<button class="btn" data-close>Fermer</button><button class="btn primary" id="g-dl">${I.dl} Enregistrer le fichier .ged</button>` });
  $('#g-dl', s.el).onclick = async () => {
    // .ged n'est pas dans la liste autorisée par la page hébergée : on passe par .txt si nécessaire
    let ok = false;
    if (S.downloads) { ok = await saveFile('genealogie-' + stamp() + '.ged.txt', text, 'text/plain'); if (ok) toast('Fichier enregistré : renommez-le en .ged si votre logiciel le demande'); }
    else ok = await saveFile('genealogie-' + stamp() + '.ged', text, 'text/plain');
    if (ok) s.close();
  };
}
async function importGedFlow() {
  const f = await pickFile('.ged,.gedcom,.txt,text/plain');
  if (!f) return;
  let res;
  try { res = GED.importGedcom(await readText(f)); } catch (e) { toast('GEDCOM illisible : ' + e.message); return; }
  const s = openSheet({ title: 'Import GEDCOM', body: `<p>${res.counts.persons} personne(s), ${res.counts.unions} union(s), ${res.counts.filiations} filiation(s) trouvées.</p>${res.warnings.length ? `<div class="notice"><b>À savoir :</b><ul class="small">${res.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}<p class="small muted">Les personnes importées sont ajoutées comme nouvelles fiches, sans aucune fusion automatique. Utilisez ensuite l’outil « Doublons » pour rapprocher les fiches qui existaient déjà.</p><p class="err" id="gi-err"></p>`, foot: '<button class="btn" data-close>Annuler</button><button class="btn primary" id="gi-ok">Ajouter à l’arbre</button>' });
  $('#gi-ok', s.el).onclick = () => {
    const tmp = new C.FamilyGraph(res.snapshot);
    const cyc = tmp.findCycle();
    if (cyc) { $('#gi-err', s.el).textContent = 'Le fichier contient un cycle de filiation autour de ' + fullName(tmp.person(cyc)) + '.'; return; }
    const ops = [];
    for (const st of ['persons', 'unions', 'filiations']) for (const r of res.snapshot[st]) ops.push({ store: st, id: r.id, before: null, after: r });
    S.G._commit('Import GEDCOM : ' + f.name, ops);
    s.close(); toast(res.counts.persons + ' personnes importées', true);
  };
}

/* =========================================================== connexion */
function renderAuth(mode, inSheet) {
  const titles = { login: 'Connexion', signup: 'Créer un compte', reset: 'Mot de passe oublié', newpass: 'Nouveau mot de passe' };
  const html = `<form id="au" class="stack" novalidate>
    ${mode !== 'newpass' ? `<div><label for="au-mail">Adresse e-mail</label><input id="au-mail" type="email" autocomplete="email" required></div>` : ''}
    ${mode !== 'reset' ? `<div><label for="au-pw">${mode === 'newpass' ? 'Nouveau mot de passe (8 caractères minimum)' : 'Mot de passe'}</label><input id="au-pw" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="8" required></div>` : ''}
    <p class="err" id="au-err" role="alert"></p><p class="small" id="au-ok" style="color:var(--ok)"></p>
    <button class="btn primary" type="submit">${{ login: 'Se connecter', signup: 'Créer mon compte', reset: 'Recevoir un lien', newpass: 'Enregistrer' }[mode]}</button>
    ${inSheet ? '' : `<div class="row small">${mode !== 'login' ? '<a href="#" data-m="login">J’ai déjà un compte</a>' : (CFG.allowSignup === false ? '' : '<a href="#" data-m="signup">Créer un compte</a>') + '<a href="#" data-m="reset">Mot de passe oublié</a>'}</div>`}
  </form>`;
  let root;
  if (inSheet) root = openSheet({ title: titles[mode], cls: 'dialog', body: html }).el;
  else {
    document.body.classList.add('auth');
    main.classList.remove('full');
    main.innerHTML = `<div class="hero" style="max-width:460px;margin:6vh auto 0"><div><h1 style="margin-bottom:6px">Ngèyeen</h1><p style="margin:0">L’arbre de votre famille, privé et synchronisé entre vos appareils.</p></div>${heroDeco()}</div><div class="card" style="max-width:460px;margin:14px auto"><h2>${titles[mode]}</h2>${html}</div>`;
    root = main;
  }
  $$('[data-m]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); renderAuth(a.dataset.m); }));
  $('#au', root).onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#au-err', root), ok = $('#au-ok', root);
    err.textContent = ''; ok.textContent = '';
    const mail = $('#au-mail', root) ? $('#au-mail', root).value.trim() : '', pw = $('#au-pw', root) ? $('#au-pw', root).value : '';
    if (mode !== 'newpass' && !/^\S+@\S+\.\S+$/.test(mail)) { err.textContent = 'Adresse e-mail invalide.'; return; }
    if ((mode === 'signup' || mode === 'newpass') && pw.length < 8) { err.textContent = 'Le mot de passe doit contenir au moins 8 caractères.'; return; }
    const redirect = location.origin + location.pathname;
    let res;
    try {
      if (mode === 'login') res = await S.sb.auth.signInWithPassword({ email: mail, password: pw });
      else if (mode === 'signup') res = await S.sb.auth.signUp({ email: mail, password: pw, options: { emailRedirectTo: redirect } });
      else if (mode === 'reset') res = await S.sb.auth.resetPasswordForEmail(mail, { redirectTo: redirect });
      else res = await S.sb.auth.updateUser({ password: pw });
    } catch (x) { err.textContent = 'Connexion au serveur impossible. Vérifiez votre connexion Internet.'; return; }
    if (res.error) { err.textContent = authError(res.error); return; }
    if (mode === 'signup' && !res.data.session) ok.textContent = 'Compte créé. Ouvrez le lien reçu par e-mail pour l’activer.';
    if (mode === 'reset') ok.textContent = 'Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé.';
    if (mode === 'newpass') { ok.textContent = 'Mot de passe modifié.'; if (inSheet) setTimeout(closeAllSheets, 900); else setTimeout(() => location.replace(redirect), 900); }
  };
}
function authError(e) {
  const m = (e.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'E-mail ou mot de passe incorrect.';
  if (m.includes('not confirmed')) return 'Adresse e-mail pas encore confirmée : ouvrez le lien reçu par e-mail.';
  if (m.includes('already registered')) return 'Un compte existe déjà avec cette adresse.';
  if (m.includes('rate limit')) return 'Trop de tentatives, réessayez dans quelques minutes.';
  if (m.includes('password')) return 'Mot de passe refusé : choisissez-en un plus long ou moins courant.';
  return 'Erreur : ' + e.message;
}

/* =========================================================== service worker (hors claude.ai) */
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window.self) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot().catch((e) => { console.error(e); main.innerHTML = '<div class="card"><h2>Erreur au démarrage</h2><p>' + esc(e.message) + '</p></div>'; });
}
