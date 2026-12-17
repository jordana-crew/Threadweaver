// Detail views for compendium entries (used by the Library and the character sheet).
import { DB } from './db.js';
import { esc, prose, drawer, fmt } from './ui.js';
import { TIERS, ATTR_NAMES, talentRankCost, CIRCLES_LABEL } from './detailsHelpers.js';

const stat = (k, v) => (v === '' || v == null ? '' : `<div><div class="k">${esc(k)}</div><div>${esc(v)}</div></div>`);
const src = (s) => (s ? `<span class="src" title="PG = Player's Guide, C = Companion">${esc(s)}</span>` : '');

export function talentBody(t) {
  const usedBy = [];
  for (const d of DB.disciplines.list)
    for (const c of d.circles) {
      if (c.disciplineTalents.some((x) => x.id === t.id)) usedBy.push(`${d.name} ${c.circle}`);
      if (c.freeTalents.some((x) => x.id === t.id)) usedBy.push(`${d.name} ${c.circle} (free)`);
    }
  const options = [];
  for (const d of DB.disciplines.list) for (const [tier, list] of Object.entries(d.talentOptions)) if (list.some((x) => x.id === t.id)) options.push(`${d.name} (${tier})`);
  const knacks = DB.knacks.byTalent[t.id] || [];
  return `<div class="statblock">${stat('Step', t.step)}${stat('Action', t.action)}${stat('Strain', t.strain)}${stat('Skill use', t.skillUse ? `Yes (${t.skillTier || 'Novice'})` : 'No')}</div>
    <div class="prose">${prose(t.description)}</div>
    ${usedBy.length ? `<h3>Discipline talent for</h3><div class="chips">${usedBy.map((x) => `<span class="badge">${esc(x)}</span>`).join('')}</div>` : ''}
    ${options.length ? `<h3 style="margin-top:12px">Talent option for</h3><div class="chips">${options.map((x) => `<span class="badge">${esc(x)}</span>`).join('')}</div>` : ''}
    ${knacks.length ? `<h3 style="margin-top:12px">Knacks</h3><div class="chips">${knacks.map((k) => `<a href="#" class="badge gold" data-detail="knacks:${k.id}">${esc(k.name)} · R${k.minRank ?? '?'}</a>`).join('')}</div>` : ''}
    <p class="muted small" style="margin-top:14px">LP to raise (Novice): ${[1, 2, 3, 4, 5].map((r) => `R${r} ${fmt(talentRankCost(r, 0))}`).join(' · ')}</p>`;
}

export function spellBody(s) {
  return `<div class="statblock">${stat('Circle', s.circle)}${stat('Threads', s.threads)}${stat('Weaving', s.weaving)}${stat('Casting', s.casting)}${stat('Range', s.range)}${stat('Duration', s.duration)}${stat('Area', s.area)}</div>
    <p><b>Effect:</b> ${esc(s.effect)}</p>
    <div class="prose">${prose(s.description)}</div>
    ${s.successLevels ? `<p><b>Success Levels:</b> ${esc(s.successLevels)}</p>` : ''}
    ${s.extraThreads ? `<p><b>Extra Threads:</b> ${esc(s.extraThreads)}</p>` : ''}`;
}

export function skillBody(s) {
  return `<div class="statblock">${stat('Attribute', s.attribute ? ATTR_NAMES[s.attribute] : '')}${stat('Action', s.action)}${stat('Strain', s.strain)}${stat('Category', s.category)}${stat('Tier', s.tier)}</div>
    ${s.talentEquivalent ? '<p class="muted small">This skill is the non-magical version of the talent of the same name; the description below is the talent text.</p>' : ''}
    <div class="prose">${prose(s.description)}</div>`;
}

export function knackBody(k) {
  return `<div class="statblock">${stat('Talent', k.talent)}${stat('Requires', k.requirements)}${stat('Restrictions', k.restrictions)}${stat('Step', k.step)}${stat('Action', k.action)}${stat('Strain', k.strain)}${stat('Skill', k.skillUse)}${stat('LP cost', fmt(talentRankCost(k.minRank || 1, 0)))}</div>
    <div class="prose">${prose(k.description)}</div>`;
}

export function itemBody(e) {
  const rows = [
    ['Type', e.type],
    ['Cost', e.costText ? e.costText + (/cp/.test(e.costText) ? '' : ' sp') : e.cost != null ? fmt(e.cost) + ' sp' : ''],
    ['Weight', e.weight != null ? e.weight : ''],
    ['Availability', e.availability],
    ['Damage', e.damage != null ? `Step ${e.damage} (+STR)` : ''],
    ['STR min', e.strMin],
    ['Size', e.size],
    ['Range', e.range],
    ['Physical Armor', e.physicalArmor],
    ['Mystic Armor', e.mysticArmor],
    ['Physical Defense', e.physicalDefense != null ? '+' + e.physicalDefense : ''],
    ['Mystic Defense', e.mysticDefense != null ? '+' + e.mysticDefense : ''],
    ['Initiative penalty', e.initiativePenalty],
    ['Shatter', e.shatter],
    ['Blood Magic', e.bloodMagic],
  ];
  return `<div class="statblock">${rows.map(([k, v]) => stat(k, v)).join('')}</div>
    ${e.contents ? `<p><b>Contents:</b> ${esc(e.contents)}</p>` : ''}
    <div class="prose">${prose(e.description) || '<p class="muted">No description in the book tables.</p>'}</div>`;
}

