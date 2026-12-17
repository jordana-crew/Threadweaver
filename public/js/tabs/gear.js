import { DB } from '../db.js';
import { esc, modal, $, toast, fmt, confirmDialog } from '../ui.js';
import { uid, tierIndex, threadRankCost, TIERS } from '../rules.js';
import { S, commit, stepChip } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { showDetail } from '../details.js';
import { openItemEditor, targetLabel } from '../itemEditor.js';

const COINS = [
  ['valuable-gold', 'Gold', 10],
  ['valuable-silver', 'Silver', 1],
  ['valuable-copper', 'Copper', 0.1],
];
const WEAPON = /Weapon$/;
const typeOf = (e) => e.def?.type || e.type || 'Adventuring';
const nameOf = (e) => e.def?.name || e.name || 'Item';

function weaponCells(e) {
  const dmg = (e.def?.damage ?? +e.damage ?? 0) + (+e.forgeDamage || 0);
  const step = S.D.attrs.STR.step + dmg;
  return `${stepChip(`${nameOf(e)} damage`, step)} <span class="muted small">STR ${S.D.attrs.STR.step} + ${dmg}${e.forgeDamage ? ` (forged +${e.forgeDamage})` : ''}</span>`;
}

const n = (...v) => {
  for (const x of v) if (x !== undefined && x !== null && x !== '' && !Number.isNaN(+x)) return +x;
  return 0;
};
const fxBadges = (fx) =>
  Object.entries(fx || {})
    .filter(([, v]) => v)
    .map(([k, v]) => `<span class="badge blue" title="${esc(targetLabel(k))}">${esc(targetLabel(k))} ${/Set$|^damageStep$/.test(k) ? v : (v > 0 ? '+' : '') + v}</span>`)
    .join('');

function actionChips(itemUid) {
  return S.D.actions
    .filter((a) => a.itemUid === itemUid && a.kind !== 'use')
    .map((a) => `<div class="row" style="gap:6px;margin-bottom:2px"><span class="small muted">${esc(a.name)}</span>${a.attackStep != null ? stepChip(`${a.name} attack`, a.attackStep) : ''}${a.damageStep != null ? stepChip(`${a.name} damage`, a.damageStep, 'style="border-color:var(--red)"') : ''}</div>`)
    .join('');
}

