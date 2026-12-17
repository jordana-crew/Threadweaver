import { DB } from '../db.js';
import { esc, modal, $, toast, fmt, confirmDialog, promptDialog } from '../ui.js';
import { ATTRS, ATTR_NAMES, uid, attributeIncreaseCost, DEFAULT_OPTIONS } from '../rules.js';
import { S, commit } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { clientName } from '../store.js';
import { targetOptions } from '../itemEditor.js';

const MOD_TARGETS = {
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
};

/** Add a discipline's talents for one circle to the character. */
export function addCircleTalents(c, disc, circle) {
  const cc = disc.circles.find((x) => x.circle === circle);
  if (!cc) return [];
  const added = [];
  const has = (id, variant) => c.talents.some((t) => t.id === id && (t.variant || null) === (variant || null) && (t.disciplineId === disc.id || !t.disciplineId));
  for (const t of cc.disciplineTalents) {
    if (!t.id) continue;
    if (has(t.id, t.variant)) {
      // Talent known as an option or from another discipline becomes a discipline talent (PG p.454)
      const ex = c.talents.find((x) => x.id === t.id && (x.variant || null) === (t.variant || null));
      if (ex && ex.kind === 'option' && ex.disciplineId === disc.id) ex.kind = 'discipline';
      continue;
    }
    c.talents.push({ uid: uid(), id: t.id, variant: t.variant, disciplineId: disc.id, circle, kind: 'discipline', rank: 0, freeRanks: 0 });
    added.push(t.name);
  }
  for (const t of cc.freeTalents) {
    if (!t.id) continue;
    if (t.upgrade) {
      const old = c.talents.find((x) => x.id === t.upgrade && x.kind === 'free' && x.disciplineId === disc.id);
      if (old) {
        old.id = t.id;
        added.push(`${t.name} (upgraded)`);
        continue;
      }
    }
    if (t.skill) {
      c.skills.push({ uid: uid(), id: t.id, rank: 0, freeRanks: 0, freeTalent: true });
      added.push(t.name);
      continue;
    }
    c.talents.push({ uid: uid(), id: t.id, variant: t.variant, disciplineId: disc.id, circle, kind: 'free', rank: 0, freeRanks: 0 });
    added.push(t.name);
  }
  return added;
}

