/* Généalogie — persistance locale (IndexedDB) et sauvegarde en ligne privée (base de l'artefact). */
(function (root) {
  'use strict';
  const STORES = ['persons', 'unions', 'filiations', 'photos'];
  const DB_NAME = 'genealogie-familiale';

  /* ---------- IndexedDB ---------- */
  function openIdb(name) {
    return new Promise((resolve, reject) => {
      let req;
      try { req = indexedDB.open(name || DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of [...STORES, 'history']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB bloquée'));
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const txDone = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Transaction annulée')); });

  class LocalStore {
    constructor() { this.db = null; this.mem = { meta: {}, history: [] }; this.available = false; }
    async open(suffix) {
      try {
        this.db = await openIdb(suffix ? DB_NAME + '-' + suffix : DB_NAME);
        this.available = true;
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then((ok) => { this.persisted = ok; }).catch(() => {});
      } catch (e) { console.warn('IndexedDB indisponible', e); this.available = false; }
      return this.available;
    }
    async loadAll() {
      const out = {};
      if (!this.available) { for (const s of STORES) out[s] = []; return { snapshot: out, history: [], meta: {} }; }
      const tx = this.db.transaction([...STORES, 'history', 'meta'], 'readonly');
      for (const s of STORES) out[s] = await reqP(tx.objectStore(s).getAll());
      const history = (await reqP(tx.objectStore('history').getAll())).sort((a, b) => b.at.localeCompare(a.at));
      const metaRows = await reqP(tx.objectStore('meta').getAll());
      const meta = {}; for (const r of metaRows) meta[r.key] = r.value;
      return { snapshot: out, history, meta };
    }
    async writeOps(ops, historyEntry) {
      if (!this.available) { if (historyEntry) this.mem.history.unshift(historyEntry); return; }
      const tx = this.db.transaction([...STORES, 'history'], 'readwrite');
      for (const op of ops) {
        const st = tx.objectStore(op.store);
        if (op.after) st.put(op.after); else st.delete(op.id);
      }
      if (historyEntry) tx.objectStore('history').put(historyEntry);
      await txDone(tx);
    }
    async putRecord(store, rec) { if (!this.available) return; const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).put(rec); await txDone(tx); }
    async deleteRecord(store, id) { if (!this.available) return; const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).delete(id); await txDone(tx); }
    async getMeta(key) {
      if (!this.available) return this.mem.meta[key];
      const tx = this.db.transaction('meta', 'readonly');
      const r = await reqP(tx.objectStore('meta').get(key));
      return r ? r.value : undefined;
    }
    async setMeta(key, value) {
      this.mem.meta[key] = value;
      if (!this.available) return;
      const tx = this.db.transaction('meta', 'readwrite'); tx.objectStore('meta').put({ key, value }); await txDone(tx);
    }
    async trimHistory(max) {
      if (!this.available) return;
      const tx = this.db.transaction('history', 'readwrite');
      const all = await reqP(tx.objectStore('history').getAll());
      if (all.length <= max) return;
      all.sort((a, b) => a.at.localeCompare(b.at));
      for (const h of all.slice(0, all.length - max)) tx.objectStore('history').delete(h.id);
      await txDone(tx);
    }
    async clearHistory() { if (!this.available) return; const tx = this.db.transaction('history', 'readwrite'); tx.objectStore('history').clear(); await txDone(tx); }
  }

  /* ---------- Sauvegarde en ligne (capacité « db » de l'artefact, sous-arbre privé) ---------- */
  class CloudSync {
    constructor(onRemote, onStatus) {
      this.db = null; this.uid = null; this.queue = []; this.busy = false; this.onRemote = onRemote; this.onStatus = onStatus;
      this.status = 'off'; this.unsubs = []; this.pending = new Map();
    }
    setStatus(s, detail) { this.status = s; this.detail = detail || ''; this.onStatus && this.onStatus(s, detail); }
    async init() {
      if (!(root.claude && typeof root.claude.use === 'function')) { this.setStatus('off'); return false; }
      this.setStatus('connecting');
      try {
        const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
        if (!db || !user) { this.setStatus('off'); return false; }
        const id = await user.id();
        if (!id) { this.setStatus('off', 'Connectez-vous à claude.ai pour activer la sauvegarde en ligne.'); return false; }
        this.db = db; this.uid = id;
        this.base = this.db.doc('data/users/' + id + '/tree');
        return true;
      } catch (e) { console.warn(e); this.setStatus('error', 'Sauvegarde en ligne indisponible.'); return false; }
    }
    col(store) { return this.base.collection(store); }
    // Lecture complète paginée d'une collection
    async readAll(store) {
      const out = [];
      let last = null;
      for (let guard = 0; guard < 100; guard++) {
        let q = this.col(store).orderBy('id');
        if (last) q = q.where('id', '>', last);
        const snap = await q.limit(400).get();
        for (const d of snap.docs) out.push(d.data());
        if (snap.size < 400) break;
        last = snap.docs[snap.docs.length - 1].data().id;
      }
      return out;
    }
    // Fusion au démarrage : le plus récent gagne, enregistrement par enregistrement
    async reconcile(graph, local) {
      if (!this.db) return { pulled: 0, pushed: 0 };
      this.setStatus('syncing');
      let pulled = 0, pushed = 0;
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Délai dépassé')), 20000));
      try {
        for (const store of STORES) {
          const remote = await Promise.race([this.readAll(store), timeout]);
          const seen = new Set();
          for (const r of remote) {
            seen.add(r.id);
            const cur = graph[store].get(r.id);
            if (r.purged) {
              if (cur && (cur.updatedAt || '') <= r.updatedAt) { graph[store].delete(r.id); await local.deleteRecord(store, r.id); pulled++; }
              continue;
            }
            if (!cur || (cur.updatedAt || '') < (r.updatedAt || '')) { graph[store].set(r.id, r); await local.putRecord(store, r); pulled++; }
            else if ((cur.updatedAt || '') > (r.updatedAt || '')) { this.enqueue(store, cur.id, cur); pushed++; }
          }
          for (const [id, rec] of graph[store]) if (!seen.has(id)) { this.enqueue(store, id, rec); pushed++; }
        }
        graph._reindex();
        this.subscribe(graph, local);
        this.setStatus('ok');
      } catch (e) { console.warn(e); this.setStatus('error', 'Synchronisation interrompue : ' + (e.message || e.code)); }
      return { pulled, pushed };
    }
    subscribe(graph, local) {
      for (const u of this.unsubs) u();
      this.unsubs = STORES.map((store) => this.col(store).onSnapshot((snap) => {
        let changed = false;
        for (const ch of snap.docChanges()) {
          if (ch.type === 'removed') continue;
          const r = ch.doc.data();
          if (!r || !r.id) continue;
          const cur = graph[store].get(r.id);
          if (r.purged) { if (cur && (cur.updatedAt || '') < r.updatedAt) { graph[store].delete(r.id); local.deleteRecord(store, r.id); changed = true; } continue; }
          if (!cur || (cur.updatedAt || '') < (r.updatedAt || '')) { graph[store].set(r.id, r); local.putRecord(store, r); changed = true; }
        }
        if (changed) { graph._reindex(); this.onRemote && this.onRemote(); }
      }, (e) => { console.warn('abonnement', e); if (e.code === 'revoked') this.setStatus('error', 'Sauvegarde en ligne interrompue.'); }));
    }
    pushChange(change) {
      if (!this.db) return;
      for (const op of change.ops) this.enqueue(op.store, op.id, op.after || { id: op.id, purged: true, updatedAt: change.at });
    }
    pushHistory(entries) {
      if (!this.db) return;
      this.enqueueDoc('history', this.db.doc('data/users/' + this.uid + '/history'), { entries: entries.slice(0, 150).map((h) => ({ at: h.at, summary: h.summary })) });
    }
    pushSettings(settings) {
      if (!this.db) return;
      this.enqueueDoc('settings', this.db.doc('data/users/' + this.uid + '/settings'), { settings });
    }
    async readSettings() {
      if (!this.db) return null;
      try { const s = await this.db.doc('data/users/' + this.uid + '/settings').get(); return s.exists ? s.data().settings : null; } catch (e) { return null; }
    }
    enqueue(store, id, rec) { this.enqueueDoc(store + '/' + id, this.col(store).doc(id), rec); }
    enqueueDoc(key, ref, body) {
      this.pending.set(key, { ref, body });
      this.flush();
    }
    async flush() {
      if (this.busy || !this.db) return;
      this.busy = true;
      this.setStatus('syncing');
      try {
        while (this.pending.size) {
          const [key, { ref, body }] = this.pending.entries().next().value;
          this.pending.delete(key);
          let tries = 0;
          for (;;) {
            try { await ref.set(JSON.parse(JSON.stringify(body))); break; } catch (e) {
              if (e && e.code === 'unavailable' && tries++ < 3) { await new Promise((r) => setTimeout(r, 800 + Math.random() * 1500)); continue; }
              if (e && e.code === 'resource_exhausted' && tries++ < 5) { await new Promise((r) => setTimeout(r, 3000)); continue; }
              console.warn('écriture en ligne', key, e);
              this.setStatus('error', e && e.code === 'quota_exceeded' ? 'Espace de sauvegarde en ligne plein. Retirez des photos ou exportez une sauvegarde.' : 'Certaines modifications n’ont pas pu être sauvegardées en ligne (elles restent sur cet appareil).');
              break;
            }
          }
        }
        if (this.status === 'syncing') this.setStatus('ok');
      } finally { this.busy = false; }
    }
  }


  /* ---------- Sauvegarde en ligne Supabase (table records, sécurité par ligne) ---------- */
  class SupabaseSync {
    constructor(client, userId, onRemote, onStatus) {
      this.sb = client; this.uid = userId; this.onRemote = onRemote; this.onStatus = onStatus;
      this.status = 'off'; this.pending = new Map(); this.busy = false; this.channel = null;
    }
    setStatus(s, detail) { this.status = s; this.detail = detail || ''; this.onStatus && this.onStatus(s, detail); }
    async init() { this.setStatus('connecting'); return true; }
    async readAll(since) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        let q = this.sb.from('records').select('store,id,data,purged,updated_at').eq('user_id', this.uid).order('updated_at', { ascending: true }).order('id').range(from, from + 999);
        if (since) q = q.gt('updated_at', since);
        const { data, error } = await q;
        if (error) throw error;
        out.push(...data);
        if (data.length < 1000) break;
      }
      return out;
    }
    async reconcile(graph, local) {
      this.setStatus('syncing');
      let pulled = 0, pushed = 0;
      try {
        const rows = await this.readAll(null);
        const seen = new Set();
        for (const row of rows) {
          seen.add(row.store + '/' + row.id);
          const cur = graph[row.store].get(row.id);
          const rUpd = (row.data && row.data.updatedAt) || row.updated_at;
          if (row.purged) {
            if (cur && (cur.updatedAt || '') <= rUpd) { graph[row.store].delete(row.id); await local.deleteRecord(row.store, row.id); pulled++; }
            continue;
          }
          if (!cur || (cur.updatedAt || '') < rUpd) { graph[row.store].set(row.id, row.data); await local.putRecord(row.store, row.data); pulled++; }
          else if ((cur.updatedAt || '') > rUpd) { this.enqueue(row.store, cur.id, cur); pushed++; }
        }
        for (const store of STORES) for (const [id, rec] of graph[store]) if (!seen.has(store + '/' + id)) { this.enqueue(store, id, rec); pushed++; }
        graph._reindex();
        this.subscribe(graph, local);
        if (!this.pending.size) this.setStatus('ok');
      } catch (e) { console.warn(e); this.setStatus('error', 'Synchronisation interrompue : ' + (e.message || e.code || e)); }
      return { pulled, pushed };
    }
    subscribe(graph, local) {
      if (this.channel) this.sb.removeChannel(this.channel);
      this.channel = this.sb.channel('records-' + this.uid)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: 'user_id=eq.' + this.uid }, (p) => {
          const row = p.new;
          if (!row || !row.store) return;
          const cur = graph[row.store].get(row.id);
          const rUpd = (row.data && row.data.updatedAt) || row.updated_at;
          if (row.purged) { if (cur && (cur.updatedAt || '') < rUpd) { graph[row.store].delete(row.id); local.deleteRecord(row.store, row.id); graph._reindex(); this.onRemote && this.onRemote(); } return; }
          if (!cur || (cur.updatedAt || '') < rUpd) { graph[row.store].set(row.id, row.data); local.putRecord(row.store, row.data); graph._reindex(); this.onRemote && this.onRemote(); }
        })
        .subscribe();
    }
    pushChange(change) {
      for (const op of change.ops) this.enqueue(op.store, op.id, op.after || null, change.at);
    }
    enqueue(store, id, rec, at) {
      this.pending.set(store + '/' + id, { store, id, rec, at: (rec && rec.updatedAt) || at || new Date().toISOString() });
      this.flush();
    }
    pushHistory(entries) { this.stateWrite({ history: entries.slice(0, 300).map((h) => ({ at: h.at, summary: h.summary })) }); }
    pushSettings(settings) { this.stateWrite({ settings }); }
    stateWrite(patch) {
      clearTimeout(this._stTimer);
      this._statePatch = Object.assign(this._statePatch || {}, patch);
      this._stTimer = setTimeout(async () => {
        const body = Object.assign({ user_id: this.uid, updated_at: new Date().toISOString() }, this._statePatch);
        this._statePatch = null;
        const { error } = await this.sb.from('user_state').upsert(body, { onConflict: 'user_id' });
        if (error) console.warn('user_state', error);
      }, 1200);
    }
    async readSettings() {
      const { data, error } = await this.sb.from('user_state').select('settings').eq('user_id', this.uid).maybeSingle();
      return error || !data ? null : data.settings;
    }
    async flush() {
      if (this.busy) return;
      this.busy = true;
      this.setStatus('syncing');
      try {
        while (this.pending.size) {
          // lots : les photos une par une, le reste par 200
          const batch = [];
          let size = 0;
          for (const [k, v] of this.pending) {
            const len = v.rec ? JSON.stringify(v.rec).length : 100;
            if (batch.length && (batch.length >= 200 || size + len > 900000)) break;
            batch.push([k, v]); size += len;
          }
          for (const [k] of batch) this.pending.delete(k);
          const rows = batch.map(([, v]) => ({ user_id: this.uid, store: v.store, id: v.id, data: v.rec || { id: v.id, updatedAt: v.at }, purged: !v.rec, updated_at: v.at }));
          let ok = false;
          for (let t = 0; t < 4 && !ok; t++) {
            const { error } = await this.sb.from('records').upsert(rows, { onConflict: 'user_id,store,id' });
            if (!error) ok = true;
            else { console.warn('upsert', error); await new Promise((r) => setTimeout(r, 1000 * (t + 1))); }
          }
          if (!ok) {
            for (const [k, v] of batch) if (!this.pending.has(k)) this.pending.set(k, v);
            this.setStatus('error', 'Hors ligne ou serveur indisponible : les modifications restent sur cet appareil et seront renvoyées.');
            setTimeout(() => { this.busy = false; this.flush(); }, 20000);
            return;
          }
        }
        this.setStatus('ok');
      } finally { if (this.status !== 'error') this.busy = false; }
    }
  }

  root.GenStore = { LocalStore, CloudSync, SupabaseSync, STORES };
})(typeof self !== 'undefined' ? self : this);
