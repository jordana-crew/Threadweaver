// Loads the game data extracted from the rulebooks.
const FILES = ['talents', 'skills', 'spells', 'races', 'disciplines', 'knacks', 'equipment', 'threadItems'];

export const DB = {};

export async function loadDB() {
  const results = await Promise.all(FILES.map((f) => fetch(`/data/${f}.json`).then((r) => (r.ok ? r.json() : []))));
  FILES.forEach((f, i) => {
    const list = results[i];
    DB[f] = { list, byId: Object.fromEntries(list.map((x) => [x.id, x])) };
  });
  // convenience indexes
  DB.spells.byDiscipline = {};
  for (const s of DB.spells.list) (DB.spells.byDiscipline[s.discipline] ||= []).push(s);
  DB.knacks.byTalent = {};
  for (const k of DB.knacks.list) for (const t of k.talentIds) (DB.knacks.byTalent[t] ||= []).push(k);
  DB.equipment.types = [...new Set(DB.equipment.list.map((e) => e.type))];
  return DB;
}

/** Normalised key for fuzzy matching names/ids across tools. */
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/^ed4/, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]/g, '');

export function findByName(coll, name) {
  const n = norm(name);
  return DB[coll].list.find((x) => norm(x.name) === n || norm(x.id) === n);
}