export function threadItemBody(t) {
  let lastRank = 0;
  const ranks = t.ranks
    .map((r) => {
      const restart = r.rank <= lastRank;
      lastRank = r.rank;
      return `${restart ? '<hr>' : ''}<div style="margin-bottom:10px"><span class="circlechip" style="width:24px;height:24px;font-size:.85rem">${r.rank}</span>
        ${r.keyKnowledge ? `<div class="small"><b>Key Knowledge:</b> ${esc(r.keyKnowledge)}</div>` : ''}
        ${r.deed ? `<div class="small"><b>Deed:</b> ${esc(r.deed)}</div>` : ''}
        <div><b>Effect:</b> ${esc(r.effect)}</div></div>`;
    })
    .join('');
  return `<div class="statblock">${stat('Tier', t.tier)}${stat('Max threads', t.maxThreads)}${stat('Mystic Defense', t.mysticDefense)}</div>
    <div class="prose">${prose(t.description)}</div><h3>Thread ranks</h3>${ranks}`;
}

export function disciplineBody(d) {
  const tl = (list) => list.map((t) => `<a href="#" data-detail="talents:${t.id}">${esc(t.name)}${t.variant ? ` (${esc(t.variant)})` : ''}</a>`).join(', ');
  const circles = d.circles
    .map(
      (c) => `<div style="margin-bottom:10px"><div class="row"><span class="circlechip">${c.circle}</span>
      ${c.disciplineTalents.length ? `<span><b>Talent${c.disciplineTalents.length > 1 ? 's' : ''}:</b> ${tl(c.disciplineTalents)}</span>` : ''}
      ${c.freeTalents.length ? `<span class="badge green">Free: ${c.freeTalents.map((t) => esc(t.name)).join(', ')}</span>` : ''}
      ${c.durability ? `<span class="badge">Durability ${c.durability}</span>` : ''}</div>
      <div class="small muted" style="margin:4px 0 0 34px">${esc(c.text.replace(/Discipline Talents?:.*$/, '').replace(/Durability \d+/, '').replace(/Free Talent: [^.]*?(?= Karma:| Defense:|$)/, '').trim())}</div></div>`
    )
    .join('');
  return `<div class="prose">${prose(d.description)}</div>
    <div class="statblock">${stat('Important Attributes', d.importantAttributes)}${stat('Durability', d.circles[0]?.durability)}${stat('Thread Weaving', d.threadWeaving)}${stat('Artisan skills', d.artisanSkills)}</div>
    <p><b>Karma Ritual:</b> ${esc(d.karmaRitual)}</p><p><b>Half-Magic:</b> ${esc(d.halfMagic)}</p>
    <h3>Talent options</h3>${TIERS.filter((t) => d.talentOptions[t]).map((t) => `<p><b>${t}:</b> ${tl(d.talentOptions[t])}</p>`).join('')}
    <h3>Circles</h3>${circles}`;
}

export function raceBody(r) {
  return `<div class="statblock">${Object.entries(r.attributes).map(([k, v]) => stat(k, v)).join('')}${stat('Movement', r.movement + (r.flyingMovement ? ` / ${r.flyingMovement} fly` : ''))}${stat('Karma modifier', r.karmaModifier)}</div>
    ${r.abilities.map((a) => `<h3>${esc(a.name)}</h3><div class="prose">${prose(a.text)}</div>`).join('')}`;
}

export const KINDS = {
  talents: { label: 'Talents', body: talentBody, sub: (t) => `Talent · ${src(t.source)}` },
  spells: { label: 'Spells', body: spellBody, sub: (s) => `${s.discipline} · Circle ${s.circle} · ${src(s.source)}` },
  skills: { label: 'Skills', body: skillBody, sub: (s) => `${s.category} skill · ${s.tier} · ${src(s.source)}` },
  knacks: { label: 'Knacks', body: knackBody, sub: (k) => `Knack of ${esc(k.talent)} · ${src(k.source)}` },
  equipment: { label: 'Equipment', body: itemBody, sub: (e) => `${esc(e.type)} · ${src(e.source)}` },
  threadItems: { label: 'Thread items', body: threadItemBody, sub: (t) => `Thread item · ${t.tier} · ${src(t.source)}` },
  disciplines: { label: 'Disciplines', body: disciplineBody, sub: (d) => `Discipline · ${src(d.source)}` },
  races: { label: 'Races', body: raceBody, sub: (r) => `Namegiver race · ${src(r.source)}` },
};

export function showDetail(kind, id, extraHtml = '') {
  const def = DB[kind]?.byId[id];
  if (!def) return;
  const K = KINDS[kind];
  const d = drawer(esc(def.name), extraHtml + K.body(def), { sub: K.sub(def) });
  d.addEventListener('click', onDetailLink);
}

export function onDetailLink(e) {
  const a = e.target.closest('[data-detail]');
  if (!a) return;
  e.preventDefault();
  const [kind, id] = a.dataset.detail.split(':');
  showDetail(kind, id);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#drawer')) return;
  onDetailLink(e);
});
