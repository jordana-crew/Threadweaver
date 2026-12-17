// Earthdawn 4E rules engine (Player's Guide formulas). Pure functions over a character + DB.

export const ATTRS = ['DEX', 'STR', 'TOU', 'PER', 'WIL', 'CHA'];
export const ATTR_NAMES = { DEX: 'Dexterity', STR: 'Strength', TOU: 'Toughness', PER: 'Perception', WIL: 'Willpower', CHA: 'Charisma' };
export const TIERS = ['Novice', 'Journeyman', 'Warden', 'Master'];
// Legend Point progression (PG p.450): each tier starts one step further along the same series.
export const FIB = [100, 200, 300, 500, 800, 1300, 2100, 3400, 5500, 8900, 14400, 23300, 37700, 61000, 98700, 159700, 258400, 418100, 676500, 1094600];
export const tierOfCircle = (c) => (c <= 4 ? 0 : c <= 8 ? 1 : c <= 12 ? 2 : 3);
export const tierIndex = (name) => Math.max(0, TIERS.indexOf(name));
export const talentRankCost = (rank, tier) => FIB[rank - 1 + tier] || 0;
export const skillRankCost = (rank, tier) => FIB[rank + tier] || 0;
export const spellCost = (circle) => FIB[circle - 1] || 0;
export const knackCost = (minRank) => FIB[(minRank || 1) - 1] || 0;
export const attributeIncreaseCost = (n) => FIB[n + 3] || 0; // 800, 1300, 2100
export const threadRankCost = (rank, tier) => talentRankCost(rank, tier);

// Attribute point buy (PG p.61)
export const BUY_COST = { '-2': -2, '-1': -1, 0: 0, 1: 1, 2: 2, 3: 3, 4: 5, 5: 7, 6: 9, 7: 12, 8: 15 };
export const BUY_MIN = -2;
export const BUY_MAX = 8;

// Characteristics Table (PG p.63)
const CARRY = [0, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 95, 110, 125, 140, 155, 175, 195, 215, 235, 255, 280, 305, 330, 355, 380, 410, 440, 470, 500, 530];
export const attrStep = (v) => (v < 1 ? 1 : Math.ceil(v / 3) + 1);
export const defenseRating = (v) => Math.ceil(v / 2) + 1;
export const carryingCapacity = (v) => (v <= 30 ? CARRY[Math.max(1, v)] : 530 + (v - 30) * 30);
export const unconRating = (v) => 2 * v;
export const deathRating = (v) => 2 * v + attrStep(v);
export const woundThreshold = (v) => Math.ceil(v / 2) + 2;
export const recoveryTests = (v) => Math.ceil(v / 6);
export const mysticArmorFromWil = (v) => Math.floor(v / 5);

// Step / Action Dice Table (PG p.375)
const STEP_TAIL = ['2d6', 'd8+d6', '2d8', 'd10+d8', '2d10', 'd12+d10', '2d12', 'd12+2d6', 'd12+d8+d6', 'd12+2d8', 'd12+d10+d8'];
export function stepDice(step) {
  step = Math.round(step);
  if (step <= 0) return '—';
  if (step === 1) return 'd4-2';
  if (step === 2) return 'd4-1';
  if (step <= 7) return ['d4', 'd6', 'd8', 'd10', 'd12'][step - 3];
  if (step <= 18) return STEP_TAIL[step - 8];
  const n = Math.floor((step - 19) / 11) + 1;
  return `${n === 1 ? '' : n}d20+${STEP_TAIL[(step - 19) % 11]}`;
}
export const prettyDice = (s) => s.replace(/\+/g, ' + ').replace(/-(\d)/, ' − $1');

export const DEFAULT_OPTIONS = {
  attributePoints: 25,
  talentPoints: 8,
  maxStartingRank: 3,
  skillPoints: { General: 8, Knowledge: 2, Artisan: 1, Speak: 2, Read: 1 },
  attributeIncrease: 'lp', // 'lp' (PG p.447) | 'free' (one free +1 per Circle, PG optional rule)
  maxAttributeIncrease: 3,
  freeSpellPerCircle: false, // house rule: one free spell each new Circle
  spellPoints: 'PER', // starting spell points = Perception step
};

