// Import characters from SecondStep (Earthdawn character generator) JSON exports, or Threadweaver JSON.
import { DB, norm } from './db.js';
import { BUY_COST, ATTRS, uid, attrStep } from './rules.js';

const SS_ATTR = { Dex: 'DEX', Str: 'STR', Tou: 'TOU', Per: 'PER', Wil: 'WIL', Cha: 'CHA' };
const SS_TYPE = { Thrown: 'Throwing Weapon', Melee: 'Melee Weapon', Missile: 'Missile Weapon', Armor: 'Armor', Shield: 'Shield', Clothing: 'Clothing', Adventuring: 'Adventuring', Provender: 'Provender', Valuable: 'Valuable', 'Blood Charm': 'Blood Charm', 'Healing Aid': 'Healing Aid', 'Magic Item': 'Magic Item' };

const byNorm = (coll) => {
  const m = new Map();
  for (const x of DB[coll].list) {
    m.set(norm(x.id), x);
    if (!m.has(norm(x.name))) m.set(norm(x.name), x);
  }
  return m;
};

function buyFromCost(cost) {
  cost = +cost || 0;
  const entry = Object.entries(BUY_COST).find(([, v]) => v === cost);
  if (entry) return +entry[0];
  // between table values: take the largest modifier whose cost does not exceed it
  return Math.max(...Object.entries(BUY_COST).filter(([, v]) => v <= cost).map(([k]) => +k));
}

const htmlToText = (s) =>
  String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export function isSecondStep(j) {
  return j && j.Basic && j.Attributes && (j.Disciplines || j.Talents);
}

