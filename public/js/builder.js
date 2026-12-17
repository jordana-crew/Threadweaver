// New-character wizard: race → discipline → attributes → name. Talents, skills and spells are then
// allocated on the sheet itself in "creation mode" (with live point pools).
import { DB } from './db.js';
import { API, clientName } from './store.js';
import { esc, $, $$, toast } from './ui.js';
import { showDetail } from './details.js';
import { ATTRS, ATTR_NAMES, BUY_COST, BUY_MIN, BUY_MAX, attrStep, defenseRating, DEFAULT_OPTIONS, uid, stepDice, prettyDice } from './rules.js';

const STEPS = ['Race', 'Discipline', 'Attributes', 'Identity'];

export function renderBuilder(app) {
  const st = { step: 0, race: null, discipline: null, buy: Object.fromEntries(ATTRS.map((a) => [a, 0])), name: '', player: clientName() };

  function draw() {
    const race = DB.races.byId[st.race];
    const disc = DB.disciplines.byId[st.discipline];
    let body = '';
    if (st.step === 0) {
      body = `<p class="muted">Choose your Namegiver race. Each race sets starting Attribute values, movement and Karma.</p><div class="choice-grid">
        ${DB.races.list
          .map(
            (r) => `<button class="choice ${st.race === r.id ? 'selected' : ''}" data-race="${r.id}"><h3>${esc(r.name)}</h3>
            <div class="small mono">${ATTRS.map((a) => `${a} ${r.attributes[a]}`).join(' · ')}</div>
            <div class="small muted">Move ${r.movement}${r.flyingMovement ? `/${r.flyingMovement} fly` : ''} · Karma ×${r.karmaModifier}</div>
            <div class="chips">${r.abilities.map((a) => `<span class="badge">${esc(a.name)}</span>`).join('')}</div>
            <a href="#" class="small" data-info="races:${r.id}">Read more</a></button>`
          )
          .join('')}</div>`;
    } else if (st.step === 1) {
      body = `<p class="muted">Choose a Discipline — the magical path your adept follows.</p><div class="choice-grid">
        ${DB.disciplines.list
          .map(
            (d) => `<button class="choice ${st.discipline === d.id ? 'selected' : ''}" data-disc="${d.id}"><div class="row"><h3 class="grow">${esc(d.name)}</h3>${d.spellcaster ? '<span class="badge violet">Magician</span>' : ''}</div>
            <div class="small"><b>Important:</b> ${esc(d.importantAttributes)} · Durability ${d.circles[0]?.durability ?? '?'}</div>
            <div class="desc">${esc(d.description)}</div><a href="#" class="small" data-info="disciplines:${d.id}">Full Discipline</a></button>`
          )
          .join('')}</div>`;
    } else if (st.step === 2) {
      const spent = ATTRS.reduce((s, a) => s + BUY_COST[st.buy[a]], 0);
      const left = DEFAULT_OPTIONS.attributePoints - spent;
      const important = (disc?.importantAttributes || '').toUpperCase();
      body = `<div class="banner sticky-banner ${left < 0 ? 'red' : left === 0 ? 'green' : ''}"><span class="pool ${left < 0 ? 'over' : left === 0 ? 'done' : ''}">Attribute points left <b>${left}</b> / ${DEFAULT_OPTIONS.attributePoints}</span>
          <span class="muted small">Costs: +1→1, +2→2, +3→3, +4→5, +5→7, +6→9, +7→12, +8→15. Lowering by 1–2 refunds points. Leftover points become extra Karma.</span></div>
        <div class="panel"><div class="attrrow muted small"><b>Attribute</b><b>Race</b><b>Adjust</b><b>Value</b><b>Step</b><span class="hint">Dice</span></div>
        ${ATTRS.map((a) => {
          const v = race.attributes[a] + st.buy[a];
          const imp = important.includes(ATTR_NAMES[a].toUpperCase());
          return `<div class="attrrow"><b>${ATTR_NAMES[a]} ${imp ? '<span class="badge gold" title="Important for your Discipline">★</span>' : ''}</b><span class="muted">${race.attributes[a]}</span>
            <span class="rankctl"><button class="iconbtn" data-dec="${a}" ${st.buy[a] <= BUY_MIN ? 'disabled' : ''}>−</button><span class="r">${st.buy[a] > 0 ? '+' : ''}${st.buy[a]}</span><button class="iconbtn" data-inc="${a}" ${st.buy[a] >= BUY_MAX ? 'disabled' : ''}>+</button><span class="cost">${BUY_COST[st.buy[a]]} pt</span></span>
            <b style="font-family:var(--serif);font-size:1.2rem">${v}</b><span>${attrStep(v)}</span><span class="dice hint">${prettyDice(stepDice(attrStep(v)))}</span></div>`;
        }).join('')}</div>
        <div class="grid cols-3" style="margin-top:14px">
          ${[
            ['Physical Defense', defenseRating(race.attributes.DEX + st.buy.DEX) + (race.physicalDefense || 0)],
            ['Mystic Defense', defenseRating(race.attributes.PER + st.buy.PER)],
            ['Social Defense', defenseRating(race.attributes.CHA + st.buy.CHA)],
          ]
            .map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`)
            .join('')}
        </div>`;
    } else {
      body = `<div class="grid cols-2"><div class="panel stack">
          <label class="field">Character name<input id="b-name" value="${esc(st.name)}" placeholder="e.g. An'anzi"></label>
          <label class="field">Player<input id="b-player" value="${esc(st.player)}"></label>
        </div><div class="panel"><h3>Summary</h3>
          <p>${esc(race.name)} ${esc(disc.name)}, First Circle.</p>
          <p class="muted small">After you create the character you'll land on the sheet in <b>creation mode</b>: spend your ${DEFAULT_OPTIONS.talentPoints} talent points (max rank 3), skill points${disc.spellcaster ? ', and starting spell points (equal to your Perception step)' : ''}. Starting equipment from the Player's Guide is already packed.</p></div></div>`;
    }
    const attrLeft = DEFAULT_OPTIONS.attributePoints - ATTRS.reduce((s, a) => s + BUY_COST[st.buy[a]], 0);
    const canNext = (st.step === 0 && st.race) || (st.step === 1 && st.discipline) || (st.step === 2 && attrLeft >= 0);
    app.innerHTML = `<div class="hero"><h1>New adventurer</h1><span class="spacer"></span><a class="btn ghost" href="#/">Cancel</a></div>
      <div class="steps">${STEPS.map((s, i) => `<span class="${i === st.step ? 'active' : i < st.step ? 'done' : ''}">${i + 1}. ${s}</span>`).join('')}</div>
      ${body}
      <div class="row wizard-nav"><button class="btn" id="back" ${st.step === 0 ? 'disabled' : ''}>← Back</button><span class="spacer"></span>
      ${st.step === 2 && attrLeft < 0 ? `<span class="small" style="color:var(--red)">${-attrLeft} attribute point(s) over — lower something first.</span>` : ''}${st.step < 3 ? `<button class="btn primary" id="next" ${canNext ? '' : 'disabled'}>Next →</button>` : `<button class="btn primary" id="create">Create character</button>`}</div>`;
    bind();
  }

  function bind() {
    $$('[data-race]').forEach((b) => (b.onclick = (e) => !e.target.closest('[data-info]') && ((st.race = b.dataset.race), draw())));
    $$('[data-disc]').forEach((b) => (b.onclick = (e) => !e.target.closest('[data-info]') && ((st.discipline = b.dataset.disc), draw())));
    $$('[data-info]').forEach(
      (a) =>
        (a.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const [k, id] = a.dataset.info.split(':');
          const card = a.closest('[data-race], [data-disc]');
          if (card?.dataset.race && st.race !== card.dataset.race) (st.race = card.dataset.race), draw();
          if (card?.dataset.disc && st.discipline !== card.dataset.disc) (st.discipline = card.dataset.disc), draw();
          showDetail(k, id);
        })
    );
    $$('[data-inc]').forEach((b) => (b.onclick = () => (st.buy[b.dataset.inc]++, draw())));
    $$('[data-dec]').forEach((b) => (b.onclick = () => (st.buy[b.dataset.dec]--, draw())));
    $('#back') && ($('#back').onclick = () => (st.step--, draw(), scrollTo(0, 0)));
    $('#next') && ($('#next').onclick = () => (st.step++, draw(), scrollTo(0, 0)));
    $('#b-name') && ($('#b-name').oninput = (e) => (st.name = e.target.value));
    $('#b-name') && ($('#b-name').onkeydown = (e) => e.key === 'Enter' && create());
    $('#b-name') && !st.name && $('#b-name').focus();
    $('#b-player') && ($('#b-player').oninput = (e) => (st.player = e.target.value));
    $('#create') && ($('#create').onclick = create);
  }

  let creating = false;
  async function create() {
    if (creating) return;
    creating = true;
    const c = newCharacter(st);
    try {
      const saved = await API.create(c);
      toast(`${esc(saved.name)} is ready — now pick talents and skills.`, 'success');
      location.hash = `#/c/${saved.id}/talents`;
    } catch (e) {
      toast(esc(e.message), 'error');
      creating = false;
    }
  }
  draw();
}

