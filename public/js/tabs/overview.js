import { esc, modal, $, toast, prose } from '../ui.js';
import { ATTRS, ATTR_NAMES, stepDice, prettyDice } from '../rules.js';
import { S, commit, stepChip, rollStep } from '../sheet.js';
import { ACTIONS } from '../actions.js';

const KIND_ORDER = { item: 0, thread: 1, unarmed: 2, spell: 3, use: 4 };
const KIND_TAG = { item: 'weapon', thread: 'thread item', unarmed: '', spell: 'matrix spell', use: 'item' };

/** The Actions panel: every attack, matrix spell and usable item with one-click rolls. */
export function actionsPanel({ C, D }) {
  const rows = [...D.actions].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const row = (a) => {
    const name =
      a.kind === 'spell'
        ? `<span class="tname aname" data-detail="spells:${a.spellId}">${esc(a.name)}</span>`
        : a.itemUid
          ? `<span class="tname aname" data-act="${a.kind === 'thread' ? 'ti-edit' : 'eq-edit'}" data-uid="${a.itemUid}" title="Edit this item's actions">${esc(a.name)}</span>`
          : `<span class="aname">${esc(a.name)}</span>`;
    if (a.kind === 'use')
      return `<tr><td>${name} <span class="kindtag">${KIND_TAG.use}</span></td><td colspan="2"><button class="btn small" data-act="eq-use" data-uid="${a.itemUid}" ${a.count > 0 ? '' : 'disabled'}>Use</button> <span class="small muted">${a.count} left</span></td><td class="small muted">${esc(a.notes)}</td></tr>`;
    const atk = a.attackStep != null ? `${stepChip(`${a.name}${a.kind === 'spell' ? ' (Spellcasting)' : ' attack'}`, a.attackStep, `title="${esc(a.attackLabel || '')}"`)}${a.untrained ? ' <span class="badge red" title="No rank in this talent or skill">untrained</span>' : ''}` : '<span class="faint">—</span>';
    const dmg = a.damageStep != null ? stepChip(`${a.name} ${a.kind === 'spell' ? 'effect' : 'damage'}`, a.damageStep, `style="border-color:${a.kind === 'spell' ? 'var(--violet)' : 'var(--red)'}" title="${esc(a.damageLabel || '')}"`) : a.kind === 'spell' ? `<span class="small muted">${esc(a.damageLabel || '')}</span>` : '<span class="faint">—</span>';
    return `<tr><td>${name} <span class="kindtag">${KIND_TAG[a.kind]}</span></td><td>${atk}</td><td>${dmg}</td><td class="small muted">${esc([a.range && `Range ${a.range}`, a.notes].filter(Boolean).join(' · '))}</td></tr>`;
  };
  return `<div class="panel" style="margin-bottom:16px"><div class="panel-title"><h2>Actions</h2><span class="muted small">Click a step to roll${D.wounds ? ` · −${D.wounds} for wounds is applied` : ''}</span><span class="spacer"></span>
      <label class="small"><input type="checkbox" data-bind="hideUnarmed" data-rerender ${C.hideUnarmed ? 'checked' : ''}> hide unarmed</label>
      <a href="#/c/${C.id}/gear" class="small">add or edit in Gear</a></div>
    ${rows.length ? `<div style="overflow-x:auto"><table class="actions-table"><thead><tr><th>Action</th><th>Attack / cast</th><th>Damage / effect</th><th>Notes</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>` : '<p class="muted small">No actions yet. Equip a weapon, put a spell in a matrix, or add an action to any item from the Gear tab (✎).</p>'}
  </div>`;
}


