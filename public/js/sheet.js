// Character sheet: shared state, header, stat strip and tab routing.
import { DB } from './db.js';
import { API, editing, markDirty } from './store.js';
import { esc, $, $$, roll, setKarmaSource, fmt, confirmDialog, toast } from './ui.js';
import { derive, stepDice, prettyDice } from './rules.js';
import { onDetailLink } from './details.js';
import { ACTIONS } from './actions.js';
import { overviewTab } from './tabs/overview.js';
import { talentsTab } from './tabs/talents.js';
import { skillsTab } from './tabs/skills.js';
import { spellsTab } from './tabs/spells.js';
import { gearTab } from './tabs/gear.js';
import { advanceTab } from './tabs/advance.js';
import { bioTab, historyTab } from './tabs/bio.js';

const TABS = [
  ['overview', 'Overview', overviewTab],
  ['talents', 'Talents', talentsTab],
  ['skills', 'Skills', skillsTab],
  ['spells', 'Spells', spellsTab],
  ['gear', 'Gear', gearTab],
  ['advance', 'Advancement', advanceTab],
  ['bio', 'Story', bioTab],
  ['history', 'History', historyTab],
];

/** The sheet context handed to every tab. */
export const S = { C: null, D: null, tab: 'overview', app: null };

/** Apply a change to the character. A change function that returns exactly false cancels (nothing is saved). */
export function commit(fn, { rerender = true } = {}) {
  if (fn && fn(S.C) === false) return;
  S.D = derive(S.C, DB);
  markDirty();
  if (rerender) render();
}
export function rerender() {
  S.D = derive(S.C, DB);
  render();
}

/** Get/set "a.b.c" paths for data-bind inputs. */
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
}
function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
export const bindVal = (path) => esc(getPath(S.C, path) ?? '');

export async function renderSheet(app, id, tab) {
  S.app = app;
  if (!S.C || S.C.id !== id) {
    app.innerHTML = '<div class="loading">Opening the character…</div>';
    const c = await API.get(id);
    S.C = c;
    editing(c);
  }
  S.tab = TABS.find((t) => t[0] === tab) ? tab : 'overview';
  S.D = derive(S.C, DB);
  setKarmaSource(S.D.ch.karmaDie, spendKarma);
  render();
}

function spendKarma() {
  const h = (S.C.health ||= {});
  const k = h.karma ?? S.D.ch.karmaMax;
  if (k <= 0) return false;
  commit((c) => (c.health.karma = k - 1));
  return true;
}

export function rollStep(label, step, opts = {}) {
  const wp = S.D?.wounds || 0;
  return roll(label + (wp ? ` (−${wp} wounds)` : ''), step, { ...opts, modifier: (opts.modifier || 0) - wp });
}

/** A clickable step chip. */
export function stepChip(label, step, extra = '') {
  if (step == null || step <= 0) return '<span class="faint">—</span>';
  return `<span class="steproll" data-roll="${esc(label)}" data-step="${step}" title="Roll ${esc(label)} (Step ${step})" ${extra}>${step}<span class="dice">${prettyDice(stepDice(step))}</span></span>`;
}

function render() {
  const { C, D } = S;
  const discLine = D.discs.map((d) => `<a href="#" data-detail="disciplines:${d.id}">${esc(d.def.name)}</a> <span class="badge gold">Circle ${d.circle}</span>`).join(' ');
  const counts = { talents: D.talents.length, skills: D.skills.length, spells: D.spells.length, gear: (C.equipment || []).length + (C.threadItems || []).length };
  const caster = D.discs.some((d) => d.def.spellcaster) || D.spells.length;
  const tabs = TABS.filter(([k]) => k !== 'spells' || caster);
  const ch = D.ch;
  const hp = Math.min(100, (D.damage / Math.max(1, ch.death)) * 100);
  S.app.innerHTML = `
    <div class="sheet-head">
      <div class="portrait big" style="${C.portraitUrl ? `background-image:url('${esc(C.portraitUrl)}')` : ''}">${C.portraitUrl ? '' : esc((C.name || '?')[0])}</div>
      <div><div class="name"><input class="inline" data-bind="name" data-rerender value="${bindVal('name')}" aria-label="Character name"></div>
        <div class="sub"><a href="#" data-detail="races:${D.race.id}">${esc(D.race.name)}</a> ${discLine} ${C.player ? `<span class="muted">· played by ${esc(C.player)}</span>` : ''}</div></div>
      <div class="lpbox"><div class="muted small">Legend Points</div><div class="big ${D.lp.current < 0 ? 'neg' : ''}">${fmt(D.lp.current)}</div><div class="muted small">of ${fmt(D.lp.total)} total · <a href="#/c/${C.id}/advance">award</a></div></div>
    </div>
    ${C.creation?.active ? creationBanner() : ''}
    <div class="statstrip">
      ${stat('Physical Def', ch.physicalDefense)}${stat('Mystic Def', ch.mysticDefense)}${stat('Social Def', ch.socialDefense)}
      ${stat('Armor', `${ch.physicalArmor}<small> phys</small> ${ch.mysticArmor}<small> myst</small>`)}
      <div class="stat rollable" data-roll="Initiative" data-step="${ch.initiative}"><div class="k">Initiative</div><div class="v">${ch.initiative}<small> ${prettyDice(stepDice(ch.initiative))}</small></div></div>
      <div class="stat"><div class="k">Karma</div><div class="v">${C.health?.karma ?? ch.karmaMax}<small> / ${ch.karmaMax} · d${ch.karmaDie}</small></div></div>
      <div class="stat"><div class="k">Damage</div><div class="v" style="${D.damage >= ch.uncon ? 'color:var(--red)' : ''}">${D.damage}<small> / ${ch.uncon} · ${ch.death}</small></div><div class="track" style="margin-top:4px"><div class="fill" style="width:${hp}%"></div><div class="mark" style="left:${(ch.uncon / Math.max(1, ch.death)) * 100}%"></div></div></div>
      <div class="stat"><div class="k">Wounds</div><div class="v" style="${D.wounds ? 'color:var(--red)' : ''}">${D.wounds}<small> / thr ${ch.woundThreshold}</small></div></div>
    </div>
    <nav class="tabs">${tabs.map(([k, label]) => `<a href="#/c/${C.id}/${k}" class="${S.tab === k ? 'active' : ''}">${label}${counts[k] ? `<span class="count">${counts[k]}</span>` : ''}</a>`).join('')}</nav>
    <section id="tab-body">${TABS.find((t) => t[0] === S.tab)[2].html(S)}</section>`;
  wire();
  TABS.find((t) => t[0] === S.tab)[2].bind?.(S);
}

