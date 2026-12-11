/* Généalogie — données fictives de démonstration couvrant les situations complexes du cahier des charges. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GenDemo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Construit la famille fictive « Diallo – Ndiaye – Sarr » ; renvoie un index nom → id.
  function buildDemo(G) {
    const id = {};
    const P = (key, f) => { id[key] = G.createPerson(f).id; return id[key]; };
    const U = (a, b, f) => G.addUnion(Object.assign({ partners: [id[a], id[b]] }, f || {}));
    const C = (parents, child, kind) => parents.forEach((p) => G.addFiliation(id[p], id[child], kind || 'biological'));

    // Génération 1 — un homme et ses cinq épouses (test 1)
    P('mamadou', { givenNames: 'Mamadou', surname: 'Diallo', sex: 'M', status: 'deceased', birth: { date: '1921-04-02', qual: '', place: 'Kaolack' }, death: { date: '1994-11-20', qual: '', place: 'Dakar' }, bio: 'Commerçant, fondateur de la concession familiale de Kaolack.' });
    const wives = [
      ['awa', 'Awa', 'Ndiaye', '1925'], ['khady', 'Khady', 'Sarr', '1930'], ['fatou', 'Fatou', 'Ba', '1934'],
      ['mariama', 'Mariama', 'Sow', '1938'], ['aissatou', 'Aïssatou', 'Fall', '1945'],
    ];
    wives.forEach(([k, gn, sn, y], i) => {
      P(k, { givenNames: gn, surname: sn, sex: 'F', status: i < 2 ? 'deceased' : 'alive', birth: { date: y, qual: 'vers', place: '' }, death: i < 2 ? { date: String(1990 + i * 6), qual: '', place: '' } : { date: '', qual: '', place: '' } });
      U('mamadou', k, { type: 'customary', startDate: String(+y + 18), status: 'ended', endReason: i === 3 ? 'divorce' : 'death', endDate: i === 3 ? '1975' : i === 0 ? '1990' : '1994-11-20' });
    });
    // Enfants avec chacune des épouses
    const kids = {
      awa: [['ousmane', 'Ousmane', 'M', '1947'], ['binta', 'Binta', 'F', '1950']],
      khady: [['ibrahima', 'Ibrahima', 'M', '1952'], ['coumba', 'Coumba', 'F', '1955']],
      fatou: [['moussa', 'Moussa', 'M', '1957'], ['ndeye', 'Ndèye', 'F', '1960']],
      mariama: [['cheikh', 'Cheikh', 'M', '1960']],
      aissatou: [['adama', 'Adama', 'F', '1966'], ['modou', 'Modou', 'M', '1970']],
    };
    for (const [mother, list] of Object.entries(kids)) for (const [k, gn, sex, y] of list) {
      P(k, { givenNames: gn, surname: 'Diallo', sex, status: 'alive', birth: { date: y, qual: '', place: 'Kaolack' } });
      C(['mamadou', mother], k);
    }
    // Mariama, divorcée, se remarie avec un autre homme : demi-frère de Cheikh (test 6)
    P('pathe', { givenNames: 'Pathé', surname: 'Gaye', sex: 'M', status: 'alive', birth: { date: '1936', qual: 'vers', place: 'Thiès' } });
    U('mariama', 'pathe', { startDate: '1977', status: 'ongoing' });
    P('saliou', { givenNames: 'Saliou', surname: 'Gaye', sex: 'M', status: 'alive', birth: { date: '1979', place: 'Thiès' } });
    C(['mariama', 'pathe'], 'saliou');

    // Génération 3 : petits-enfants
    P('rokhaya', { givenNames: 'Rokhaya', surname: 'Mbaye', sex: 'F', status: 'alive', birth: { date: '1950' } });
    U('ousmane', 'rokhaya', { startDate: '1972', status: 'ongoing' });
    P('lamine', { givenNames: 'Lamine', surname: 'Diallo', sex: 'M', status: 'alive', birth: { date: '1975-06-12', place: 'Dakar' } });
    C(['ousmane', 'rokhaya'], 'lamine');
    P('alioune', { givenNames: 'Alioune', surname: 'Thiam', sex: 'M', status: 'alive', birth: { date: '1949' } });
    U('binta', 'alioune', { startDate: '1971', status: 'ongoing' });
    P('sokhna', { givenNames: 'Sokhna', surname: 'Thiam', sex: 'F', status: 'alive', birth: { date: '1977-02-03', place: 'Dakar' } });
    C(['binta', 'alioune'], 'sokhna');
    // Cousins germains Lamine et Sokhna se marient (test 2)
    U('lamine', 'sokhna', { startDate: '2001', status: 'ongoing' });
    P('mouhamed', { givenNames: 'Mouhamed', surname: 'Diallo', sex: 'M', status: 'alive', birth: { date: '2003-09-01', place: 'Dakar' } });
    C(['lamine', 'sokhna'], 'mouhamed');

    // Une femme divorce puis épouse un autre membre déjà présent (test 3)
    P('astou', { givenNames: 'Astou', surname: 'Ndiaye', sex: 'F', status: 'alive', birth: { date: '1962' } });
    U('ibrahima', 'astou', { startDate: '1982', status: 'ended', endReason: 'divorce', endDate: '1990' });
    P('fallou', { givenNames: 'Fallou', surname: 'Diallo', sex: 'M', status: 'alive', birth: { date: '1984' } });
    C(['ibrahima', 'astou'], 'fallou');
    U('moussa', 'astou', { startDate: '1992', status: 'ongoing' }); // épouse le demi-frère de son ex-mari
    P('dieynaba', { givenNames: 'Dieynaba', surname: 'Diallo', sex: 'F', status: 'alive', birth: { date: '1994' } });
    C(['moussa', 'astou'], 'dieynaba');

    // Deux personnes portant exactement le même nom (test 4)
    P('aminata1', { givenNames: 'Aminata', surname: 'Diallo', sex: 'F', status: 'alive', birth: { date: '1985-03-10', place: 'Dakar' } });
    C(['ibrahima'], 'aminata1');
    P('aminata2', { givenNames: 'Aminata', surname: 'Diallo', sex: 'F', status: 'alive', birth: { date: '1998-07-22', place: 'Saint-Louis' } });
    C(['cheikh'], 'aminata2');

    // Personne décédée ayant plusieurs anciennes unions (test 5) + couple divorcé qui se remarie
    P('babacar', { givenNames: 'Babacar', surname: 'Sarr', sex: 'M', status: 'deceased', birth: { date: '1940' }, death: { date: '2010-05-05', place: 'Dakar' } });
    U('coumba', 'babacar', { startDate: '1975', status: 'ended', endReason: 'divorce', endDate: '1980' });
    U('coumba', 'babacar', { startDate: '1983', status: 'ended', endReason: 'death', endDate: '2010-05-05' }); // remariage ensemble
    P('yacine', { givenNames: 'Yacine', surname: 'Kane', sex: 'F', status: 'alive', birth: { date: '1950' } });
    U('babacar', 'yacine', { startDate: '1981', status: 'ended', endReason: 'separation', endDate: '1982' });
    P('serigne', { givenNames: 'Serigne', surname: 'Sarr', sex: 'M', status: 'alive', birth: { date: '1977' } });
    C(['coumba', 'babacar'], 'serigne');
    P('khadija', { givenNames: 'Khadija', surname: 'Sarr', sex: 'F', status: 'alive', birth: { date: '1982' } });
    C(['yacine', 'babacar'], 'khadija');

    // Référence : une petite-fille
    P('marieme', { givenNames: 'Marième', surname: 'Diallo', sex: 'F', status: 'alive', birth: { date: '1995-12-11', place: 'Dakar' }, nicknames: ['Mimi'] });
    C(['modou'], 'marieme');
    return id;
  }

  // Génère une grande famille fictive (plusieurs centaines de personnes) en couches.
  function buildLarge(G, target, seed) {
    let s = seed || 7;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const hommes = ['Abdou', 'Amadou', 'Babacar', 'Cheikh', 'Demba', 'El Hadji', 'Fallou', 'Ibrahima', 'Lamine', 'Malick', 'Mamadou', 'Moussa', 'Omar', 'Pape', 'Samba', 'Serigne', 'Souleymane', 'Thierno', 'Youssou', 'Louis', 'Paul', 'Jean'];
    const femmes = ['Adja', 'Aminata', 'Astou', 'Awa', 'Bineta', 'Coumba', 'Dieynaba', 'Fatou', 'Khady', 'Maimouna', 'Mariama', 'Ndèye', 'Oumou', 'Rama', 'Seynabou', 'Sokhna', 'Yacine', 'Marie', 'Anne', 'Hélène'];
    const noms = ['Diop', 'Ndiaye', 'Fall', 'Sow', 'Ba', 'Diouf', 'Gueye', 'Mbaye', 'Sy', 'Faye', 'Sarr', 'Cissé', 'Kane', 'Thiam', 'Seck', 'Martin', 'Bernard'];
    const mk = (sex, surname, year) => G.createPerson({ givenNames: pick(sex === 'M' ? hommes : femmes), surname, sex, status: year < 1945 ? 'deceased' : rnd() < 0.08 ? 'deceased' : 'alive', birth: { date: String(year), qual: '', place: '' } }).id;
    let gen = [];
    for (let i = 0; i < 4; i++) { const sn = pick(noms); const h = mk('M', sn, 1880 + Math.floor(rnd() * 10)); const f = mk('F', pick(noms), 1885 + Math.floor(rnd() * 10)); G.addUnion({ partners: [h, f], startDate: '1905', status: 'ended', endReason: 'death', endDate: '1950' }); gen.push([h, f, 1907]); }
    let total = G.activePersons().length;
    while (total < target && gen.length) {
      const next = [];
      for (const [h, f, y0] of gen) {
        const n = 2 + Math.floor(rnd() * 4);
        const sn = G.person(h).surname;
        for (let k = 0; k < n && total < target; k++) {
          const sex = rnd() < 0.5 ? 'M' : 'F';
          const year = y0 + k * 2 + Math.floor(rnd() * 2);
          const c = mk(sex, sn, year); G.addFiliation(h, c); G.addFiliation(f, c); total++;
          if (rnd() < 0.8 && total < target) {
            const sp = mk(sex === 'M' ? 'F' : 'M', pick(noms), year + Math.floor(rnd() * 5) - 2); total++;
            const [hh, ff] = sex === 'M' ? [c, sp] : [sp, c];
            G.addUnion({ partners: [hh, ff], startDate: String(year + 22), status: 'ongoing' });
            next.push([hh, ff, year + 24]);
            if (sex === 'M' && rnd() < 0.15 && total < target) { // seconde épouse
              const sp2 = mk('F', pick(noms), year + 5); total++;
              G.addUnion({ partners: [c, sp2], startDate: String(year + 30), status: 'ongoing' });
              next.push([c, sp2, year + 32]);
            }
          }
        }
      }
      gen = next;
    }
    return G.activePersons().length;
  }

  return { buildDemo, buildLarge };
});