/* ---------------- helpers ---------------- */
const sum = (a) => a.reduce((x, y) => x + y, 0);
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export function opts(c) {
  return { ...DEFAULT_OPTIONS, ...(c.options || {}), skillPoints: { ...DEFAULT_OPTIONS.skillPoints, ...((c.options || {}).skillPoints || {}) } };
}

/** All talent slots a discipline offers up to its current circle. */
export function disciplineTalentSlots(disc, circle) {
  const slots = [];
  for (const c of disc.circles) {
    if (c.circle > circle) break;
    c.disciplineTalents.forEach((t) => slots.push({ ...t, circle: c.circle, kind: 'discipline' }));
    c.freeTalents.forEach((t) => slots.push({ ...t, circle: c.circle, kind: 'free' }));
  }
  return slots;
}

/** Talent options available for a circle (its tier and lower). */
export function optionPool(disc, circle) {
  const tier = tierOfCircle(circle);
  const pool = [];
  TIERS.slice(0, tier + 1).forEach((t) => (disc.talentOptions[t] || []).forEach((o) => pool.push({ ...o, tier: t })));
  return pool;
}

export function isFreeTalent(t) {
  return t.kind === 'free';
}

/** Effective rank for a talent row (free talents track Circle). */
export function talentRank(c, t) {
  if (t.kind === 'free') {
    const d = (c.disciplines || []).find((x) => x.id === t.disciplineId);
    return d ? d.circle : 0;
  }
  return +t.rank || 0;
}

/** LP spent on a talent: every rank above the free starting ranks. */
export function talentSpent(c, t) {
  if (t.kind === 'free' || t.kind === 'racial-free') return 0;
  const tier = t.tier != null ? t.tier : tierOfCircle(t.circle || 1);
  let s = 0;
  for (let r = (+t.freeRanks || 0) + 1; r <= (+t.rank || 0); r++) s += talentRankCost(r, tier);
  return s;
}
export function skillSpent(s, tierName) {
  const tier = tierIndex(tierName);
  let total = 0;
  for (let r = (+s.freeRanks || 0) + 1; r <= (+s.rank || 0); r++) total += skillRankCost(r, tier);
  return total;
}

/* ---------------- item & thread effects ---------------- */
/** Things an item, thread rank or modifier can change. `rank:<id>` targets a talent or skill; `attr:<A>` an attribute value. */
export const CHAR_TARGETS = {
  physicalDefense: 'Physical Defense',
  mysticDefense: 'Mystic Defense',
  socialDefense: 'Social Defense',
  physicalArmor: 'Physical Armor',
  mysticArmor: 'Mystic Armor',
  initiative: 'Initiative step',
  movement: 'Movement',
  carrying: 'Carrying capacity',
  karma: 'Max Karma',
  unconsciousness: 'Unconsciousness rating',
  death: 'Death rating',
  woundThreshold: 'Wound Threshold',
  recoveryTests: 'Recovery tests / day',
  recoveryStep: 'Recovery step',
  spellEffect: 'Spell effect steps',
  allAttack: 'All Attack tests',
  allDamage: 'All Damage tests',
};
/** Item-local targets: only affect actions made with that item. */
export const ITEM_TARGETS = { attack: 'Attack tests with this item', damage: 'Damage with this item' };
export const ITEM_LOCAL = new Set(Object.keys(ITEM_TARGETS));

const NAMED_TARGETS = {
  'physical defense': 'physicalDefense',
  'mystic defense': 'mysticDefense',
  'social defense': 'socialDefense',
  'physical armor': 'physicalArmor',
  'mystic armor': 'mysticArmor',
  initiative: 'initiative',
  movement: 'movement',
  'movement rate': 'movement',
  attack: 'attack',
  damage: 'damage',
};
const SITUATIONAL = /\b(against|until|when|while|if|whenever|each time|for|per success|instead|once per|may|can|only)\b/i;
const SITUATIONAL_BEFORE = /\b(Strain|can use|can spend|may|when|whenever|against|until|if|for one test)\b/i;
const nrm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+tests?$/, '').replace(/\s+/g, ' ').trim();