export const advanceTab = {
  html({ C, D }) {
    const lp = D.lp;
    const o = D.options;
    const log = (C.legendPoints?.log || []).slice().reverse();
    const breakdown = [
      ['Talents', lp.talentLP],
      ['Skills', lp.skillLP],
      ['Spells', lp.spellLP],
      ['Knacks', lp.knackLP],
      ['Attribute increases', lp.attrLP],
      ['Thread items', lp.threadLP],
      ['Other spending', lp.miscLP],
    ];
    const adv = D.advancement
      .map((a) => {
        const d = D.discs.find((x) => x.id === a.id);
        if (!a.next) return `<div class="panel"><h3>${esc(a.name)}</h3><p class="muted">Circle 15 — the pinnacle.</p></div>`;
        const nextCircle = d.def.circles.find((x) => x.circle === a.next);
        return `<div class="panel"><div class="panel-title"><h2>${esc(a.name)} · Circle ${d.circle} → ${a.next}</h2><span class="spacer"></span>${a.ok ? '<span class="badge green">ready</span>' : `<span class="badge red">${a.missing.length} to go</span>`}</div>
          ${a.missing.length ? `<p class="small">Raise these Discipline talents to rank ${a.next}:</p><ul class="small">${a.missing.map((m) => `<li>${esc(m.name)} — rank ${m.have} / ${m.need}</li>`).join('')}</ul>` : '<p class="small">All Discipline talents meet the requirement. Your trainer awaits (and their fee).</p>'}
          ${nextCircle ? `<p class="small muted"><b>Circle ${a.next} brings:</b> ${esc(nextCircle.text.slice(0, 400))}</p>` : ''}
          <button class="btn ${a.ok ? 'primary' : ''}" data-act="advance-circle" data-id="${a.id}" data-ok="${a.ok ? 1 : ''}">Advance to Circle ${a.next}</button>
          ${d.circle > 1 ? `<button class="btn ghost small" data-act="lower-circle" data-id="${a.id}">Undo last Circle</button>` : ''}</div>`;
      })
      .join('');

    const attrRows = ATTRS.map((a) => {
      const x = D.attrs[a];
      const next = o.attributeIncrease === 'lp' ? attributeIncreaseCost(x.increases + 1) : 0;
      return `<tr><td>${ATTR_NAMES[a]}</td><td class="num">${x.value}</td><td><span class="rankctl"><button class="iconbtn" data-act="attr-inc" data-a="${a}" data-n="-1" ${x.increases > 0 ? '' : 'disabled'}>−</button><span class="r">+${x.increases}</span><button class="iconbtn" data-act="attr-inc" data-a="${a}" data-n="1" ${x.increases >= o.maxAttributeIncrease ? 'disabled' : ''}>+</button></span></td>
        <td class="cost">${x.increases >= o.maxAttributeIncrease ? 'max' : o.attributeIncrease === 'lp' ? fmt(next) + ' LP' : 'free'}</td>
        <td><input type="number" style="width:56px" data-bind="attributes.${a}.bonus" data-rerender value="${+C.attributes[a]?.bonus || 0}" title="Other permanent bonus/penalty (e.g. from magic)"></td></tr>`;
    }).join('');

    return `<div class="grid cols-3" style="margin-bottom:16px">
      <div class="panel"><div class="panel-title"><h2>Legend Points</h2></div>
        <div class="row" style="align-items:flex-end"><label class="field grow">Award LP<input type="number" id="lp-amount" placeholder="e.g. 500"></label><label class="field grow">For<input id="lp-note" placeholder="Session, deed…"></label><button class="btn primary" data-act="lp-award">Award</button></div>
        <table style="margin-top:10px"><tbody>
          <tr><td>Total earned</td><td class="num"><b>${fmt(lp.total)}</b></td></tr>
          ${breakdown.filter(([, v]) => v).map(([k, v]) => `<tr><td class="muted">${k}</td><td class="num">−${fmt(v)}</td></tr>`).join('')}
          <tr><td>Available</td><td class="num" style="${lp.current < 0 ? 'color:var(--red)' : 'color:var(--gold2)'}"><b>${fmt(lp.current)}</b></td></tr></tbody></table>
        ${lp.current < 0 ? '<p class="small" style="color:var(--red)">More LP spent than earned — award LP or lower some ranks.</p>' : ''}</div>
      <div class="panel"><div class="panel-title"><h2>LP log</h2></div>
        ${log.length ? `<div style="max-height:260px;overflow:auto"><table><tbody>${log.map((l, i) => `<tr><td class="small muted">${esc(localDate(l.date))}</td><td class="small">${esc(l.note || '')}${l.by ? ` <span class="faint">· ${esc(l.by)}</span>` : ''}</td><td class="num">${l.amount > 0 ? '+' : ''}${fmt(l.amount)}</td><td><button class="iconbtn" data-act="lp-undo" data-i="${log.length - 1 - i}" title="Remove entry">✕</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No awards yet.</p>'}</div>
      <div class="panel"><div class="panel-title"><h2>Other LP spending</h2><span class="spacer"></span><button class="btn small" data-act="misc-add">+ Add</button></div>
        <p class="muted small">Training fees paid in LP, Path costs, legendary deeds — anything not tracked elsewhere.</p>
        ${(C.lpSpent || []).map((x) => `<div class="row" style="margin-bottom:4px"><input class="grow" data-misc="${x.uid}" data-f="note" value="${esc(x.note || '')}" placeholder="What for"><input type="number" style="width:90px" data-misc="${x.uid}" data-f="amount" value="${+x.amount || 0}"><button class="iconbtn" data-act="misc-del" data-uid="${x.uid}">✕</button></div>`).join('')}</div>
    </div>
    <div class="grid cols-2" style="margin-bottom:16px">${adv}
      <div class="panel"><div class="panel-title"><h2>Disciplines</h2><span class="spacer"></span><button class="btn small" data-act="add-discipline">+ Add a Discipline</button></div>
        <p class="small muted">Multi-discipline adepts follow PG p.454: the new Discipline starts at Circle 1, and only the highest bonus of each kind applies.</p>
        ${D.discs.map((d) => `<div class="row"><a href="#" data-detail="disciplines:${d.id}">${esc(d.def.name)}</a><span class="badge gold">Circle ${d.circle}</span>${D.discs.length > 1 ? `<button class="iconbtn" data-act="remove-discipline" data-id="${d.id}" title="Remove discipline">✕</button>` : ''}</div>`).join('')}</div>
    </div>
    <div class="grid cols-2">
      <div class="panel"><div class="panel-title"><h2>Attribute increases</h2><span class="muted small">${o.attributeIncrease === 'lp' ? 'Bought with LP (800 / 1,300 / 2,100)' : 'Optional rule: one free +1 per Circle'}</span></div>
        <table><thead><tr><th>Attribute</th><th class="num">Value</th><th>Increases</th><th>Next</th><th>Other</th></tr></thead><tbody>${attrRows}</tbody></table>
        ${D.totalIncreases > Math.max(0, D.maxCircle - 1) ? `<p class="small" style="color:var(--red)">${D.totalIncreases} increases at Circle ${D.maxCircle} — normally one per Circle after the first.</p>` : ''}</div>
      <div class="panel"><div class="panel-title"><h2>Modifiers</h2><span class="spacer"></span><button class="btn small" data-act="mod-add">+ Modifier</button></div>
        <p class="muted small">Ongoing effects from spells, items, Paths or gamemaster rulings. Untick to switch one off.</p>
        ${(C.modifiers || []).map((m) => `<div class="row" style="margin-bottom:4px"><input type="checkbox" data-mod="${m.uid}" data-f="active" ${m.active !== false ? 'checked' : ''}>
          <select data-mod="${m.uid}" data-f="target" style="max-width:220px">${targetOptions(m.target)}</select>
          <input type="number" style="width:64px" data-mod="${m.uid}" data-f="value" value="${+m.value || 0}"><input class="grow" data-mod="${m.uid}" data-f="note" value="${esc(m.note || '')}" placeholder="Source"><button class="iconbtn" data-act="mod-del" data-uid="${m.uid}">✕</button></div>`).join('') || '<p class="faint small">None.</p>'}</div>
      <div class="panel"><div class="panel-title"><h2>Rules options</h2></div>
        <table><tbody>
          <tr><td>Attribute increases</td><td><select data-opt="attributeIncrease"><option value="lp" ${o.attributeIncrease === 'lp' ? 'selected' : ''}>Cost LP (standard)</option><option value="free" ${o.attributeIncrease === 'free' ? 'selected' : ''}>One free per Circle</option></select></td></tr>
          <tr><td>Max increases per attribute</td><td><input type="number" min="0" max="10" data-opt="maxAttributeIncrease" value="${o.maxAttributeIncrease}" style="width:64px"></td></tr>
          <tr><td>Free spell each new Circle</td><td><input type="checkbox" data-opt="freeSpellPerCircle" ${o.freeSpellPerCircle ? 'checked' : ''}></td></tr>
          <tr><td>Creation attribute points</td><td><input type="number" data-opt="attributePoints" value="${o.attributePoints}" style="width:64px"></td></tr>
          <tr><td>Creation talent points</td><td><input type="number" data-opt="talentPoints" value="${o.talentPoints}" style="width:64px"></td></tr>
          <tr><td>Creation mode</td><td>${C.creation?.active ? '<span class="badge gold">active</span>' : `<button class="btn small ghost" data-act="reopen-creation">Re-open creation</button>`}</td></tr>
        </tbody></table></div>
    </div>`;
  },
  bind() {
    const wire = (sel, list, conv) =>
      document.querySelectorAll(sel).forEach((el) => {
        el.onchange = () =>
          commit((c) => {
            const x = (c[list] || []).find((m) => m.uid === el.dataset[conv]);
            x[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
          });
      });
    wire('[data-mod]', 'modifiers', 'mod');
    wire('[data-misc]', 'lpSpent', 'misc');
    document.querySelectorAll('[data-opt]').forEach((el) => {
      el.onchange = () =>
        commit((c) => {
          c.options ||= {};
          c.options[el.dataset.opt] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
        });
    });
    const amt = $('#lp-amount');
    for (const el of [amt, $('#lp-note')]) if (el) el.onkeydown = (e) => e.key === 'Enter' && ACTIONS['lp-award']();
  },
};

/** Show a stored date in the player's own time zone (ISO timestamps are UTC). */
function localDate(d) {
  if (!d) return '';
  if (!String(d).includes('T')) return String(d).slice(0, 10);
  const t = new Date(d);
  return isNaN(t) ? String(d).slice(0, 10) : t.toLocaleDateString();
}

Object.assign(ACTIONS, {
  'lp-award': () => {
    const n = Math.round(+$('#lp-amount').value || 0);
    if (!n) return toast('Enter an amount of LP', 'warn');
    const note = $('#lp-note').value.trim();
    commit((c) => {
      c.legendPoints ||= { total: 0, log: [] };
      c.legendPoints.total = (+c.legendPoints.total || 0) + n;
      (c.legendPoints.log ||= []).push({ date: new Date().toISOString(), amount: n, note, by: clientName() });
    });
    toast(`${n > 0 ? '+' : ''}${fmt(n)} Legend Points`);
  },
  'lp-undo': async (d) => {
    const l = S.C.legendPoints.log[+d.i];
    if (!(await confirmDialog('Remove award?', `Remove <b>${fmt(l.amount)} LP</b> (${esc(l.note || 'no note')}) from the total?`, 'Remove', true))) return;
    commit((c) => {
      c.legendPoints.total -= +l.amount || 0;
      c.legendPoints.log.splice(+d.i, 1);
    });
  },
  'misc-add': () => commit((c) => (c.lpSpent ||= []).push({ uid: uid(), note: '', amount: 0 })),
  'misc-del': (d) => commit((c) => (c.lpSpent = c.lpSpent.filter((x) => x.uid !== d.uid))),
  'mod-add': () => commit((c) => (c.modifiers ||= []).push({ uid: uid(), target: 'physicalDefense', value: 1, note: '', active: true })),
  'mod-del': (d) => commit((c) => (c.modifiers = c.modifiers.filter((x) => x.uid !== d.uid))),
  'attr-inc': (d) =>
    commit((c) => {
      const a = (c.attributes[d.a] ||= {});
      a.increases = Math.max(0, (+a.increases || 0) + +d.n);
    }),
  'advance-circle': async (d) => {
    const disc = DB.disciplines.byId[d.id];
    const cur = S.C.disciplines.find((x) => x.id === d.id);
    if (!d.ok && !(await confirmDialog('Requirements not met', `Not every ${esc(disc.name)} Discipline talent is at rank ${cur.circle + 1} yet. Advance anyway?`, 'Advance anyway'))) return;
    let added = [];
    commit((c) => {
      const x = c.disciplines.find((y) => y.id === d.id);
      x.circle++;
      added = addCircleTalents(c, disc, x.circle);
      x.history = [...(x.history || []), { circle: x.circle, date: new Date().toISOString() }];
    });
    toast(`${disc.name} Circle ${cur.circle}! ${added.length ? 'New: ' + added.join(', ') : ''}`);
  },
  'lower-circle': async (d) => {
    const disc = DB.disciplines.byId[d.id];
    const cur = S.C.disciplines.find((x) => x.id === d.id);
    if (!(await confirmDialog('Undo Circle?', `Return ${esc(disc.name)} to Circle ${cur.circle - 1}? Unranked talents gained at Circle ${cur.circle} are removed.`, 'Undo', true))) return;
    commit((c) => {
      const x = c.disciplines.find((y) => y.id === d.id);
      c.talents = c.talents.filter((t) => !(t.disciplineId === d.id && +t.circle === x.circle && (t.kind === 'free' || !t.rank)));
      x.circle--;
    });
  },
  'add-discipline': () => {
    const have = new Set(S.C.disciplines.map((d) => d.id));
    const m = modal({
      title: 'Add a Discipline',
      body: `<p class="muted small">Requires Circle 5+ in your first Discipline and an extra cost for each talent (see PG p.454).</p><div class="picklist">${DB.disciplines.list
        .filter((d) => !have.has(d.id))
        .map((d) => `<button class="pick" data-d="${d.id}"><div class="grow"><div class="title">${esc(d.name)}</div><div class="small muted">${esc(d.importantAttributes || '')}</div></div></button>`)
        .join('')}</div>`,
    });
    m.el.addEventListener('click', (e) => {
      const p = e.target.closest('[data-d]');
      if (!p) return;
      m.close();
      const disc = DB.disciplines.byId[p.dataset.d];
      commit((c) => {
        c.disciplines.push({ id: disc.id, circle: 1 });
        addCircleTalents(c, disc, 1);
      });
      toast(`${disc.name} added at Circle 1`);
    });
  },
  'remove-discipline': async (d) => {
    const disc = DB.disciplines.byId[d.id];
    if (!(await confirmDialog('Remove Discipline?', `Remove ${esc(disc.name)} and all talents learned through it?`, 'Remove', true))) return;
    commit((c) => {
      c.disciplines = c.disciplines.filter((x) => x.id !== d.id);
      c.talents = c.talents.filter((t) => t.disciplineId !== d.id);
    });
  },
  'reopen-creation': async () => {
    if (await confirmDialog('Re-open creation?', 'Creation pools (talent, skill and spell points) become editable again.', 'Re-open')) commit((c) => (c.creation = { active: true }));
  },
});