function itemRow(e) {
  const t = typeOf(e);
  const d = e.def || {};
  let stats = '';
  if (WEAPON.test(t)) stats = (actionChips(e.uid) || weaponCells(e)) + (d.range || e.range ? `<div class="small muted">Range ${esc(d.range || e.range)}</div>` : '') + (d.strMin ? `<div class="small muted">Str min ${esc(d.strMin)} · Size ${esc(d.size || '—')}${e.forgeDamage ? ` · forged +${e.forgeDamage}` : ''}</div>` : '');
  else if (t === 'Armor') stats = `<span class="small">PA <b>${n(d.physicalArmor, e.physicalArmor) + n(e.forgePhysical)}</b> · MA <b>${n(d.mysticArmor, e.mysticArmor) + n(e.forgeMystic)}</b> · Init −${n(d.initiativePenalty, e.initiativePenalty)}</span>`;
  else if (t === 'Shield') stats = `<span class="small">PD +${n(d.physicalDefense, e.physicalDefense)} · MD +${n(d.mysticDefense, e.mysticDefense)} · Init −${n(d.initiativePenalty, e.initiativePenalty)}</span>`;
  else if (t === 'Blood Charm') stats = `<span class="small" style="color:var(--red)">Blood Magic ${n(d.bloodMagic, e.bloodMagic)}</span>`;
  else stats = actionChips(e.uid);
  const usable = e.usable ?? t === 'Healing Aid';
  const fx = e.equipped !== false && e.effects?.length ? `<div class="fxlist">${fxBadges(Object.fromEntries((e.effects || []).filter((x) => x.target && x.active !== false).map((x) => [x.target, +x.value || 0])))}</div>` : '';
  const wearable = ['Armor', 'Shield', 'Blood Charm', 'Clothing', 'Magic Item'].includes(t) || WEAPON.test(t) || e.effects?.length;
  return `<tr>
    <td>${wearable ? `<input type="checkbox" title="Equipped / worn" data-eq="${e.uid}" data-f="equipped" ${e.equipped !== false ? 'checked' : ''}>` : ''}</td>
    <td>${e.id ? `<span class="tname" data-detail="equipment:${e.id}">${esc(e.label || nameOf(e))}</span>${e.label ? ` <span class="faint small">${esc(nameOf(e))}</span>` : ''}` : `<span class="tname" data-act="eq-edit" data-uid="${e.uid}">${esc(e.name || 'Item')}</span> <span class="badge">custom</span>`}
      ${e.notes ? `<div class="small muted">${esc(e.notes)}</div>` : ''}${fx}</td>
    <td>${stats}</td>
    <td class="num"><input type="number" min="0" data-eq="${e.uid}" data-f="count" value="${n(e.count, 1)}" style="width:56px"></td>
    <td class="num small">${fmt(Math.round(n(d.weight, e.weight) * n(e.count, 1) * 10) / 10)}</td>
    <td class="nowrap">${usable ? `<button class="btn small" data-act="eq-use" data-uid="${e.uid}" ${n(e.count, 1) > 0 ? '' : 'disabled'} title="Use one">Use</button>` : ''}<button class="iconbtn" data-act="eq-edit" data-uid="${e.uid}" title="Edit item, effects and actions">✎</button><button class="iconbtn" data-act="eq-remove" data-uid="${e.uid}" title="Remove">✕</button></td></tr>`;
}