const eq = (name, type, extra = {}) => {
  const def = DB.equipment.list.find((e) => e.name === name && (!type || e.type === type));
  return def ? { uid: uid(), id: def.id, count: 1, equipped: true, ...extra } : { uid: uid(), id: null, name, type: type || 'Adventuring', count: 1, equipped: true, ...extra };
};

export function newCharacter(st) {
  const disc = DB.disciplines.byId[st.discipline];
  const race = DB.races.byId[st.race];
  const talents = [];
  const c1 = disc.circles[0];
  for (const t of c1.disciplineTalents) talents.push({ uid: uid(), id: t.id, variant: t.variant, disciplineId: disc.id, circle: 1, kind: 'discipline', rank: 0, freeRanks: 0 });
  for (const t of c1.freeTalents) if (t.id && !t.skill) talents.push({ uid: uid(), id: t.id, variant: t.variant, disciplineId: disc.id, circle: 1, kind: 'free', rank: 0, freeRanks: 0 });
  for (const t of race.racialTalents || []) talents.push({ uid: uid(), id: t, disciplineId: disc.id, circle: 1, kind: 'racial', rank: 0, freeRanks: 0 });
  const skills = [
    { uid: uid(), id: 'speak-language', name: 'Speak Language', rank: 2, freeRanks: 2, languages: '' },
    { uid: uid(), id: 'read-write-language', name: 'Read/Write Language', rank: 1, freeRanks: 1, languages: '' },
  ];
  // free talents that are really skills (Troubadour's Entertainer, Weaponsmith's Craftsman)
  for (const t of c1.freeTalents) if (t.skill) skills.push({ uid: uid(), id: t.id, rank: 0, freeRanks: 0, freeTalent: true });
  const equipment = [
    eq('Adventuring Kit', 'Adventuring'),
    eq('Dagger', 'Melee Weapon'),
    eq("Traveler's Garb", 'Clothing'),
    eq('Rations, Trail (1 week)', 'Provender'),
    { uid: uid(), id: 'valuable-silver', count: 100, equipped: true },
  ];
  if (disc.spellcaster) equipment.push({ uid: uid(), id: null, name: 'Grimoire', type: 'Adventuring', count: 1, equipped: true, weight: 2 });
  return {
    schema: 1,
    name: st.name || 'Unnamed adventurer',
    player: st.player || '',
    portraitUrl: '',
    details: {},
    description: '',
    journal: '',
    race: race.id,
    attributes: Object.fromEntries(ATTRS.map((a) => [a, { buy: st.buy[a], increases: 0 }])),
    disciplines: [{ id: disc.id, circle: 1 }],
    talents,
    skills,
    spells: [],
    knacks: [],
    equipment,
    threadItems: [],
    modifiers: [],
    lpSpent: [],
    legendPoints: { total: 0, log: [] },
    health: { damage: 0, wounds: 0, recoveryUsed: 0 },
    options: {},
    creation: { active: true },
  };
}
