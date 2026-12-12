// Grande famille fictive (≈ 600 personnes, 10 générations) pour tester l'affichage :
// polygamie, divorces et remariages, mariages entre cousins, conjoints venus d'autres familles.
// Générateur déterministe (graine fixe), utilisé seulement par les tests et les captures d'écran.
const Core = require('../core.js');

function buildBigFamily(target) {
  target = target || 600;
  const G = new Core.FamilyGraph();
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const MEN = ['Mamadou', 'Ousmane', 'Ibrahima', 'Cheikh', 'Moussa', 'Modou', 'Abdoulaye', 'Serigne', 'Lamine', 'Pape', 'Alioune', 'Babacar', 'Saliou', 'Malick', 'Omar', 'Assane', 'Daouda', 'Elhadji', 'Fallou', 'Mor'];
  const WOMEN = ['Awa', 'Khady', 'Fatou', 'Mariama', 'Aïssatou', 'Ndèye', 'Coumba', 'Binta', 'Astou', 'Rokhaya', 'Mame Diarra', 'Sokhna', 'Adama', 'Yacine', 'Marième', 'Dieynaba', 'Penda', 'Seynabou', 'Nogaye', 'Anta'];
  const OUT = ['Ndiaye', 'Sarr', 'Ba', 'Sow', 'Fall', 'Diop', 'Faye', 'Kane', 'Cissé', 'Thiam', 'Mbaye', 'Seck', 'Niang', 'Wade', 'Sy'];
  const gen = new Map();
  const person = (gn, sn, sex, year, g) => {
    const dead = year < 1950 || (year < 1985 && rnd() < 0.3);
    const p = G.createPerson({ givenNames: gn, surname: sn, sex, status: dead ? 'deceased' : year < 2010 ? 'alive' : 'alive', birth: { date: String(year), qual: rnd() < 0.3 ? 'vers' : '', place: '' }, death: dead ? { date: String(Math.min(2024, year + 50 + Math.floor(rnd() * 30))), qual: '', place: '' } : { date: '', qual: '', place: '' } });
    gen.set(p.id, g);
    return p.id;
  };
  const marry = (a, b, year, ended) => G.addUnion({ partners: [a, b], type: 'customary', startDate: String(year), status: ended ? 'ended' : 'ongoing', endReason: ended || '', endDate: ended ? String(year + 8) : '' });
  const child = (f, m, c) => { G.addFiliation(f, c, 'biological'); if (m) G.addFiliation(m, c, 'biological'); };
  const byGen = [];
  const add = (id, g) => { (byGen[g] = byGen[g] || []).push(id); };
  // quatre familles fondatrices
  const founders = ['Gueye', 'Diallo', 'Ndoye', 'Mbengue'];
  const year0 = 1790;
  const lineage = new Map();
  for (const sn of founders) {
    const f = person(pick(MEN), sn, 'M', year0 + Math.floor(rnd() * 15), 0);
    lineage.set(f, sn); add(f, 0);
  }
  let total = G.activePersons().length;
  for (let g = 0; g < 10 && total < target; g++) {
    for (const p of (byGen[g] || []).slice(0, 34 + g * 4)) {
      if (total >= target) break;
      const P = G.person(p);
      const y = +P.birth.date.slice(0, 4);
      const sn = P.surname;
      const nUnions = P.sex === 'M' ? (rnd() < 0.3 ? 2 + Math.floor(rnd() * 2) : 1) : (rnd() < 0.12 ? 2 : 1);
      if (g >= 9 || rnd() < 0.22) continue;
      for (let k = 0; k < nUnions && total < target; k++) {
        // conjoint : parfois un cousin d'une autre branche déjà présente à la même génération
        let s = null;
        const pool = (byGen[g] || []).filter((x) => x !== p && G.person(x).sex !== P.sex && !G.unionsOf(x).length && G.person(x).surname !== sn);
        if (g >= 2 && pool.length && rnd() < 0.18) s = pick(pool);
        if (!s) {
          s = person(P.sex === 'M' ? pick(WOMEN) : pick(MEN), pick(OUT), P.sex === 'M' ? 'F' : 'M', y + (P.sex === 'M' ? 6 : -4), g);
          total++;
          // de temps en temps, les parents du conjoint sont connus (petite famille alliée)
          if (rnd() < 0.08) { const ff = person(pick(MEN), G.person(s).surname, 'M', y - 25, g - 1); const mm = person(pick(WOMEN), pick(OUT), 'F', y - 20, g - 1); marry(ff, mm, y - 22); child(ff, mm, s); total += 2; }
        }
        const ended = k < nUnions - 1 && rnd() < 0.4 ? (rnd() < 0.7 ? 'divorce' : 'separation') : '';
        marry(p, s, y + 22 + k * 6, ended);
        const nKids = 1 + Math.floor(rnd() * (g < 2 ? 4.5 : 2.7));
        for (let i = 0; i < nKids && total < target; i++) {
          const sex = rnd() < 0.5 ? 'M' : 'F';
          const fatherId = P.sex === 'M' ? p : s, motherId = P.sex === 'M' ? s : p;
          const c = person(sex === 'M' ? pick(MEN) : pick(WOMEN), G.person(fatherId).surname, sex, y + 24 + k * 6 + i * 2, g + 1);
          child(fatherId, motherId, c); add(c, g + 1); total++;
        }
      }
    }
  }
  return G;
}
module.exports = { buildBigFamily };