export const overviewTab = {
  html({ C, D }) {
    const ch = D.ch;
    const h = C.health || {};
    const karma = h.karma ?? ch.karmaMax;
    const recLeft = ch.recoveryTests - (+h.recoveryUsed || 0);
    const status = D.damage >= ch.death ? '<span class="badge red">Dead</span>' : D.damage >= ch.uncon ? '<span class="badge red">Unconscious</span>' : D.wounds ? `<span class="badge red">−${D.wounds} to all tests</span>` : '<span class="badge green">Fit to fight</span>';
    const abilities = [];
    for (const d of D.discs)
      for (const c of d.def.circles) {
        if (c.circle > d.circle) break;
        const text = c.text
          .replace(/Discipline Talents?:.*$/, '')
          .replace(/Durability \d+/, '')
          .replace(/Free Talent: (?!One of)[^.]*?(?= Karma:| Defense:| Durability|$)/g, '')
          .trim();
        if (text) abilities.push(`<div style="margin-bottom:8px"><span class="badge gold">${esc(d.def.name)} ${c.circle}</span> <span class="small">${esc(text)}</span></div>`);
      }
    return actionsPanel({ C, D }) + `<div class="grid cols-3">
      <div class="panel"><div class="panel-title"><h2>Attributes</h2></div>
        <table><thead><tr><th>Attribute</th><th class="num">Value</th><th class="num">Step</th><th>Roll</th></tr></thead><tbody>
        ${ATTRS.map((a) => {
          const x = D.attrs[a];
          const tip = `Race ${x.base} ${x.mod >= 0 ? '+' : ''}${x.mod} build${x.increases ? ` +${x.increases} increase` : ''}${x.ritual ? ` +${x.ritual} ritual` : ''}${x.bonus ? ` ${x.bonus > 0 ? '+' : ''}${x.bonus} bonus` : ''}`;
          return `<tr><td>${ATTR_NAMES[a]}</td><td class="num" title="${esc(tip)}"><b>${x.value}</b></td><td class="num">${x.step}</td><td>${stepChip(ATTR_NAMES[a], x.step)}</td></tr>`;
        }).join('')}</tbody></table></div>

      <div class="panel"><div class="panel-title"><h2>Health</h2><span class="spacer"></span>${status}</div>
        <div class="row" style="justify-content:space-between">
          <div><div class="muted small">Current damage</div><div class="counter"><button class="iconbtn" data-act="dmg" data-n="-1">−</button><span class="v">${D.damage}</span><button class="iconbtn" data-act="dmg" data-n="1">+</button></div></div>
          <div><div class="muted small">Wounds</div><div class="counter"><button class="iconbtn" data-act="wound" data-n="-1">−</button><span class="v" style="color:${D.wounds ? 'var(--red)' : 'inherit'}">${D.wounds}</span><button class="iconbtn" data-act="wound" data-n="1">+</button></div></div>
        </div>
        <div class="track" style="margin:12px 0 4px"><div class="fill" style="width:${Math.min(100, (D.damage / Math.max(1, ch.death)) * 100)}%"></div>${ch.bloodMagic ? `<div class="blood" style="width:${(ch.bloodMagic / Math.max(1, ch.deathBase)) * 100}%" title="Blood Magic damage"></div>` : ''}<div class="mark" style="left:${(ch.uncon / Math.max(1, ch.death)) * 100}%" title="Unconsciousness"></div></div>
        <div class="row small muted" style="justify-content:space-between"><span>0</span><span>Unconscious ${ch.uncon}</span><span>Death ${ch.death}</span></div>
        <div class="row" style="margin-top:12px"><button class="btn small" data-act="take-damage">Take damage…</button><button class="btn small" data-act="recovery" ${recLeft > 0 ? '' : 'disabled'}>Recovery test (${recLeft}/${ch.recoveryTests})</button><button class="btn small ghost" data-act="new-day" title="Resets Recovery tests">New day</button></div>
        <hr><table><tbody>
          <tr><td>Unconsciousness / Death</td><td class="num">${ch.uncon} / ${ch.death}</td></tr>
          ${ch.bloodMagic ? `<tr><td>Blood Magic damage</td><td class="num" style="color:var(--red)">${ch.bloodMagic}</td></tr>` : ''}
          <tr><td>Wound Threshold</td><td class="num">${ch.woundThreshold}</td></tr>
          <tr><td>Recovery tests / day</td><td class="num">${ch.recoveryTests}</td></tr>
          <tr><td>Recovery step</td><td class="num">${stepChip('Recovery', ch.recoveryStep)}</td></tr>
          <tr><td>Extra Blood Magic (manual)</td><td class="num"><input type="number" min="0" data-bind="health.bloodMagic" data-rerender value="${esc(h.bloodMagic ?? 0)}" style="width:64px"></td></tr>
        </tbody></table></div>

      <div class="panel"><div class="panel-title"><h2>Karma & characteristics</h2></div>
        <div class="row"><div class="grow"><div class="muted small">Karma (${karma} / ${ch.karmaMax}, d${ch.karmaDie})</div>
          <div class="pips" style="margin-top:6px">${Array.from({ length: ch.karmaMax }, (_, i) => `<span class="pip ${i < karma ? 'on' : ''}" data-act="karma-set" data-n="${i < karma ? i : i + 1}"></span>`).join('')}</div></div>
          <button class="btn small" data-act="karma-ritual" title="Karma ritual: restore to maximum">Ritual</button></div>
        <hr><table><tbody>
          <tr><td>Physical / Mystic / Social Defense</td><td class="num">${ch.physicalDefense} / ${ch.mysticDefense} / ${ch.socialDefense}</td></tr>
          <tr><td>Physical / Mystic Armor</td><td class="num">${ch.physicalArmor} / ${ch.mysticArmor}</td></tr>
          <tr><td>Initiative</td><td class="num">${stepChip('Initiative', ch.initiative)} ${ch.initiativePenalty ? `<span class="muted small">(base ${ch.initiativeBase}, armor −${ch.initiativePenalty})</span>` : ''}</td></tr>
          <tr><td>Movement</td><td class="num">${ch.movement}${ch.flyingMovement ? ` / ${ch.flyingMovement} fly` : ''}</td></tr>
          <tr><td>Carrying capacity</td><td class="num" style="${ch.encumbered ? 'color:var(--red)' : ''}">${ch.weight} / ${ch.carrying} lb</td></tr>
          <tr><td>Karma modifier</td><td class="num">×${ch.karmaModifier}</td></tr>
        </tbody></table></div>
    </div>
    <div class="grid cols-2" style="margin-top:16px">
      <div class="panel"><div class="panel-title"><h2>Discipline abilities</h2></div>${abilities.join('') || '<p class="muted">None yet.</p>'}
        ${D.discs.map((d) => `<p class="small"><b>${esc(d.def.name)} Karma Ritual:</b> <span class="muted">${esc(d.def.karmaRitual)}</span></p><p class="small"><b>Half-Magic:</b> <span class="muted">${esc(d.def.halfMagic)}</span></p>`).join('')}</div>
      <div class="panel"><div class="panel-title"><h2>Racial abilities</h2><span class="spacer"></span><span class="badge">${esc(D.race.name)}</span></div>
        ${D.race.abilities.map((a) => `<details><summary><b>${esc(a.name)}</b></summary><div class="prose small" style="margin-top:6px">${prose(a.text)}</div></details>`).join('')}</div>
    </div>`;
  },
};

