import { DB } from '../db.js';
import { esc, modal, $, toast, fmt, prose } from '../ui.js';
import { spellCost } from '../rules.js';
import { S, commit, stepChip } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { showDetail } from '../details.js';
import { MATRIX_IDS } from './talents.js';

const C_creation = () => S.C.creation?.active;
const talentStep = (id) => S.D.talents.find((t) => t.id === id && t.rank > 0);

/** Effect step for "WIL+4"-style effects (Willforce adds its rank, PG p.181). */
/** Effect step for "WIL+4"-style effects, incl. Willforce and item bonuses (computed in rules.derive). */
export const effectStep = (spell) => S.D.spellEffectStep(spell);

function card(s) {
  const sp = s.def;
  const eff = effectStep(sp);
  const sc = talentStep('spellcasting');
  const inMatrix = S.D.talents.filter((t) => MATRIX_IDS.has(t.id) && t.spellId === sp.id);
  const costTxt = s.free ? (s.freeCircle ? 'free (new Circle)' : 'spell points') : `${fmt(spellCost(sp.circle))} LP`;
  return `<div class="spellcard known">
    <div class="hdr"><span class="title" data-detail="spells:${sp.id}">${esc(sp.name)}</span><span class="badge">${esc(sp.discipline)} ${sp.circle}</span>${inMatrix.length ? '<span class="badge gold">in matrix</span>' : ''}<span class="spacer"></span>
      ${S.D.options.freeSpellPerCircle && !C_creation() && (!s.free || s.freeCircle) ? `<button class="btn small ghost" data-act="spell-freecircle" data-id="${sp.id}" title="House rule: one free spell per new Circle">${s.freeCircle ? '★ free' : '☆ free'}</button>` : ''}<span class="cost ${s.free ? 'free' : ''}">${costTxt}</span><button class="iconbtn" data-act="spell-remove" data-id="${sp.id}" title="Forget spell">✕</button></div>
    <div class="small muted">Threads <b>${esc(sp.threads)}</b> · Weaving <b>${esc(sp.weaving)}</b> · Casting <b>${esc(sp.casting)}</b> · Range <b>${esc(sp.range)}</b> · Duration <b>${esc(sp.duration)}</b>${sp.area ? ` · Area <b>${esc(sp.area)}</b>` : ''}</div>
    <div class="small"><b>Effect:</b> ${esc(sp.effect || '—')}</div>
    <div class="row">${sc ? stepChip(`Spellcasting: ${sp.name}`, sc.step) : '<span class="small muted">No Spellcasting talent</span>'}${eff ? stepChip(`${sp.name} effect`, eff, 'style="border-color:var(--violet)"') : ''}</div>
  </div>`;
}

