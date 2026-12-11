/* Généalogie — export et import GEDCOM 5.5.1 avec rapport des pertes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GenGedcom = factory(root.GenCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const QUAL_OUT = { vers: 'ABT', avant: 'BEF', 'après': 'AFT' };
  const QUAL_IN = { ABT: 'vers', EST: 'vers', CAL: 'vers', BEF: 'avant', AFT: 'après' };

  function gedDate(date, qual) {
    if (!date) return '';
    const [y, m, d] = date.split('-');
    let s = y;
    if (m) s = MONTHS[+m - 1] + ' ' + s;
    if (d) s = (+d) + ' ' + s;
    return (QUAL_OUT[qual] ? QUAL_OUT[qual] + ' ' : '') + s;
  }
  function parseGedDate(s) {
    if (!s) return { date: '', qual: '' };
    const parts = s.trim().toUpperCase().split(/\s+/);
    let qual = '';
    if (QUAL_IN[parts[0]]) qual = QUAL_IN[parts.shift()];
    if (parts[0] === 'BET' || parts[0] === 'FROM') { qual = 'vers'; parts.shift(); }
    let d = null, m = null, y = null;
    for (const p of parts) {
      if (/^\d{3,4}$/.test(p) && y == null) y = p.padStart(4, '0');
      else if (MONTHS.includes(p) && m == null) m = MONTHS.indexOf(p) + 1;
      else if (/^\d{1,2}$/.test(p) && d == null && m == null) d = +p;
      if (y) break;
    }
    if (!y) return { date: '', qual: '' };
    let date = y;
    if (m) date += '-' + String(m).padStart(2, '0');
    if (m && d) date += '-' + String(d).padStart(2, '0');
    return { date, qual };
  }
  const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
  function textLines(level, tag, text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    lines.forEach((ln, i) => {
      const chunks = ln.match(/.{1,200}/g) || [''];
      chunks.forEach((c, j) => out.push(i === 0 && j === 0 ? `${level} ${tag} ${c}` : `${level + 1} ${j === 0 ? 'CONT' : 'CONC'} ${c}`));
    });
    return out;
  }

  function exportGedcom(G) {
    const losses = new Set();
    const L = ['0 HEAD', '1 SOUR GENEALOGIE_FAMILIALE', '2 NAME Généalogie familiale', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', '1 LANG French'];
    const ids = new Map(); let n = 1;
    for (const p of G.activePersons()) ids.set(p.id, 'I' + n++);
    // Familles : une par union, plus une par groupe de parents sans union enregistrée
    const fams = []; let fn = 1;
    for (const u of G.activeUnions()) fams.push({ key: 'F' + fn++, union: u, partners: u.partners.slice(), children: [] });
    const famOfChild = new Map();
    for (const p of G.activePersons()) {
      const links = G.parentLinks(p.id);
      if (!links.length) continue;
      const u = G.unionForChild(p.id);
      let fam = u ? fams.find((f) => f.union === u) : null;
      if (!fam) {
        const ps = links.map((f) => f.parent).slice(0, 2).sort();
        fam = fams.find((f) => !f.union && f.partners.join() === ps.join());
        if (!fam) { fam = { key: 'F' + fn++, union: null, partners: ps, children: [] }; fams.push(fam); }
      }
      const kinds = links.filter((f) => fam.partners.includes(f.parent)).map((f) => f.kind);
      fam.children.push({ id: p.id, kind: kinds[0] || 'biological' });
      famOfChild.set(p.id, fam);
      if (links.length > 2) losses.add('Personnes ayant plus de deux parents (ex. parents biologiques et adoptifs) : seuls deux sont rattachés à une même famille GEDCOM.');
      for (const f of links) if (!fam.partners.includes(f.parent)) {
        // parent supplémentaire (adoptif…) → famille séparée
        let extra = fams.find((x) => !x.union && x.partners.length === 1 && x.partners[0] === f.parent);
        if (!extra) { extra = { key: 'F' + fn++, union: null, partners: [f.parent], children: [] }; fams.push(extra); }
        extra.children.push({ id: p.id, kind: f.kind });
      }
    }
    const famsOf = new Map();
    for (const f of fams) for (const pid of f.partners) { if (!famsOf.has(pid)) famsOf.set(pid, []); famsOf.get(pid).push(f.key); }
    const famcOf = new Map();
    for (const f of fams) for (const c of f.children) { if (!famcOf.has(c.id)) famcOf.set(c.id, []); famcOf.get(c.id).push({ key: f.key, kind: c.kind }); }

    for (const p of G.activePersons()) {
      L.push(`0 @${ids.get(p.id)}@ INDI`);
      const given = clean(p.givenNames || (!p.surname ? p.provisional : '')), sur = clean(p.surname);
      L.push(`1 NAME ${given} /${sur}/`.replace(/\s+/g, ' '));
      if (given) L.push(`2 GIVN ${given}`);
      if (sur) L.push(`2 SURN ${sur}`);
      for (const nk of p.nicknames || []) L.push(`2 NICK ${clean(nk)}`);
      if (p.birthSurname && p.birthSurname !== p.surname) { L.push(`1 NAME ${given} /${clean(p.birthSurname)}/`); L.push('2 TYPE birth'); }
      L.push(`1 SEX ${p.sex === 'M' ? 'M' : p.sex === 'F' ? 'F' : p.sex === 'X' ? 'X' : 'U'}`);
      if (p.birth && (p.birth.date || p.birth.place)) { L.push('1 BIRT'); if (p.birth.date) L.push('2 DATE ' + gedDate(p.birth.date, p.birth.qual)); if (p.birth.place) L.push('2 PLAC ' + clean(p.birth.place)); }
      if (p.status === 'deceased' || (p.death && (p.death.date || p.death.place))) {
        if (p.death && (p.death.date || p.death.place)) { L.push('1 DEAT'); if (p.death.date) L.push('2 DATE ' + gedDate(p.death.date, p.death.qual)); if (p.death.place) L.push('2 PLAC ' + clean(p.death.place)); }
        else L.push('1 DEAT Y');
      }
      if (p.status === 'unknown') losses.add('Le statut « inconnu » (vivant ou décédé) n’a pas d’équivalent standard : il est exporté comme une simple absence de décès.');
      if (p.bio) L.push(...textLines(1, 'NOTE', 'Biographie : ' + p.bio));
      if (p.notes) L.push(...textLines(1, 'NOTE', p.notes));
      if (p.memories) L.push(...textLines(1, 'NOTE', 'Souvenirs : ' + p.memories));
      if (p.photoId || (p.gallery || []).length) losses.add('Les photographies ne sont pas incluses dans le fichier GEDCOM (utilisez la sauvegarde JSON complète).');
      for (const k of famcOf.get(p.id) || []) { L.push(`1 FAMC @${k.key}@`); if (k.kind && k.kind !== 'biological') L.push('2 PEDI ' + ({ adoptive: 'adopted', foster: 'foster', step: 'foster', unknown: 'birth' })[k.kind]); }
      for (const k of famsOf.get(p.id) || []) L.push(`1 FAMS @${k}@`);
      L.push(`1 _UID ${p.id}`);
    }
    for (const f of fams) {
      L.push(`0 @${f.key}@ FAM`);
      const ps = f.partners.map((x) => G.person(x));
      const husb = ps.find((p) => p.sex === 'M'), wife = ps.find((p) => p !== husb && p.sex === 'F');
      const rest = ps.filter((p) => p !== husb && p !== wife);
      if (husb) L.push(`1 HUSB @${ids.get(husb.id)}@`);
      if (wife) L.push(`1 WIFE @${ids.get(wife.id)}@`);
      for (const r of rest) L.push(`1 ${husb ? 'WIFE' : 'HUSB'} @${ids.get(r.id)}@`);
      if (rest.length) losses.add('Couples dont le sexe des partenaires est inconnu ou identique : les rôles HUSB/WIFE sont attribués arbitrairement.');
      const u = f.union;
      if (u) {
        L.push(u.type === 'partnership' ? '1 EVEN' : '1 MARR');
        if (u.type === 'partnership') L.push('2 TYPE Concubinage');
        else if (u.type !== 'marriage') L.push('2 TYPE ' + (Core.UNION_TYPE_LABEL[u.type] || 'Union'));
        if (u.startDate) L.push('2 DATE ' + gedDate(u.startDate, u.startQual));
        if (u.place) L.push('2 PLAC ' + clean(u.place));
        if (u.status === 'ended') {
          if (u.endReason === 'divorce') { L.push('1 DIV'); if (u.endDate) L.push('2 DATE ' + gedDate(u.endDate, u.endQual)); }
          else if (u.endReason === 'separation') { L.push('1 _SEPR'); if (u.endDate) L.push('2 DATE ' + gedDate(u.endDate, u.endQual)); losses.add('Les séparations sont exportées avec une balise non standard (_SEPR), ignorée par certains logiciels.'); }
          else if (u.endReason === 'death') { L.push('1 _END death'); losses.add('La fin d’union par décès n’a pas de balise standard : elle se déduit de la date de décès.'); }
          else { L.push('1 _END ' + (u.endReason || 'other')); losses.add('Les autres motifs de fin d’union utilisent une balise non standard.'); }
        }
        if (u.notes) L.push(...textLines(1, 'NOTE', u.notes));
      }
      for (const c of f.children) L.push(`1 CHIL @${ids.get(c.id)}@`);
    }
    L.push('0 TRLR');
    losses.add('L’historique des modifications, la corbeille et les paramètres ne font pas partie du format GEDCOM.');
    return { text: L.join('\n') + '\n', losses: [...losses] };
  }

  /* ---------- import ---------- */
  function parseLines(text) {
    const root = { children: [] };
    const stack = [root];
    for (const raw of text.replace(/^﻿/, '').split(/\r?\n|\r/)) {
      if (!raw.trim()) continue;
      const m = raw.trim().match(/^(\d+)\s+(@[^@]+@\s+)?(\S+)(?:\s(.*))?$/);
      if (!m) continue;
      const lvl = +m[1];
      const node = { level: lvl, xref: m[2] ? m[2].trim().slice(1, -1) : null, tag: m[3], value: m[4] || '', children: [] };
      while (stack.length > lvl + 1) stack.pop();
      if (node.tag === 'CONT' || node.tag === 'CONC') {
        const parent = stack[stack.length - 1];
        parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value;
        continue;
      }
      (stack[stack.length - 1].children).push(node);
      stack.push(node);
    }
    return root.children;
  }
  const child = (n, tag) => n.children.find((c) => c.tag === tag);
  const children = (n, tag) => n.children.filter((c) => c.tag === tag);

  // Construit un instantané (persons/unions/filiations) prêt à importer
  function importGedcom(text) {
    const recs = parseLines(text);
    const warnings = new Set();
    const now = new Date().toISOString();
    const pmap = new Map();
    const persons = [], unions = [], filiations = [];
    for (const r of recs.filter((x) => x.tag === 'INDI')) {
      const p = { id: Core.uid('p'), givenNames: '', surname: '', birthSurname: '', provisional: '', nicknames: [], sex: 'U', status: 'unknown', birth: { date: '', qual: '', place: '' }, death: { date: '', qual: '', place: '' }, photoId: null, gallery: [], bio: '', notes: '', memories: '', createdAt: now, updatedAt: now };
      const names = children(r, 'NAME');
      names.forEach((nm, i) => {
        const v = nm.value; const sm = v.match(/\/([^/]*)\//);
        const sur = sm ? sm[1].trim() : '';
        const given = (child(nm, 'GIVN') || {}).value || v.replace(/\/[^/]*\//, '').trim();
        const type = (child(nm, 'TYPE') || {}).value || '';
        if (i === 0) { p.givenNames = given; p.surname = (child(nm, 'SURN') || {}).value || sur; }
        else if (/birth|maiden/i.test(type)) p.birthSurname = sur;
        else p.nicknames.push(v.replace(/\//g, '').trim());
        for (const nk of children(nm, 'NICK')) p.nicknames.push(nk.value);
      });
      if (!p.givenNames && !p.surname) p.provisional = 'Personne ' + r.xref;
      const sx = (child(r, 'SEX') || {}).value;
      p.sex = sx === 'M' ? 'M' : sx === 'F' ? 'F' : sx === 'X' ? 'X' : 'U';
      const b = child(r, 'BIRT') || child(r, 'CHR') || child(r, 'BAPM');
      if (b) { const d = parseGedDate((child(b, 'DATE') || {}).value); p.birth = { date: d.date, qual: d.qual || (b.tag !== 'BIRT' ? 'vers' : ''), place: (child(b, 'PLAC') || {}).value || '' }; }
      const d = child(r, 'DEAT') || child(r, 'BURI');
      if (d) { const dd = parseGedDate((child(d, 'DATE') || {}).value); p.death = { date: dd.date, qual: dd.qual, place: (child(d, 'PLAC') || {}).value || '' }; p.status = 'deceased'; }
      const notes = children(r, 'NOTE').map((n) => n.value).filter((v) => !/^@.*@$/.test(v));
      for (const nt of notes) {
        if (nt.startsWith('Biographie : ')) p.bio = nt.slice(13);
        else if (nt.startsWith('Souvenirs : ')) p.memories = nt.slice(12);
        else p.notes = (p.notes ? p.notes + '\n\n' : '') + nt;
      }
      if (children(r, 'OBJE').length) warnings.add('Les photos référencées dans le GEDCOM (OBJE) ne peuvent pas être importées : ajoutez-les depuis les fiches.');
      if (children(r, 'NOTE').some((n) => /^@.*@$/.test(n.value))) warnings.add('Les notes partagées (références @N…@) ne sont pas importées.');
      persons.push(p); pmap.set(r.xref, { p, rec: r });
    }
    for (const f of recs.filter((x) => x.tag === 'FAM')) {
      const partnerRefs = [...children(f, 'HUSB'), ...children(f, 'WIFE')].map((x) => x.value.replace(/@/g, '')).filter((x) => pmap.has(x));
      const partners = partnerRefs.map((x) => pmap.get(x).p.id);
      if (partners.length === 2) {
        const marr = child(f, 'MARR') || child(f, 'EVEN') || child(f, 'ENGA');
        const div = child(f, 'DIV') || child(f, 'ANUL');
        const sep = child(f, '_SEPR') || child(f, '_SEP');
        const end = child(f, '_END');
        const sd = marr ? parseGedDate((child(marr, 'DATE') || {}).value) : { date: '', qual: '' };
        const u = { id: Core.uid('u'), partners, type: marr && marr.tag === 'EVEN' ? 'partnership' : 'marriage', startDate: sd.date, startQual: sd.qual, place: marr ? (child(marr, 'PLAC') || {}).value || '' : '', status: 'ongoing', endDate: '', endQual: '', endReason: '', notes: children(f, 'NOTE').map((n) => n.value).join('\n'), createdAt: now, updatedAt: now };
        const ty = marr && child(marr, 'TYPE') ? child(marr, 'TYPE').value : '';
        if (/religi/i.test(ty)) u.type = 'religious'; else if (/coutum/i.test(ty)) u.type = 'customary'; else if (/concubin/i.test(ty)) u.type = 'partnership'; else if (/civil/i.test(ty) && !/mariage/i.test(ty)) u.type = 'civil';
        const endNode = div || sep || end;
        if (endNode) {
          u.status = 'ended';
          u.endReason = div ? (div.tag === 'ANUL' ? 'annulment' : 'divorce') : sep ? 'separation' : (end.value === 'death' ? 'death' : 'other');
          const ed = parseGedDate((child(endNode, 'DATE') || {}).value); u.endDate = ed.date; u.endQual = ed.qual;
        } else {
          // union sans fin explicite dont un partenaire est décédé → statut laissé « en cours » mais signalé
          if (partners.some((id) => persons.find((p) => p.id === id).status === 'deceased')) warnings.add('Certaines unions dont un partenaire est décédé sont importées « en cours » : vérifiez-les dans l’outil de cohérence.');
        }
        unions.push(u);
      } else if (partnerRefs.length > 2) warnings.add('Une famille GEDCOM avec plus de deux partenaires a été simplifiée.');
      for (const c of children(f, 'CHIL')) {
        const cref = c.value.replace(/@/g, '');
        if (!pmap.has(cref)) continue;
        const crec = pmap.get(cref).rec;
        const famc = children(crec, 'FAMC').find((x) => x.value.replace(/@/g, '') === f.xref);
        const pedi = famc && child(famc, 'PEDI') ? child(famc, 'PEDI').value.toLowerCase() : 'birth';
        const kind = pedi === 'adopted' ? 'adoptive' : pedi === 'foster' ? 'foster' : 'biological';
        for (const pid of partners.length ? partners : partnerRefs.map((x) => pmap.get(x).p.id)) {
          if (!filiations.some((x) => x.parent === pid && x.child === pmap.get(cref).p.id)) filiations.push({ id: Core.uid('f'), parent: pid, child: pmap.get(cref).p.id, kind, notes: '', createdAt: now, updatedAt: now });
        }
      }
    }
    return { snapshot: { persons, unions, filiations, photos: [] }, warnings: [...warnings], counts: { persons: persons.length, unions: unions.length, filiations: filiations.length } };
  }

  return { exportGedcom, importGedcom, gedDate, parseGedDate };
});