export function fromSecondStep(j) {
  const warnings = [];
  const talents = byNorm('talents');
  const spells = byNorm('spells');
  const skills = byNorm('skills');
  const discs = byNorm('disciplines');
  const races = byNorm('races');
  const B = j.Basic || {};

  const race = races.get(norm(j.Race));
  if (!race) warnings.push(`Unknown race ${j.Race}`);

  const attributes = {};
  for (const [k, a] of Object.entries(SS_ATTR)) {
    const v = (j.Attributes || {})[k] || {};
    attributes[a] = { buy: buyFromCost(v.Buildpoints), increases: +v.Increases || 0 };
  }

  const disciplines = (j.Disciplines || [])
    .map((d) => {
      const def = discs.get(norm(d.ID));
      if (!def) warnings.push(`Unknown discipline ${d.ID}`);
      return def && { id: def.id, circle: +d.Circle || 1 };
    })
    .filter(Boolean);

  const spellId = (sid) => spells.get(norm(sid))?.id || null;

  const outTalents = [];
  for (const t of j.Talents || []) {
    let def = talents.get(norm(t.ID));
    let variant = null;
    const discId = discs.get(norm(t.DisciplineId))?.id || disciplines[0]?.id;
    if (!def && /^ED4ThreadWeaving/.test(t.ID)) {
      def = DB.talents.byId['thread-weaving'];
      variant = DB.disciplines.byId[discId]?.threadWeaving || t.ID.replace('ED4ThreadWeaving', '');
    }
    if (!def) {
      warnings.push(`Unknown talent ${t.ID} (kept as custom)`);
    }
    const kind = t.Type === 'Free' ? 'free' : t.Type === 'Optional' ? 'option' : t.Type === 'Versatility' ? 'versatility' : 'discipline';
    // find the variant from discipline data if not set
    if (def && !variant && kind === 'discipline') {
      const slot = DB.disciplines.byId[discId]?.circles.flatMap((c) => c.disciplineTalents).find((x) => x.id === def.id);
      variant = slot?.variant || null;
    }
    outTalents.push({
      uid: t.UID || uid(),
      id: def ? def.id : norm(t.ID),
      name: def ? undefined : t.ID.replace(/^ED4/, '').replace(/([a-z])([A-Z])/g, '$1 $2'),
      variant,
      disciplineId: discId,
      circle: +t.Circle || 1,
      kind,
      rank: kind === 'free' ? 0 : +t.Rank || 0,
      freeRanks: +t.Freerank || 0,
      spellId: t.Spell ? spellId(t.Spell) : undefined,
    });
  }

  const outSkills = (j.Skills || []).map((s) => {
    const def = skills.get(norm(s.ID));
    if (!def) warnings.push(`Unknown skill ${s.ID} (kept as custom)`);
    const name = s.Name && s.Name !== 'Not Selected' ? s.Name : undefined;
    return {
      uid: s.UID || uid(),
      id: def ? def.id : norm(s.ID),
      name: def && name === def.name ? undefined : name || (def ? undefined : s.ID.replace(/^ED4/, '')),
      category: s.Category || def?.category,
      rank: +s.Rank || 0,
      freeRanks: +s.Freerank || 0,
    };
  });

  const outSpells = [];
  for (const s of j.Spells || []) {
    const id = spellId(s.ID);
    if (!id) warnings.push(`Unknown spell ${s.ID}`);
    else outSpells.push({ id, free: false });
  }

  const outKnacks = (j.Knacks || [])
    .map((k) => {
      const def = DB.knacks.list.find((x) => norm(x.name) === norm(k.ID) || norm(x.id) === norm(k.ID));
      if (!def) warnings.push(`Unknown knack ${k.ID}`);
      return def && { uid: uid(), id: def.id };
    })
    .filter(Boolean);

  const equipment = [];
  const threadItems = [];
  for (const e of j.Equipment || []) {
    if (e.Type === 'Thread Item') {
      const ti = DB.threadItems.list.find((x) => norm(x.name) === norm(e.ID));
      threadItems.push({ uid: uid(), id: ti?.id || null, name: ti ? undefined : e.ID.replace(/^ED4/, '').replace(/([a-z])([A-Z])/g, '$1 $2'), rank: +e.Rank || 0, freeRanks: 0, tier: ti?.tier || 'Novice', active: true });
      continue;
    }
    const type = SS_TYPE[e.Type] || e.Type;
    const n = norm(e.ID);
    const cands = DB.equipment.list.filter((x) => norm(x.name) === n);
    let def = cands.find((x) => x.type === type) || cands[0];
    if (!def) def = DB.equipment.list.find((x) => norm(x.name).startsWith(n) && x.type === type) || DB.equipment.list.find((x) => norm(x.name).replace(/per/, '') === n);
    const item = { uid: uid(), id: def?.id || null, count: +e.Count || 1, equipped: e.InUse !== 'No' };
    if (!def) {
      item.name = e.Name || e.ID.replace(/([a-z])([A-Z])/g, '$1 $2');
      item.type = type;
      warnings.push(`Equipment "${item.name}" not in the book tables (kept as custom)`);
    }
    if (e.PhForge) item.forgePhysical = +e.PhForge;
    if (e.MyForge) item.forgeMystic = +e.MyForge;
    if (e.Forged) item.forgeDamage = +e.Forged;
    if (e.Name && def) item.notes = e.Name;
    equipment.push(item);
  }

  const O = j.Options || {};
  const options = {
    attributePoints: +O.Attributepoints || 25,
    talentPoints: +O.Talentpoints || 8,
    maxAttributeIncrease: +O.MaxAttributeIncrease || 3,
    attributeIncrease: O.AttributeIncrease === 'Free' ? 'free' : 'lp',
    freeSpellPerCircle: /^1/.test(O.SpellsCostLP || ''),
    skillPoints: {
      General: +O.FreeSkillpoints || 8,
      Knowledge: +O.KnowledgeSkillpoints || 2,
      Artisan: +O.ArtisanSkillpoints || 1,
      Speak: +O.SpeakSkillpoints || 2,
      Read: +O.ReadSkillpoints || 1,
    },
  };

  const c = {
    schema: 1,
    name: B.Name || 'Imported adventurer',
    player: B.Player || '',
    portraitUrl: j.PortraitURL || '',
    details: { gender: B.Gender || '', age: B.Age || '', height: B.Height || '', weight: B.Weight || '', hair: B.Hair || '', skin: B.Skin || '', eyes: B.Eyes || '', passion: B.Passion || '', traits: B.Traits || '' },
    description: htmlToText(B.Description),
    journal: htmlToText(B.LogText),
    race: race?.id || 'human',
    attributes,
    disciplines,
    talents: outTalents,
    skills: outSkills,
    spells: outSpells,
    knacks: outKnacks,
    equipment,
    threadItems,
    modifiers: [],
    lpSpent: (j.MiscSpent || []).map((m) => ({ note: m.Name || m.Description || 'Misc', amount: +m.Cost || +m.LP || 0 })),
    legendPoints: { total: +j.LegendPoints || 0, log: [{ date: new Date().toISOString().slice(0, 10), amount: +j.LegendPoints || 0, note: 'Imported from SecondStep' }] },
    health: { damage: +j.Damage || 0, wounds: +j.Wounds || 0, karma: +j.KarmaPoints || 0, recoveryUsed: 0 },
    options,
    creation: { active: false },
  };
  assignFreeSpells(c);
  return { character: c, warnings };
}

/**
 * SecondStep doesn't record which spells were starting spells. Spend the starting spell points
 * (Perception step) on the cheapest spells first, then the "one free spell per Circle" house rule.
 */
export function assignFreeSpells(c) {
  const race = DB.races.byId[c.race];
  if (!race) return;
  const per = race.attributes.PER + (c.attributes.PER?.buy || 0);
  let points = attrStep(per);
  const list = c.spells.map((s) => ({ s, circle: DB.spells.byId[s.id]?.circle || 9 })).sort((a, b) => a.circle - b.circle);
  for (const x of list) {
    if (x.circle <= 2 && x.circle <= points) {
      x.s.free = true;
      points -= x.circle;
    }
  }
  if (c.options?.freeSpellPerCircle) {
    const maxCircle = Math.max(1, ...c.disciplines.map((d) => d.circle));
    for (let circle = 1; circle <= maxCircle; circle++) {
      const cand = list.filter((x) => !x.s.free && x.circle <= circle).sort((a, b) => b.circle - a.circle)[0];
      if (cand) {
        cand.s.free = true;
        cand.s.freeCircle = circle;
      }
    }
  }
}

export function isThreadweaver(j) {
  return j && j.schema && j.attributes && j.disciplines;
}