export const spellsTab = {
  html({ C, D }) {
    const P = D.pools.spells;
    const tw = D.talents.filter((t) => t.id === 'thread-weaving' && t.rank > 0);
    const sc = talentStep('spellcasting');
    const matrices = D.talents.filter((t) => MATRIX_IDS.has(t.id));
    const byCircle = {};
    D.spells.forEach((s) => (byCircle[s.def.circle] ||= []).push(s));
    const circles = Object.keys(byCircle).sort((a, b) => a - b);
    return `<div class="grid cols-3" style="margin-bottom:16px">
      <div class="panel"><div class="panel-title"><h2>Casting</h2></div><table><tbody>
        ${tw.map((t) => `<tr><td>${esc(t.displayName)}</td><td>${stepChip(t.displayName, t.step)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">No Thread Weaving rank yet</td></tr>'}
        <tr><td>Spellcasting</td><td>${sc ? stepChip('Spellcasting', sc.step) : '—'}</td></tr>
        <tr><td>Willpower (effects)</td><td>${stepChip('Willpower', D.attrs.WIL.step)}</td></tr></tbody></table></div>
      <div class="panel"><div class="panel-title"><h2>Spell matrices</h2><span class="spacer"></span><a href="#/c/${C.id}/talents" class="small">manage</a></div>
        ${matrices.length ? `<table><tbody>${matrices.map((m) => `<tr><td>${esc(m.displayName)} <span class="muted small">rank ${m.rank}</span></td><td>${m.spellId && DB.spells.byId[m.spellId] ? `<a href="#" data-detail="spells:${m.spellId}">${esc(DB.spells.byId[m.spellId].name)}</a>` : '<span class="faint">empty</span>'}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No matrix talents.</p>'}</div>
      <div class="panel"><div class="panel-title"><h2>Grimoire</h2></div>
        <p class="small">${D.spells.length} spells · ${fmt(D.lp.spellLP)} LP spent</p>
        ${C.creation?.active ? `<p class="small">Starting spell points: <b>${P.total - P.used}</b> of ${P.total} left (Perception step; spells of Circle 1–2, cost = Circle).</p>` : ''}
        <button class="btn primary" data-act="learn-spell">+ Learn spell</button></div>
    </div>
    ${
      circles.length
        ? circles.map((c) => `<h3 style="margin:14px 0 8px">Circle ${c}</h3><div class="grid cols-2">${byCircle[c].sort((a, b) => a.def.name.localeCompare(b.def.name)).map(card).join('')}</div>`).join('')
        : '<div class="panel empty">Your grimoire is empty. Learn spells to fill it.</div>'
    }`;
  },
};

Object.assign(ACTIONS, {
  'spell-freecircle': (d) => commit((c) => { const s = c.spells.find((x) => x.id === d.id); s.freeCircle = !s.freeCircle; s.free = s.freeCircle; }),
  'spell-remove': (d) => commit((c) => (c.spells = c.spells.filter((s) => s.id !== d.id))),
  'learn-spell': () => {
    const { D, C } = S;
    const mine = D.discs.filter((d) => d.def.spellDiscipline);
    const known = new Set(C.spells.map((s) => s.id));
    const maxCircle = Math.max(C.creation?.active ? 2 : 1, ...mine.map((d) => d.circle));
    let disc = mine[0]?.def.spellDiscipline || 'Elementalist';
    let showAll = false;
    const m = modal({
      title: 'Learn a spell',
      wide: true,
      body: `<div class="row" style="margin-bottom:10px"><input class="search grow" id="spq" placeholder="Search spells…">
        <select id="spd">${['Elementalist', 'Illusionist', 'Nethermancer', 'Wizard'].map((x) => `<option ${x === disc ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <label class="small"><input type="checkbox" id="spa"> above my Circle</label></div>
        <p class="muted small" id="sph"></p><div class="picklist" id="spl"></div>`,
    });
    const draw = () => {
      const q = $('#spq', m.el).value.toLowerCase();
      const P = S.D.pools.spells;
      const left = P.total - P.used;
      $('#sph', m.el).textContent = C.creation?.active ? `Creation: ${left} spell point(s) left; Circle 1–2 spells are paid with points first, then LP.` : `Cost: Circle 1 = 100 LP, 2 = 200, 3 = 300, 4 = 500, 5 = 800 … Usually also needs a teacher or a scroll.`;
      $('#spl', m.el).innerHTML = DB.spells.list
        .filter((s) => s.discipline === disc && (showAll || s.circle <= maxCircle) && (!q || s.name.toLowerCase().includes(q)))
        .sort((a, b) => a.circle - b.circle || a.name.localeCompare(b.name))
        .map((s) => {
          const has = known.has(s.id);
          const byPoints = C.creation?.active && s.circle <= 2 && s.circle <= left;
          return `<button class="pick ${has ? 'disabled' : ''}" data-sp="${s.id}" ${has ? 'disabled' : ''}><div class="grow"><div class="title">${esc(s.name)} <span class="badge">Circle ${s.circle}</span>${has ? ' <span class="badge green">known</span>' : ''}</div>
            <div class="small muted">Threads ${esc(s.threads)} · Weaving ${esc(s.weaving)} · ${esc(s.range)} · ${esc(s.duration)} · ${esc(s.effect || '')}</div></div>
            <span class="cost ${byPoints ? 'free' : ''}">${byPoints ? s.circle + ' pt' : fmt(spellCost(s.circle)) + ' LP'}</span><a href="#" class="small" data-info="${s.id}">info</a></button>`;
        })
        .join('');
    };
    draw();
    $('#spq', m.el).oninput = draw;
    $('#spd', m.el).onchange = (e) => ((disc = e.target.value), draw());
    $('#spa', m.el).onchange = (e) => ((showAll = e.target.checked), draw());
    m.el.addEventListener('click', (e) => {
      const info = e.target.closest('[data-info]');
      if (info) {
        e.preventDefault();
        e.stopPropagation();
        return showDetail('spells', info.dataset.info);
      }
      const p = e.target.closest('[data-sp]');
      if (!p || p.disabled) return;
      const s = DB.spells.byId[p.dataset.sp];
      const P = S.D.pools.spells;
      const byPoints = C.creation?.active && s.circle <= 2 && s.circle <= P.total - P.used;
      commit((c) => c.spells.push({ id: s.id, free: byPoints }), { rerender: true });
      known.add(s.id);
      toast(`${s.name} added to your grimoire${byPoints ? ' (spell points)' : ''}`);
      draw();
    });
  },
});
