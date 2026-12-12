/* Ngèyeen — outils de l'assistant IA.
 * Le modèle de langage ne voit jamais la base entière : il appelle ces outils, qui s'exécutent
 * sur l'appareil avec le moteur généalogique (core.js) et ne renvoient que de petits extraits.
 * Tous les outils sont en LECTURE SEULE : aucun n'appelle une méthode qui modifie les données.
 *
 * Les personnes sont toujours désignées par un code court (P1, P2…) propre à la conversation.
 * Avec la pseudonymisation (par défaut), aucun nom ni surnom n'est transmis : l'application
 * remplace les codes [[P12]] par les vrais noms au moment de l'affichage. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./branches.js'));
  else root.GenAI = factory(root.GenCore, root.GenBranches);
})(typeof self !== 'undefined' ? self : this, function (Core, Branches) {
  'use strict';
  const { fullName, normalizeText, yearOf } = Core;

  const LIMIT = 60; // nombre maximal de personnes renvoyées par un outil

  /* ---------- codes des personnes et des branches ---------- */
  // map : objet sérialisable { p: {id: code}, n: compteur, b: {id: code}, nb } conservé avec la conversation
  function createCodes(map) {
    map = map || {};
    map.p = map.p || {}; map.n = map.n || 0; map.b = map.b || {}; map.nb = map.nb || 0;
    const rev = new Map(Object.entries(map.p).map(([id, c]) => [c, id]));
    const revB = new Map(Object.entries(map.b).map(([id, c]) => [c, id]));
    return {
      map,
      code(id) { if (!map.p[id]) { map.n++; map.p[id] = 'P' + map.n; rev.set(map.p[id], id); } return map.p[id]; },
      id(code) { return rev.get(String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()) || null; },
      bcode(id) { if (!map.b[id]) { map.nb++; map.b[id] = 'B' + map.nb; revB.set(map.b[id], id); } return map.b[id]; },
      bid(code) { return revB.get(String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()) || null; },
    };
  }

  const STOP = new Set(('le la les un une des de du d l au aux et ou en a à est sont qui que quoi quel quelle quels quelles '
    + 'mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs je tu il elle on nous vous ils elles me te se moi toi lui eux '
    + 'ce cet cette ces dans sur avec pour par entre sans sous chez plus moins tres bien pas ne ni si comme mais donc car '
    + 'pere mere fils fille frere soeur oncle tante cousin cousine neveu niece grand grands mari femme epouse epoux enfant enfants '
    + 'parent parents famille branche lien liens ancetre ancetres descendant descendants generation generations mariage mariages '
    + 'divorce union unions explique explique-moi dis peux peut comment pourquoi combien quand ou est-ce cela ca oui non merci '
    + 'bonjour salut aussi encore premier premiere deuxieme dernier derniere ainsi alors avant apres tout tous toute toutes').split(' '));

  function createToolbox(G, opts) {
    opts = opts || {};
    const codes = createCodes(opts.codes);
    const pseudo = opts.pseudo !== false;
    const branches = (opts.branches || []).map((b) => Branches.normalize(b));
    const refId = opts.refId && G.isActive(opts.refId) ? opts.refId : null;

    const C = (id) => codes.code(id);
    const P = (id) => G.person(id);
    const sexLabel = (p) => (p.sex === 'M' ? 'homme' : p.sex === 'F' ? 'femme' : 'inconnu');
    const statusLabel = (p) => (p.status === 'alive' ? 'vivant' : p.status === 'deceased' ? 'décédé' : 'inconnu');
    const dateOf = (e) => (e && e.date ? (e.qual ? e.qual + ' ' : '') + e.date : null);

    // Fiche courte d'une personne
    function brief(id) {
      const p = P(id);
      const o = { ref: C(id) };
      if (!pseudo) o.nom = fullName(p);
      o.sexe = sexLabel(p);
      o.statut = statusLabel(p);
      const by = yearOf(p.birth && p.birth.date), dy = yearOf(p.death && p.death.date);
      if (by) o.naissance = by; if (dy) o.deces = dy;
      return o;
    }
    // Remplace les noms des personnes citées dans un texte du moteur par leurs codes [[Pn]]
    function encText(text, ids) {
      let t = String(text || '');
      const names = [];
      for (const id of new Set(ids || [])) {
        const p = P(id); if (!p) continue;
        const fn = fullName(p);
        if (fn && fn.length > 1) names.push([fn, id]);
      }
      names.sort((a, b) => b[0].length - a[0].length);
      for (const [fn, id] of names) t = t.split(fn).join('[[' + C(id) + ']]');
      if (pseudo) for (const p of G.activePersons()) {
        // noms isolés restants (prénoms, noms de famille cités dans les notes) : remplacés par « (nom masqué) »
        for (const part of [p.givenNames, p.surname, p.birthSurname, ...(p.nicknames || [])]) {
          if (!part || part.length < 3) continue;
          const re = new RegExp('(^|[^\\p{L}])' + part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}])', 'gu');
          t = t.replace(re, '$1(nom masqué)');
        }
      }
      return t;
    }
    function needPerson(ref) {
      const id = codes.id(ref);
      if (!id || !G.person(id)) throw new Error('Référence inconnue : ' + ref + '. Utilise search_persons pour trouver la bonne personne.');
      if (!G.isActive(id)) throw new Error('Cette personne a été retirée de l’arbre.');
      return id;
    }
    function branchName(b) { return pseudo ? 'branche ' + codes.bcode(b.id) : b.name; }
    function unionInfo(u, from) {
      const o = { avec: brief(G.partnerIn(u, from)), type: Core.UNION_TYPE_LABEL[u.type] || 'union' };
      if (u.startDate) o.debut = u.startDate;
      o.etat = u.status === 'ended' ? 'terminée' : 'en cours';
      if (u.status === 'ended') { o.fin = Core.END_REASON_LABEL[u.endReason] || 'non précisée'; if (u.endDate) o.date_fin = u.endDate; }
      o.enfants = G.childrenOfUnion(u).map(brief);
      if (G.unionIsConsanguine(u)) o.conjoints_apparentes = true;
      return o;
    }

    /* ---------- outils ---------- */
    const tools = {
      search_persons(inp) {
        const q = String(inp.query || '').trim();
        let ids;
        if (q && !pseudo) ids = G.search(q, { limit: 40, min: 0.55 }).map((r) => r.person.id);
        else if (q && pseudo && /^P\d+$/i.test(q)) ids = [needPerson(q)];
        else ids = G.activePersons().map((p) => p.id);
        const f = (id) => {
          const p = P(id);
          if (inp.sex && ((inp.sex === 'homme' && p.sex !== 'M') || (inp.sex === 'femme' && p.sex !== 'F'))) return false;
          if (inp.status && statusLabel(p) !== inp.status) return false;
          const by = yearOf(p.birth && p.birth.date);
          if (inp.born_after && !(by && by >= inp.born_after)) return false;
          if (inp.born_before && !(by && by <= inp.born_before)) return false;
          if (inp.place) { const pl = normalizeText(inp.place); if (![p.birth && p.birth.place, p.death && p.death.place].some((x) => x && normalizeText(x).includes(pl))) return false; }
          return true;
        };
        const all = ids.filter(f);
        const res = { total: all.length, personnes: all.slice(0, inp.limit ? Math.min(inp.limit, LIMIT) : 25).map((id) => Object.assign(brief(id), { reperes: pseudo ? undefined : G.describe(id) || undefined })) };
        if (q && pseudo && !/^P\d+$/i.test(q)) res.note = 'Pseudonymisation active : la recherche par nom est désactivée. Utilise les personnes reconnues dans la question, ou filtre par sexe, statut, années ou lieu.';
        if (all.length > res.personnes.length) res.tronque = true;
        return res;
      },
      get_person(inp) {
        const id = needPerson(inp.ref), p = P(id);
        const o = brief(id);
        if (!pseudo) { if (p.birthSurname) o.nom_de_naissance = p.birthSurname; if (p.nicknames && p.nicknames.length) o.surnoms = p.nicknames; }
        if (p.birth && (p.birth.date || p.birth.place)) o.naissance = { date: dateOf(p.birth), lieu: p.birth.place || undefined };
        if (p.death && (p.death.date || p.death.place)) o.deces = { date: dateOf(p.death), lieu: p.death.place || undefined };
        o.parents = G.parentLinks(id).map((f) => Object.assign(brief(f.parent), { filiation: Core.FILIATION_KIND_LABEL[f.kind] || 'biologique' }));
        o.unions = G.unionsOf(id).map((u) => unionInfo(u, id));
        const inUnion = new Set(o.unions.flatMap((u) => u.enfants.map((e) => e.ref)));
        const other = G.children(id).filter((c) => !inUnion.has(C(c)));
        if (other.length) o.enfants_hors_union_connue = other.map(brief);
        const s = G.siblings(id);
        o.freres_soeurs = s.full.map((x) => Object.assign(brief(x.id), x.uncertain ? { un_seul_parent_connu: true } : {}));
        if (s.half.length) o.demi_freres_soeurs = s.half.map((x) => Object.assign(brief(x.id), { parent_commun: x.via.map(C) }));
        if (s.step.length) o.quasi_freres_soeurs = s.step.map((x) => brief(x.id));
        const br = branches.filter((b) => Branches.members(G, b).has(id)).map(branchName);
        if (br.length) o.branches = br;
        if (id === refId) o.est_l_utilisatrice = true;
        if (inp.include_notes) {
          for (const [k, lab] of [['bio', 'biographie'], ['notes', 'notes'], ['memories', 'souvenirs']]) if (p[k]) o[lab] = encText(p[k], [id]);
        } else if (p.bio || p.notes || p.memories) o.a_des_notes = true;
        return o;
      },
      get_relationship(inp) {
        const a = needPerson(inp.a), b = needPerson(inp.b);
        const rels = G.relationships(a, b);
        if (!rels.length) return { liens: [], conclusion: 'Aucun lien de parenté ni d’alliance trouvé dans l’arbre entre ' + C(a) + ' et ' + C(b) + ' (jusqu’à 10 générations).' };
        return {
          note: 'Chaque lien décrit ce que ' + C(b) + ' est pour ' + C(a) + '.',
          liens: rels.slice(0, 12).map((r) => {
            const ids = [...G.relationshipPathIds(r), a, b];
            const o = { lien: r.label, nature: r.kind === 'sang' ? 'par le sang' : r.kind === 'union' ? 'union directe' : 'par alliance' };
            if (r.side) o.cote = r.side;
            if (r.half) o.demi = true;
            if (r.link) { o.generations_montee = r.link.up; o.generations_descente = r.link.down; o.ancetres_communs = r.link.ancestors.map(C); }
            o.explication = (r.explain || []).map((l) => encText(l, ids));
            o.personnes_du_chemin = [...G.relationshipPathIds(r)].map(C);
            return o;
          }),
          plusieurs_liens: rels.length > 1 || undefined,
        };
      },
      common_ancestors(inp) {
        const a = needPerson(inp.a), b = needPerson(inp.b);
        const ax = G.ancestors(a, 15), bx = G.ancestors(b, 15);
        ax.set(a, 0); bx.set(b, 0);
        const close = G.closestCommonAncestors(a, b, 15);
        const all = G.commonAncestors(a, b, 15);
        return {
          plus_proches: close.map((x) => Object.assign(brief(x), { generations_depuis_a: ax.get(x), generations_depuis_b: bx.get(x) })),
          nombre_total_ancetres_communs: all.size,
          apparentes_par_le_sang: close.length > 0,
        };
      },
      get_ancestors(inp) {
        const id = needPerson(inp.ref);
        const max = Math.min(Math.max(1, inp.max_generations || 4), 12);
        const m = G.ancestors(id, max);
        const by = {};
        for (const [x, d] of m) (by[d] = by[d] || []).push(x);
        let n = 0;
        const gens = Object.keys(by).sort((x, y) => x - y).map((d) => ({ generation: +d, personnes: by[d].slice(0, Math.max(0, LIMIT - n)).map((x) => { n++; return brief(x); }), nombre: by[d].length }));
        return { personne: C(id), total: m.size, par_generation: gens, tronque: m.size > LIMIT || undefined };
      },
      get_descendants(inp) {
        const id = needPerson(inp.ref);
        const max = Math.min(Math.max(1, inp.max_generations || 3), 12);
        const m = G.descendants(id, max);
        const by = {};
        for (const [x, d] of m) (by[d] = by[d] || []).push(x);
        let n = 0;
        const gens = Object.keys(by).sort((x, y) => x - y).map((d) => ({ generation: +d, personnes: by[d].slice(0, Math.max(0, LIMIT - n)).map((x) => { n++; return brief(x); }), nombre: by[d].length }));
        return { personne: C(id), total: m.size, par_generation: gens, tronque: m.size > LIMIT || undefined };
      },
      get_relatives(inp) {
        // Parents par le sang à une distance donnée : on remonte de « up » générations puis on redescend de « down ».
        const id = needPerson(inp.ref);
        const up = Math.min(Math.max(0, inp.up | 0), 8), down = Math.min(Math.max(0, inp.down | 0), 8);
        const anc = G.ancestors(id, up);
        const tops = up === 0 ? [id] : [...anc].filter(([, d]) => d === up).map(([x]) => x);
        // exclure les parents plus proches : descendants d'un ancêtre plus proche (ou de soi) au niveau équivalent
        const closer = new Set([id]);
        const levels = [[id, 0]].concat([...anc].filter(([, d]) => d < up));
        for (const [x, d] of levels) {
          const need = down - (up - d);
          if (need < 0) continue;
          if (need === 0) { closer.add(x); continue; }
          for (const [y, dd] of G.descendants(x, need)) if (dd === need) closer.add(y);
        }
        const out = new Map();
        for (const t of tops) {
          if (down === 0) { out.set(t, [t]); continue; }
          for (const [y, d] of G.descendants(t, down)) if (d === down && !closer.has(y) && y !== id) { if (!out.has(y)) out.set(y, []); out.get(y).push(t); }
        }
        if (up > 0 && down > 0) for (const c of G.ancestors(id, up).keys()) out.delete(c);
        const list = [...out.keys()];
        return { personne: C(id), montee: up, descente: down, total: list.length, personnes: list.slice(0, LIMIT).map((y) => Object.assign(brief(y), { par: (out.get(y) || []).filter((t) => t !== y).map(C) })), tronque: list.length > LIMIT || undefined };
      },
      find_unions(inp) {
        const kind = inp.kind || 'toutes';
        let us = G.activeUnions();
        if (kind === 'divorces') us = us.filter((u) => u.endReason === 'divorce');
        else if (kind === 'en_cours') us = us.filter((u) => u.status !== 'ended');
        else if (kind === 'terminees') us = us.filter((u) => u.status === 'ended');
        else if (kind === 'entre_apparentes') us = us.filter((u) => G.unionIsConsanguine(u));
        else if (kind === 'unions_multiples') {
          const ids = G.activePersons().filter((p) => G.unionsOf(p.id).length > 1).map((p) => p.id);
          return { total: ids.length, personnes: ids.slice(0, LIMIT).map((id) => Object.assign(brief(id), { nombre_unions: G.unionsOf(id).length })) };
        }
        return { total: us.length, unions: us.slice(0, LIMIT).map((u) => ({ conjoints: u.partners.map(brief), type: Core.UNION_TYPE_LABEL[u.type] || 'union', etat: u.status === 'ended' ? 'terminée (' + (Core.END_REASON_LABEL[u.endReason] || 'non précisée') + ')' : 'en cours', debut: u.startDate || undefined, nombre_enfants: G.childrenOfUnion(u).length })), tronque: us.length > LIMIT || undefined };
      },
      family_stats() {
        const s = G.stats();
        const o = { personnes: s.persons, vivants: s.alive, decedes: s.deceased, statut_inconnu: s.unknown, hommes: s.men, femmes: s.women, generations: s.generations, unions: s.unions, unions_en_cours: s.currentUnions, divorces: s.divorces, liens_de_filiation: s.filiations, photos: s.photos, noms_de_famille_differents: s.surnames, unions_entre_apparentes: s.consanguineUnions, naissance_la_plus_ancienne: s.oldestBirth };
        if (!pseudo) {
          const cnt = new Map();
          for (const p of G.activePersons()) if (p.surname) cnt.set(p.surname, (cnt.get(p.surname) || 0) + 1);
          o.noms_les_plus_frequents = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, c]) => n + ' (' + c + ')');
        }
        if (refId) o.utilisatrice = C(refId);
        return o;
      },
      list_branches() {
        return { branches: branches.map((b) => { const st = Branches.stats(G, b); return { ref: codes.bcode(b.id), nom: branchName(b), references: b.rootIds.filter((r) => G.isActive(r)).map(C), membres: st.members, descendants: st.descendants, generations: st.generations, vivants: st.alive, decedes: st.deceased }; }) };
      },
      branch_members(inp) {
        const bid = codes.bid(inp.branch);
        const b = branches.find((x) => x.id === bid);
        if (!b) throw new Error('Branche inconnue : ' + inp.branch + '. Utilise list_branches.');
        const m = Branches.members(G, b);
        const ids = [...m.keys()];
        return { branche: branchName(b), total: ids.length, membres: ids.slice(0, LIMIT).map((id) => Object.assign(brief(id), { role: { root: 'référence', descendant: 'descendant', spouse: 'conjoint', member: 'membre' }[m.get(id)] })), tronque: ids.length > LIMIT || undefined };
      },
      check_consistency() {
        const iss = G.checkConsistency();
        return { total: iss.length, problemes: iss.slice(0, 40).map((i) => ({ niveau: { error: 'erreur', warn: 'à vérifier', info: 'information' }[i.level] || i.level, message: encText(i.msg, i.ids), personnes: (i.ids || []).map(C) })) };
      },
    };

    const S = (props, req) => ({ type: 'object', properties: props, required: req || [], additionalProperties: false });
    const REF = { type: 'string', description: 'Code d’une personne, par exemple « P12 ».' };
    const definitions = [
      { name: 'search_persons', description: 'Cherche des personnes de l’arbre. ' + (pseudo ? 'La recherche par nom est désactivée (pseudonymisation) : filtre par sexe, statut, années de naissance ou lieu, ou passe un code P… dans query.' : 'Recherche par nom, prénom ou surnom (tolère les fautes), avec filtres facultatifs.') + ' Renvoie au plus 60 personnes.', input_schema: S({ query: { type: 'string', description: pseudo ? 'Code P… (facultatif).' : 'Nom, prénom ou surnom (facultatif).' }, sex: { type: 'string', enum: ['homme', 'femme'] }, status: { type: 'string', enum: ['vivant', 'décédé', 'inconnu'] }, born_after: { type: 'integer' }, born_before: { type: 'integer' }, place: { type: 'string', description: 'Lieu de naissance ou de décès.' }, limit: { type: 'integer' } }) },
      { name: 'get_person', description: 'Fiche d’une personne : dates, lieux, parents (avec le type de filiation), chaque union (conjoint, type, début, fin, divorce ou décès, enfants de cette union), frères et sœurs, demi-frères et sœurs, branches. Notes et biographie seulement si include_notes est vrai.', input_schema: S({ ref: REF, include_notes: { type: 'boolean' } }, ['ref']) },
      { name: 'get_relationship', description: 'Calcule tous les liens entre deux personnes (sang, union, alliance), avec le côté, les ancêtres communs et l’explication du chemin. Le résultat dit ce que b est pour a. Toujours utiliser cet outil pour affirmer un lien de parenté.', input_schema: S({ a: REF, b: REF }, ['a', 'b']) },
      { name: 'common_ancestors', description: 'Ancêtres communs les plus proches de deux personnes, avec le nombre de générations de chaque côté.', input_schema: S({ a: REF, b: REF }, ['a', 'b']) },
      { name: 'get_ancestors', description: 'Ancêtres d’une personne, rangés par génération (1 = parents, 2 = grands-parents…).', input_schema: S({ ref: REF, max_generations: { type: 'integer' } }, ['ref']) },
      { name: 'get_descendants', description: 'Descendants d’une personne, rangés par génération (1 = enfants, 2 = petits-enfants…).', input_schema: S({ ref: REF, max_generations: { type: 'integer' } }, ['ref']) },
      { name: 'get_relatives', description: 'Parents par le sang à une distance donnée : remonter de « up » générations puis redescendre de « down ». Exemples : cousins germains up=2 down=2 ; oncles et tantes up=2 down=1 ; neveux et nièces up=1 down=2 ; cousins issus de germains up=3 down=3 ; grands-parents up=2 down=0 ; petits-enfants up=0 down=2.', input_schema: S({ ref: REF, up: { type: 'integer' }, down: { type: 'integer' } }, ['ref', 'up', 'down']) },
      { name: 'find_unions', description: 'Liste des unions de l’arbre selon un critère.', input_schema: S({ kind: { type: 'string', enum: ['toutes', 'en_cours', 'terminees', 'divorces', 'entre_apparentes', 'unions_multiples'] } }, ['kind']) },
      { name: 'family_stats', description: 'Statistiques générales de l’arbre (nombre de personnes, vivants, générations, unions, divorces…).', input_schema: S({}) },
      { name: 'list_branches', description: 'Branches familiales définies par l’utilisatrice, avec leurs chiffres.', input_schema: S({}) },
      { name: 'branch_members', description: 'Membres d’une branche familiale.', input_schema: S({ branch: { type: 'string', description: 'Code de branche, par exemple « B1 ».' } }, ['branch']) },
      { name: 'check_consistency', description: 'Incohérences possibles dans les données (dates impossibles, statuts à vérifier…).', input_schema: S({}) },
    ];

    function run(name, input) {
      const fn = tools[name];
      if (!fn) return { error: true, content: 'Outil inconnu : ' + name };
      try { return { content: JSON.stringify(fn(input || {})) }; }
      catch (e) { return { error: true, content: e.message }; }
    }

    // Reconnaît les personnes citées dans une question, pour les signaler au modèle sans transmettre les noms
    function recognize(text) {
      const words = [];
      const re = /[\p{L}][\p{L}'’-]*/gu;
      let m;
      while ((m = re.exec(text))) words.push({ w: m[0], s: m.index, e: m.index + m[0].length, n: normalizeText(m[0]) });
      const tokenSet = new Set();
      for (const p of G.activePersons()) for (const t of G.nameTokens(p)) if (t.length > 1) tokenSet.add(t);
      const found = [];
      let i = 0;
      while (i < words.length) {
        let best = null;
        for (let len = Math.min(4, words.length - i); len >= 1; len--) {
          const span = words.slice(i, i + len);
          if (span.some((x) => STOP.has(x.n) || !tokenSet.has(x.n))) continue;
          const res = G.search(span.map((x) => x.w).join(' '), { limit: 12, min: 0.9 });
          if (res.length) { best = { s: span[0].s, e: span[len - 1].e, text: text.slice(span[0].s, span[len - 1].e), ids: res.map((r) => r.person.id), len }; break; }
        }
        if (best) { found.push(best); i += best.len; } else i++;
      }
      return found;
    }
    // Prépare le message de l'utilisatrice : codes à la place des noms reconnus (si pseudonymisation) + liste des correspondances
    function prepareUserText(text) {
      const found = recognize(text);
      let out = text;
      if (pseudo) for (const f of found.slice().reverse()) out = out.slice(0, f.s) + '«' + (f.ids.length === 1 ? C(f.ids[0]) : f.ids.map(C).join(' ou ')) + '»' + out.slice(f.e);
      if (pseudo) out = encText(out, []);
      const notes = found.map((f) => (pseudo ? '«' + (f.ids.length === 1 ? C(f.ids[0]) : f.ids.map(C).join(' ou ')) + '»' : '« ' + f.text + ' »') + ' → ' + (f.ids.length === 1 ? C(f.ids[0]) : 'homonymes possibles : ' + f.ids.map((id) => C(id) + ' (' + summary(id) + ')').join(' ; ')));
      return { text: out, block: notes.length ? '[Personnes de l’arbre reconnues dans ce message : ' + notes.join(' | ') + ']' : '', ids: [...new Set(found.flatMap((f) => f.ids))] };
    }
    function summary(id) {
      const p = P(id), bits = [sexLabel(p)];
      const by = yearOf(p.birth && p.birth.date); if (by) bits.push('naissance ' + by);
      const ps = G.parents(id); if (ps.length) bits.push('enfant de ' + ps.map(C).join(' et '));
      return bits.join(', ');
    }

    function systemPrompt(extra) {
      const lines = [
        'Tu es l’assistant généalogique de l’application Ngèyeen. Tu discutes en français, naturellement, avec la personne qui gère cet arbre familial.',
        '',
        'Règles sur les faits familiaux :',
        '- Tout fait sur cette famille (qui est qui, dates, unions, divorces, liens de parenté, nombres) doit venir des outils. N’invente jamais rien. Si l’arbre ne contient pas l’information, dis-le clairement et propose comment la compléter.',
        '- Pour affirmer un lien de parenté, utilise get_relationship : le moteur fait le calcul exact. Tu peux enchaîner plusieurs outils avant de répondre.',
        '- Distingue toujours ce qui vient de l’arbre (« d’après votre arbre… ») de tes connaissances générales (généalogie, traditions, histoire, conseils de recherche), que tu présentes comme telles.',
        '- Si plusieurs personnes peuvent correspondre (homonymes), demande laquelle avant de conclure, en les distinguant par leurs repères.',
        '- Tu ne peux rien modifier dans l’arbre : tu lis seulement. Si on te demande une modification, explique où la faire dans l’application.',
        '',
        'Format :',
        '- Désigne chaque personne de l’arbre par son code entre doubles crochets, par exemple [[P12]] : l’application affiche son vrai nom, cliquable. N’écris jamais un code sans les crochets.',
        '- Réponds en Markdown (titres courts, listes, gras) quand c’est utile. Adapte la longueur à la demande : bref pour une question simple, détaillé et pédagogique quand on te demande d’expliquer ou de développer.',
        '- Explique les liens complexes étape par étape (montée vers l’ancêtre commun, puis descente).',
        '- Quand c’est pertinent, fais une observation utile ou propose une piste de recherche.',
      ];
      if (pseudo) lines.push('', 'Confidentialité : les noms ont été remplacés par des codes (P1, P2…). C’est voulu. Ne cherche pas à deviner les noms et n’écris pas « (nom masqué) » dans tes réponses : utilise les codes [[P…]]. Les personnes citées dans la question sont signalées entre « ».');
      else lines.push('', 'Les personnes citées dans la question sont signalées avec leur code ; utilise search_persons pour les autres noms.');
      if (refId) lines.push('L’utilisatrice elle-même est [[' + C(refId) + ']] dans l’arbre : « mon », « ma », « mes » désignent ses liens.');
      else lines.push('L’utilisatrice n’a pas indiqué qui elle est dans l’arbre. Si elle dit « mon père », demande-lui de choisir sa fiche (fiche → « C’est moi »).');
      if (extra) lines.push(extra);
      return lines.join('\n');
    }

    return { definitions, run, prepareUserText, recognize, systemPrompt, codes, encText, pseudo };
  }

  // Remplace [[P12]] par des segments affichables { p: id } ou du texte
  function decodeRefs(text, codes, G) {
    const out = [];
    const re = /\[\[\s*(P\d+)\s*\]\]|«\s*(P\d+)\s*»/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const id = codes.id(m[1] || m[2]);
      out.push(id && G.person(id) ? { p: id } : (m[1] || m[2]));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  return { createToolbox, createCodes, decodeRefs };
});