/** Turn rules text ("gains +1 rank to Spellcasting and +2 to Thread Weaving tests") into always-on effects. */
export function parseEffects(text, DB) {
  const out = [];
  if (!text) return out;
  let seen = '';
  for (const clause of text.split(/(?<=[.;])\s+/)) {
    const re = /\+(\d+)\s+(?:ranks?\s+(?:to|in)\s+|(?:bonus\s+)?(?:to\s+)?(?:all\s+)?(?:their\s+|his\s+|her\s+|the owner['’]s\s+)?)([A-Z][A-Za-z'’ -]*?(?:\s+and\s+[A-Z][A-Za-z'’ -]*?)?)(?=\s+tests?\b|[.,;:]|\s+(?:and|for|with|against|until|while|when|to)\b|$)/g;
    let m;
    while ((m = re.exec(clause))) {
      const tail = clause.slice(m.index + m[0].length).split(/\band\s+\+/)[0];
      if (SITUATIONAL.test(tail.replace(/\(this does not include[^)]*\)?/i, '')) || SITUATIONAL_BEFORE.test(seen + clause.slice(0, m.index))) continue;
      const v = +m[1];
      let names = m[2].split(/\s+and\s+/).map((s) => s.trim());
      // "Mystic and Social Defense" -> both Defenses
      if (names.length === 2 && !/\s/.test(names[0]) && /\s/.test(names[1])) names[0] += ' ' + names[1].split(/\s+/).slice(1).join(' ');
      for (const n of names) {
        const key = nrm(n);
        let target = NAMED_TARGETS[key];
        // 'Attack tests with the spear' is the item's own; plain 'Attack tests' covers every attack
        if ((target === 'attack' || target === 'damage') && !/\bwith\b/i.test(tail)) target = target === 'attack' ? 'allAttack' : 'allDamage';
        if (target) out.push({ target, value: v });
        else if (DB) {
          const same = (x) => nrm(x.name) === key || nrm(x.name) + 's' === key;
          const t = DB.talents.list.find(same) || DB.skills.list.find(same);
          if (t) out.push({ target: 'rank:' + t.id, value: v });
        }
      }
    }
    seen += clause + " ";
  }
  const sets = [
    [/is (?:Physical Armor|Physical Armor Rating) (\d+)/i, 'armorPhysicalSet'],
    [/(?:is|and) Mystic Armor (\d+)/i, 'armorMysticSet'],
    [/is Damage Step (\d+)/i, 'damageStep'],
  ];
  for (const [re, target] of sets) {
    const m = re.exec(text);
    if (m) out.push({ target, value: +m[1] });
  }
  return out;
}

/** Automatic effects of a book thread item at a thread rank. Higher ranks usually restate a bigger bonus, so the max per target wins. */
export function threadEffects(item, rank, DB) {
  const out = {};
  (item.ranks || [])
    .filter((r) => r.rank <= rank)
    .forEach((r) => {
      for (const { target, value } of parseEffects(r.effect, DB)) out[target] = Math.max(out[target] || 0, value);
    });
  return out;
}

/** Everything a thread item does at its current rank: book effects + effects the player added. */
export function threadItemEffects(ti, DB) {
  const def = DB.threadItems.byId[ti.id];
  const rank = +ti.rank || 0;
  const fx = def && ti.autoEffects !== false ? threadEffects(def, rank, DB) : {};
  for (const e of ti.effects || []) if (e.target && e.active !== false && (+e.rank || 1) <= rank) fx[e.target] = (fx[e.target] || 0) + (+e.value || 0);
  return fx;
}

/** Effects of an equipment item (only while equipped). */
export function equipmentEffects(e) {
  const fx = {};
  for (const x of e.effects || []) if (x.target && x.active !== false) fx[x.target] = (fx[x.target] || 0) + (+x.value || 0);
  return fx;
}

/* ---------------- actions ---------------- */
export const WEAPON_ATTACK = { 'Melee Weapon': 'melee-weapons', 'Missile Weapon': 'missile-weapons', 'Throwing Weapon': 'throwing-weapons' };
export const isWeaponType = (t) => !!WEAPON_ATTACK[t];

/* ---------------- main derivation ---------------- */
export function derive(c, DB) {
  const o = opts(c);
  const race = DB.races.byId[c.race] || DB.races.list[0];
  const discs = (c.disciplines || []).map((d) => ({ ...d, def: DB.disciplines.byId[d.id] })).filter((d) => d.def);
  const maxCircle = Math.max(0, ...discs.map((d) => +d.circle || 0));
  const notes = [];

  /* discipline bonuses: "only highest between Disciplines apply" (PG p.455) */
  const bonus = {};
  const discBonus = {};
  const addB = (k, v) => (bonus[k] = (bonus[k] || 0) + v);
  let durUncon = 0;
  let durDeath = 0;
  let karmaDie = 6;
  let ritualAttr = {};
  let bloodRitual = 0;
  for (const d of discs) {
    const b = {};
    for (const cc of d.def.circles) {
      if (cc.circle > d.circle) break;
      for (const [k, v] of Object.entries(cc.bonuses || {})) {
        if (k === 'karmaDie') karmaDie = Math.max(karmaDie, v);
        else if (k === 'attribute') ritualAttr[v.attr] = Math.max(ritualAttr[v.attr] || 0, v.value);
        else if (k === 'bloodMagic') bloodRitual += v;
        else b[k] = (b[k] || 0) + v;
      }
    }
    discBonus[d.id] = b;
  }
  for (const k of ['physicalDefense', 'mysticDefense', 'socialDefense', 'initiative', 'mysticArmor', 'physicalArmor', 'recoveryTests'])
    addB(k, Math.max(0, ...Object.values(discBonus).map((b) => b[k] || 0)));
  // Durability: per circle, highest durability among disciplines at that circle (PG p.455)
  for (let circle = 1; circle <= maxCircle; circle++) {
    const durs = discs.filter((d) => d.circle >= circle).map((d) => d.def.circles[0]?.durability || 0);
    const best = Math.max(0, ...durs);
    durUncon += best;
    durDeath += best + 1;
  }

  /* equipment */
  const num = (...vals) => {
    for (const v of vals) if (v !== undefined && v !== null && v !== '' && !Number.isNaN(+v)) return +v;
    return 0;
  };
  const eq = (c.equipment || []).map((e) => ({ ...e, def: DB.equipment.byId[e.id] }));
  const typeOf = (e) => e.def?.type || e.type || 'Adventuring';
  const worn = eq.filter((e) => e.equipped !== false);
  const armor = worn.filter((e) => typeOf(e) === 'Armor');
  const shields = worn.filter((e) => typeOf(e) === 'Shield');
  let physArmor = (race.naturalArmor || 0) + sum(armor.map((e) => num(e.def?.physicalArmor, e.physicalArmor) + num(e.forgePhysical)));
  let mystArmorEq = sum(armor.map((e) => num(e.def?.mysticArmor, e.mysticArmor) + num(e.forgeMystic)));
  const initPenalty = sum([...armor, ...shields].map((e) => num(e.def?.initiativePenalty, e.initiativePenalty)));
  const shieldPD = sum(shields.map((e) => num(e.def?.physicalDefense, e.physicalDefense)));
  const shieldMD = sum(shields.map((e) => num(e.def?.mysticDefense, e.mysticDefense)));
  const weight = sum(eq.map((e) => num(e.def?.weight, e.weight) * num(e.count, 1)));
  const charmBlood = sum(eq.filter((e) => typeOf(e) === 'Blood Charm' && e.equipped !== false).map((e) => num(e.def?.bloodMagic, e.bloodMagic) * num(e.count, 1)));

  /* effects from equipped items, active thread items and manual modifiers */
  const mods = {};
  const sources = {}; // target -> [{name, value}] for tooltips
  const addMod = (target, value, name) => {
    if (!target || !value || ITEM_LOCAL.has(target)) return;
    mods[target] = (mods[target] || 0) + value;
    (sources[target] ||= []).push({ name, value });
  };
  for (const e of worn) for (const [k, v] of Object.entries(equipmentEffects(e))) addMod(k, v, e.def?.name || e.name);
  let threadSpent = 0;
  const threadMods = {};
  const threadItems = (c.threadItems || []).map((ti) => {
    const def = DB.threadItems.byId[ti.id];
    const tier = tierIndex(ti.tier || def?.tier || 'Novice');
    for (let r = (+ti.freeRanks || 0) + 1; r <= (+ti.rank || 0); r++) threadSpent += threadRankCost(r, tier);
    const fx = ti.active !== false ? threadItemEffects(ti, DB) : {};
    const name = def?.name || ti.name || 'Thread item';
    for (const [k, v] of Object.entries(fx)) {
      if (/Set$|^damageStep$/.test(k)) threadMods[k] = Math.max(threadMods[k] || 0, v);
      else addMod(k, v, name);
    }
    return { ...ti, def, name, tierIndex: tier, fx };
  });
  if (threadMods.armorPhysicalSet) physArmor = Math.max(physArmor, threadMods.armorPhysicalSet);
  if (threadMods.armorMysticSet) mystArmorEq = Math.max(mystArmorEq, threadMods.armorMysticSet);
  for (const m of c.modifiers || []) if (m.active !== false) addMod(m.target, +m.value || 0, m.note || 'Modifier');

  /* attributes */
  const attrs = {};
  let buySpent = 0;
  for (const a of ATTRS) {
    const at = (c.attributes || {})[a] || {};
    const mod = Math.max(BUY_MIN, Math.min(BUY_MAX, +at.buy || 0));
    buySpent += BUY_COST[mod];
    const inc = +at.increases || 0;
    const bonusA = (+at.bonus || 0) + (mods['attr:' + a] || 0);
    const value = race.attributes[a] + mod + inc + (ritualAttr[a] || 0) + bonusA;
    attrs[a] = { base: race.attributes[a], mod, increases: inc, ritual: ritualAttr[a] || 0, bonus: bonusA, value, step: attrStep(value) };
  }
  const attrPointsLeft = o.attributePoints - buySpent;

  const A = (k) => attrs[k].value;
  const raceBonus = { physicalDefense: race.physicalDefense || 0 };
  const ch = {
    physicalDefense: defenseRating(A('DEX')) + (bonus.physicalDefense || 0) + shieldPD + raceBonus.physicalDefense + (mods.physicalDefense || 0),
    mysticDefense: defenseRating(A('PER')) + (bonus.mysticDefense || 0) + shieldMD + (mods.mysticDefense || 0),
    socialDefense: defenseRating(A('CHA')) + (bonus.socialDefense || 0) + (mods.socialDefense || 0),
    physicalArmor: physArmor + (bonus.physicalArmor || 0) + (mods.physicalArmor || 0),
    mysticArmor: mysticArmorFromWil(A('WIL')) + mystArmorEq + (bonus.mysticArmor || 0) + (mods.mysticArmor || 0),
    initiativeBase: attrs.DEX.step + (bonus.initiative || 0) + (mods.initiative || 0),
    initiativePenalty: initPenalty,
    movement: race.movement + (mods.movement || 0),
    flyingMovement: race.flyingMovement,
    carrying: carryingCapacity(A('STR') + (race.carryingStrBonus || 0)) + (mods.carrying || 0),
    karmaMax: (race.karmaModifier * Math.max(1, maxCircle)) + Math.max(0, attrPointsLeft) + (mods.karma || 0),
    karmaDie,
    karmaModifier: race.karmaModifier,
    unconBase: unconRating(A('TOU')) + durUncon + (mods.unconsciousness || 0),
    deathBase: deathRating(A('TOU')) + durDeath + (mods.death || 0),
    woundThreshold: woundThreshold(A('TOU')) + (race.woundThreshold || 0) + (mods.woundThreshold || 0),
    recoveryTests: recoveryTests(A('TOU')) + (bonus.recoveryTests || 0) + (mods.recoveryTests || 0),
    recoveryStep: attrs.TOU.step + (mods.recoveryStep || 0),
    spellEffect: mods.spellEffect || 0,
    weight: Math.round(weight * 10) / 10,
  };
  ch.initiative = ch.initiativeBase - ch.initiativePenalty;
  ch.bloodMagic = charmBlood + bloodRitual + (+c.health?.bloodMagic || 0);
  ch.uncon = ch.unconBase - ch.bloodMagic;
  ch.death = ch.deathBase - ch.bloodMagic;
  ch.encumbered = ch.weight > ch.carrying;

  /* talents */
  const talents = (c.talents || []).map((t) => {
    const def = DB.talents.byId[t.id] || {};
    const rank = talentRank(c, t);
    const attr = t.attribute || def.attribute;
    const itemRank = mods['rank:' + t.id] || 0;
    const bonusRank = (+t.bonus || 0) + itemRank;
    const step = attr ? rank + bonusRank + attrs[attr].step : rank + bonusRank;
    const tier = t.tier != null ? t.tier : tierOfCircle(t.circle || 1);
    return {
      ...t,
      def,
      name: t.name || def.name || t.id,
      displayName: (t.name || def.name || t.id) + (t.variant ? ` (${t.variant})` : ''),
      rank,
      attribute: attr,
      step: rank > 0 || t.kind === 'racial' ? step : null,
      dice: rank > 0 ? stepDice(step) : '—',
      tier,
      itemRank,
      bonusRank,
      spent: talentSpent(c, t),
      nextCost: t.kind === 'free' ? 0 : talentRankCost((+t.rank || 0) + 1, tier),
    };
  });

  /* skills */
  const skills = (c.skills || []).map((s) => {
    const def = DB.skills.byId[s.id] || {};
    const attr = s.attribute || def.attribute || 'PER';
    const rank = +s.rank || 0;
    const itemRank = mods['rank:' + s.id] || 0;
    const step = rank + attrs[attr].step + (+s.bonus || 0) + itemRank;
    const tierName = s.tier || def.tier || 'Novice';
    return { ...s, def, name: s.name || def.name || s.id, attribute: attr, rank, itemRank, step, dice: stepDice(step), tierName, spent: skillSpent(s, tierName), nextCost: skillRankCost(rank + 1, tierIndex(tierName)) };
  });


  /* spell effect steps ("WIL+4"); Willforce adds its rank (PG p.181) */
  const willforce = talents.filter((t) => t.id === 'willforce' && t.rank > 0).reduce((m, t) => Math.max(m, t.rank + (t.bonusRank || 0)), 0);
  const spellEffectStep = (sp) => {
    const m = /^(WIL|Willpower)\s*(?:\+\s*(\d+))?/i.exec(sp?.effect || '');
    if (m) return attrs.WIL.step + (+m[2] || 0) + willforce + ch.spellEffect;
    const cm = /(\w+) Circle\s*\+\s*(\d+)/i.exec(sp?.effect || '');
    if (cm) {
      const d = discs.find((x) => x.def.name.toLowerCase() === cm[1].toLowerCase());
      if (d) return d.circle + +cm[2] + ch.spellEffect;
    }
    return null;
  };

  /* combat & item actions */
  const abilityStep = (src) => {
    if (!src) return null;
    if (src.startsWith('attr:')) {
      const a = src.slice(5);
      return attrs[a] ? { step: attrs[a].step, label: ATTR_NAMES[a] } : null;
    }
    const known = [...talents.filter((t) => t.id === src && t.rank > 0), ...skills.filter((s) => s.id === src && s.rank > 0)];
    if (known.length) {
      const best = known.reduce((a, b) => (b.step > a.step ? b : a));
      return { step: best.step, label: best.displayName || best.name };
    }
    const def = DB.talents.byId[src] || DB.skills.byId[src];
    const at = def?.attribute || 'DEX';
    return { step: attrs[at].step + (mods['rank:' + src] || 0), label: `${def?.name || src} (untrained, ${at})`, untrained: true };
  };
  const actions = [];
  const makeAction = (base, a, baseDamage, local) => {
    const atk = a.attack ? abilityStep(a.attack) : null;
    const noDamage = a.damageAttr === 'none' && !num(a.damage) && !num(a.damageBonus) && !baseDamage;
    const dmgBase = a.damage !== undefined && a.damage !== '' && a.damage !== null ? num(a.damage) : baseDamage;
    const dAttr = a.damageAttr && a.damageAttr !== 'none' ? a.damageAttr : a.damageAttr === 'none' ? null : 'STR';
    actions.push({
      ...base,
      actionUid: a.uid,
      name: a.label || base.name,
      attackStep: atk ? atk.step + num(a.attackBonus) + (local.attack || 0) + (mods.allAttack || 0) : null,
      attackLabel: atk?.label,
      untrained: atk?.untrained,
      damageStep: noDamage ? null : (dAttr ? attrs[dAttr].step : 0) + dmgBase + num(a.damageBonus) + (local.damage || 0) + (mods.allDamage || 0),
      damageLabel: `${dAttr ? dAttr + ' ' + attrs[dAttr].step + ' + ' : ''}${dmgBase}${num(a.damageBonus) ? ` + ${num(a.damageBonus)}` : ''}${local.damage ? ` + ${local.damage} item` : ''}`,
      notes: a.notes || '',
    });
  };
  const defaultWeaponAction = (type) => (WEAPON_ATTACK[type] ? [{ uid: 'default', attack: WEAPON_ATTACK[type], damageAttr: 'STR' }] : []);
  for (const e of eq) {
    const type = typeOf(e);
    const base = { kind: 'item', itemUid: e.uid, name: e.label || e.def?.name || e.name || 'Item', range: e.def?.range || e.range || '' };
    if (e.inActions ?? (isWeaponType(type) && e.equipped !== false)) {
      const list = e.actions ?? defaultWeaponAction(type);
      const local = equipmentEffects(e);
      for (const a of list) makeAction(base, a, num(e.def?.damage, e.damage) + num(e.forgeDamage), local);
    }
    if (e.usable ?? type === 'Healing Aid') actions.push({ ...base, kind: 'use', count: num(e.count, 1), notes: e.useNotes || '' });
  }
  for (const ti of threadItems) {
    const base = { kind: 'thread', itemUid: ti.uid, name: ti.name, range: '' };
    const dmg = ti.fx.damageStep || num(ti.damage);
    if (!(ti.inActions ?? (!!ti.fx.damageStep && ti.active !== false))) continue;
    const list = ti.actions ?? [{ uid: 'default', attack: ti.attackWith || 'melee-weapons', damageAttr: 'STR' }];
    for (const a of list) makeAction(base, a, dmg, ti.fx);
  }
  if (!c.hideUnarmed) makeAction({ kind: 'unarmed', name: 'Unarmed', range: '' }, { uid: 'unarmed', attack: 'unarmed-combat', damageAttr: 'STR', damage: 0 }, 0, {});
  for (const t of talents)
    if (/-matrix$/.test(t.id) && t.spellId && DB.spells.byId[t.spellId]) {
      const sp = DB.spells.byId[t.spellId];
      const sc = abilityStep('spellcasting');
      actions.push({ kind: 'spell', spellId: sp.id, name: sp.name, attackStep: sc?.step ?? null, attackLabel: 'Spellcasting', damageStep: spellEffectStep(sp), damageLabel: sp.effect, notes: `${t.displayName} · Threads ${sp.threads} · ${sp.range}`, range: sp.range });
    }

  /* spells */
  const spells = (c.spells || []).map((s) => ({ ...s, def: DB.spells.byId[s.id] })).filter((s) => s.def);
  const spellSpent = sum(spells.filter((s) => !s.free).map((s) => spellCost(s.def.circle)));
  const spellPointsTotal = o.spellPoints === 'PER' ? attrs.PER.step : +o.spellPoints || 0;
  const spellPointsUsed = sum(spells.filter((s) => s.free && !s.freeCircle).map((s) => s.def.circle));

  /* knacks */
  const knacks = (c.knacks || []).map((k) => ({ ...k, def: DB.knacks.byId[k.id] })).filter((k) => k.def);
  const knackSpent = sum(knacks.filter((k) => !k.free).map((k) => knackCost(k.def.minRank)));

  /* attribute increases */
  let attrIncSpent = 0;
  if (o.attributeIncrease === 'lp') for (const a of ATTRS) for (let n = 1; n <= attrs[a].increases; n++) attrIncSpent += attributeIncreaseCost(n);
  const totalIncreases = sum(ATTRS.map((a) => attrs[a].increases));

  /* creation pools */
  const talentPointsUsed = sum((c.talents || []).filter((t) => t.kind !== 'free').map((t) => +t.freeRanks || 0));
  const skillPools = { ...o.skillPoints };
  const skillUsed = { General: 0, Knowledge: 0, Artisan: 0, Speak: 0, Read: 0 };
  for (const s of c.skills || []) {
    const cat = skillPoolOf(s, DB);
    skillUsed[cat] = (skillUsed[cat] || 0) + (+s.freeRanks || 0);
  }

  /* legend points */
  const talentLP = sum(talents.map((t) => t.spent));
  const skillLP = sum(skills.map((s) => s.spent));
  const miscLP = sum((c.lpSpent || []).map((x) => +x.amount || 0));
  const spent = talentLP + skillLP + spellSpent + knackSpent + attrIncSpent + threadSpent + miscLP;
  const total = +c.legendPoints?.total || 0;

  /* advancement checks per discipline */
  const advancement = discs.map((d) => {
    const next = d.circle + 1;
    if (next > 15) return { id: d.id, next: null, ok: false, missing: [] };
    const required = disciplineTalentSlots(d.def, d.circle).filter((s) => s.kind === 'discipline' && s.id);
    const missing = [];
    for (const r of required) {
      const have = talents.filter((t) => t.id === r.id && (t.disciplineId === d.id || !t.disciplineId)).reduce((m, t) => Math.max(m, t.rank), 0);
      if (have < next) missing.push({ name: r.name + (r.variant ? ` (${r.variant})` : ''), have, need: next });
    }
    return { id: d.id, name: d.def.name, next, ok: missing.length === 0, missing };
  });

  const health = c.health || {};
  return {
    race,
    discs,
    maxCircle,
    attrs,
    attrPointsLeft,
    buySpent,
    ch,
    bonus,
    talents,
    skills,
    spells,
    knacks,
    equipment: eq,
    threadMods,
    threadItems,
    mods,
    modSources: sources,
    actions,
    abilityStep,
    spellEffectStep,
    lp: { total, spent, current: total - spent, talentLP, skillLP, spellLP: spellSpent, knackLP: knackSpent, attrLP: attrIncSpent, threadLP: threadSpent, miscLP },
    pools: {
      talentPoints: { used: talentPointsUsed, total: o.talentPoints },
      skills: Object.fromEntries(Object.keys(skillPools).map((k) => [k, { used: skillUsed[k] || 0, total: skillPools[k] }])),
      spells: { used: spellPointsUsed, total: spellPointsTotal },
      attributes: { used: buySpent, total: o.attributePoints },
    },
    totalIncreases,
    advancement,
    options: o,
    damage: +health.damage || 0,
    wounds: +health.wounds || 0,
    notes,
  };
}

export function skillPoolOf(s, DB) {
  const def = DB.skills.byId[s.id] || {};
  const cat = s.category || def.category || 'General';
  if (s.id === 'speak-language') return 'Speak';
  if (s.id === 'read-write-language') return 'Read';
  if (cat === 'Knowledge') return 'Knowledge';
  if (cat === 'Artisan') return 'Artisan';
  return 'General';
}

/* ---------------- dice ---------------- */
export function rollDice(spec, karmaDie = 0) {
  // spec like "2d20+d12+d10" or "d4-2"
  const parts = [];
  let modifier = 0;
  for (const tok of spec.replace(/\s/g, '').split(/(?=[+-])/)) {
    const m = /^([+-]?)(\d*)d(\d+)$/.exec(tok);
    if (m) for (let i = 0; i < (+m[2] || 1); i++) parts.push(+m[3]);
    else if (/^[+-]?\d+$/.test(tok)) modifier += +tok;
  }
  if (karmaDie) parts.push(karmaDie);
  const rolls = parts.map((sides) => {
    const chain = [];
    let r;
    do {
      r = 1 + Math.floor(Math.random() * sides);
      chain.push(r);
    } while (r === sides && chain.length < 20); // Earthdawn dice explode
    return { sides, chain, total: sum(chain) };
  });
  const raw = sum(rolls.map((r) => r.total)) + modifier;
  const allOnes = rolls.every((r) => r.chain[0] === 1);
  return { rolls, modifier, total: Math.max(1, raw), ruleOfOne: rolls.length > 1 && allOnes };
}
export function rollStep(step, karmaDie = 0) {
  const dice = stepDice(step);
  return { step, dice, ...rollDice(dice, karmaDie) };
}
export function successLevels(result, dn) {
  if (result < dn) return 0;
  return 1 + Math.floor((result - dn) / 5);
}
