/* Ngèyeen — Assistant familial.
 * Moteur 100 % local et déterministe : il comprend des questions en français par règles,
 * puis répond uniquement à partir du graphe enregistré (personnes, unions, filiations).
 * Aucune donnée n'est envoyée à l'extérieur. Il ne modifie jamais les données.
 *
 * Une réponse est une liste de lignes ; chaque ligne est une liste de segments :
 *   chaîne de texte | { p: id } (nom cliquable) | { b: texte } (gras)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./branches.js'));
  else root.GenAssistant = factory(root.GenCore, root.GenBranches);
})(typeof self !== 'undefined' ? self : this, function (Core, Branches) {
  'use strict';
  const { fullName, normalizeText, nameScore, dateKey, formatDate, yearOf, g } = Core;

  /* ---------- vocabulaire ---------- */
  const STOP = new Set(('a au aux avec c ca ce ces cet cette ci comment combien d dans de des du donc dont elle elles en entre est et etait '
    + 'eu eux il ils je j l la le les leur leurs lui m ma me mes moi mon n ne nous on ou par pas pour qu que quel quelle quelles quels qui quoi '
    + 's sa se ses son sont sur t ta te tes toi ton tous tout toute toutes tu un une vous y ya t-il est-ce ai as avons avez ont '
    + 'lien liens parente apparente apparentes relation relations famille familial familiale familles personne personnes membre membres '
    + 'enfant enfants fils fille filles garcon garcons petit petite petits petites arriere grand grande grands grandes parent parents pere mere '
    + 'frere freres soeur soeurs demi fratrie cousin cousine cousins cousines germain germaine germains germaines issu issue issus oncle oncles tante tantes '
    + 'neveu neveux niece nieces ancetre ancetres aieul aieux ascendant ascendants ascendance descendant descendants descendance posterite '
    + 'commun commune communs communes epoux epouse epouses mari maris femme femmes conjoint conjointe conjoints marie mariee maries mariage mariages '
    + 'union unions divorce divorces divorcee remariage remariages remarie remariee coepouse coepouses veuf veuve '
    + 'decede decedee decedes deces mort morte morts defunt defunte defunts vivant vivante vivants '
    + 'premier premiere 1er 1ere second seconde deuxieme 2e troisieme 3e quatrieme 4e cinquieme 5e sixieme dernier derniere aine ainee cadet cadette benjamin benjamine '
    + 'generation generations niveau branche branches compare comparer comparaison statistique statistiques chiffres resume '
    + 'manquant manquantes manquants information informations incoherence incoherences erreur erreurs anomalie anomalies verifier verification '
    + 'parle presente montre affiche donne liste lister dis dire sais connais cherche trouve trouver voir savoir veux voudrais peux pouvez '
    + 'maternel maternelle maternels paternel paternelle paternels cote ligne lignee branche tous toutes nombre total '
    + 'ne nee nes nait naissance quand ou age ans annee date dates photo photos combien quels quelles celui celle ceux celles-ci celui-ci-la '
    + 'plusieurs multiple multiples polygame polygamie consanguin consanguine consanguines chemin chemins via selon a-t-elle a-t-il ete etre avoir '
    + 'merci bonjour salut svp stp plait').split(/\s+/));
  const ME = new Set(['mon', 'ma', 'mes', 'moi', 'je', 'j', 'me', 'm']);
  const PRON = new Set(['il', 'elle', 'lui', 'son', 'sa', 'ses', 'leur', 'leurs', 'celui', 'celle', 'eux', 'ils', 'elles']);
  const POSS = new Set(['son', 'sa', 'ses', 'leur', 'leurs']);
  const ORD = { premier: 1, premiere: 1, '1er': 1, '1ere': 1, aine: 1, ainee: 1, second: 2, seconde: 2, deuxieme: 2, '2e': 2, troisieme: 3, '3e': 3, quatrieme: 4, '4e': 4, cinquieme: 5, '5e': 5, sixieme: 6, dernier: -1, derniere: -1, cadet: -1, cadette: -1, benjamin: -1, benjamine: -1 };
  const KID_NOUN = { fils: 'M', garcon: 'M', fille: 'F', enfant: null };
  const bySex = (G, ids, sex) => ids.filter((id) => !sex || G.person(id).sex === sex);
  const partnersOf = (G, x) => [...new Set(G.unionsOf(x).map((u) => G.partnerIn(u, x)))];
  const sibsOf = (G, x) => { const s = G.siblings(x); return [...s.full, ...s.half].map((z) => z.id); };
  // « son père », « ma sœur »… : personnes désignées par rapport à quelqu'un
  const REL_NOUN = {
    pere: (G, x) => bySex(G, G.parents(x), 'M'), mere: (G, x) => bySex(G, G.parents(x), 'F'),
    mari: (G, x) => bySex(G, partnersOf(G, x), 'M'), epoux: (G, x) => partnersOf(G, x),
    epouse: (G, x) => bySex(G, partnersOf(G, x), 'F'), femme: (G, x) => bySex(G, partnersOf(G, x), 'F'), conjoint: (G, x) => partnersOf(G, x), conjointe: (G, x) => partnersOf(G, x),
    frere: (G, x) => bySex(G, sibsOf(G, x), 'M'), soeur: (G, x) => bySex(G, sibsOf(G, x), 'F'),
    fils: (G, x) => bySex(G, G.children(x), 'M'), fille: (G, x) => bySex(G, G.children(x), 'F'),
  };

  /* ---------- segments ---------- */
  const P = (id) => ({ p: id });
  const B = (t) => ({ b: String(t) });
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);

  function toText(G, lines) {
    return lines.map((l) => (l.t === 'li' ? '• ' : '') + l.s.map((x) => typeof x === 'string' ? x : x.p ? fullName(G.person(x.p)) : x.b).join('')).join('\n');
  }

  /* ---------- l'assistant ---------- */
  function createAssistant(G, opts) {
    opts = opts || {};
    const refId = () => (opts.refId && G.isActive(opts.refId) ? opts.refId : null);
    const branches = () => opts.branches || [];

    function tokensOf(p) {
      if (!G._cache.asstTok) G._cache.asstTok = new Map();
      let t = G._cache.asstTok.get(p.id);
      if (!t) { t = G.nameTokens(p); G._cache.asstTok.set(p.id, t); }
      return t;
    }
    // Candidats pour un fragment de nom (tous les mots doivent correspondre)
    function matchSpan(words) {
      const res = [];
      for (const p of G.activePersons()) {
        const toks = tokensOf(p);
        let sum = 0, min = 1;
        for (const w of words) {
          const s = nameScore(w, toks, w.length >= 4);
          sum += s; if (s < min) min = s;
        }
        if (min < 0.75) continue;
        const exact = words.every((w) => toks.includes(w));
        res.push({ id: p.id, score: sum / words.length + (exact ? 0.05 : 0) });
      }
      if (!res.length) return [];
      res.sort((a, b) => b.score - a.score);
      const best = res[0].score;
      return res.filter((r) => r.score >= best - 0.04).map((r) => r.id);
    }

    function ordered(ids) {
      return ids.slice().sort((a, b) => {
        const A = G.person(a), Bp = G.person(b);
        const ka = dateKey(A.birth && A.birth.date), kb = dateKey(Bp.birth && Bp.birth.date);
        if (ka != null && kb != null && ka !== kb) return ka - kb;
        if (ka != null && kb == null) return -1;
        if (ka == null && kb != null) return 1;
        return (A.createdAt || '').localeCompare(Bp.createdAt || '');
      });
    }

    /* ----- analyse de la question : repérage des personnes mentionnées ----- */
    function parse(text, ctx, forced) {
      const norm = normalizeText(text);
      const toks = norm.split(' ').filter(Boolean);
      const subjects = []; // { id, at, kind }
      const consumed = new Set();
      const ambiguous = [];
      const notFound = [];
      const pronounPerson = (tok) => {
        const last = ctx.last || [];
        if (!last.length) return null;
        const want = tok === 'elle' || tok === 'elles' || tok === 'celle' ? 'F' : tok === 'il' || tok === 'ils' || tok === 'celui' ? 'M' : null;
        if (want) { const m = last.find((id) => G.isActive(id) && G.person(id).sex === want); if (m) return m; }
        return last.find((id) => G.isActive(id)) || null;
      };
      let usedMe = false, usedPron = false, ownerUsed = null;
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        // « premier fils de X », « son premier fils », « l'aînée de mes filles »
        if (ORD[t] != null && i + 1 < toks.length && t !== 'second' && KID_NOUN[toks[i + 1]] !== undefined || ORD[t] != null && (t === 'aine' || t === 'ainee' || t === 'cadet' || t === 'cadette') && i + 1 >= toks.length) {
          const noun = toks[i + 1];
          const sex = noun in KID_NOUN ? KID_NOUN[noun] : (t.endsWith('e') && t !== 'aine' ? null : null);
          let owner = null, ownerAt = i;
          const prev = toks[i - 1], prev2 = toks[i - 2];
          if (POSS.has(prev) || POSS.has(prev2)) { owner = ctx.owner && G.isActive(ctx.owner) ? ctx.owner : pronounPerson(prev); usedPron = true; }
          else if (ME.has(prev) || ME.has(prev2)) { owner = refId(); usedMe = true; if (!owner) return { needRef: true }; }
          else if (toks[i + 2] === 'de' || toks[i + 2] === 'du' || toks[i + 2] === 'd') {
            // nom après « de »
            let j = i + 3; const run = [];
            while (j < toks.length && !STOP.has(toks[j]) && !ME.has(toks[j]) && !PRON.has(toks[j])) run.push(toks[j++]);
            if (run.length) {
              const key = run.join(' ');
              const c = forced && forced[key] ? [forced[key]] : matchSpan(run);
              if (c.length > 1) { ambiguous.push({ key, ids: c }); i = j - 1; continue; }
              if (!c.length) { notFound.push(key); i = j - 1; continue; }
              owner = c[0]; ownerAt = i; i = j - 1;
            } else if (ME.has(toks[i + 3])) { owner = refId(); usedMe = true; i = i + 3; }
            else if (POSS.has(toks[i + 3]) || PRON.has(toks[i + 3])) { owner = pronounPerson(toks[i + 3]); usedPron = true; i = i + 3; }
          } else owner = pronounPerson('il');
          if (!owner) continue;
          const kids = ordered(G.children(owner).filter((c) => !sex || G.person(c).sex === sex));
          const n = ORD[t];
          const pick = n === -1 ? kids[kids.length - 1] : kids[n - 1];
          consumed.add(i); consumed.add(i + 1);
          subjects.push({ id: pick || null, at: ownerAt, kind: 'ordinal', owner, sex, n, missing: !pick, nKids: kids.length });
          ownerUsed = owner;
          if (noun in KID_NOUN) i++;
          continue;
        }
        // « son père », « ma sœur », « son épouse » : le parent désigné devient le sujet
        if ((ME.has(t) || POSS.has(t)) && !['ses', 'leurs', 'mes'].includes(t) && REL_NOUN[toks[i + 1]]) {
          const owner = ME.has(t) ? refId() : (ctx.owner && G.isActive(ctx.owner) && false) || pronounPerson(t);
          if (ME.has(t)) usedMe = true; else usedPron = true;
          if (!owner) { if (ME.has(t)) return { needRef: true }; continue; }
          const noun = toks[i + 1];
          const key = 'rel:' + (ME.has(t) ? 'moi' : owner) + ':' + noun;
          const cands = forced && forced[key] ? [forced[key]] : REL_NOUN[noun](G, owner);
          consumed.add(i); consumed.add(i + 1);
          if (cands.length > 1) ambiguous.push({ key, ids: cands, label: (ME.has(t) ? 'votre ' : '') + noun.replace('soeur', 'sœur').replace('pere', 'père').replace('mere', 'mère').replace('epou', 'épou') });
          else subjects.push({ id: cands[0] || null, at: i, kind: 'rel', owner, noun, missing: !cands.length });
          i++;
          continue;
        }
        // « son premier fils », « mon aînée » : le possessif est traité avec l'ordinal qui suit
        if ((ME.has(t) || POSS.has(t)) && (ORD[toks[i + 1]] != null || (toks[i + 1] === 'deux' && ORD[toks[i + 2]] != null))) continue;
        if (ME.has(t)) { const r = refId(); usedMe = true; subjects.push({ id: r, at: i, kind: 'me', missing: !r }); continue; }
        if (PRON.has(t)) {
          const pr = pronounPerson(t);
          usedPron = true;
          if (pr) subjects.push({ id: pr, at: i, kind: 'pron' });
          continue;
        }
        if (STOP.has(t) || t.length < 2 || /^\d+$/.test(t)) continue;
        // séquence de mots candidats (noms)
        let j = i; const run = [];
        while (j < toks.length && !STOP.has(toks[j]) && !ME.has(toks[j]) && !PRON.has(toks[j]) && !/^\d+$/.test(toks[j])) run.push(toks[j++]);
        // découpage glouton : plus long fragment reconnu en premier
        let k = 0;
        while (k < run.length) {
          let found = false;
          for (let len = Math.min(4, run.length - k); len >= 1; len--) {
            const words = run.slice(k, k + len);
            const key = words.join(' ');
            const c = forced && forced[key] ? [forced[key]] : matchSpan(words);
            if (!c.length) continue;
            if (c.length > 1) ambiguous.push({ key, ids: c, at: i + k });
            else subjects.push({ id: c[0], at: i + k, kind: 'name' });
            k += len; found = true; break;
          }
          if (!found) { if (run[k].length >= 3) notFound.push(run[k]); k++; }
        }
        i = j - 1;
      }
      // dédoublonnage en gardant l'ordre
      const seen = new Set();
      const subs = subjects.filter((s) => { const k = s.id || ('?' + s.at); if (seen.has(k)) return false; seen.add(k); return true; });
      return { norm, intentText: toks.filter((_, k) => !consumed.has(k)).join(' '), toks, subjects: subs, ambiguous, notFound, usedMe, usedPron, ownerUsed, named: subs.some((x) => x.kind === 'name') };
    }

    /* ----- formats de réponse ----- */
    const ans = () => ({ lines: [], ids: new Set(), actions: [], focus: null });
    function line(a, t, ...segs) { a.lines.push({ t, s: segs.flat() }); for (const x of segs.flat()) if (x && x.p) a.ids.add(x.p); }
    const say = (a, ...s) => line(a, 'p', ...s);
    const li = (a, ...s) => line(a, 'li', ...s);
    const note = (a, ...s) => line(a, 'note', ...s);
    const head = (a, ...s) => line(a, 'h', ...s);
    function nameList(ids, max) {
      max = max || 40;
      const out = [];
      ids.slice(0, max).forEach((id, i) => { if (i) out.push(i === ids.length - 1 && ids.length <= max ? ' et ' : ', '); out.push(P(id)); });
      if (ids.length > max) out.push(' … et ' + (ids.length - max) + ' autre(s)');
      return out;
    }
    const when = (ev) => ev.qual ? ' ' + formatDate(ev.date, ev.qual) : (ev.date.length > 4 ? ' le ' : ' en ') + formatDate(ev.date, ev.qual);
    function lifeBits(p) {
      const b = [];
      if (p.birth && (p.birth.date || p.birth.place)) b.push(g(p, 'né', 'née', 'né·e') + (p.birth.date ? when(p.birth) : '') + (p.birth.place ? ' à ' + p.birth.place : ''));
      if (p.status === 'deceased') b.push(g(p, 'décédé', 'décédée', 'décédé·e') + (p.death && p.death.date ? when(p.death) : ' (date inconnue)') + (p.death && p.death.place ? ' à ' + p.death.place : ''));
      return b.join(', ');
    }
    const subjectsAction = (a, label) => { if (a.ids.size > 1) a.actions.push({ kind: 'subset', ids: [...a.ids], label: label || 'Afficher ces membres dans l’arbre' }); };

    /* ----- réponses ----- */
    function profile(x) {
      const a = ans(); const X = G.person(x); a.focus = x;
      say(a, P(x), lifeBits(X) ? ', ' + lifeBits(X) + '.' : '.');
      if (X.status !== 'deceased' && X.status !== 'alive') note(a, 'Statut (vivant ou décédé) non renseigné.');
      const ps = G.parents(x);
      if (ps.length) say(a, g(X, 'Fils', 'Fille', 'Enfant') + ' de ', nameList(ps), '.');
      else note(a, 'Parents non enregistrés.');
      const us = G.partners(x);
      if (us.length) {
        say(a, plural(us.length, 'union', 'unions') + ' :');
        us.forEach(({ union: u, partnerId }) => li(a, P(partnerId), ' — ' + Core.unionDescription(u) + ' — ' + plural(G.childrenOfCouple(x, partnerId).length, 'enfant', 'enfants')));
      }
      const kids = G.children(x);
      const sib = G.siblings(x);
      say(a, plural(kids.length, 'enfant', 'enfants') + ' enregistré' + (kids.length > 1 ? 's' : '') + ', ' + plural(G.descendants(x).size, 'descendant', 'descendants') + ' au total ; ' + plural(sib.full.length, 'frère ou sœur', 'frères et sœurs') + (sib.half.length ? ' et ' + plural(sib.half.length, 'demi-frère ou demi-sœur', 'demi-frères et demi-sœurs') : '') + '.');
      const r = refId();
      if (r && r !== x) {
        const rel = G.relationships(r, x);
        if (rel.length) say(a, 'Pour vous : ', B(rel[0].label + (rel[0].side ? ' ' + rel[0].side : '')), rel.length > 1 ? ' (et ' + (rel.length - 1) + ' autre(s) lien(s))' : '', '.');
      }
      const br = Branches.membership(G, branches(), x);
      if (br.length) say(a, 'Branches : ' + br.map((b) => b.name).join(', ') + '.');
      a.actions.push({ kind: 'open', id: x, label: 'Voir la fiche' }, { kind: 'locate', id: x, label: 'Localiser dans l’arbre' });
      return a;
    }

    function relationship(x, y) {
      const a = ans(); a.focus = y;
      const X = G.person(x), Y = G.person(y);
      if (x === y) { say(a, 'Il s’agit de la même personne : ', P(x), '.'); return a; }
      const rels = G.relationships(x, y);
      if (!rels.length) {
        say(a, 'Aucun lien de parenté ni d’alliance n’est déductible des données enregistrées entre ', P(x), ' et ', P(y), ' (recherche sur 10 générations).');
        note(a, 'Si un lien existe, il manque probablement un parent ou une union dans l’arbre.');
        return a;
      }
      const isRef = x === refId();
      say(a, P(y), ' est, pour ', isRef ? 'vous (' : '', P(x), isRef ? ')' : '', rels.length > 1 ? ', apparenté' + g(Y, '', 'e', '·e') + ' de ' + rels.length + ' manières :' : ' :');
      rels.forEach((r, i) => {
        li(a, B(r.label + (r.side ? ' ' + r.side : '')), ' — ' + { sang: 'lien de sang', union: 'union', alliance: 'lien par alliance (mariage)', self: '' }[r.kind] + (r.kind === 'sang' ? ', degré ' + r.degree : ''));
        explainPath(a, x, y, r);
        a.actions.push({ kind: 'path', a: x, b: y, index: i, label: rels.length > 1 ? 'Chemin ' + (i + 1) + ' dans l’arbre' : 'Voir le chemin dans l’arbre' });
      });
      if (rels.some((r) => r.link && r.link.uncertain)) note(a, 'Certains liens reposent sur un seul parent connu : ils pourraient être des demi-liens.');
      if (rels.some((r) => r.kind === 'sang') && rels.some((r) => r.kind !== 'sang')) note(a, 'Les liens de sang (filiation) et les liens par mariage sont distingués ci-dessus.');
      return a;
    }
    // Chemin cliquable d'une relation
    function explainPath(a, x, y, r) {
      const segs = [];
      const bloodChain = (from, l) => {
        const up = l.pathX.slice(); // from … (enfant de l'ancêtre)
        const down = l.pathY.slice().reverse();
        const s = [];
        if (l.down === 0) { // to est ancêtre de from
          const chain = up.concat([l.ancestors[0]]);
          chain.forEach((id, i) => { if (i) s.push(' → '); s.push(P(id)); });
          return s;
        }
        if (l.up === 0) {
          const chain = [from].concat(down);
          chain.forEach((id, i) => { if (i) s.push(' → '); s.push(P(id)); });
          return s;
        }
        up.forEach((id, i) => { if (i) s.push(' → '); s.push(P(id)); });
        s.push(' → [');
        l.ancestors.forEach((id, i) => { if (i) s.push(' et '); s.push(P(id)); });
        s.push(l.ancestors.length > 1 ? ', ancêtres communs] → ' : ', ancêtre commun] → ');
        down.forEach((id, i) => { if (i) s.push(' → '); s.push(P(id)); });
        return s;
      };
      if (r.kind === 'sang') segs.push(...bloodChain(x, r.link));
      else if (r.kind === 'union') segs.push(P(x), ' ⚭ ', P(y));
      else if (r.link && r.linkFrom === x) segs.push(...bloodChain(x, r.link), ' ⚭ ', P(y));
      else if (r.link) segs.push(P(x), ' ⚭ ', ...bloodChain(r.linkFrom, r.link));
      else if (r.path) r.path.forEach((id, i) => { if (i) segs.push(' — '); segs.push(P(id)); });
      if (segs.length) note(a, 'Chemin : ', segs);
    }

    function commonAncestors(x, y) {
      const a = ans();
      const cl = G.closestCommonAncestors(x, y, 12).filter((c) => c !== x && c !== y);
      const direct = G.isAncestor(x, y) ? x : G.isAncestor(y, x) ? y : null;
      if (direct) say(a, P(direct), ' est directement ', g(G.person(direct), 'l’ancêtre', 'l’ancêtre', 'l’ancêtre'), ' de ', P(direct === x ? y : x), '.');
      if (!cl.length && !direct) { say(a, 'Aucun ancêtre commun n’est enregistré pour ', P(x), ' et ', P(y), '.'); return a; }
      if (cl.length) {
        say(a, plural(cl.length, 'ancêtre commun le plus proche', 'ancêtres communs les plus proches') + ' de ', P(x), ' et ', P(y), ' :');
        const ax = G.ancestors(x), ay = G.ancestors(y);
        for (const c of cl) li(a, P(c), ' — ' + gensLabel(ax.get(c)) + ' de ', P(x), ', ' + gensLabel(ay.get(c)) + ' de ', P(y));
        const all = G.commonAncestors(x, y, 12);
        if (all.size > cl.length + (direct ? 1 : 0)) note(a, all.size + ' ancêtres communs au total (en remontant au-delà des plus proches).');
      }
      a.actions.push({ kind: 'path', a: x, b: y, index: 0, label: 'Mettre en évidence dans l’arbre' });
      return a;
    }
    const gensLabel = (d) => d === 1 ? 'parent' : d === 2 ? 'grand-parent' : 'arrière-'.repeat(d - 2) + 'grand-parent';

    function childrenAnswer(x, sexWanted, countOnly) {
      const a = ans(); a.focus = x;
      const X = G.person(x);
      let kids = ordered(G.children(x));
      if (sexWanted) kids = kids.filter((k) => G.person(k).sex === sexWanted);
      const noun = sexWanted === 'M' ? ['fils', 'fils'] : sexWanted === 'F' ? ['fille', 'filles'] : ['enfant', 'enfants'];
      if (!kids.length) { say(a, P(x), ' n’a aucun' + (sexWanted === 'F' ? 'e' : '') + ' ' + noun[0] + ' enregistré' + (sexWanted === 'F' ? 'e' : '') + '.'); note(a, 'Cela ne veut pas dire qu’il n’en existe pas : seuls les liens saisis sont connus.'); return a; }
      say(a, P(x), ' a ', B(plural(kids.length, noun[0], noun[1])), ' enregistré' + (sexWanted === 'F' ? 'e' : '') + (kids.length > 1 ? 's' : '') + (countOnly ? '.' : ' :'));
      // regroupement par union
      const us = G.partners(x);
      const done = new Set();
      if (us.length > 1 || (us.length === 1 && kids.some((k) => !G.childrenOfCouple(x, us[0].partnerId).includes(k)))) {
        for (const { union: u, partnerId } of us) {
          const ks = kids.filter((k) => !done.has(k) && G.childrenOfUnion(u).includes(k));
          if (!ks.length) continue;
          ks.forEach((k) => done.add(k));
          li(a, 'Avec ', P(partnerId), ' (' + Core.unionDescription(u) + ') : ', nameList(ks));
        }
        const rest = kids.filter((k) => !done.has(k));
        const byOther = new Map();
        for (const k of rest) { const o = G.parents(k).filter((p) => p !== x).join('+') || '?'; if (!byOther.has(o)) byOther.set(o, []); byOther.get(o).push(k); }
        for (const [o, ks] of byOther) li(a, o === '?' ? 'Autre parent non renseigné : ' : ['Avec ', ...nameList(o.split('+')), ' : '], nameList(ks));
      } else if (!countOnly) kids.forEach((k, i) => li(a, (i + 1) + '. ', P(k), G.person(k).birth && G.person(k).birth.date ? ' (' + formatDate(G.person(k).birth.date, G.person(k).birth.qual) + ')' : ''));
      else say(a, nameList(kids));
      if (kids.some((k) => !(G.person(k).birth && G.person(k).birth.date))) note(a, 'Ordre de naissance établi d’après les dates connues ; certaines dates manquent.');
      a.ctxList = kids;
      subjectsAction(a);
      return a;
    }

    function kinList(x, what, sideWanted) {
      const a = ans(); a.focus = x;
      const X = G.person(x);
      const sideOf = (rel) => rel.side || '';
      const collect = (pred) => {
        const res = [];
        const cand = new Set();
        // candidats : descendants des ancêtres proches
        for (const [anc, d] of G.ancestors(x, 4)) { cand.add(anc); for (const [c] of G.descendants(anc, d + 2)) cand.add(c); }
        for (const [c] of G.descendants(x, 3)) cand.add(c);
        cand.delete(x);
        for (const c of cand) {
          for (const l of G.bloodLinks(x, c, 6)) if (pred(l)) { res.push({ id: c, l, side: G.sideLabel(l, x), label: G.bloodLabel(l, c, x) }); break; }
        }
        return res;
      };
      let title = '', items = [];
      if (what === 'cousins') { title = 'cousins germains'; items = collect((l) => l.up === 2 && l.down === 2); }
      else if (what === 'cousins2') { title = 'cousins issus de germains'; items = collect((l) => l.up === 3 && l.down === 3); }
      else if (what === 'oncles') { title = 'oncles et tantes'; items = collect((l) => l.up === 2 && l.down === 1); }
      else if (what === 'neveux') { title = 'neveux et nièces'; items = collect((l) => l.up === 1 && l.down === 2); }
      else if (what === 'grandsparents') { title = 'grands-parents'; items = collect((l) => l.up === 2 && l.down === 0); }
      else if (what === 'petitsenfants') { title = 'petits-enfants'; items = collect((l) => l.up === 0 && l.down === 2); }
      else if (what === 'arrierepetits') { title = 'arrière-petits-enfants'; items = collect((l) => l.up === 0 && l.down === 3); }
      if (sideWanted) items = items.filter((it) => it.side.includes(sideWanted));
      items.sort((p, q) => p.side.localeCompare(q.side) || fullName(G.person(p.id)).localeCompare(fullName(G.person(q.id)), 'fr'));
      if (!items.length) {
        const none = { cousins: 'Aucun cousin germain', cousins2: 'Aucun cousin issu de germain', oncles: 'Aucun oncle ni tante', neveux: 'Aucun neveu ni nièce', grandsparents: 'Aucun grand-parent', petitsenfants: 'Aucun petit-enfant', arrierepetits: 'Aucun arrière-petit-enfant' }[what];
        say(a, none + (sideWanted ? ' du côté ' + sideWanted : '') + ' enregistré pour ', P(x), '.');
        if (what !== 'petitsenfants' && what !== 'arrierepetits' && G.parents(x).length < 2) note(a, 'Un ou plusieurs parents ne sont pas enregistrés : la liste peut être incomplète.');
        return a;
      }
      say(a, P(x), ' a ', B(items.length + ' ' + title), sideWanted ? ' du côté ' + sideWanted : '', ' :');
      const bySide = new Map();
      for (const it of items) { const k = it.side || ''; if (!bySide.has(k)) bySide.set(k, []); bySide.get(k).push(it); }
      for (const [side, list] of bySide) {
        if (side) head(a, side.replace(/^du /, 'Du ').replace(/^par /, 'Par ') + ' (' + list.length + ')');
        for (const it of list.slice(0, 60)) li(a, P(it.id), ' — ' + it.label + (it.l.half ? '' : ''), viaText(it));
        if (list.length > 60) note(a, '… et ' + (list.length - 60) + ' autres.');
      }
      if (what === 'oncles') {
        // conjoints des oncles et tantes (par alliance)
        const al = [];
        const seenAl = new Set();
        for (const it of items) for (const u of G.unionsOf(it.id)) { const p = G.partnerIn(u, it.id); const k = p + '|' + it.id; if (seenAl.has(k)) continue; seenAl.add(k); if (!items.some((o) => o.id === p) && !G.parents(x).includes(p)) al.push([p, it.id, u]); }
        if (al.length) { head(a, 'Par alliance (conjoints des oncles et tantes)'); for (const [p, o, u] of al) li(a, P(p), ' — ' + (u.status === 'ended' && u.endReason !== 'death' ? 'ancien' + g(G.person(p), '', 'ne', '·ne') + ' conjoint' + g(G.person(p), '', 'e', '·e') : 'conjoint' + g(G.person(p), '', 'e', '·e')) + ' de ', P(o)); }
      }
      a.ctxList = items.map((i) => i.id);
      subjectsAction(a);
      return a;
    }
    const viaText = (it) => {
      if (!it.l || !it.l.pathX[1]) return '';
      return it.l.up >= 2 ? [' (par ', P(it.l.pathX[1]), ')'] : '';
    };

    function siblingsAnswer(x, onlyHalf) {
      const a = ans(); a.focus = x;
      const s = G.siblings(x);
      const lab = (id) => g(G.person(id), 'frère', 'sœur', 'frère/sœur');
      if (!s.full.length && !s.half.length && !s.step.length) { say(a, 'Aucun frère ni sœur enregistré pour ', P(x), '.'); if (!G.parents(x).length) note(a, 'Ses parents ne sont pas renseignés : la fratrie ne peut pas être déduite.'); return a; }
      if (!onlyHalf && s.full.length) { head(a, 'Frères et sœurs (mêmes parents) : ' + s.full.length); for (const f of ordered(s.full.map((z) => z.id))) li(a, P(f), ' — ' + lab(f)); if (s.full.some((z) => z.uncertain)) note(a, 'Un seul parent est connu : certains pourraient être des demi-frères ou demi-sœurs.'); }
      if (s.half.length) {
        head(a, 'Demi-frères et demi-sœurs : ' + s.half.length);
        for (const h of s.half) {
          const par = h.via[0], P0 = G.person(par);
          li(a, P(h.id), ' — demi-' + lab(h.id) + ' par ', P(par), ' (' + (P0.sex === 'M' ? 'côté paternel' : P0.sex === 'F' ? 'côté maternel' : 'parent commun') + ')');
        }
      }
      if (!onlyHalf && s.step.length) { head(a, 'Quasi-frères et quasi-sœurs (enfants du conjoint d’un parent, sans parent commun) : ' + s.step.length); for (const z of s.step) li(a, P(z.id), ' — enfant de ', P(z.via[1])); }
      a.ctxList = [...s.full, ...s.half].map((z) => z.id);
      subjectsAction(a);
      return a;
    }

    function parentsAnswer(x, which) {
      const a = ans(); a.focus = x;
      const links = G.parentLinks(x);
      let list = links;
      if (which) list = links.filter((f) => G.person(f.parent).sex === which);
      if (!list.length) { say(a, which === 'M' ? 'Le père de ' : which === 'F' ? 'La mère de ' : 'Les parents de ', P(x), which ? ' n’est pas enregistré' + (which === 'F' ? 'e' : '') + '.' : ' ne sont pas enregistrés.'); return a; }
      for (const f of list) {
        const pp = G.person(f.parent);
        li(a, P(f.parent), ' — ' + (f.kind === 'biological' || !f.kind || f.kind === 'unknown' ? g(pp, 'père', 'mère', 'parent') : g(pp, 'père', 'mère', 'parent') + ' (' + Core.FILIATION_KIND_LABEL[f.kind].toLowerCase() + ')') + (lifeBits(pp) ? ', ' + lifeBits(pp) : ''));
      }
      if (!which && list.length === 2) {
        const u = G.unionForChild(x);
        if (u) note(a, 'Issu' + g(G.person(x), '', 'e', '·e') + ' de l’union : ' + Core.unionDescription(u) + '.');
        else note(a, 'Aucune union n’est enregistrée entre ses deux parents.');
      }
      if (!which && list.length === 1) note(a, 'Un seul parent est enregistré.');
      a.ctxList = list.map((f) => f.parent);
      subjectsAction(a);
      return a;
    }

    function unionsAnswer(x) {
      const a = ans(); a.focus = x;
      const us = G.partners(x);
      if (!us.length) { say(a, 'Aucune union enregistrée pour ', P(x), '.'); return a; }
      const X = G.person(x);
      const cur = us.filter((u) => u.state === 'current').length;
      say(a, P(x), ' a ', B(plural(us.length, 'union enregistrée', 'unions enregistrées')), cur > 1 ? ' (dont ' + cur + ' en cours simultanément)' : '', ' :');
      us.forEach(({ union: u, partnerId }, i) => {
        const kids = ordered(G.childrenOfUnion(u));
        li(a, (i + 1) + '. ', P(partnerId), ' — ' + Core.unionDescription(u) + (G.unionIsConsanguine(u) ? ' — union entre apparentés' : ''));
        note(a, kids.length ? [plural(kids.length, 'enfant', 'enfants') + ' de cette union : ', ...nameList(kids)] : 'Aucun enfant enregistré pour cette union.');
      });
      const sameTwice = new Map();
      for (const { partnerId } of us) sameTwice.set(partnerId, (sameTwice.get(partnerId) || 0) + 1);
      for (const [p, n] of sameTwice) if (n > 1) note(a, [P(p), ' et ', P(x), ' se sont unis ' + n + ' fois (remariage ensemble).']);
      a.ctxList = us.map((u) => u.partnerId);
      subjectsAction(a, 'Afficher ces unions dans l’arbre');
      a.actions.push({ kind: 'unions', id: x, label: 'Vue par union' });
      return a;
    }

    function descendantsAnswer(x, maxGen) {
      const a = ans(); a.focus = x;
      const d = G.descendants(x, maxGen);
      if (!d.size) { say(a, 'Aucun descendant enregistré pour ', P(x), '.'); return a; }
      const by = new Map();
      for (const [id, lvl] of d) { if (!by.has(lvl)) by.set(lvl, []); by.get(lvl).push(id); }
      say(a, P(x), ' a ', B(plural(d.size, 'descendant', 'descendants')), ' enregistré' + (d.size > 1 ? 's' : '') + ' sur ' + plural(by.size, 'génération', 'générations') + ' :');
      const names = ['', 'Enfants', 'Petits-enfants', 'Arrière-petits-enfants'];
      for (const lvl of [...by.keys()].sort((p, q) => p - q)) {
        const ids = ordered(by.get(lvl));
        li(a, B((names[lvl] || ('Génération +' + lvl)) + ' (' + ids.length + ')'), ' : ', nameList(ids, 25));
      }
      const gf = G.generationsFrom([x]);
      const multi = [...gf].filter(([, v]) => v.min !== v.max);
      if (multi.length) note(a, [plural(multi.length, 'personne descend', 'personnes descendent') + ' de ', P(x), ' par plusieurs chemins de longueurs différentes (mariages entre apparentés), par exemple ', P(multi[0][0]), ' : génération +' + multi[0][1].min + ' et +' + multi[0][1].max + '.']);
      const alive = [...d.keys()].filter((id) => G.person(id).status === 'alive').length;
      note(a, alive + ' vivant(s), ' + [...d.keys()].filter((id) => G.person(id).status === 'deceased').length + ' décédé(s).');
      a.actions.push({ kind: 'mode', mode: 'descendants', id: x, label: 'Afficher la descendance' });
      return a;
    }

    function ancestorsAnswer(x, maxGen) {
      const a = ans(); a.focus = x;
      const d = G.ancestors(x, maxGen);
      if (!d.size) { say(a, 'Aucun ancêtre enregistré pour ', P(x), '.'); return a; }
      say(a, P(x), ' a ', B(plural(d.size, 'ancêtre enregistré', 'ancêtres enregistrés')), ' :');
      const pat = G.father(x), mat = G.mother(x);
      const side = (par) => par ? new Set([par.id, ...G.ancestors(par.id).keys()]) : new Set();
      const ps = side(pat), ms = side(mat);
      const by = new Map();
      for (const [id, lvl] of d) { if (!by.has(lvl)) by.set(lvl, []); by.get(lvl).push(id); }
      const names = ['', 'Parents', 'Grands-parents', 'Arrière-grands-parents'];
      for (const lvl of [...by.keys()].sort((p, q) => p - q)) {
        const ids = by.get(lvl);
        const pp = ids.filter((i) => ps.has(i) && !ms.has(i)), mm = ids.filter((i) => ms.has(i) && !ps.has(i)), both = ids.filter((i) => ps.has(i) && ms.has(i)), other = ids.filter((i) => !ps.has(i) && !ms.has(i));
        const segs = [B((names[lvl] || ('Génération −' + lvl)) + ' (' + ids.length + ')'), ' : '];
        if (pp.length) segs.push('côté paternel : ', ...nameList(pp, 20), pp.length && (mm.length || both.length || other.length) ? ' ; ' : '');
        if (mm.length) segs.push('côté maternel : ', ...nameList(mm, 20), both.length || other.length ? ' ; ' : '');
        if (both.length) segs.push('des deux côtés : ', ...nameList(both, 20), other.length ? ' ; ' : '');
        if (other.length) segs.push(...nameList(other, 20));
        li(a, segs);
      }
      const dup = [...d.keys()].filter((i) => ps.has(i) && ms.has(i));
      if (dup.length) note(a, 'Certains ancêtres apparaissent à la fois du côté paternel et maternel (mariage entre apparentés) : ils ne sont comptés qu’une fois.');
      a.actions.push({ kind: 'mode', mode: 'ancestors', id: x, label: 'Afficher l’ascendance' });
      return a;
    }

    function generationAnswer(x, n, q) {
      const a = ans();
      const gens = G.generations();
      const max = Math.max(0, ...gens.values());
      if (x) {
        const lv = gens.get(x);
        say(a, P(x), ' appartient à la ', B('génération ' + (lv + 1)), ' sur ' + (max + 1) + ' (la génération 1 est la plus ancienne enregistrée).');
        const r = refId();
        if (r && r !== x) { const d = gens.get(x) - gens.get(r); say(a, d === 0 ? 'C’est votre génération.' : 'Soit ' + Math.abs(d) + ' génération(s) ' + (d > 0 ? 'après' : 'avant') + ' la vôtre.'); }
        const anc = G.parents(x).length ? G.ancestors(x) : null;
        if (anc) {
          for (const t of [...anc.keys()].filter((i) => !G.parents(i).length)) {
            const v = G.generationsFrom([t]).get(x);
            if (v && v.min !== v.max) { note(a, ['Par rapport à ', P(t), ', cette personne est à la fois à ' + v.min + ' et ' + v.max + ' générations (plusieurs chemins de filiation, mariage entre apparentés). Les liens réels sont conservés tels quels.']); break; }
          }
        }
        a.focus = x;
        return a;
      }
      if (n) {
        const ids = [...gens].filter(([, v]) => v === n - 1).map(([id]) => id);
        if (!ids.length) { say(a, 'La génération ' + n + ' n’existe pas : l’arbre en compte ' + (max + 1) + '.'); return a; }
        say(a, B('Génération ' + n), ' : ' + plural(ids.length, 'membre', 'membres') + ' (' + ids.filter((i) => G.person(i).status === 'alive').length + ' vivant(s)).');
        say(a, nameList(ordered(ids), 80));
        a.actions.push({ kind: 'generation', level: n, label: 'Afficher cette génération' });
        subjectsAction(a);
        return a;
      }
      say(a, 'L’arbre compte ', B((max + 1) + ' générations'), ' :');
      for (let l = 0; l <= max; l++) {
        const ids = [...gens].filter(([, v]) => v === l).map(([id]) => id);
        const ys = ids.map((i) => yearOf(G.person(i).birth && G.person(i).birth.date)).filter(Boolean).sort((p, q2) => p - q2);
        li(a, B('Génération ' + (l + 1)), ' : ' + plural(ids.length, 'membre', 'membres') + (ys.length ? ' (nés entre ' + ys[0] + ' et ' + ys[ys.length - 1] + ')' : ''));
      }
      note(a, 'Les générations sont calculées à partir des liens parent-enfant ; les conjoints sont alignés sur leur partenaire.');
      return a;
    }

    function statsAnswer() {
      const a = ans();
      const s = G.stats();
      say(a, B('Statistiques de la famille'));
      li(a, s.persons + ' membres : ' + s.men + ' hommes, ' + s.women + ' femmes' + (s.persons - s.men - s.women ? ', ' + (s.persons - s.men - s.women) + ' sexe non renseigné' : ''));
      li(a, s.alive + ' vivants, ' + s.deceased + ' décédés, ' + s.unknown + ' statut inconnu');
      li(a, s.generations + ' générations' + (s.oldestBirth ? ', naissance la plus ancienne connue : ' + s.oldestBirth : ''));
      li(a, s.unions + ' unions dont ' + s.currentUnions + ' en cours, ' + s.divorces + ' divorce(s), ' + s.consanguineUnions + ' union(s) entre apparentés');
      li(a, s.filiations + ' liens parent-enfant, ' + s.surnames + ' noms de famille, ' + s.photos + ' photo(s)');
      const ps = G.activePersons();
      const parents = ps.filter((p) => G.children(p.id).length);
      if (parents.length) {
        const avg = parents.reduce((t, p) => t + G.children(p.id).length, 0) / parents.length;
        li(a, 'En moyenne ' + avg.toFixed(1).replace('.', ',') + ' enfants par parent');
        const top = parents.slice().sort((p, q) => G.children(q.id).length - G.children(p.id).length)[0];
        li(a, 'Le plus d’enfants enregistrés : ', P(top.id), ' (' + G.children(top.id).length + ')');
      }
      const multi = ps.filter((p) => G.unionsOf(p.id).length > 1);
      if (multi.length) li(a, multi.length + ' personne(s) ayant plusieurs unions');
      return a;
    }

    function deceasedAnswer(x) {
      const a = ans();
      if (x) {
        const X = G.person(x); a.focus = x;
        if (X.status === 'deceased') say(a, P(x), ' est ' + g(X, 'décédé', 'décédée', 'décédé·e') + (X.death && X.death.date ? when(X.death) : ' (date inconnue)') + (X.death && X.death.place ? ' à ' + X.death.place : '') + '.');
        else if (X.status === 'alive') say(a, P(x), ' est ' + g(X, 'vivant', 'vivante', 'vivant·e') + ' d’après les données enregistrées.');
        else say(a, 'Le statut de ', P(x), ' (vivant ou décédé) n’est pas renseigné.');
        return a;
      }
      const ds = G.activePersons().filter((p) => p.status === 'deceased').sort((p, q) => (dateKey(q.death && q.death.date) || -1e9) - (dateKey(p.death && p.death.date) || -1e9));
      say(a, B(plural(ds.length, 'membre décédé', 'membres décédés')), ' sur ' + G.activePersons().length + ' :');
      for (const p of ds.slice(0, 60)) li(a, P(p.id), p.death && p.death.date ? ' — ' + formatDate(p.death.date, p.death.qual) : ' — date inconnue');
      if (ds.length > 60) note(a, '… et ' + (ds.length - 60) + ' autres.');
      const noDate = ds.filter((p) => !(p.death && p.death.date)).length;
      if (noDate) note(a, noDate + ' sans date de décès connue.');
      a.ctxList = ds.map((p) => p.id);
      return a;
    }
    function aliveAnswer() {
      const a = ans();
      const al = G.activePersons().filter((p) => p.status === 'alive');
      const unk = G.activePersons().filter((p) => p.status !== 'alive' && p.status !== 'deceased');
      say(a, B(plural(al.length, 'membre vivant', 'membres vivants')), ' enregistré(s)' + (unk.length ? ', et ' + unk.length + ' dont le statut est inconnu.' : '.'));
      return a;
    }

    function unionsOverview(kind) {
      const a = ans();
      const us = G.activeUnions();
      if (kind === 'divorce') {
        const ds = us.filter((u) => u.endReason === 'divorce');
        say(a, B(plural(ds.length, 'divorce enregistré', 'divorces enregistrés')), ds.length ? ' :' : '.');
        for (const u of ds) li(a, P(u.partners[0]), ' et ', P(u.partners[1]), ' — ' + Core.unionDescription(u));
      } else if (kind === 'remariage') {
        const ev = G.timeline().filter((e) => e.type === 'remarriage');
        say(a, B(plural(ev.length, 'remariage', 'remariages')), ev.length ? ' :' : '.');
        for (const e of ev) li(a, P(e.persons[0]), ' et ', P(e.persons[1]), ' — ' + formatDate(e.date, e.qual));
        note(a, 'Un remariage est une union commencée après la fin d’une union précédente ; les unions simultanées (polygamie) ne sont pas des remariages.');
      } else if (kind === 'multiple') {
        const ps = G.activePersons().filter((p) => G.unionsOf(p.id).length > 1).sort((p, q) => G.unionsOf(q.id).length - G.unionsOf(p.id).length);
        say(a, B(plural(ps.length, 'personne a', 'personnes ont')), ' plusieurs unions :');
        for (const p of ps.slice(0, 60)) {
          const u = G.partners(p.id); const cur = u.filter((x) => x.state === 'current').length;
          li(a, P(p.id), ' — ' + u.length + ' unions' + (cur > 1 ? ' (' + cur + ' simultanées en cours)' : '') + ', ' + plural(G.children(p.id).length, 'enfant', 'enfants'));
        }
      } else if (kind === 'consanguin') {
        const cs = us.filter((u) => G.unionIsConsanguine(u));
        say(a, B(plural(cs.length, 'union entre apparentés', 'unions entre apparentés')), cs.length ? ' :' : '.');
        for (const u of cs) {
          const r = G.relationships(u.partners[0], u.partners[1]).filter((x) => x.kind === 'sang');
          li(a, P(u.partners[0]), ' et ', P(u.partners[1]), ' — ' + r.map((x) => x.label + (x.side ? ' ' + x.side : '')).slice(0, 3).join(' ; '));
        }
        note(a, 'Ces unions relient plusieurs branches : leurs enfants ont souvent des ancêtres communs par leurs deux parents.');
      }
      subjectsAction(a);
      return a;
    }

    function missingAnswer() {
      const a = ans();
      const ps = G.activePersons();
      const noBirth = ps.filter((p) => !(p.birth && p.birth.date));
      const noSex = ps.filter((p) => !p.sex || p.sex === 'U');
      const noStatus = ps.filter((p) => p.status !== 'alive' && p.status !== 'deceased');
      const deadNoDate = ps.filter((p) => p.status === 'deceased' && !(p.death && p.death.date));
      const noParents = ps.filter((p) => !G.parents(p.id).length && !G.unionsOf(p.id).some((u) => G.parents(G.partnerIn(u, p.id)).length));
      const oneParent = ps.filter((p) => G.parents(p.id).length === 1);
      const noPhoto = ps.filter((p) => !p.photoId);
      const isolated = ps.filter((p) => !G.parents(p.id).length && !G.children(p.id).length && !G.unionsOf(p.id).length);
      say(a, B('Informations manquantes'), ' (sur ' + ps.length + ' membres) :');
      const row = (n, txt, list) => { if (n) li(a, n + ' ' + txt, list.length ? [' — par exemple ', ...nameList(list.slice(0, 5).map((p) => p.id), 5)] : ''); };
      row(noBirth.length, 'sans date de naissance', noBirth);
      row(noSex.length, 'sans sexe renseigné', noSex);
      row(noStatus.length, 'sans statut vivant/décédé', noStatus);
      row(deadNoDate.length, 'décédés sans date de décès', deadNoDate);
      row(oneParent.length, 'avec un seul parent enregistré', oneParent);
      row(isolated.length, 'sans aucun lien (isolés)', isolated);
      row(noPhoto.length, 'sans photo', []);
      if (!noBirth.length && !noSex.length && !noStatus.length && !oneParent.length && !isolated.length) say(a, 'Rien d’important ne manque.');
      note(a, 'Les personnes sans parents enregistrés sont souvent les ancêtres les plus anciens : ' + noParents.length + ' au total.');
      return a;
    }

    function consistencyAnswer() {
      const a = ans();
      const is = G.checkConsistency();
      if (!is.length) { say(a, 'Aucune incohérence détectée dans les dates et les liens.'); return a; }
      const lvl = { error: 'Erreur', warn: 'À vérifier', info: 'Remarque' };
      say(a, B(plural(is.length, 'point à vérifier', 'points à vérifier')), ' :');
      for (const i of is.slice(0, 40)) { li(a, lvl[i.level] + ' : ' + i.msg); for (const id of i.ids) a.ids.add(id); }
      if (is.length > 40) note(a, '… et ' + (is.length - 40) + ' autres (voir Paramètres → Vérifier la cohérence).');
      note(a, 'Rien n’est corrigé automatiquement : c’est à vous de décider.');
      return a;
    }

    function compareAnswer(groups) {
      const a = ans();
      const rows = groups.map((gr) => ({ name: gr.name, st: Branches.stats(G, gr.branch) }));
      say(a, B('Comparaison'));
      for (const r of rows) li(a, B(r.name), ' : ' + plural(r.st.members, 'membre', 'membres') + ' dont ' + r.st.descendants + ' par le sang, ' + plural(r.st.generations, 'génération', 'générations') + ', ' + r.st.alive + ' vivant(s), ' + r.st.deceased + ' décédé(s), ' + plural(r.st.unions, 'union', 'unions') + ', ' + plural(r.st.divorces, 'divorce', 'divorces'));
      const big = rows.slice().sort((p, q) => q.st.members - p.st.members)[0];
      if (rows.length > 1 && big.st.members !== rows.find((r) => r !== big).st.members) note(a, 'La plus nombreuse : ' + big.name + '.');
      const sets = groups.map((gr) => Branches.members(G, gr.branch));
      if (sets.length === 2) {
        const both = [...sets[0].keys()].filter((id) => sets[1].has(id));
        if (both.length) note(a, [plural(both.length, 'personne appartient', 'personnes appartiennent') + ' aux deux : ', ...nameList(both, 12), '. Chacune n’a qu’une seule fiche.']);
      }
      return a;
    }

    function help(extra) {
      const a = ans();
      if (extra) say(a, extra);
      say(a, 'Je réponds à partir des données de votre arbre uniquement. Exemples de questions :');
      for (const q of SUGGESTIONS) li(a, q);
      return a;
    }

    /* ----- intention ----- */
    function intentOf(n) {
      const has = (re) => re.test(n);
      if (has(/\b(statistique|statistiques|chiffres|combien de (membres|personnes)|taille de (la|l) (famille|arbre))\b/)) return 'stats';
      if (has(/\b(incoherence|incoherences|erreur|erreurs|anomalie|anomalies|verifi\w*)\b/)) return 'consistency';
      if (has(/\b(manquant\w*|manque\w*|incomplet\w*|lacune\w*|a completer)\b/)) return 'missing';
      if (has(/\b(compar\w*)\b/)) return 'compare';
      if (has(/\bancetres? communs?\b|\bancetre commun\b/)) return 'common';
      if (has(/\bmariages? (entre )?(cousin|apparente)|\bconsanguin\w*|\bunions? entre apparentes\b/)) return 'consanguin';
      if (has(/\b(lien|liens|parente|apparente\w*|relation)\b/) || has(/\bqu est ce que .* pour\b|\bqui est .* pour (moi|lui|elle)\b|\best (il|elle) .* (de|pour) (moi|lui|elle)\b/)) return 'relation';
      if (has(/\b(unions? multiples|plusieurs (epouses|femmes|maris|epoux|unions|conjoints)|polygam\w*)\b/)) return 'multiple';
      if (has(/\bremari\w*\b/)) return 'remariage';
      if (has(/\bdivorc\w*\b/) && !has(/\b(il|elle|lui|son|sa|ses)\b/)) return 'divorce';
      if (has(/\barriere petits? (enfants|fils|filles)\b/)) return 'arrierepetits';
      if (has(/\bpetits? enfants?\b|\bpetits? fils\b|\bpetites? filles?\b/)) return 'petitsenfants';
      if (has(/\bissus? de germains?\b/)) return 'cousins2';
      if (has(/\bcousin\w*\b/)) return 'cousins';
      if (has(/\b(oncle|oncles|tante|tantes)\b/)) return 'oncles';
      if (has(/\b(neveu|neveux|niece|nieces)\b/)) return 'neveux';
      if (has(/\bgrands? (parents?|peres?|meres?)\b/)) return 'grandsparents';
      if (has(/\bdescend\w*|\bposterite\b/)) return 'descendants';
      if (has(/\b(ascendan\w*|ancetres?|aieu\w*)\b/)) return 'ancestors';
      if (has(/\bdemi (freres?|soeurs?)\b/)) return 'halfsiblings';
      if (has(/\b(freres?|soeurs?|fratrie)\b/)) return 'siblings';
      if (has(/\b(enfants?|fils|filles?|garcons?)\b/) && !has(/\b(premier|premiere|1er|1ere|deuxieme|second|seconde|troisieme|dernier|derniere|aine|ainee|cadet|cadette|quatrieme|cinquieme)\b/)) return 'children';
      if (has(/\b(parents|pere|mere)\b/)) return 'parents';
      if (has(/\b(epoux|epouses?|mari|maris|femmes?|conjoints?|mariages?|unions?|marie\w*|coepouses?|divorc\w*)\b/)) return 'unions';
      if (has(/\bgenerations?\b/)) return 'generation';
      if (has(/\b(decede\w*|morts?|morte|deces|defunt\w*|vivant\w*|en vie)\b/)) return has(/\bvivant|en vie\b/) && !has(/\bdecede|mort|deces|defunt/) ? 'alive' : 'deceased';
      if (has(/\b(qui est|qui etait|parle moi|presente|c est qui|qui c est)\b/)) return 'who';
      return null;
    }

    /* ----- point d'entrée ----- */
    function ask(text, ctx, forced) {
      ctx = Object.assign({ last: [] }, ctx || {});
      const raw = String(text || '').trim();
      if (!raw) return { answer: help(), ctx };
      const pr = parse(raw, ctx, forced);
      curParse = pr;
      if (pr.needRef) return { answer: needRef(), ctx };
      const n = pr.norm;
      let intent = intentOf(pr.intentText);
      // question elliptique : « et sa sœur ? », « et avec Awa ? » → même type de question que la précédente
      if ((!intent || intent === 'who') && /^(et|aussi|meme question)\b/.test(n) && ctx.intent && ctx.intent !== 'who') intent = ctx.intent;
      // désambiguïsation : on demande avant de répondre
      if (pr.ambiguous.length) {
        const amb = pr.ambiguous[0];
        const a = ans();
        say(a, amb.label ? 'Plusieurs personnes correspondent à « ' + amb.label + ' ». De qui parlez-vous ?' : 'Plusieurs personnes correspondent à « ' + amb.key + ' ». De qui parlez-vous ?');
        a.choices = amb.ids.slice(0, 12).map((id) => ({ pid: id, label: fullName(G.person(id)), detail: G.describe(id) || lifeBits(G.person(id)) || 'sans autre information', redo: { text: raw, forced: Object.assign({}, forced || {}, { [amb.key]: id }) } }));
        for (const id of amb.ids) a.ids.add(id);
        return { answer: a, ctx };
      }
      const subs = pr.subjects;
      const missingOrd = subs.find((s) => s.kind === 'ordinal' && s.missing);
      if (missingOrd) {
        const a = ans();
        const noun = missingOrd.sex === 'M' ? 'fils' : missingOrd.sex === 'F' ? 'fille' : 'enfant';
        say(a, P(missingOrd.owner), missingOrd.nKids ? ' n’a que ' + plural(missingOrd.nKids, noun, noun === 'fils' ? 'fils' : noun + 's') + ' enregistré(s).' : ' n’a aucun' + (noun === 'fille' ? 'e' : '') + ' ' + noun + ' enregistré' + (noun === 'fille' ? 'e' : '') + '.');
        return { answer: a, ctx: remember(ctx, [missingOrd.owner]) };
      }
      if (subs.some((s) => s.kind === 'me' && s.missing)) return { answer: needRef(), ctx };
      const missingRel = subs.find((s) => s.kind === 'rel' && s.missing);
      if (missingRel) {
        const a = ans();
        say(a, 'Aucun' + (/(mere|epouse|femme|soeur|fille)$/.test(missingRel.noun) ? 'e ' : ' ') + missingRel.noun.replace('soeur', 'sœur').replace('pere', 'père').replace('mere', 'mère').replace('epou', 'épou') + ' n’est enregistré' + (/(mere|epouse|femme|soeur|fille)$/.test(missingRel.noun) ? 'e' : '') + ' pour ', P(missingRel.owner), '.');
        return { answer: a, ctx: remember(ctx, [missingRel.owner]) };
      }
      const ids = subs.map((s) => s.id).filter(Boolean);
      const first = ids[0] || null;
      if (!intent) intent = ids.length >= 2 ? 'relation' : ids.length === 1 ? 'who' : null;
      if (!ids.length && pr.notFound.length && ['who', 'relation', 'children', 'parents', 'unions', 'siblings', 'halfsiblings', 'cousins', 'cousins2', 'oncles', 'neveux', 'grandsparents', 'petitsenfants', 'arrierepetits', 'descendants', 'ancestors', 'common'].includes(intent || 'who')) {
        const a = ans();
        say(a, 'Je ne trouve personne nommé « ' + pr.notFound.join(' ') + ' » dans l’arbre.');
        note(a, 'Vérifiez l’orthographe, ou ajoutez cette personne si elle manque. Je n’invente jamais de personne.');
        return { answer: a, ctx };
      }
      const side = /\bmaternel\w*\b|\bcote de (sa|ma) mere\b/.test(n) ? 'maternel' : /\bpaternel\w*\b|\bcote de (son|mon) pere\b/.test(n) ? 'paternel' : null;
      const genN = (n.match(/\bgeneration (\d+)\b/) || n.match(/\b(\d+)(e|eme|ieme) generation\b/) || [])[1];
      const maxGen = (n.match(/\b(\d+) generations?\b/) || [])[1];
      const needOne = (fn) => {
        if (!first) { const a = ans(); say(a, 'De qui parlez-vous ? Indiquez un nom, par exemple « ' + exampleFor(intent) + ' ».'); return { answer: a, ctx }; }
        const a = fn(first);
        return { answer: a, ctx: remember(ctx, [first], a.ctxList) };
      };
      let res;
      switch (intent) {
        case 'stats': res = { answer: statsAnswer(), ctx }; break;
        case 'consistency': res = { answer: consistencyAnswer(), ctx }; break;
        case 'missing': res = { answer: missingAnswer(), ctx }; break;
        case 'consanguin': res = { answer: unionsOverview('consanguin'), ctx }; break;
        case 'multiple': res = first ? needOne(unionsAnswer) : { answer: unionsOverview('multiple'), ctx }; break;
        case 'remariage': res = first ? needOne(unionsAnswer) : { answer: unionsOverview('remariage'), ctx }; break;
        case 'divorce': res = first ? needOne(unionsAnswer) : { answer: unionsOverview('divorce'), ctx }; break;
        case 'alive': res = first ? needOne((x) => deceasedAnswer(x)) : { answer: aliveAnswer(), ctx }; break;
        case 'deceased': res = first ? needOne((x) => deceasedAnswer(x)) : { answer: deceasedAnswer(null), ctx }; break;
        case 'generation': res = first ? needOne((x) => generationAnswer(x)) : { answer: generationAnswer(null, genN ? +genN : null), ctx }; break;
        case 'compare': res = compare(n, ids, side); break;
        case 'common': {
          const pair = pairOf(ids, pr);
          if (!pair) { res = { answer: askTwo(), ctx }; break; }
          res = { answer: commonAncestors(pair[0], pair[1]), ctx: remember(ctx, pair.filter((i) => i !== refId()).concat(pair)) };
          break;
        }
        case 'relation': {
          let list = ids;
          if (list.length === 1 && refId() && list[0] !== refId()) list = [refId(), list[0]];
          if (list.length < 2) { res = { answer: askTwo(), ctx }; break; }
          if (list.length > 2) {
            const a = ans();
            for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
              const r = relationship(list[i], list[j]);
              r.lines.forEach((l) => a.lines.push(l)); r.ids.forEach((x) => a.ids.add(x)); a.actions.push(...r.actions);
            }
            res = { answer: a, ctx: remember(ctx, list) };
            break;
          }
          res = { answer: relationship(list[0], list[1]), ctx: remember(ctx, [list[1], list[0]].filter((i) => i !== refId()).concat([list[0]])) };
          break;
        }
        case 'children': res = needOne((x) => childrenAnswer(x, /\bfils\b|\bgarcons?\b/.test(n) && !/\bfilles?\b/.test(n) ? 'M' : /\bfilles?\b/.test(n) && !/\bfils\b/.test(n) ? 'F' : null, /\bcombien\b/.test(n))); break;
        case 'parents': res = needOne((x) => parentsAnswer(x, /\bpere\b/.test(n) && !/\bmere\b/.test(n) ? 'M' : /\bmere\b/.test(n) && !/\bpere\b/.test(n) ? 'F' : null)); break;
        case 'unions': res = needOne(unionsAnswer); break;
        case 'siblings': res = needOne((x) => siblingsAnswer(x, false)); break;
        case 'halfsiblings': res = needOne((x) => siblingsAnswer(x, true)); break;
        case 'cousins': case 'cousins2': case 'oncles': case 'neveux': case 'grandsparents': case 'petitsenfants': case 'arrierepetits':
          res = needOne((x) => kinList(x, intent, side)); break;
        case 'descendants': res = needOne((x) => descendantsAnswer(x, maxGen ? +maxGen : undefined)); break;
        case 'ancestors': res = needOne((x) => ancestorsAnswer(x, maxGen ? +maxGen : undefined)); break;
        case 'who': res = needOne(profile); break;
        default: res = { answer: help(ids.length ? null : 'Je n’ai pas compris la question.'), ctx };
      }
      if (res && res.ctx) res.ctx = Object.assign({}, res.ctx, { intent });
      return res;
    }
    function pairOf(ids) {
      if (ids.length >= 2) return ids.slice(0, 2);
      if (ids.length === 1 && refId() && ids[0] !== refId()) return [refId(), ids[0]];
      return null;
    }
    function compare(n, ids, side) {
      const bs = Branches.find(branches(), n);
      let groups = [];
      if (bs.length >= 2) groups = bs.slice(0, 3).map((b) => ({ name: b.name, branch: b }));
      else if (/\bpaternel\w*\b/.test(n) && /\bmaternel\w*\b/.test(n)) {
        const x = ids[0] || refId();
        if (!x) return { answer: needRef(), ctx: {} };
        const f = G.father(x), m = G.mother(x);
        if (!f || !m) { const a = ans(); say(a, 'Les deux parents de ', P(x), ' doivent être enregistrés pour comparer les branches paternelle et maternelle.'); return { answer: a, ctx: {} }; }
        const top = (par) => { const anc = [par.id, ...G.ancestors(par.id).keys()].filter((i) => !G.parents(i).length); return anc.length ? anc : [par.id]; };
        groups = [{ name: 'Branche paternelle', branch: { kind: 'group', extraIds: sideSet(f.id) } }, { name: 'Branche maternelle', branch: { kind: 'group', extraIds: sideSet(m.id) } }];
      } else if (ids.length >= 2) groups = ids.slice(0, 3).map((id) => ({ name: 'Descendance de ' + fullName(G.person(id)), branch: { kind: 'lineage', rootIds: [id], includeSpouses: false } }));
      else {
        const a = ans();
        say(a, 'Que voulez-vous comparer ? Par exemple : « compare la branche paternelle et maternelle », « compare les descendances de X et Y »' + (branches().length ? ', ou deux de vos branches : ' + branches().slice(0, 4).map((b) => '« ' + b.name + ' »').join(', ') : '') + '.');
        return { answer: a, ctx: {} };
      }
      return { answer: compareAnswer(groups), ctx: {} };
    }
    function sideSet(parId) {
      const set = new Set();
      for (const a of [parId, ...G.ancestors(parId).keys()]) { set.add(a); for (const d of G.descendants(a).keys()) set.add(d); }
      return [...set];
    }
    function remember(ctx, ids, list) {
      const last = [...ids.filter(Boolean), ...(ctx.last || [])].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 6);
      return Object.assign({}, ctx, { last, list: list || ctx.list || [], owner: curParse && curParse.ownerUsed ? curParse.ownerUsed : curParse && curParse.named ? null : ctx.owner || null });
    }
    let curParse = null;
    function needRef() {
      const a = ans();
      say(a, 'Je ne sais pas encore qui vous êtes dans l’arbre.');
      note(a, 'Ouvrez votre fiche et touchez « C’est moi » (ou, sur l’Accueil, « Qui êtes-vous ? ») : je pourrai alors répondre aux questions avec « mon », « ma », « mes ».');
      a.actions.push({ kind: 'setref', label: 'Choisir qui je suis' });
      return a;
    }
    function askTwo() { const a = ans(); say(a, 'Pour un lien de parenté, j’ai besoin de deux personnes, par exemple « Quel est le lien entre Awa et Lamine ? ».'); return a; }
    function exampleFor(intent) {
      return ({ children: 'les enfants de Mamadou', parents: 'les parents de Lamine', cousins: 'les cousins de Sokhna', descendants: 'la descendance de Mamadou', ancestors: 'les ancêtres de Mouhamed' })[intent] || 'Qui est Aminata ?';
    }

    return { ask, toText: (lines) => toText(G, lines), intentOf, parse };
  }

  const SUGGESTIONS = [
    'Qui est … ? (un prénom)',
    'Combien a-t-elle d’enfants ?',
    'Quel est mon lien avec … ?',
    'Ancêtres communs de … et … ?',
    'Quels sont les cousins maternels de … ?',
    'Les épouses et les enfants de chaque union de … ?',
    'Statistiques de la famille',
    'Quels mariages entre apparentés ?',
    'Informations manquantes',
    'Combien de générations ?',
  ];

  return { createAssistant, toText, SUGGESTIONS };
});
