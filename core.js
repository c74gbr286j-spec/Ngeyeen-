/* Généalogie — cœur du modèle de données en graphe.
 * Personnes, unions et filiations sont trois collections indépendantes.
 * Toutes les relations dérivées (frères, demi-frères, cousins…) sont calculées.
 * Aucune dépendance : fonctionne dans le navigateur et sous Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GenCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const STORES = ['persons', 'unions', 'filiations', 'photos'];

  /* ---------- utilitaires ---------- */
  function uid(prefix) {
    let s = '';
    const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    const bytes = new Uint8Array(10);
    if (c) c.getRandomValues(bytes); else for (let i = 0; i < 10; i++) bytes[i] = Math.floor(Math.random() * 256);
    for (const b of bytes) s += (b % 36).toString(36);
    return prefix + '_' + Date.now().toString(36) + s;
  }
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const nowIso = () => new Date().toISOString();

  class GenError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  /* ---------- dates généalogiques partielles ---------- */
  // Stockage : "AAAA", "AAAA-MM" ou "AAAA-MM-JJ" + qualificatif facultatif (vers, avant, après)
  const QUALS = { vers: 'vers', env: 'vers', environ: 'vers', 'ca': 'vers', avant: 'avant', av: 'avant', 'après': 'après', apres: 'après', ap: 'après' };
  function parseDateInput(text) {
    if (text == null) return { date: '', qual: '' };
    let t = String(text).trim().toLowerCase();
    if (!t) return { date: '', qual: '' };
    let qual = '';
    const m0 = t.match(/^(vers|env\.?|environ|ca\.?|avant|av\.?|après|apres|ap\.?)\s+/);
    if (m0) { qual = QUALS[m0[1].replace('.', '')] || ''; t = t.slice(m0[0].length); }
    let m;
    if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return mk(m[1], m[2], m[3]);
    if ((m = t.match(/^(\d{4})-(\d{1,2})$/))) return mk(m[1], m[2]);
    if ((m = t.match(/^(\d{1,2})[\/.\- ](\d{1,2})[\/.\- ](\d{4})$/))) return mk(m[3], m[2], m[1]);
    if ((m = t.match(/^(\d{1,2})[\/.\- ](\d{4})$/))) return mk(m[2], m[1]);
    if ((m = t.match(/^(\d{4})$/))) return mk(m[1]);
    const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if ((m = t.match(/^(?:(\d{1,2})(?:er)?\s+)?([a-zéû]+)\s+(\d{4})$/))) {
      const mi = months.findIndex((x) => norm(x).startsWith(norm(m[2]).slice(0, 3)));
      if (mi >= 0) return m[1] ? mk(m[3], mi + 1, m[1]) : mk(m[3], mi + 1);
    }
    throw new GenError('date', 'Date non reconnue : « ' + text + ' ». Exemples : 1950, 03/1950, 12/03/1950, vers 1950.');
    function mk(y, mo, d) {
      const Y = +y, M = mo == null ? null : +mo, D = d == null ? null : +d;
      if (M != null && (M < 1 || M > 12)) throw new GenError('date', 'Mois invalide dans « ' + text + ' ».');
      if (D != null) {
        const dim = new Date(Y, M, 0).getDate();
        if (D < 1 || D > dim) throw new GenError('date', 'Jour invalide dans « ' + text + ' ».');
      }
      let s = String(Y).padStart(4, '0');
      if (M != null) s += '-' + String(M).padStart(2, '0');
      if (D != null) s += '-' + String(D).padStart(2, '0');
      return { date: s, qual };
    }
  }
  const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function formatDate(date, qual) {
    if (!date) return '';
    const [y, m, d] = date.split('-');
    let s = y;
    if (m) s = MONTHS_FR[+m - 1] + ' ' + y;
    if (d) s = (+d === 1 ? '1er' : String(+d)) + ' ' + s;
    return (qual ? qual + ' ' : '') + s;
  }
  function formatDateInput(date, qual) {
    if (!date) return '';
    const [y, m, d] = date.split('-');
    let s = d ? d + '/' + m + '/' + y : m ? m + '/' + y : y;
    return (qual ? qual + ' ' : '') + s;
  }
  // Clé de tri numérique (année fractionnaire)
  function dateKey(date) {
    if (!date) return null;
    const [y, m, d] = date.split('-').map(Number);
    return y + ((m || 1) - 1) / 12 + ((d || 1) - 1) / 372;
  }
  const yearOf = (date) => (date ? +date.slice(0, 4) : null);

  /* ---------- normalisation et recherche floue ---------- */
  function normalizeText(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[œ]/g, 'oe').replace(/[æ]/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  // Simplification phonétique légère (français / wolof / translittérations courantes)
  function phonetic(tok) {
    let t = tok;
    t = t.replace(/ph/g, 'f').replace(/qu/g, 'k').replace(/q/g, 'k').replace(/ck/g, 'k').replace(/c(?=[aou]|$)/g, 'k')
      .replace(/ou/g, 'u').replace(/w/g, 'u').replace(/y/g, 'i').replace(/ee/g, 'e').replace(/ae/g, 'e').replace(/ai/g, 'e').replace(/ei/g, 'e')
      .replace(/h/g, '').replace(/(.)\1+/g, '$1');
    if (t.length > 3) t = t.replace(/[es]$/, '');
    return t;
  }
  function levenshtein(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // Similarité d'un jeton de requête avec un jeton de nom : 0..1
  function tokenSim(q, n, prefixOk) {
    if (q === n) return 1;
    if (prefixOk && q.length >= 2 && n.startsWith(q)) return 0.92;
    const pq = phonetic(q), pn = phonetic(n);
    if (pq === pn) return 0.9;
    if (prefixOk && pq.length >= 2 && pn.startsWith(pq)) return 0.85;
    const max = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
    if (max) {
      const d = Math.min(levenshtein(q, n, max), levenshtein(pq, pn, max));
      if (d <= max) return 0.8 - 0.1 * d;
    }
    return 0;
  }
  // Score indépendant de l'ordre des mots
  function nameScore(query, nameTokens, prefixLast) {
    const qt = normalizeText(query).split(' ').filter(Boolean);
    if (!qt.length || !nameTokens.length) return 0;
    let total = 0;
    qt.forEach((q, i) => {
      let best = 0;
      for (const n of nameTokens) best = Math.max(best, tokenSim(q, n, prefixLast ? i === qt.length - 1 || q.length >= 3 : false));
      total += best;
    });
    return total / qt.length;
  }

  /* ---------- libellés ---------- */
  const SEX_LABEL = { M: 'Homme', F: 'Femme', X: 'Autre', U: 'Inconnu' };
  const STATUS_LABEL = { alive: 'Vivant·e', deceased: 'Décédé·e', unknown: 'Statut inconnu' };
  const UNION_TYPE_LABEL = { marriage: 'Mariage', religious: 'Mariage religieux', customary: 'Mariage coutumier', civil: 'Union civile', partnership: 'Concubinage', unknown: 'Union' };
  const END_REASON_LABEL = { divorce: 'Divorce', death: 'Décès', separation: 'Séparation', annulment: 'Annulation', other: 'Autre' };
  const FILIATION_KIND_LABEL = { biological: 'Biologique', adoptive: 'Adoption', foster: 'Accueil / tutelle', step: 'Élevé·e par', unknown: 'Non précisée' };

  function fullName(p) {
    if (!p) return '?';
    const n = [p.givenNames, p.surname].filter(Boolean).join(' ').trim();
    return n || p.provisional || 'Sans nom';
  }
  function g(p, m, f, x) { return p && p.sex === 'M' ? m : p && p.sex === 'F' ? f : (x || m + '/' + f); }

  /* ======================================================================
   * Le graphe
   * ==================================================================== */
  class FamilyGraph {
    constructor(snapshot) {
      this.persons = new Map(); this.unions = new Map(); this.filiations = new Map(); this.photos = new Map();
      this.listeners = [];
      this.undoStack = []; this.redoStack = [];
      if (snapshot) this.load(snapshot);
      else this._reindex();
    }
    load(snap) {
      for (const s of STORES) {
        this[s] = new Map();
        for (const r of snap[s] || []) this[s].set(r.id, r);
      }
      this._reindex();
    }
    snapshot(opts) {
      const o = {};
      for (const s of STORES) {
        if (opts && opts.withoutPhotos && s === 'photos') continue;
        o[s] = [...this[s].values()].map(clone);
      }
      return o;
    }
    onChange(fn) { this.listeners.push(fn); }

    /* ----- index ----- */
    _reindex() {
      this._parents = new Map(); this._children = new Map(); this._unionsOf = new Map();
      this._cache = {};
      for (const f of this.filiations.values()) {
        if (f.deletedAt) continue;
        if (!this.isActive(f.parent) || !this.isActive(f.child)) continue;
        push(this._parents, f.child, f); push(this._children, f.parent, f);
      }
      for (const u of this.unions.values()) {
        if (u.deletedAt) continue;
        if (!u.partners.every((id) => this.isActive(id))) continue;
        for (const id of u.partners) push(this._unionsOf, id, u);
      }
      for (const arr of this._unionsOf.values()) arr.sort((a, b) => (dateKey(a.startDate) || 9999) - (dateKey(b.startDate) || 9999) || (a.createdAt || '').localeCompare(b.createdAt || ''));
      function push(m, k, v) { if (!m.has(k)) m.set(k, []); m.get(k).push(v); }
    }
    isActive(id) { const p = this.persons.get(id); return !!p && !p.deletedAt; }
    person(id) { return this.persons.get(id); }
    activePersons() { return [...this.persons.values()].filter((p) => !p.deletedAt); }
    activeUnions() { return [...this.unions.values()].filter((u) => !u.deletedAt && u.partners.every((id) => this.isActive(id))); }
    activeFiliations() { return [...this.filiations.values()].filter((f) => !f.deletedAt && this.isActive(f.parent) && this.isActive(f.child)); }

    /* ----- relations enregistrées ----- */
    parentLinks(id) { return this._parents.get(id) || []; }
    childLinks(id) { return this._children.get(id) || []; }
    parents(id) { return this.parentLinks(id).map((f) => f.parent); }
    bioParents(id) { return this.parentLinks(id).filter((f) => f.kind === 'biological' || f.kind === 'unknown' || !f.kind).map((f) => f.parent); }
    children(id) { return this.childLinks(id).map((f) => f.child); }
    unionsOf(id) { return this._unionsOf.get(id) || []; }
    partnerIn(u, id) { return u.partners[0] === id ? u.partners[1] : u.partners[0]; }
    father(id) { return this.parents(id).map((x) => this.person(x)).find((p) => p.sex === 'M') || null; }
    mother(id) { return this.parents(id).map((x) => this.person(x)).find((p) => p.sex === 'F') || null; }

    /* ----- relations dérivées ----- */
    // Statut affiché d'une union (le statut enregistré n'est jamais modifié automatiquement)
    unionState(u) {
      if (u.status === 'ended') return u.endReason || 'other';
      return 'current';
    }
    partners(id) {
      return this.unionsOf(id).map((u) => ({ union: u, partnerId: this.partnerIn(u, id), state: this.unionState(u) }));
    }
    siblings(id) {
      const myParents = new Set(this.parents(id));
      const full = [], half = [], step = [];
      const seen = new Set([id]);
      const counts = new Map();
      for (const p of myParents) for (const c of this.children(p)) {
        if (c === id) continue;
        if (!counts.has(c)) counts.set(c, []);
        counts.get(c).push(p);
      }
      for (const [c, shared] of counts) {
        seen.add(c);
        const theirParents = new Set(this.parents(c));
        const allShared = (myParents.size >= 2 && shared.length >= 2 && [...myParents].every((p) => theirParents.has(p)))
          || (myParents.size === 1 && theirParents.size === 1);
        if (allShared) full.push({ id: c, via: shared, uncertain: myParents.size === 1 });
        else half.push({ id: c, via: shared });
      }
      // quasi-frères/sœurs : enfants d'un conjoint de mon parent, sans parent commun
      for (const p of myParents) for (const { partnerId } of this.partners(p)) {
        if (myParents.has(partnerId)) continue;
        for (const c of this.children(partnerId)) {
          if (seen.has(c)) continue;
          seen.add(c);
          step.push({ id: c, via: [p, partnerId] });
        }
      }
      return { full, half, step };
    }
    ancestors(id, maxDepth) {
      const out = new Map(); // id -> profondeur minimale
      let frontier = [id], d = 0;
      while (frontier.length && (maxDepth == null || d < maxDepth)) {
        d++;
        const next = [];
        for (const x of frontier) for (const p of this.parents(x)) if (!out.has(p) && p !== id) { out.set(p, d); next.push(p); }
        frontier = next;
      }
      return out;
    }
    descendants(id, maxDepth) {
      const out = new Map();
      let frontier = [id], d = 0;
      while (frontier.length && (maxDepth == null || d < maxDepth)) {
        d++;
        const next = [];
        for (const x of frontier) for (const c of this.children(x)) if (!out.has(c) && c !== id) { out.set(c, d); next.push(c); }
        frontier = next;
      }
      return out;
    }
    // Renvoie l'id d'une personne prise dans un cycle de filiation, ou null
    findCycle() {
      const state = new Map();
      for (const p of this.activePersons()) {
        if (state.get(p.id)) continue;
        const stack = [[p.id, 0]];
        state.set(p.id, 1);
        while (stack.length) {
          const top = stack[stack.length - 1];
          const ch = this.children(top[0]);
          if (top[1] < ch.length) {
            const c = ch[top[1]++];
            const st = state.get(c);
            if (st === 1) return c;
            if (!st) { state.set(c, 1); stack.push([c, 0]); }
          } else { state.set(top[0], 2); stack.pop(); }
        }
      }
      return null;
    }
    isAncestor(a, b) { return this.ancestors(b).has(a); }
    counts(id) {
      const desc = this.descendants(id);
      let children = 0, grand = 0, great = 0;
      for (const d of desc.values()) { if (d === 1) children++; else if (d === 2) grand++; else great++; }
      return { children, grandchildren: grand, laterDescendants: great, descendants: desc.size, unions: this.unionsOf(id).length };
    }
    // Union dont un enfant est issu (deux parents biologiques partenaires)
    unionForChild(childId) {
      const ps = this.parents(childId);
      if (ps.length < 2) return null;
      const child = this.person(childId);
      const bk = child && child.birth ? dateKey(child.birth.date) : null;
      let candidates = [];
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        for (const u of this.unionsOf(ps[i])) if (this.partnerIn(u, ps[i]) === ps[j]) candidates.push(u);
      }
      if (!candidates.length) return null;
      if (bk != null) {
        const fit = candidates.filter((u) => (dateKey(u.startDate) || -Infinity) <= bk + 1);
        if (fit.length) candidates = fit;
        candidates.sort((a, b) => (dateKey(b.startDate) || -Infinity) - (dateKey(a.startDate) || -Infinity));
        return candidates[0];
      }
      return candidates[candidates.length - 1];
    }
    childrenOfUnion(u) {
      const [a, b] = u.partners;
      const ca = new Set(this.children(a));
      return this.children(b).filter((c) => ca.has(c) && this.unionForChild(c) === u);
    }
    // Enfants communs, quelle que soit l'union
    childrenOfCouple(a, b) {
      const ca = new Set(this.children(a));
      return this.children(b).filter((c) => ca.has(c));
    }

    /* ----- générations (0 = plus ancienne) ----- */
    generations(ids) {
      const key = ids ? null : 'gens';
      if (key && this._cache[key]) return this._cache[key];
      const set = ids ? new Set(ids) : new Set(this.activePersons().map((p) => p.id));
      const gen = new Map();
      for (const id of set) gen.set(id, 0);
      const fil = this.activeFiliations().filter((f) => set.has(f.parent) && set.has(f.child));
      const uni = this.activeUnions().filter((u) => set.has(u.partners[0]) && set.has(u.partners[1]));
      // Propagation : enfant ≥ parent+1 ; partenaires alignés.
      for (let it = 0; it < 60; it++) {
        let changed = false;
        for (const f of fil) { const v = gen.get(f.parent) + 1; if (gen.get(f.child) < v) { gen.set(f.child, v); changed = true; } }
        for (const u of uni) {
          const [a, b] = u.partners; const m = Math.max(gen.get(a), gen.get(b));
          if (gen.get(a) !== m || gen.get(b) !== m) {
            // ne pas aligner si cela casserait un lien parent→enfant (union avec un descendant)
            gen.set(a, m); gen.set(b, m); changed = true;
          }
        }
        if (!changed) break;
      }
      // Rapprocher les ancêtres sans parents de leurs enfants
      const parentsOf = new Map(), childrenOf = new Map();
      for (const f of fil) { (parentsOf.get(f.child) || parentsOf.set(f.child, []).get(f.child)).push(f.parent); (childrenOf.get(f.parent) || childrenOf.set(f.parent, []).get(f.parent)).push(f.child); }
      const partnersOf = new Map();
      for (const u of uni) for (const id of u.partners) (partnersOf.get(id) || partnersOf.set(id, []).get(id)).push(this.partnerIn(u, id));
      for (let it = 0; it < 20; it++) {
        let changed = false;
        for (const id of set) {
          if (parentsOf.has(id)) continue;
          const partnerHasParents = (partnersOf.get(id) || []).some((p) => parentsOf.has(p));
          if (partnerHasParents) continue;
          const kids = childrenOf.get(id);
          if (!kids || !kids.length) continue;
          const target = Math.min(...kids.map((k) => gen.get(k))) - 1;
          if (target > gen.get(id)) { gen.set(id, target); for (const p of partnersOf.get(id) || []) if (!parentsOf.has(p) && gen.get(p) < target) gen.set(p, target); changed = true; }
        }
        if (!changed) break;
      }
      // Normalisation par composante
      const min = Math.min(...gen.values());
      if (isFinite(min) && min !== 0) for (const [k, v] of gen) gen.set(k, v - min);
      if (key) this._cache[key] = gen;
      return gen;
    }

    /* ======================================================================
     * Mutations — chaque modification est un « changeset » réversible
     * ==================================================================== */
    _commit(summary, ops, opts) {
      if (!ops.length) return null;
      const at = nowIso();
      for (const op of ops) {
        if (op.after) { op.after.updatedAt = at; if (!op.before) op.after.createdAt = op.after.createdAt || at; }
        this._applyOp(op.store, op.id, op.after);
      }
      this._reindex();
      const change = { id: uid('h'), at, summary, ops };
      if (!(opts && opts.noUndo)) { this.undoStack.push(change); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; }
      this._emit(change);
      return change;
    }
    _applyOp(store, id, after) {
      if (after) this[store].set(id, after); else this[store].delete(id);
    }
    _emit(change) { for (const fn of this.listeners) { try { fn(change); } catch (e) { console.error(e); } } }
    undo() {
      const c = this.undoStack.pop();
      if (!c) return null;
      const at = nowIso();
      const ops = c.ops.slice().reverse().map((op) => ({ store: op.store, id: op.id, before: op.after, after: op.before ? Object.assign(clone(op.before), { updatedAt: at }) : null }));
      for (const op of ops) this._applyOp(op.store, op.id, op.after);
      this._reindex();
      this.redoStack.push(c);
      const change = { id: uid('h'), at, summary: 'Annulation : ' + c.summary, ops, undoOf: c.id };
      this._emit(change);
      return change;
    }
    redo() {
      const c = this.redoStack.pop();
      if (!c) return null;
      const at = nowIso();
      const ops = c.ops.map((op) => ({ store: op.store, id: op.id, before: op.before, after: op.after ? Object.assign(clone(op.after), { updatedAt: at }) : null }));
      for (const op of ops) this._applyOp(op.store, op.id, op.after);
      this._reindex();
      this.undoStack.push(c);
      const change = { id: uid('h'), at, summary: 'Rétablissement : ' + c.summary, ops };
      this._emit(change);
      return change;
    }
    // Application de changements venus d'ailleurs (autre appareil) — pas d'historique
    applyRemote(store, record) {
      const cur = this[store].get(record.id);
      if (cur && (cur.updatedAt || '') >= (record.updatedAt || '')) return false;
      this[store].set(record.id, record);
      this._reindex();
      return true;
    }

    _personOp(p) { return { store: 'persons', id: p.id, before: clone(this.persons.get(p.id)) || null, after: p }; }

    _validatePerson(p) {
      const hasName = [p.givenNames, p.surname, p.provisional].some((x) => x && String(x).trim());
      if (!hasName) throw new GenError('name', 'Indiquez au moins un nom, un prénom ou un identifiant provisoire.');
      if (p.sex && !SEX_LABEL[p.sex]) throw new GenError('sex', 'Sexe invalide.');
      if (p.status && !STATUS_LABEL[p.status]) throw new GenError('status', 'Statut invalide.');
      if (p.status === 'alive' && p.death && (p.death.date || p.death.place)) throw new GenError('status', 'Une personne vivante ne peut pas avoir de date ou de lieu de décès.');
      const b = p.birth && dateKey(p.birth.date), d = p.death && dateKey(p.death.date);
      if (b != null && d != null && d < b) throw new GenError('dates', 'La date de décès précède la date de naissance.');
    }
    createPerson(fields, opts) {
      const p = Object.assign({
        id: uid('p'), givenNames: '', surname: '', birthSurname: '', provisional: '', nicknames: [], sex: 'U', status: 'unknown',
        birth: { date: '', qual: '', place: '' }, death: { date: '', qual: '', place: '' },
        photoId: null, gallery: [], bio: '', notes: '', memories: '',
      }, clone(fields) || {});
      if (!p.status) p.status = 'unknown';
      this._validatePerson(p);
      const ops = [this._personOp(p)];
      if (opts && opts.extraOps) ops.push(...opts.extraOps);
      this._commit((opts && opts.summary) || 'Ajout de ' + fullName(p), ops);
      return p;
    }
    updatePerson(id, patch) {
      const cur = this.persons.get(id);
      if (!cur || cur.deletedAt) throw new GenError('missing', 'Personne introuvable.');
      const next = Object.assign(clone(cur), clone(patch));
      if (next.status === 'alive' && next.death && !next.death.date && !next.death.place) next.death = { date: '', qual: '', place: '' };
      this._validatePerson(next);
      this._commit('Modification de ' + fullName(next), [this._personOp(next)]);
      return next;
    }
    // Suppression douce : la personne et ses liens vont à la corbeille
    deletePerson(id) {
      const cur = this.persons.get(id);
      if (!cur || cur.deletedAt) throw new GenError('missing', 'Personne introuvable.');
      const at = nowIso();
      const ops = [this._personOp(Object.assign(clone(cur), { deletedAt: at }))];
      for (const f of this.filiations.values()) if (!f.deletedAt && (f.parent === id || f.child === id))
        ops.push({ store: 'filiations', id: f.id, before: clone(f), after: Object.assign(clone(f), { deletedAt: at, deletedWith: id }) });
      for (const u of this.unions.values()) if (!u.deletedAt && u.partners.includes(id))
        ops.push({ store: 'unions', id: u.id, before: clone(u), after: Object.assign(clone(u), { deletedAt: at, deletedWith: id }) });
      this._commit('Mise à la corbeille de ' + fullName(cur), ops);
      return ops.length - 1;
    }
    deletionImpact(id) {
      const f = this.filiations && [...this.filiations.values()].filter((x) => !x.deletedAt && (x.parent === id || x.child === id)).length;
      const u = [...this.unions.values()].filter((x) => !x.deletedAt && x.partners.includes(id)).length;
      return { filiations: f, unions: u };
    }
    restorePerson(id) {
      const cur = this.persons.get(id);
      if (!cur || !cur.deletedAt) throw new GenError('missing', 'Cette personne n’est pas dans la corbeille.');
      const next = clone(cur); delete next.deletedAt;
      const ops = [this._personOp(next)];
      for (const store of ['filiations', 'unions']) for (const r of this[store].values()) if (r.deletedWith === id) {
        const n = clone(r); delete n.deletedAt; delete n.deletedWith;
        ops.push({ store, id: r.id, before: clone(r), after: n });
      }
      this._commit('Restauration de ' + fullName(cur), ops);
    }
    purgePerson(id) {
      const cur = this.persons.get(id);
      if (!cur || !cur.deletedAt) throw new GenError('missing', 'Seule une personne dans la corbeille peut être supprimée définitivement.');
      const ops = [{ store: 'persons', id, before: clone(cur), after: null }];
      for (const store of ['filiations', 'unions']) for (const r of this[store].values()) {
        const involved = store === 'filiations' ? (r.parent === id || r.child === id) : r.partners.includes(id);
        if (involved) ops.push({ store, id: r.id, before: clone(r), after: null });
      }
      const photoIds = new Set([cur.photoId, ...(cur.gallery || [])].filter(Boolean));
      for (const pid of photoIds) if (this.photos.has(pid) && !this._photoUsedElsewhere(pid, id)) ops.push({ store: 'photos', id: pid, before: clone(this.photos.get(pid)), after: null });
      this._commit('Suppression définitive de ' + fullName(cur), ops);
    }
    _photoUsedElsewhere(pid, exceptId) {
      for (const p of this.persons.values()) if (p.id !== exceptId && (p.photoId === pid || (p.gallery || []).includes(pid))) return true;
      return false;
    }
    trash() {
      return [...this.persons.values()].filter((p) => p.deletedAt).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    }

    /* ----- photos ----- */
    addPhoto(dataUrl, meta) {
      const ph = Object.assign({ id: uid('ph'), dataUrl, caption: '', date: '' }, meta || {});
      return { photo: ph, op: { store: 'photos', id: ph.id, before: null, after: ph } };
    }
    setProfilePhoto(personId, dataUrl, thumbUrl) {
      const cur = this.persons.get(personId);
      const { photo, op } = this.addPhoto(dataUrl, { thumb: thumbUrl || '' });
      const next = clone(cur); next.photoId = photo.id;
      const ops = [op, this._personOp(next)];
      if (cur.photoId && !this._photoUsedElsewhere(cur.photoId, personId) && !(cur.gallery || []).includes(cur.photoId)) ops.push({ store: 'photos', id: cur.photoId, before: clone(this.photos.get(cur.photoId)), after: null });
      this._commit('Photo de profil de ' + fullName(cur), ops);
      return photo;
    }
    removeProfilePhoto(personId) {
      const cur = this.persons.get(personId);
      if (!cur.photoId) return;
      const next = clone(cur); next.photoId = null;
      const ops = [this._personOp(next)];
      if (!(cur.gallery || []).includes(cur.photoId) && !this._photoUsedElsewhere(cur.photoId, personId)) ops.push({ store: 'photos', id: cur.photoId, before: clone(this.photos.get(cur.photoId)), after: null });
      this._commit('Retrait de la photo de ' + fullName(cur), ops);
    }
    addGalleryPhoto(personId, dataUrl, meta) {
      const cur = this.persons.get(personId);
      const { photo, op } = this.addPhoto(dataUrl, meta);
      const next = clone(cur); next.gallery = [...(next.gallery || []), photo.id];
      this._commit('Photo ajoutée à la galerie de ' + fullName(cur), [op, this._personOp(next)]);
      return photo;
    }
    removeGalleryPhoto(personId, photoId) {
      const cur = this.persons.get(personId);
      const next = clone(cur); next.gallery = (next.gallery || []).filter((x) => x !== photoId);
      const ops = [this._personOp(next)];
      if (cur.photoId !== photoId && !this._photoUsedElsewhere(photoId, personId)) ops.push({ store: 'photos', id: photoId, before: clone(this.photos.get(photoId)), after: null });
      this._commit('Photo retirée de la galerie de ' + fullName(cur), ops);
    }

    /* ----- unions ----- */
    _validateUnion(u) {
      const [a, b] = u.partners || [];
      if (!a || !b) throw new GenError('union', 'Une union relie deux personnes.');
      if (a === b) throw new GenError('union', 'Une personne ne peut pas être en union avec elle-même.');
      if (!this.isActive(a) || !this.isActive(b)) throw new GenError('missing', 'Les deux personnes doivent exister.');
      if (!['ongoing', 'ended'].includes(u.status)) throw new GenError('union', 'Statut d’union invalide.');
      if (u.status === 'ended' && u.endReason && !END_REASON_LABEL[u.endReason]) throw new GenError('union', 'Motif de fin invalide.');
      if (u.status === 'ongoing' && (u.endDate || u.endReason)) throw new GenError('union', 'Une union en cours n’a ni date ni motif de fin.');
      const s = dateKey(u.startDate), e = dateKey(u.endDate);
      if (s != null && e != null && e < s) throw new GenError('dates', 'La fin de l’union précède son début.');
      // une seule union EN COURS entre les mêmes personnes
      if (u.status === 'ongoing') {
        for (const o of this.unionsOf(a)) if (o.id !== u.id && o.status === 'ongoing' && this.partnerIn(o, a) === b)
          throw new GenError('union', 'Une union en cours existe déjà entre ces deux personnes. Terminez-la avant d’en enregistrer une nouvelle.');
      }
    }
    addUnion(fields) {
      const u = Object.assign({ id: uid('u'), partners: [], type: 'marriage', startDate: '', startQual: '', place: '', status: 'ongoing', endDate: '', endQual: '', endReason: '', notes: '' }, clone(fields));
      if (u.status === 'ongoing') { u.endDate = ''; u.endReason = ''; }
      this._validateUnion(u);
      const [a, b] = u.partners;
      this._commit('Union de ' + fullName(this.person(a)) + ' et ' + fullName(this.person(b)), [{ store: 'unions', id: u.id, before: null, after: u }]);
      return u;
    }
    updateUnion(id, patch) {
      const cur = this.unions.get(id);
      if (!cur || cur.deletedAt) throw new GenError('missing', 'Union introuvable.');
      const next = Object.assign(clone(cur), clone(patch));
      if (next.status === 'ongoing') { next.endDate = ''; next.endReason = ''; next.endQual = ''; }
      this._validateUnion(next);
      this._commit('Modification d’une union de ' + fullName(this.person(next.partners[0])) + ' et ' + fullName(this.person(next.partners[1])), [{ store: 'unions', id, before: clone(cur), after: next }]);
      return next;
    }
    // Supprimer une union ne touche JAMAIS aux filiations
    deleteUnion(id) {
      const cur = this.unions.get(id);
      if (!cur || cur.deletedAt) throw new GenError('missing', 'Union introuvable.');
      this._commit('Suppression d’une union', [{ store: 'unions', id, before: clone(cur), after: null }]);
    }

    /* ----- filiations ----- */
    _validateFiliation(f) {
      if (!f.parent || !f.child) throw new GenError('filiation', 'Parent et enfant requis.');
      if (f.parent === f.child) throw new GenError('cycle', 'Une personne ne peut pas être son propre parent.');
      if (!this.isActive(f.parent) || !this.isActive(f.child)) throw new GenError('missing', 'Les deux personnes doivent exister.');
      if (!FILIATION_KIND_LABEL[f.kind]) throw new GenError('filiation', 'Type de filiation invalide.');
      if (this.isAncestor(f.child, f.parent)) throw new GenError('cycle', fullName(this.person(f.child)) + ' est déjà un ancêtre de ' + fullName(this.person(f.parent)) + ' : ce lien ferait de cette personne son propre ancêtre.');
      for (const o of this.parentLinks(f.child)) if (o.id !== f.id && o.parent === f.parent) throw new GenError('duplicate', 'Ce lien de filiation existe déjà.');
      const bio = (k) => k === 'biological';
      if (bio(f.kind)) {
        const others = this.parentLinks(f.child).filter((o) => o.id !== f.id && bio(o.kind));
        if (others.length >= 2) throw new GenError('filiation', fullName(this.person(f.child)) + ' a déjà deux parents biologiques. Choisissez « adoption » ou un autre type de filiation.');
        const ps = this.person(f.parent);
        if (ps.sex !== 'U' && ps.sex !== 'X' && others.some((o) => { const q = this.person(o.parent); return q.sex === ps.sex; }))
          throw new GenError('filiation', 'Les deux parents biologiques enregistrés seraient du même sexe. Vérifiez le sexe ou le type de filiation.');
      }
    }
    addFiliation(parent, child, kind, extra) {
      const f = Object.assign({ id: uid('f'), parent, child, kind: kind || 'biological', notes: '' }, clone(extra) || {});
      this._validateFiliation(f);
      this._commit(fullName(this.person(parent)) + ' → parent de ' + fullName(this.person(child)), [{ store: 'filiations', id: f.id, before: null, after: f }]);
      return f;
    }
    updateFiliation(id, patch) {
      const cur = this.filiations.get(id);
      const next = Object.assign(clone(cur), clone(patch));
      this._validateFiliation(next);
      this._commit('Modification d’une filiation', [{ store: 'filiations', id, before: clone(cur), after: next }]);
    }
    deleteFiliation(id) {
      const cur = this.filiations.get(id);
      if (!cur) throw new GenError('missing', 'Filiation introuvable.');
      this._commit('Retrait du lien ' + fullName(this.person(cur.parent)) + ' → ' + fullName(this.person(cur.child)), [{ store: 'filiations', id, before: clone(cur), after: null }]);
    }
    // Frère/sœur : on rattache aux parents existants choisis
    addSibling(personId, siblingId, parentIds, kind) {
      if (personId === siblingId) throw new GenError('sibling', 'Une personne ne peut pas être son propre frère ou sa propre sœur.');
      const ps = parentIds && parentIds.length ? parentIds : this.parents(personId);
      if (!ps.length) throw new GenError('sibling', 'Ajoutez d’abord au moins un parent : la fratrie se déduit des parents communs.');
      const ops = [];
      for (const p of ps) {
        if (this.parentLinks(siblingId).some((f) => f.parent === p)) continue;
        const f = { id: uid('f'), parent: p, child: siblingId, kind: kind || 'biological', notes: '' };
        this._validateFiliation(f);
        ops.push({ store: 'filiations', id: f.id, before: null, after: f });
      }
      if (!ops.length) throw new GenError('duplicate', 'Ces personnes partagent déjà ces parents.');
      this._commit(fullName(this.person(siblingId)) + ' rattaché·e à la fratrie de ' + fullName(this.person(personId)), ops);
    }

    /* ----- fusion manuelle de doublons ----- */
    previewMerge(keepId, dropId) {
      const keep = this.person(keepId), drop = this.person(dropId);
      if (!keep || !drop || keepId === dropId) throw new GenError('merge', 'Choisissez deux personnes différentes.');
      const conflicts = [];
      const fields = [['givenNames', 'Prénoms'], ['surname', 'Nom'], ['birthSurname', 'Nom de naissance'], ['sex', 'Sexe'], ['status', 'Statut'], ['bio', 'Biographie'], ['notes', 'Notes'], ['memories', 'Souvenirs']];
      for (const [k, label] of fields) if (keep[k] && drop[k] && keep[k] !== drop[k] && !(k === 'sex' && (keep[k] === 'U' || drop[k] === 'U')) && !(k === 'status' && (keep[k] === 'unknown' || drop[k] === 'unknown'))) conflicts.push({ field: k, label, keep: keep[k], drop: drop[k] });
      for (const [k, label] of [['birth', 'Naissance'], ['death', 'Décès']]) {
        const a = keep[k] || {}, b = drop[k] || {};
        if ((a.date && b.date && a.date !== b.date) || (a.place && b.place && a.place !== b.place)) conflicts.push({ field: k, label, keep: formatDate(a.date, a.qual) + (a.place ? ', ' + a.place : ''), drop: formatDate(b.date, b.qual) + (b.place ? ', ' + b.place : '') });
      }
      const moved = [], removed = [], errors = [];
      const keepParents = new Set(this.parents(keepId)), keepChildren = new Set(this.children(keepId));
      for (const f of this.parentLinks(dropId)) {
        if (f.parent === keepId) errors.push('Ces deux personnes sont parent et enfant : impossible de les fusionner.');
        else if (keepParents.has(f.parent)) removed.push('Filiation en double avec ' + fullName(this.person(f.parent)) + ' (supprimée)');
        else moved.push('Parent : ' + fullName(this.person(f.parent)));
      }
      for (const f of this.childLinks(dropId)) {
        if (f.child === keepId) errors.push('Ces deux personnes sont parent et enfant : impossible de les fusionner.');
        else if (keepChildren.has(f.child)) removed.push('Filiation en double avec ' + fullName(this.person(f.child)) + ' (supprimée)');
        else moved.push('Enfant : ' + fullName(this.person(f.child)));
      }
      for (const u of this.unionsOf(dropId)) {
        const other = this.partnerIn(u, dropId);
        if (other === keepId) removed.push('Union entre les deux fiches (supprimée)');
        else moved.push('Union avec ' + fullName(this.person(other)));
      }
      // cycle : un parent de drop descendant de keep, ou inversement
      const keepDesc = this.descendants(keepId), keepAnc = this.ancestors(keepId);
      for (const p of this.parents(dropId)) if (keepDesc.has(p)) errors.push(fullName(this.person(p)) + ' deviendrait à la fois parent et descendant.');
      for (const c of this.children(dropId)) if (keepAnc.has(c)) errors.push(fullName(this.person(c)) + ' deviendrait à la fois enfant et ancêtre.');
      const bioAfter = new Set([...this.bioParents(keepId), ...this.bioParents(dropId)]);
      if (bioAfter.size > 2) errors.push('La personne fusionnée aurait plus de deux parents biologiques.');
      return { keep, drop, conflicts, moved, removed, errors: [...new Set(errors)] };
    }
    mergePersons(keepId, dropId, choices) {
      const pv = this.previewMerge(keepId, dropId);
      if (pv.errors.length) throw new GenError('merge', pv.errors.join(' '));
      const keep = clone(pv.keep), drop = pv.drop;
      // champs vides complétés ; conflits selon les choix (par défaut : garder)
      for (const k of ['givenNames', 'surname', 'birthSurname', 'provisional', 'bio', 'notes', 'memories']) if (!keep[k] && drop[k]) keep[k] = drop[k];
      if ((keep.sex === 'U' || !keep.sex) && drop.sex) keep.sex = drop.sex;
      if ((keep.status === 'unknown' || !keep.status) && drop.status) keep.status = drop.status;
      for (const k of ['birth', 'death']) {
        keep[k] = keep[k] || { date: '', qual: '', place: '' };
        const d = drop[k] || {};
        if (!keep[k].date && d.date) { keep[k].date = d.date; keep[k].qual = d.qual || ''; }
        if (!keep[k].place && d.place) keep[k].place = d.place;
      }
      for (const c of pv.conflicts) if (choices && choices[c.field] === 'drop') keep[c.field] = clone(drop[c.field]);
      keep.nicknames = [...new Set([...(keep.nicknames || []), ...(drop.nicknames || []), fullName(drop) !== fullName(keep) ? fullName(drop) : null].filter(Boolean))];
      keep.gallery = [...new Set([...(keep.gallery || []), ...(drop.gallery || []), drop.photoId].filter(Boolean))].filter((x) => x !== keep.photoId);
      if (!keep.photoId && drop.photoId) { keep.photoId = drop.photoId; keep.gallery = keep.gallery.filter((x) => x !== drop.photoId); }
      if (keep.status === 'alive') keep.death = { date: '', qual: '', place: '' };
      const at = nowIso();
      const ops = [this._personOp(keep), { store: 'persons', id: dropId, before: clone(drop), after: Object.assign(clone(drop), { deletedAt: at, mergedInto: keepId }) }];
      const keepParents = new Set(this.parents(keepId)), keepChildren = new Set(this.children(keepId));
      for (const f of this.filiations.values()) {
        if (f.deletedAt) continue;
        if (f.child === dropId) {
          if (keepParents.has(f.parent)) ops.push({ store: 'filiations', id: f.id, before: clone(f), after: null });
          else ops.push({ store: 'filiations', id: f.id, before: clone(f), after: Object.assign(clone(f), { child: keepId }) });
        } else if (f.parent === dropId) {
          if (keepChildren.has(f.child)) ops.push({ store: 'filiations', id: f.id, before: clone(f), after: null });
          else ops.push({ store: 'filiations', id: f.id, before: clone(f), after: Object.assign(clone(f), { parent: keepId }) });
        }
      }
      for (const u of this.unions.values()) {
        if (u.deletedAt || !u.partners.includes(dropId)) continue;
        if (u.partners.includes(keepId)) ops.push({ store: 'unions', id: u.id, before: clone(u), after: null });
        else ops.push({ store: 'unions', id: u.id, before: clone(u), after: Object.assign(clone(u), { partners: u.partners.map((x) => (x === dropId ? keepId : x)) }) });
      }
      this._commit('Fusion de ' + fullName(drop) + ' dans ' + fullName(pv.keep), ops);
      return keep;
    }

    /* ======================================================================
     * Recherche, doublons, cohérence
     * ==================================================================== */
    nameTokens(p) {
      const parts = [p.givenNames, p.surname, p.birthSurname, p.provisional, ...(p.nicknames || [])];
      return [...new Set(parts.map(normalizeText).join(' ').split(' ').filter(Boolean))];
    }
    search(query, opts) {
      opts = opts || {};
      const q = normalizeText(query);
      if (!q) return [];
      const out = [];
      for (const p of this.activePersons()) {
        if (opts.exclude && opts.exclude.includes(p.id)) continue;
        let s = nameScore(q, this.nameTokens(p), true);
        const yr = q.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
        if (yr && p.birth && p.birth.date && p.birth.date.startsWith(yr[1])) s = Math.max(s, 0.5) + 0.2;
        if (s >= (opts.min || 0.6)) out.push({ person: p, score: s });
      }
      out.sort((a, b) => b.score - a.score || fullName(a.person).localeCompare(fullName(b.person), 'fr'));
      return out.slice(0, opts.limit || 12);
    }
    // Infos pour distinguer les homonymes
    describe(id) {
      const p = this.person(id);
      if (!p) return '';
      const bits = [];
      if (p.birth && (p.birth.date || p.birth.place)) bits.push('né' + g(p, '', 'e', '·e') + ' ' + [formatDate(p.birth.date, p.birth.qual), p.birth.place ? 'à ' + p.birth.place : ''].filter(Boolean).join(' '));
      const ps = this.parents(id).map((x) => fullName(this.person(x)));
      if (ps.length) bits.push(g(p, 'fils', 'fille', 'enfant') + ' de ' + ps.join(' et '));
      return bits.join(' · ');
    }
    duplicateCandidates() {
      const ps = this.activePersons();
      const out = [];
      const byKey = new Map();
      // blocage par première lettre phonétique du nom pour limiter les comparaisons
      for (const p of ps) {
        const toks = this.nameTokens(p);
        const keys = new Set(toks.map((t) => phonetic(t)[0]).filter(Boolean));
        for (const k of keys) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(p); }
      }
      const seen = new Set();
      for (const group of byKey.values()) {
        for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
          const a = group[i], b = group[j];
          const key = a.id < b.id ? a.id + b.id : b.id + a.id;
          if (seen.has(key)) continue;
          seen.add(key);
          const na = fullName(a), nb = fullName(b);
          const s = Math.min(nameScore(na, this.nameTokens(b), false), nameScore(nb, this.nameTokens(a), false));
          if (s < 0.8) continue;
          if (a.sex !== 'U' && b.sex !== 'U' && a.sex !== b.sex) continue;
          const ya = yearOf(a.birth && a.birth.date), yb = yearOf(b.birth && b.birth.date);
          if (ya && yb && Math.abs(ya - yb) > 2) continue;
          // jamais de doublon entre parent et enfant ou partenaires
          if (this.parents(a.id).includes(b.id) || this.parents(b.id).includes(a.id)) continue;
          if (this.unionsOf(a.id).some((u) => u.partners.includes(b.id))) continue;
          let score = s;
          const reasons = ['noms proches'];
          if (ya && yb) { score += 0.1; reasons.push('même année de naissance'); }
          const pa = new Set(this.parents(a.id));
          if (this.parents(b.id).some((x) => pa.has(x))) { score += 0.2; reasons.push('parent commun'); }
          out.push({ a: a.id, b: b.id, score, reasons });
        }
      }
      return out.sort((x, y) => y.score - x.score);
    }
    checkConsistency() {
      const issues = [];
      const add = (level, msg, ids) => issues.push({ level, msg, ids });
      for (const p of this.activePersons()) {
        const bio = this.parentLinks(p.id).filter((f) => f.kind === 'biological');
        if (bio.length > 2) add('error', fullName(p) + ' a plus de deux parents biologiques.', [p.id]);
        const b = dateKey(p.birth && p.birth.date);
        const d = dateKey(p.death && p.death.date);
        if (p.status === 'alive' && p.death && p.death.date) add('error', fullName(p) + ' est marqué·e vivant·e mais a une date de décès.', [p.id]);
        if (p.status === 'alive' && b != null && new Date().getFullYear() - b > 115) add('warn', fullName(p) + ' aurait plus de 115 ans : statut à vérifier.', [p.id]);
        if (b != null && d != null && d < b) add('error', fullName(p) + ' : décès avant la naissance.', [p.id]);
        for (const f of this.parentLinks(p.id)) {
          const par = this.person(f.parent);
          const pb = dateKey(par.birth && par.birth.date), pd = dateKey(par.death && par.death.date);
          if (b != null && pb != null && b - pb < 12) add(b < pb ? 'error' : 'warn', fullName(par) + ' aurait eu ' + Math.round(b - pb) + ' ans à la naissance de ' + fullName(p) + '.', [par.id, p.id]);
          if (f.kind === 'biological' && b != null && pd != null && b > pd + (par.sex === 'M' ? 1 : 0.05)) add('warn', fullName(p) + ' est né·e après le décès de son parent ' + fullName(par) + '.', [par.id, p.id]);
        }
      }
      for (const u of this.activeUnions()) {
        const [a, b] = u.partners.map((x) => this.person(x));
        const s = dateKey(u.startDate);
        for (const x of [a, b]) {
          const xb = dateKey(x.birth && x.birth.date), xd = dateKey(x.death && x.death.date);
          if (s != null && xb != null && s < xb + 10) add('warn', 'Union de ' + fullName(a) + ' et ' + fullName(b) + ' : date d’union incompatible avec la naissance de ' + fullName(x) + '.', [a.id, b.id]);
          if (s != null && xd != null && s > xd) add('error', 'Union de ' + fullName(a) + ' et ' + fullName(b) + ' commencée après le décès de ' + fullName(x) + '.', [a.id, b.id]);
          if (u.status === 'ongoing' && x.status === 'deceased') add('info', 'L’union de ' + fullName(a) + ' et ' + fullName(b) + ' est « en cours » alors que ' + fullName(x) + ' est décédé·e. Indiquez « terminée par décès » si c’est le cas.', [a.id, b.id]);
        }
        if (this.isAncestor(a.id, b.id) || this.isAncestor(b.id, a.id)) add('warn', 'Union entre un ancêtre et son descendant : ' + fullName(a) + ' et ' + fullName(b) + '.', [a.id, b.id]);
      }
      for (const f of this.filiations.values()) if (!f.deletedAt && (!this.persons.has(f.parent) || !this.persons.has(f.child))) add('error', 'Filiation orpheline (personne absente).', []);
      return issues;
    }

    /* ======================================================================
     * Calcul des liens de parenté
     * ==================================================================== */
    // Tous les chemins ascendants (liste d'identifiants, de id vers l'ancêtre)
    _ancestorPaths(id, maxDepth, only) {
      const res = new Map(); // ancêtre -> [chemins]
      // Plafond : avec beaucoup de mariages entre apparentés, le nombre de chemins croît très vite.
      let budget = 20000;
      const walk = (path) => {
        if (budget-- <= 0) { res.truncated = true; return; }
        const cur = path[path.length - 1];
        if (!only || only.has(cur)) { if (!res.has(cur)) res.set(cur, []); res.get(cur).push(path); }
        if (path.length > maxDepth) return;
        for (const p of this.parents(cur)) if (!path.includes(p) && (!only || only.has(p) || this._upReach(p, only))) walk(path.concat(p));
      };
      walk([id]);
      return res;
    }
    // Vrai si p ou l'un de ses ancêtres appartient à « set » (mémoïsé pendant un calcul)
    _upReach(p, set) {
      if (!set._reach) set._reach = new Map();
      const m = set._reach;
      if (m.has(p)) return m.get(p);
      m.set(p, false);
      const r = set.has(p) || this.parents(p).some((q) => this._upReach(q, set));
      m.set(p, r);
      return r;
    }
    // Ensemble des ancêtres communs (y compris x ou y eux-mêmes si l'un descend de l'autre)
    commonAncestors(x, y, maxDepth) {
      const ax = this.ancestors(x, maxDepth); ax.set(x, 0);
      const ay = this.ancestors(y, maxDepth); ay.set(y, 0);
      const out = new Set();
      for (const a of ax.keys()) if (ay.has(a)) out.add(a);
      return out;
    }
    // Ancêtres communs les plus proches : aucun de leurs descendants n'est lui-même ancêtre commun
    closestCommonAncestors(x, y, maxDepth) {
      const all = this.commonAncestors(x, y, maxDepth);
      return [...all].filter((a) => !this.children(a).some((c) => all.has(c)));
    }
    // Test rapide de consanguinité (intersection d'ensembles, sans énumérer les chemins)
    bloodRelated(x, y, maxDepth) {
      if (x === y) return false;
      return this.commonAncestors(x, y, maxDepth || 10).size > 0;
    }
    // Niveaux de génération de chaque descendant d'un ou plusieurs ancêtres de référence.
    // Renvoie Map id -> { min, max, paths } ; min ≠ max signale plusieurs chemins de longueurs différentes.
    generationsFrom(rootIds) {
      const roots = (Array.isArray(rootIds) ? rootIds : [rootIds]).filter((r) => this.isActive(r));
      const out = new Map();
      for (const r of roots) out.set(r, { min: 0, max: 0 });
      // parcours en largeur pour le minimum
      let frontier = roots.slice();
      while (frontier.length) {
        const next = [];
        for (const x of frontier) for (const c of this.children(x)) {
          const v = out.get(x).min + 1;
          if (!out.has(c)) { out.set(c, { min: v, max: v }); next.push(c); }
        }
        frontier = next;
      }
      // maximum : plus long chemin dans le graphe orienté sans cycle (ordre topologique)
      const indeg = new Map();
      for (const id of out.keys()) indeg.set(id, 0);
      for (const id of out.keys()) for (const c of this.children(id)) if (out.has(c)) indeg.set(c, indeg.get(c) + 1);
      const queue = [...out.keys()].filter((id) => indeg.get(id) === 0);
      while (queue.length) {
        const x = queue.shift();
        for (const c of this.children(x)) {
          if (!out.has(c)) continue;
          const o = out.get(c);
          if (out.get(x).max + 1 > o.max) o.max = out.get(x).max + 1;
          indeg.set(c, indeg.get(c) - 1);
          if (indeg.get(c) === 0) queue.push(c);
        }
      }
      return out;
    }
    // Liens de sang entre x et y : liste de { up, down, ancestors:[...], pathX, pathY, half }
    bloodLinks(x, y, maxDepth) {
      maxDepth = maxDepth || 10;
      if (x === y) return [];
      // n'explorer que les chemins qui mènent à un ancêtre commun (évite l'explosion combinatoire)
      const common = this.commonAncestors(x, y, maxDepth + 1);
      if (!common.size) return [];
      const ax = this._ancestorPaths(x, maxDepth, common), ay = this._ancestorPaths(y, maxDepth, common);
      const raw = [];
      for (const [anc, pathsX] of ax) {
        const pathsY = ay.get(anc);
        if (!pathsY) continue;
        for (const px of pathsX) for (const py of pathsY) {
          // chemins disjoints sauf l'ancêtre commun (ancêtre commun « le plus proche » sur ce chemin)
          const sx = new Set(px.slice(0, -1));
          if (py.slice(0, -1).some((n) => sx.has(n))) continue;
          raw.push({ anc, px, py });
        }
      }
      // Regrouper les couples d'ancêtres : même chemin sous l'ancêtre → un seul lien (germain), sinon « demi »
      const groups = new Map();
      for (const r of raw) {
        const k = r.px.slice(0, -1).join('>') + '|' + r.py.slice(0, -1).join('>');
        if (!groups.has(k)) groups.set(k, { up: r.px.length - 1, down: r.py.length - 1, ancestors: [], pathX: r.px.slice(0, -1), pathY: r.py.slice(0, -1) });
        groups.get(k).ancestors.push(r.anc);
      }
      const out = [];
      for (const gr of groups.values()) {
        // direct ascendant/descendant : un seul ancêtre (la personne elle-même)
        const direct = gr.up === 0 || gr.down === 0;
        gr.half = false; gr.uncertain = false;
        if (!direct && gr.ancestors.length < 2) {
          // « demi » seulement si l'un des deux enfants de l'ancêtre a un autre parent connu (non commun)
          const anc = gr.ancestors[0];
          const cx = gr.pathX[gr.pathX.length - 1], cy = gr.pathY[gr.pathY.length - 1];
          const ox = this.parents(cx).filter((p) => p !== anc), oy = this.parents(cy).filter((p) => p !== anc);
          if (ox.length || oy.length) gr.half = true; else gr.uncertain = true;
        }
        out.push(gr);
      }
      out.sort((a, b) => (a.up + a.down) - (b.up + b.down));
      return out;
    }
    // Libellé français de y par rapport à x (y est le/la … de x)
    bloodLabel(link, y, x) {
      const P = this.person(y);
      const up = link.up, down = link.down;
      const demi = link.half ? 'demi-' : '';
      const arr = (n) => 'arrière-'.repeat(Math.max(0, n));
      if (down === 0) { // y est ancêtre de x
        if (up === 1) return g(P, 'père', 'mère', 'parent');
        return arr(up - 2) + g(P, 'grand-père', 'grand-mère', 'grand-parent');
      }
      if (up === 0) { // y est descendant de x
        if (down === 1) return g(P, 'fils', 'fille', 'enfant');
        return arr(down - 2) + g(P, 'petit-fils', 'petite-fille', 'petit-enfant');
      }
      if (up === 1 && down === 1) return demi + g(P, 'frère', 'sœur', 'frère/sœur');
      if (down === 1) { // y est frère/sœur d'un ancêtre de x : oncle, grand-oncle…
        const base = g(P, 'oncle', 'tante', 'oncle/tante');
        if (up === 2) return demi + base;
        return arr(up - 3) + 'grand-' + base;
      }
      if (up === 1) { // y descend d'un frère/sœur de x : neveu, petit-neveu…
        const base = g(P, 'neveu', 'nièce', 'neveu/nièce');
        if (down === 2) return demi + base;
        return arr(down - 3) + g(P, 'petit-', 'petite-', 'petit·e-') + base;
      }
      const k = Math.min(up, down);
      const names = ['', '', 'cousin germain', 'cousin issu de germain', 'cousin issu d’issu de germain'];
      let base = names[k] || ('cousin au ' + (k) + 'e degré');
      if (P && P.sex === 'F') base = base.replace(/^cousin/, 'cousine').replace('germain', 'germaine').replace(/germain$/, 'germaine');
      if (P && P.sex === 'F') base = base.replace('issu', 'issue');
      const diff = down - up;
      let s = demi + base;
      if (diff > 0) s += ' (' + (diff === 1 ? 'une génération' : diff + ' générations') + ' plus jeune)';
      if (diff < 0) s += ' (' + (-diff === 1 ? 'une génération' : -diff + ' générations') + ' plus âgé' + g(P, '', 'e', '·e') + ')';
      return s;
    }
    sideLabel(link, x) {
      if (link.up === 0 || !link.pathX[1]) return '';
      const first = this.person(link.pathX[1]);
      if (link.up === 1 && link.down === 1) return '';
      return first.sex === 'M' ? 'du côté paternel' : first.sex === 'F' ? 'du côté maternel' : 'par ' + fullName(first);
    }
    _pathSteps(x, link) {
      // x ↑ … ↑ ancêtre(s) ↓ … ↓ y
      const steps = [];
      for (let i = 1; i < link.pathX.length; i++) steps.push({ id: link.pathX[i], rel: 'parent' });
      if (link.up > 0 && link.down > 0 || link.down === 0 || link.up === 0) {
        steps.push({ ids: link.ancestors, rel: link.up === 0 ? 'self' : 'ancestor' });
      }
      const ydown = link.pathY.slice().reverse();
      for (let i = 0; i < ydown.length; i++) steps.push({ id: ydown[i], rel: 'child' });
      return steps;
    }
    relationships(x, y, opts) {
      opts = opts || {};
      if (!this.isActive(x) || !this.isActive(y)) return [];
      if (x === y) return [{ kind: 'self', label: 'même personne', path: [] }];
      const X = this.person(x), Y = this.person(y);
      const out = [];
      const blood = this.bloodLinks(x, y, opts.maxDepth);
      for (const l of blood) {
        const label = this.bloodLabel(l, y, x);
        const side = this.sideLabel(l, x);
        out.push({ kind: 'sang', label, side, degree: l.up + l.down, half: l.half, link: l, linkFrom: x, linkTo: y, explain: this._explainBlood(x, y, l) });
      }
      const yIsAncestor = this.isAncestor(y, x), yIsDesc = this.isAncestor(x, y);
      // Unions directes
      for (const u of this.unionsOf(x)) if (this.partnerIn(u, x) === y) {
        out.push({ kind: 'union', label: unionRoleLabel(u, Y, this), union: u, degree: 0, path: [x, y], explain: [fullName(Y) + ' — ' + unionDescription(u)] });
      }
      // Coépouses / coépoux : même partenaire
      for (const ux of this.unionsOf(x)) {
        const p = this.partnerIn(ux, x);
        if (p === y) continue;
        for (const uy of this.unionsOf(y)) if (this.partnerIn(uy, y) === p) {
          const P = this.person(p);
          const label = (X.sex === 'F' && Y.sex === 'F' && P.sex === 'M') ? 'coépouse' : (X.sex === 'M' && Y.sex === 'M' && P.sex === 'F') ? 'coépoux' : 'autre conjoint·e de ' + fullName(P);
          out.push({ kind: 'alliance', label, degree: 2, explain: [fullName(Y) + ' et ' + fullName(X) + ' ont tous deux été en union avec ' + fullName(P) + '.'], path: [x, p, y] });
        }
      }
      // y parent par le sang du conjoint de x (beau-père, belle-sœur, enfant du conjoint…)
      for (const u of this.unionsOf(x)) {
        const p = this.partnerIn(u, x);
        if (p === y) continue;
        if (yIsDesc) continue; // mes propres enfants ne sont pas « enfants du conjoint »
        for (const l of this.bloodLinks(p, y, opts.maxDepth)) {
          const lab = affinalOfSpouse(this.bloodLabel(l, y, p), l, this.person(y));
          out.push({ kind: 'alliance', label: lab + (u.status === 'ended' ? ' (union terminée)' : ''), degree: l.up + l.down + 1, explain: [fullName(Y) + ' est ' + this.bloodLabel(l, y, p) + ' de ' + fullName(this.person(p)) + ', ' + unionRoleLabel(u, this.person(p), this) + ' de ' + fullName(X) + '.'].concat(this._explainBlood(p, y, l)), via: p, union: u, link: l, linkFrom: p, linkTo: y });
        }
      }
      // y conjoint d'un parent par le sang de x (beau-frère, belle-fille, beau-père…)
      if (!yIsAncestor) {
        for (const u of this.unionsOf(y)) {
          const q = this.partnerIn(u, y);
          if (q === x) continue;
          for (const l of this.bloodLinks(x, q, opts.maxDepth)) {
            const relQ = this.bloodLabel(l, q, x);
            const lab = affinalSpouseOf(relQ, l, Y, this.person(q));
            out.push({ kind: 'alliance', label: lab + (u.status === 'ended' ? ' (union terminée)' : ''), degree: l.up + l.down + 1, explain: [fullName(Y) + ' est ' + unionRoleLabel(u, Y, this) + ' de ' + fullName(this.person(q)) + ', ' + relQ + ' de ' + fullName(X) + '.'].concat(this._explainBlood(x, q, l)), via: q, union: u, link: l, linkFrom: x, linkTo: q });
          }
        }
      }
      // Quasi-frère/sœur : enfant du conjoint d'un parent, sans parent commun
      const sib = this.siblings(x);
      for (const s of sib.step) if (s.id === y) {
        out.push({ kind: 'alliance', label: g(Y, 'quasi-frère', 'quasi-sœur', 'quasi-frère/sœur') + ' (frère/sœur par alliance)', degree: 3, path: [x, s.via[0], s.via[1], y], explain: [fullName(Y) + ' est enfant de ' + fullName(this.person(s.via[1])) + ', conjoint·e de ' + fullName(this.person(s.via[0])) + ', parent de ' + fullName(X) + '.'] });
      }
      // dédoublonnage par libellé + explication
      const seen = new Set();
      return out.filter((r) => { const k = r.kind + r.label + (r.side || '') + (r.explain || []).join(); if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => order(a) - order(b) || a.degree - b.degree);
      function order(r) { return r.kind === 'union' ? 0 : r.kind === 'sang' ? 1 : 2; }
    }
    // Personnes nécessaires pour comprendre un lien (pour l'affichage du chemin)
    relationshipPathIds(r) {
      const ids = new Set();
      if (r.path) r.path.forEach((i) => ids.add(i));
      if (r.link) { r.link.pathX.forEach((i) => ids.add(i)); r.link.pathY.forEach((i) => ids.add(i)); r.link.ancestors.forEach((i) => ids.add(i)); }
      if (r.linkFrom) ids.add(r.linkFrom);
      if (r.linkTo) ids.add(r.linkTo);
      if (r.union) r.union.partners.forEach((i) => ids.add(i));
      return ids;
    }
    _explainBlood(x, y, l) {
      const N = (id) => fullName(this.person(id));
      const lines = [];
      const anc = l.ancestors.map(N).join(' et ');
      if (l.down === 0) {
        let chain = [x].concat(l.pathX.slice(1), [l.ancestors[0]]);
        return [chain.map(N).join(' → enfant de → ')].map((s) => s);
      }
      if (l.up === 0) {
        const chain = [x].concat(l.pathY.slice().reverse());
        return [chain.map(N).join(' → parent de → ')];
      }
      const upChain = l.pathX.map(N).join(' → ') + ' → ' + anc;
      const downChain = anc + ' → ' + l.pathY.slice().reverse().map(N).join(' → ');
      lines.push('Ancêtre' + (l.ancestors.length > 1 ? 's' : '') + ' commun' + (l.ancestors.length > 1 ? 's' : '') + ' : ' + anc + (l.half ? ' (un seul parent commun)' : ''));
      lines.push('Montée : ' + upChain);
      lines.push('Descente : ' + downChain);
      return lines;
    }

    /* ======================================================================
     * Chronologie, statistiques, export
     * ==================================================================== */
    timeline() {
      const ev = [];
      for (const p of this.activePersons()) {
        if (p.birth && p.birth.date) ev.push({ type: 'birth', date: p.birth.date, qual: p.birth.qual, place: p.birth.place, persons: [p.id], label: 'Naissance de ' + fullName(p) });
        if (p.death && p.death.date) ev.push({ type: 'death', date: p.death.date, qual: p.death.qual, place: p.death.place, persons: [p.id], label: 'Décès de ' + fullName(p) });
      }
      for (const u of this.activeUnions()) {
        const [a, b] = u.partners.map((x) => this.person(x));
        const names = fullName(a) + ' et ' + fullName(b);
        // remariage : une des deux personnes a déjà eu une union antérieure
        // remariage : une union antérieure de la personne était terminée avant celle-ci (la polygamie n'est pas un remariage)
        const prior = (id) => this.unionsOf(id).some((o) => o.id !== u.id && o.status === 'ended' && o.endDate && dateKey(o.endDate) <= (dateKey(u.startDate) || -Infinity));
        const sameCouple = this.unionsOf(a.id).some((o) => o.id !== u.id && this.partnerIn(o, a.id) === b.id && (dateKey(o.startDate) || Infinity) < (dateKey(u.startDate) || -Infinity));
        if (u.startDate) ev.push({ type: sameCouple ? 'remarriage' : (prior(a.id) || prior(b.id)) ? 'remarriage' : 'union', date: u.startDate, qual: u.startQual, place: u.place, persons: u.partners, union: u.id, label: (sameCouple ? 'Nouveau mariage de ' : (prior(a.id) || prior(b.id)) ? 'Remariage : ' : (UNION_TYPE_LABEL[u.type] || 'Union') + ' de ') + names });
        if (u.status === 'ended' && u.endDate && u.endReason !== 'death') ev.push({ type: u.endReason === 'divorce' ? 'divorce' : 'separation', date: u.endDate, qual: u.endQual, persons: u.partners, union: u.id, label: (END_REASON_LABEL[u.endReason] || 'Fin d’union') + ' de ' + names });
      }
      return ev.sort((a, b) => dateKey(a.date) - dateKey(b.date));
    }
    stats() {
      const ps = this.activePersons();
      const gens = this.generations();
      const unions = this.activeUnions();
      const count = (fn) => ps.filter(fn).length;
      return {
        persons: ps.length,
        alive: count((p) => p.status === 'alive'),
        deceased: count((p) => p.status === 'deceased'),
        unknown: count((p) => p.status !== 'alive' && p.status !== 'deceased'),
        men: count((p) => p.sex === 'M'), women: count((p) => p.sex === 'F'),
        generations: ps.length ? Math.max(...gens.values()) + 1 : 0,
        unions: unions.length,
        currentUnions: unions.filter((u) => u.status === 'ongoing').length,
        divorces: unions.filter((u) => u.endReason === 'divorce').length,
        filiations: this.activeFiliations().length,
        photos: this.photos.size,
        surnames: new Set(ps.map((p) => normalizeText(p.surname)).filter(Boolean)).size,
        consanguineUnions: unions.filter((u) => this.unionIsConsanguine(u)).length,
        oldestBirth: ps.map((p) => yearOf(p.birth && p.birth.date)).filter(Boolean).sort((a, b) => a - b)[0] || null,
      };
    }
    // Union entre personnes apparentées par le sang ?
    unionIsConsanguine(u) {
      const k = 'cons:' + u.id;
      if (!(k in this._cache)) this._cache[k] = this.bloodRelated(u.partners[0], u.partners[1], 9);
      return this._cache[k];
    }

    exportJSON(extra) {
      return Object.assign({ format: 'genealogie-familiale', schemaVersion: SCHEMA_VERSION, exportedAt: nowIso() }, this.snapshot(), extra || {});
    }
    static validateImport(obj) {
      if (!obj || typeof obj !== 'object') throw new GenError('import', 'Fichier illisible.');
      if (obj.format !== 'genealogie-familiale') throw new GenError('import', 'Ce fichier n’est pas une sauvegarde de cette application.');
      if (obj.schemaVersion > SCHEMA_VERSION) throw new GenError('import', 'Sauvegarde créée par une version plus récente de l’application.');
      for (const s of STORES) if (obj[s] && !Array.isArray(obj[s])) throw new GenError('import', 'Section « ' + s + ' » invalide.');
      const ids = new Set((obj.persons || []).map((p) => p.id));
      for (const p of obj.persons || []) if (!p.id || typeof p.id !== 'string') throw new GenError('import', 'Personne sans identifiant.');
      for (const f of obj.filiations || []) if (!ids.has(f.parent) || !ids.has(f.child)) throw new GenError('import', 'Filiation vers une personne absente : ' + f.id);
      for (const u of obj.unions || []) if (!Array.isArray(u.partners) || u.partners.length !== 2 || !u.partners.every((x) => ids.has(x))) throw new GenError('import', 'Union invalide : ' + u.id);
      const gtmp = new FamilyGraph({ persons: obj.persons, unions: obj.unions, filiations: obj.filiations });
      // détection de cycles
      const cyc = gtmp.findCycle();
      if (cyc) throw new GenError('import', 'Cycle de filiation détecté autour de ' + fullName(gtmp.person(cyc)));
      return { persons: (obj.persons || []).length, unions: (obj.unions || []).length, filiations: (obj.filiations || []).length, photos: (obj.photos || []).length };
    }
    // Remplacement complet (restauration)
    replaceAll(obj, summary) {
      FamilyGraph.validateImport(obj);
      const ops = [];
      for (const s of STORES) {
        const incoming = new Map((obj[s] || []).map((r) => [r.id, r]));
        for (const [id, r] of this[s]) if (!incoming.has(id)) ops.push({ store: s, id, before: clone(r), after: null });
        for (const [id, r] of incoming) ops.push({ store: s, id, before: clone(this[s].get(id)) || null, after: clone(r) });
      }
      // conserver les dates de modification d'origine
      const at = nowIso();
      for (const op of ops) if (op.after) { this._applyOp(op.store, op.id, op.after); op.after.updatedAt = at; }
      for (const op of ops) if (!op.after) this._applyOp(op.store, op.id, null);
      this._reindex();
      const change = { id: uid('h'), at, summary: summary || 'Restauration complète', ops };
      this.undoStack.push(change); this.redoStack = [];
      this._emit(change);
      return change;
    }
  }

  /* ---------- libellés d'alliance ---------- */
  function unionDescription(u) {
    let s = UNION_TYPE_LABEL[u.type] || 'Union';
    if (u.startDate) s += ' (' + formatDate(u.startDate, u.startQual) + ')';
    if (u.status === 'ongoing') s += ', en cours';
    else s += ', terminée' + (u.endReason ? ' par ' + ({ divorce: 'divorce', death: 'décès', separation: 'séparation', annulment: 'annulation', other: 'autre motif' })[u.endReason] : '') + (u.endDate ? (u.endDate.length > 7 && !u.endQual ? ' le ' : ' en ') + formatDate(u.endDate, u.endQual) : '');
    return s;
  }
  function unionRoleLabel(u, P, graph) {
    const married = u.type !== 'partnership' && u.type !== 'unknown';
    const base = married ? g(P, 'époux', 'épouse', 'conjoint·e') : g(P, 'compagnon', 'compagne', 'partenaire');
    if (u.status === 'ongoing') return base;
    if (u.endReason === 'death') {
      // si P est le survivant : veuf/veuve ; sinon conjoint défunt
      if (P.status === 'deceased' && P.death && u.endDate && P.death.date === u.endDate) return base + ' défunt' + g(P, '', 'e', '·e');
      return 'ancien' + g(P, '', 'ne', '·ne') + ' ' + base + ' (veuvage)';
    }
    return 'ancien' + g(P, '', 'ne', '·ne') + ' ' + base + (u.endReason === 'divorce' ? ' (divorce)' : u.endReason === 'separation' ? ' (séparation)' : '');
  }
  // y parent par le sang du conjoint de x
  function affinalOfSpouse(rel, l, Y) {
    if (l.down === 0 && l.up === 1) return g(Y, 'beau-père', 'belle-mère', 'beau-parent') + ' (parent du conjoint)';
    if (l.up === 1 && l.down === 1) return (l.half ? 'demi-' : '') + g(Y, 'beau-frère', 'belle-sœur', 'beau-frère/belle-sœur') + ' (frère/sœur du conjoint)';
    if (l.up === 0 && l.down === 1) return g(Y, 'beau-fils', 'belle-fille', 'enfant du conjoint') + ' (enfant du conjoint)';
    return rel + ' par alliance (' + rel + ' du conjoint)';
  }
  // y conjoint d'un parent par le sang de x
  function affinalSpouseOf(relQ, l, Y, Q) {
    if (l.up === 0 && l.down === 1) return g(Y, 'gendre', 'belle-fille', 'conjoint·e de l’enfant') + ' (conjoint de l’enfant)';
    if (l.up === 1 && l.down === 1) return g(Y, 'beau-frère', 'belle-sœur', 'beau-frère/belle-sœur') + ' (conjoint' + g(Y, '', 'e', '·e') + ' de ' + relQ + ')';
    if (l.up === 1 && l.down === 0) return g(Y, 'beau-père', 'belle-mère', 'beau-parent') + ' (conjoint' + g(Y, '', 'e', '·e') + ' du parent)';
    return g(Y, 'conjoint', 'conjointe', 'conjoint·e') + (Q.sex === 'F' ? ' de la ' : Q.sex === 'M' ? ' du ' : ' de ') + relQ + ' (par alliance)';
  }

  return {
    FamilyGraph, GenError, uid, clone, SCHEMA_VERSION, STORES,
    parseDateInput, formatDate, formatDateInput, dateKey, yearOf,
    normalizeText, phonetic, nameScore, levenshtein,
    fullName, g, unionDescription, unionRoleLabel,
    SEX_LABEL, STATUS_LABEL, UNION_TYPE_LABEL, END_REASON_LABEL, FILIATION_KIND_LABEL,
  };
});