function threadRow(ti) {
  const def = DB.threadItems.byId[ti.id];
  const D = S.D.threadItems.find((x) => x.uid === ti.uid);
  const tier = tierIndex(ti.tier || def?.tier || 'Novice');
  const ranks = (def?.ranks || []).filter((r, i, a) => a.findIndex((x) => x.rank === r.rank) === i);
  const max = def ? Math.max(def.maxThreads || 1, ...ranks.map((r) => r.rank), 1) : n(ti.maxThreads, 10);
  const cur = def ? ranks.filter((r) => r.rank <= ti.rank).map((r) => ({ rank: r.rank, text: r.effect })) : (ti.rankNotes || []).filter((r) => n(r.rank) <= ti.rank);
  const next = def ? ranks.find((r) => r.rank === ti.rank + 1) : null;
  const empty = !def && !(ti.effects || []).length && !(ti.rankNotes || []).length;
  return `<div class="spellcard ${ti.active !== false ? 'known' : ''}">
    <div class="hdr">${def ? `<span class="title" data-detail="threadItems:${def.id}">${esc(def.name)}</span>` : `<span class="title" data-act="ti-edit" data-uid="${ti.uid}">${esc(ti.name || 'Thread item')}</span>`}
      <span class="badge">${TIERS[tier]}</span>${def?.maxThreads ? `<span class="badge">max ${def.maxThreads} threads</span>` : ''}<span class="spacer"></span>
      <span class="rankctl"><button class="iconbtn" data-act="ti-rank" data-uid="${ti.uid}" data-n="-1" ${ti.rank > 0 ? '' : 'disabled'}>−</button><span class="r">${ti.rank}</span><button class="iconbtn" data-act="ti-rank" data-uid="${ti.uid}" data-n="1" ${ti.rank >= max ? 'disabled' : ''}>+</button></span>
      <span class="cost">next ${fmt(threadRankCost(ti.rank + 1, tier))} LP</span>
      <label class="small"><input type="checkbox" data-ti="${ti.uid}" data-f="active" ${ti.active !== false ? 'checked' : ''}> active</label>
      <button class="iconbtn" data-act="ti-edit" data-uid="${ti.uid}" title="Edit thread ranks, effects and actions">✎</button><button class="iconbtn" data-act="ti-remove" data-uid="${ti.uid}">✕</button></div>
    ${D && Object.keys(D.fx).length ? `<div class="fxlist">${fxBadges(D.fx)}</div>` : ''}
    ${actionChips(ti.uid)}
    ${cur.length ? `<div class="small">${cur.map((r) => `<div><b>Rank ${r.rank}:</b> ${esc(r.text || '')}</div>`).join('')}</div>` : ''}
    ${next ? `<div class="small muted"><b>Next (rank ${next.rank}):</b> ${next.keyKnowledge ? `Key Knowledge: ${esc(next.keyKnowledge)} ` : ''}${next.deed ? `Deed: ${esc(next.deed)} ` : ''}${esc(next.effect || '')}</div>` : ''}
    ${empty ? `<div class="banner" style="margin:4px 0 0;padding:8px 12px"><span class="small">This item isn't in your books, so it has no effects yet. Add its thread ranks and bonuses (e.g. +1 rank to Spellcasting).</span><button class="btn small primary" data-act="ti-edit" data-uid="${ti.uid}">Set up effects</button></div>` : ''}
  </div>`;
}

export const gearTab = {
  html({ C, D }) {
    const eq = D.equipment.filter((e) => !COINS.some(([id]) => id === e.id));
    const groups = {};
    for (const e of eq) {
      const t = typeOf(e);
      const g = WEAPON.test(t) || t === 'Ammunition' ? 'Weapons' : t === 'Armor' || t === 'Shield' ? 'Armor & shields' : t === 'Magic Item' || t === 'Blood Charm' || t === 'Healing Aid' ? 'Magic & healing' : 'Gear';
      (groups[g] ||= []).push(e);
    }
    const coin = (id) => (C.equipment.find((e) => e.id === id)?.count ?? 0);
    const wealth = COINS.reduce((s, [id, , v]) => s + coin(id) * v, 0);
    const ch = D.ch;
    const pct = Math.min(100, (ch.weight / Math.max(1, ch.carrying)) * 100);
    return `<div class="grid cols-3" style="margin-bottom:16px">
      <div class="panel"><div class="panel-title"><h2>Purse</h2><span class="spacer"></span><span class="muted small">≈ ${fmt(Math.round(wealth * 10) / 10)} sp</span></div>
        <div class="row" style="justify-content:space-between">${COINS.map(([id, label]) => `<label class="field" style="width:30%">${label}<input type="number" min="0" data-coin="${id}" value="${coin(id)}"></label>`).join('')}</div></div>
      <div class="panel"><div class="panel-title"><h2>Load</h2></div>
        <div class="track"><div class="fill" style="width:${pct}%;${ch.encumbered ? 'background:var(--red)' : ''}"></div></div>
        <p class="small" style="margin-top:8px">${ch.weight} lb of ${ch.carrying} lb carrying capacity${ch.encumbered ? ' — <b style="color:var(--red)">over capacity</b>' : ''}. Lifting capacity ${ch.carrying * 2} lb.</p></div>
      <div class="panel"><div class="panel-title"><h2>Add</h2></div><div class="row"><button class="btn primary" data-act="eq-add">+ From the catalog</button><button class="btn" data-act="eq-custom">+ Custom item</button><button class="btn" data-act="ti-add">+ Thread item</button></div></div>
    </div>
    ${['Weapons', 'Armor & shields', 'Magic & healing', 'Gear']
      .filter((g) => groups[g])
      .map(
        (g) => `<div class="panel" style="margin-bottom:16px"><div class="panel-title"><h2>${g}</h2></div><div style="overflow-x:auto"><table>
        <thead><tr><th style="width:28px"></th><th>Item</th><th>${g === 'Weapons' ? 'Damage' : g === 'Gear' ? '' : 'Stats'}</th><th class="num">Qty</th><th class="num">lb</th><th></th></tr></thead>
        <tbody>${groups[g].map(itemRow).join('')}</tbody></table></div></div>`
      )
      .join('')}
    <h3 style="margin:18px 0 8px">Thread items <span class="muted small">· ${fmt(D.lp.threadLP)} LP woven</span></h3>
    ${(C.threadItems || []).length ? `<div class="grid cols-2">${C.threadItems.map(threadRow).join('')}</div>` : '<div class="panel empty">No thread items. Legendary treasures from the Companion can be added with “+ Thread item”.</div>'}`;
  },
  bind() {
    document.querySelectorAll('[data-eq]').forEach((el) => {
      el.onchange = () =>
        commit((c) => {
          const e = c.equipment.find((x) => x.uid === el.dataset.eq);
          const f = el.dataset.f;
          e[f] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value;
        });
    });
    document.querySelectorAll('[data-ti]').forEach((el) => {
      el.onchange = () =>
        commit((c) => {
          const t = c.threadItems.find((x) => x.uid === el.dataset.ti);
          t[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
        });
    });
    document.querySelectorAll('[data-coin]').forEach((el) => {
      el.onchange = () =>
        commit((c) => {
          let e = c.equipment.find((x) => x.id === el.dataset.coin);
          if (!e) c.equipment.push((e = { uid: uid(), id: el.dataset.coin, equipped: true }));
          e.count = Math.max(0, +el.value || 0);
        });
    });
  },
};

Object.assign(ACTIONS, {
  'eq-edit': (d) => openItemEditor('equipment', d.uid),
  'ti-edit': (d) => openItemEditor('thread', d.uid),
  'eq-use': (d) => {
    const e = S.C.equipment.find((x) => x.uid === d.uid);
    const name = e.label || DB.equipment.byId[e.id]?.name || e.name;
    commit((c) => {
      const x = c.equipment.find((y) => y.uid === d.uid);
      x.count = Math.max(0, (+x.count || 1) - 1);
    });
    toast(`Used ${esc(name)}${e.useNotes ? ' — ' + esc(e.useNotes) : ''} (${Math.max(0, (+e.count || 0))} left)`);
  },
  'eq-remove': (d) => commit((c) => (c.equipment = c.equipment.filter((e) => e.uid !== d.uid))),
  'eq-custom': () => {
    const u = uid();
    commit((c) => c.equipment.push({ uid: u, id: null, name: 'New item', type: 'Adventuring', count: 1, equipped: true, weight: 0 }));
    openItemEditor('equipment', u);
  },
  'eq-add': () => {
    let type = '';
    const m = modal({
      title: 'Add equipment',
      wide: true,
      body: `<div class="row" style="margin-bottom:10px"><input class="search grow" id="eqq" placeholder="Search the Player's Guide catalog…">
        <select id="eqt"><option value="">All types</option>${DB.equipment.types.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
        <label class="small"><input type="checkbox" id="eqp" ${localStorage.getItem('tw_pay') === '1' ? 'checked' : ''}> pay from purse</label></div><div class="picklist" id="eql"></div>`,
    });
    const draw = () => {
      const q = $('#eqq', m.el).value.toLowerCase();
      $('#eql', m.el).innerHTML = DB.equipment.list
        .filter((e) => (!type || e.type === type) && (!q || e.name.toLowerCase().includes(q)))
        .slice(0, 120)
        .map((e) => {
          const stat = e.damage != null ? `Damage ${e.damage}` : e.physicalArmor != null ? `PA ${e.physicalArmor} / MA ${e.mysticArmor}` : e.physicalDefense != null ? `PD +${e.physicalDefense} / MD +${e.mysticDefense}` : '';
          return `<button class="pick" data-e="${e.id}"><div class="grow"><div class="title">${esc(e.name)} <span class="badge">${esc(e.type)}</span></div>
          <div class="small muted">${[stat, e.costText ? e.costText + ' sp' : '', e.weight ? e.weight + ' lb' : '', e.availability].filter(Boolean).map(esc).join(' · ')}</div></div><a href="#" class="small" data-info="${e.id}">info</a></button>`;
        })
        .join('');
    };
    draw();
    $('#eqq', m.el).oninput = draw;
    $('#eqq', m.el).focus();
    $('#eqt', m.el).onchange = (e) => ((type = e.target.value), draw());
    m.el.addEventListener('click', (ev) => {
      const info = ev.target.closest('[data-info]');
      if (info) {
        ev.preventDefault();
        ev.stopPropagation();
        return showDetail('equipment', info.dataset.info);
      }
      const p = ev.target.closest('[data-e]');
      if (!p) return;
      const def = DB.equipment.byId[p.dataset.e];
      localStorage.setItem('tw_pay', $('#eqp', m.el).checked ? '1' : '0');
      const pay = $('#eqp', m.el).checked && def.cost;
      commit((c) => {
        const same = c.equipment.find((x) => x.id === def.id && !x.notes);
        if (same && !/Weapon|Armor|Shield/.test(def.type)) same.count = (+same.count || 1) + 1;
        else c.equipment.push({ uid: uid(), id: def.id, count: 1, equipped: true });
        if (pay) {
          let s = c.equipment.find((x) => x.id === 'valuable-silver');
          if (!s) c.equipment.push((s = { uid: uid(), id: 'valuable-silver', count: 0, equipped: true }));
          s.count = Math.max(0, (+s.count || 0) - def.cost);
        }
      });
      toast(`${def.name} added${pay ? ` (−${def.cost} sp)` : ''}`);
    });
  },
  'ti-add': () => {
    const m = modal({
      title: 'Add a thread item',
      wide: true,
      body: `<input class="search" id="tiq" placeholder="Search legendary items…" style="margin-bottom:10px"><div class="picklist" id="til"></div>
        <div class="row" style="margin-top:10px"><span class="spacer"></span><button class="btn" data-custom>Custom thread item</button></div>`,
    });
    const draw = () => {
      const q = $('#tiq', m.el).value.toLowerCase();
      $('#til', m.el).innerHTML = DB.threadItems.list
        .filter((t) => !q || t.name.toLowerCase().includes(q))
        .map((t) => `<button class="pick" data-t="${t.id}"><div class="grow"><div class="title">${esc(t.name)} <span class="badge">${t.tier}</span></div><div class="small muted">Max threads ${t.maxThreads} · MD ${t.mysticDefense ?? '—'}</div></div><a href="#" class="small" data-info="${t.id}">info</a></button>`)
        .join('');
    };
    draw();
    $('#tiq', m.el).oninput = draw;
    m.el.addEventListener('click', (ev) => {
      const info = ev.target.closest('[data-info]');
      if (info) {
        ev.preventDefault();
        ev.stopPropagation();
        return showDetail('threadItems', info.dataset.info);
      }
      if (ev.target.closest('[data-custom]')) {
        m.close();
        const u = uid();
        commit((c) => (c.threadItems ||= []).push({ uid: u, id: null, name: 'Thread item', tier: 'Novice', rank: 0, freeRanks: 0, active: true }));
        return openItemEditor('thread', u);
      }
      const p = ev.target.closest('[data-t]');
      if (!p) return;
      m.close();
      const def = DB.threadItems.byId[p.dataset.t];
      commit((c) => (c.threadItems ||= []).push({ uid: uid(), id: def.id, tier: def.tier, rank: 0, freeRanks: 0, active: true }));
    });
  },
  'ti-rank': (d) =>
    commit((c) => {
      const t = c.threadItems.find((x) => x.uid === d.uid);
      t.rank = Math.max(0, (+t.rank || 0) + +d.n);
    }),
  'ti-remove': async (d) => {
    if (await confirmDialog('Remove thread item?', 'Any LP spent weaving threads to it will be refunded on the sheet.', 'Remove', true)) commit((c) => (c.threadItems = c.threadItems.filter((x) => x.uid !== d.uid)));
  },
});