const H = () => (S.C.health ||= {});
Object.assign(ACTIONS, {
  dmg: (d) => commit(() => (H().damage = Math.max(0, (+H().damage || 0) + +d.n))),
  wound: (d) => commit(() => (H().wounds = Math.max(0, (+H().wounds || 0) + +d.n))),
  'new-day': () => {
    commit(() => (H().recoveryUsed = 0));
    toast(`New day: ${S.D.ch.recoveryTests} Recovery tests ready. Use Ritual to refill Karma.`);
  },
  'karma-ritual': () => commit(() => (H().karma = S.D.ch.karmaMax)),
  'karma-set': (d) => commit(() => (H().karma = +d.n)),
  recovery: () => {
    const r = rollStep('Recovery test', S.D.ch.recoveryStep);
    const healed = Math.min(+H().damage || 0, r.total);
    commit(() => {
      H().damage = Math.max(0, (+H().damage || 0) - r.total);
      H().recoveryUsed = (+H().recoveryUsed || 0) + 1;
    });
    toast(`Recovered ${healed} damage`);
  },
  'take-damage': () => {
    const ch = S.D.ch;
    const m = modal({
      title: 'Take damage',
      body: `<div class="row"><label class="field">Damage rolled<input id="td-amt" type="number" min="0" value=""></label>
        <label class="field">Armor<select id="td-armor"><option value="physical">Physical Armor (${ch.physicalArmor})</option><option value="mystic">Mystic Armor (${ch.mysticArmor})</option><option value="none">None (direct)</option></select></label></div>
        <p class="muted small" id="td-prev"></p>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="td-go">Apply</button>`,
    });
    const calc = () => {
      const amt = +$('#td-amt').value || 0;
      const kind = $('#td-armor').value;
      const armor = kind === 'physical' ? ch.physicalArmor : kind === 'mystic' ? ch.mysticArmor : 0;
      const dmg = Math.max(0, amt - armor);
      const wound = dmg > ch.woundThreshold ? 1 : 0;
      $('#td-prev').textContent = `${dmg} damage after armor${wound ? ' — causes a Wound' : ''}.`;
      return { dmg, wound };
    };
    m.el.addEventListener('input', calc);
    $('#td-go').onclick = () => {
      const { dmg, wound } = calc();
      m.close();
      commit(() => {
        H().damage = (+H().damage || 0) + dmg;
        H().wounds = (+H().wounds || 0) + wound;
      });
      toast(`Took ${dmg} damage${wound ? ' and a Wound' : ''}`);
    };
  },
});