const stat = (k, v) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;

function creationBanner() {
  const P = S.D.pools;
  const pool = (label, p) => `<span class="pool ${p.used > p.total ? 'over' : p.used === p.total ? 'done' : ''}">${label} <b>${p.total - p.used}</b>/${p.total}</span>`;
  const caster = S.D.discs.some((d) => d.def.spellcaster);
  return `<div class="banner"><b>Creation mode</b>
    ${pool('Talent pts', P.talentPoints)}
    ${Object.entries(P.skills).map(([k, p]) => pool(k === 'Speak' ? 'Speak lang.' : k === 'Read' ? 'Read/Write' : k, p)).join('')}
    ${caster ? pool('Spell pts', P.spells) : ''}
    ${S.D.attrPointsLeft > 0 ? `<span class="pool">Unspent attribute pts <b>${S.D.attrPointsLeft}</b> → +Karma</span>` : ''}
    <span class="spacer"></span><span class="muted small">Ranks bought now are free. Max starting rank 3.</span>
    <button class="btn small primary" data-act="finish-creation">Finish creation</button></div>`;
}

/* ---------------- event wiring ---------------- */
function wire() {
  const root = S.app;
  root.onclick = (e) => {
    const r = e.target.closest('[data-roll]');
    if (r) {
      rollStep(r.dataset.roll, +r.dataset.step);
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a) {
      e.preventDefault();
      const fn = ACTIONS[a.dataset.act];
      if (fn) fn(a.dataset, a, e);
      else console.warn('no action', a.dataset.act);
      return;
    }
    onDetailLink(e);
  };
  $$('[data-bind]', root).forEach((inp) => {
    const path = inp.dataset.bind;
    const read = () => (inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? (inp.value === '' ? '' : +inp.value) : inp.value);
    inp.addEventListener('input', () => {
      setPath(S.C, path, read());
      commit(null, { rerender: false });
    });
    if ('rerender' in inp.dataset) inp.addEventListener('change', () => rerender());
  });
}

/** Tabs register their click handlers here. */
export { ACTIONS };
Object.assign(ACTIONS, {
  'finish-creation': async () => {
    const P = S.D.pools;
    const left = [];
    const add = (label, p) => p && p.total - p.used > 0 && left.push(`${p.total - p.used} ${label}`);
    add('talent point(s)', P.talentPoints);
    for (const [k, p] of Object.entries(P.skills)) add(k === 'Speak' ? 'Speak Language rank(s)' : k === 'Read' ? 'Read/Write rank(s)' : `${k} skill point(s)`, p);
    if (S.D.discs.some((d) => d.def.spellcaster)) add('spell point(s)', P.spells);
    const over = P.attributes && P.attributes.used > P.attributes.total;
    if (left.length || over) {
      const body = (over ? `<p style="color:var(--red)">Attribute points are overspent (${P.attributes.used} of ${P.attributes.total}).</p>` : '') + (left.length ? `<p>You still have unspent creation points:</p><ul>${left.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="muted small">They can't be spent after creation (you could re-open creation from the Advancement tab).</p>` : '');
      if (!(await confirmDialog('Finish creation anyway?', body, 'Finish anyway'))) return;
    }
    commit((c) => {
      c.creation = { active: false, finishedAt: new Date().toISOString() };
      (c.health ||= {}).karma = S.D.ch.karmaMax;
    });
    toast(`${esc(S.C.name || 'Your character')} is ready to play!`, 'success');
  },
});
