// Item editor: one dialog for equipment and thread items — stats, effects on the character, and combat/use actions.
import { DB } from './db.js';
import { esc, modal, $ } from './ui.js';
import { ATTRS, ATTR_NAMES, TIERS, CHAR_TARGETS, ITEM_TARGETS, WEAPON_ATTACK, isWeaponType, threadEffects, uid } from './rules.js';
import { S, commit } from './sheet.js';

const EQUIP_TYPES = ['Melee Weapon', 'Missile Weapon', 'Throwing Weapon', 'Ammunition', 'Armor', 'Shield', 'Magic Item', 'Blood Charm', 'Healing Aid', 'Adventuring', 'Clothing', 'Provender', 'Transport', 'Valuable'];
const ATTACK_SOURCES = ['melee-weapons', 'missile-weapons', 'throwing-weapons', 'unarmed-combat'];

/** Human label for an effect target. */
export function targetLabel(t) {
  if (!t) return '—';
  if (CHAR_TARGETS[t]) return CHAR_TARGETS[t];
  if (ITEM_TARGETS[t]) return ITEM_TARGETS[t];
  if (t.startsWith('attr:')) return ATTR_NAMES[t.slice(5)] || t;
  if (t.startsWith('rank:')) {
    const id = t.slice(5);
    return `${(DB.talents.byId[id] || DB.skills.byId[id])?.name || id} rank`;
  }
  return { damageStep: 'Weapon Damage Step', armorPhysicalSet: 'Armor is Physical Armor', armorMysticSet: 'Armor is Mystic Armor' }[t] || t;
}

/** <option>s for an effect target select. `local` adds item-only targets. */
export function targetOptions(selected, { local = false } = {}) {
  const opt = (v, l) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`;
  const mine = new Map();
  for (const t of S.D.talents) mine.set(t.id, t.def?.name || t.name);
  for (const s of S.D.skills) if (!/^(knowledge|artisan)$/.test(s.id)) mine.set(s.id, s.def?.name || s.name);
  const others = [...DB.talents.list, ...DB.skills.list].filter((x, i, a) => !mine.has(x.id) && a.findIndex((y) => y.id === x.id) === i).sort((a, b) => a.name.localeCompare(b.name));
  return `<option value="">— choose —</option>
    ${local ? `<optgroup label="This item">${Object.entries(ITEM_TARGETS).map(([k, v]) => opt(k, v)).join('')}</optgroup>` : ''}
    <optgroup label="Characteristics">${Object.entries(CHAR_TARGETS).map(([k, v]) => opt(k, v)).join('')}</optgroup>
    <optgroup label="Attributes">${ATTRS.map((a) => opt('attr:' + a, ATTR_NAMES[a])).join('')}</optgroup>
    <optgroup label="Your talents & skills (+ranks)">${[...mine].sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => opt('rank:' + id, n)).join('')}</optgroup>
    <optgroup label="Other talents & skills (+ranks)">${others.map((x) => opt('rank:' + x.id, x.name)).join('')}</optgroup>`;
}

function attackOptions(selected) {
  const opt = (v, l) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`;
  const mine = [...S.D.talents.filter((t) => t.rank > 0).map((t) => [t.id, t.displayName]), ...S.D.skills.filter((s) => s.rank > 0).map((s) => [s.id, s.name])].filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i && !ATTACK_SOURCES.includes(x[0]));
  return `<option value="">No attack roll</option>
    <optgroup label="Weapon talents & skills">${ATTACK_SOURCES.map((id) => opt(id, (DB.talents.byId[id] || DB.skills.byId[id])?.name || id)).join('')}</optgroup>
    <optgroup label="Your talents & skills">${mine.sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => opt(id, n)).join('')}</optgroup>
    <optgroup label="Attribute only">${ATTRS.map((a) => opt('attr:' + a, ATTR_NAMES[a])).join('')}</optgroup>`;
}

const num = (path, value, attrs = '') => `<input type="number" data-p="${path}" value="${esc(value ?? '')}" ${attrs}>`;
const txt = (path, value, ph = '', attrs = '') => `<input data-p="${path}" value="${esc(value ?? '')}" placeholder="${esc(ph)}" ${attrs}>`;
const chk = (path, on, label) => `<label class="small" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-p="${path}" ${on ? 'checked' : ''}> ${label}</label>`;
const field = (label, input, style = '') => `<label class="field" style="${style}">${label}${input}</label>`;

function actionsSection(it, defaults, baseDamage) {
  const list = it.actions ?? defaults;
  const derived = S.D.actions.filter((a) => a.itemUid === it.uid && a.kind !== 'use');
  return `<div class="ed-section"><div class="panel-title"><h3>Actions</h3><span class="spacer"></span>${chk('inActions', derivedShown(it, defaults), 'Show on the Overview')}<button class="btn small" data-ed="add-action">+ Action</button></div>
    <p class="muted small">Each action becomes a row on the Overview with clickable attack and damage rolls. Damage = attribute step + base damage${baseDamage ? ` (${baseDamage} from the item)` : ''} + bonus.</p>
    ${
      list.length
        ? `<table class="ed-table"><thead><tr><th>Name</th><th>Attack with</th><th>Atk +</th><th>Damage attr</th><th>Base dmg</th><th>Dmg +</th><th>Notes</th><th>Now</th><th></th></tr></thead><tbody>${list
            .map((a, i) => {
              const d = derived.find((x) => x.actionUid === a.uid);
              return `<tr><td>${txt(`actions.${i}.label`, a.label, it.label || it.name || 'Attack', 'style="width:120px"')}</td>
            <td><select data-p="actions.${i}.attack">${attackOptions(a.attack || '')}</select></td>
            <td>${num(`actions.${i}.attackBonus`, a.attackBonus, 'style="width:52px"')}</td>
            <td><select data-p="actions.${i}.damageAttr"><option value="none" ${a.damageAttr === 'none' ? 'selected' : ''}>none</option>${ATTRS.map((x) => `<option ${(a.damageAttr || 'STR') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
            <td>${num(`actions.${i}.damage`, a.damage, `placeholder="${baseDamage}" style="width:56px"`)}</td>
            <td>${num(`actions.${i}.damageBonus`, a.damageBonus, 'style="width:52px"')}</td>
            <td>${txt(`actions.${i}.notes`, a.notes, 'e.g. Range 2-10', 'style="width:130px"')}</td>
            <td class="small nowrap">${d ? `${d.attackStep ?? '—'} / ${d.damageStep ?? '—'}` : '<span class="faint">hidden</span>'}</td>
            <td><button class="iconbtn" data-ed="del-action" data-i="${i}">✕</button></td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<p class="faint small">No actions.</p>'
    }</div>`;
}
const derivedShown = (it, defaults) => it.inActions ?? (defaults.length > 0 && it.equipped !== false && it.active !== false);

function effectsSection(it, { withRank = false } = {}) {
  const list = it.effects || [];
  return `<div class="ed-section"><div class="panel-title"><h3>${withRank ? 'Your thread effects' : 'Effects while equipped'}</h3><span class="spacer"></span><button class="btn small" data-ed="add-effect">+ Effect</button></div>
    <p class="muted small">${withRank ? 'Bonuses unlocked at a thread rank — they apply once the item reaches that rank.' : 'Bonuses this item gives while it is equipped (untick “equipped” on the Gear tab to switch them off).'} “+ranks” to a talent or skill raise its step everywhere it is rolled.</p>
    ${
      list.length
        ? `<table class="ed-table"><thead><tr>${withRank ? '<th>From rank</th>' : ''}<th>Affects</th><th>Bonus</th><th>Note</th><th>On</th><th></th></tr></thead><tbody>${list
            .map(
              (x, i) => `<tr>${withRank ? `<td>${num(`effects.${i}.rank`, x.rank ?? 1, 'min="1" max="10" style="width:56px"')}</td>` : ''}
            <td><select data-p="effects.${i}.target" style="max-width:280px">${targetOptions(x.target, { local: true })}</select></td>
            <td>${num(`effects.${i}.value`, x.value, 'style="width:60px"')}</td>
            <td>${txt(`effects.${i}.note`, x.note, '', 'style="width:160px"')}</td>
            <td><input type="checkbox" data-p="effects.${i}.active" ${x.active !== false ? 'checked' : ''}></td>
            <td><button class="iconbtn" data-ed="del-effect" data-i="${i}">✕</button></td></tr>`
            )
            .join('')}</tbody></table>`
        : '<p class="faint small">None yet.</p>'
    }</div>`;
}

function equipmentBody(e) {
  const def = DB.equipment.byId[e.id];
  const type = def?.type || e.type || 'Adventuring';
  const defaults = WEAPON_ATTACK[type] ? [{ uid: 'default', attack: WEAPON_ATTACK[type], damageAttr: 'STR' }] : [];
  const baseDamage = (+(def?.damage ?? e.damage) || 0) + (+e.forgeDamage || 0);
  const custom = !def;
  const stat = (k, label) => field(label, num(k, custom ? e[k] : def[k], custom ? 'style="width:80px"' : 'disabled style="width:80px"'));
  let stats = '';
  if (isWeaponType(type)) stats = stat('damage', 'Damage') + field('Forged +', num('forgeDamage', e.forgeDamage || 0, 'min="0" style="width:80px"')) + (custom ? field('Range', txt('range', e.range, '2-10 / 11-20')) : '');
  else if (type === 'Armor') stats = stat('physicalArmor', 'Physical Armor') + stat('mysticArmor', 'Mystic Armor') + stat('initiativePenalty', 'Init penalty') + field('Forged PA +', num('forgePhysical', e.forgePhysical || 0, 'style="width:80px"')) + field('Forged MA +', num('forgeMystic', e.forgeMystic || 0, 'style="width:80px"'));
  else if (type === 'Shield') stats = stat('physicalDefense', 'Physical Def +') + stat('mysticDefense', 'Mystic Def +') + stat('initiativePenalty', 'Init penalty');
  else if (type === 'Blood Charm') stats = stat('bloodMagic', 'Blood Magic damage');
  return `<div class="row" style="flex-wrap:wrap;align-items:flex-end">
      ${field(custom ? 'Name' : `Display name <span class="faint">(book: ${esc(def.name)})</span>`, txt(custom ? 'name' : 'label', custom ? e.name : e.label, custom ? '' : def.name), 'flex:1;min-width:220px')}
      ${field('Type', custom ? `<select data-p="type">${EQUIP_TYPES.map((t) => `<option ${t === type ? 'selected' : ''}>${t}</option>`).join('')}</select>` : `<input value="${esc(type)}" disabled>`)}
      ${field('Qty', num('count', e.count ?? 1, 'min="0" style="width:70px"'))}
      ${field('Weight (lb)', num('weight', custom ? e.weight : def.weight, custom ? 'step="0.1" style="width:80px"' : 'disabled style="width:80px"'))}
      ${chk('equipped', e.equipped !== false, 'Equipped / worn')}</div>
    ${stats ? `<div class="row" style="flex-wrap:wrap;margin-top:10px">${stats}</div>` : ''}
    ${field('Notes', `<textarea data-p="notes" rows="2">${esc(e.notes || '')}</textarea>`, 'margin-top:10px')}
    ${actionsSection(e, defaults, baseDamage)}
    <div class="ed-section"><div class="panel-title"><h3>Use</h3><span class="spacer"></span>${chk('usable', e.usable ?? type === 'Healing Aid', 'Usable item — show a “Use” button that spends one')}</div>
      ${field('What happens when used', txt('useNotes', e.useNotes, 'e.g. Recovery test with +8 bonus'))}</div>
    ${effectsSection(e)}`;
}

function threadBody(ti) {
  const def = DB.threadItems.byId[ti.id];
  const D = S.D.threadItems.find((x) => x.uid === ti.uid);
  const auto = def ? threadEffects(def, 10, DB) : {};
  const ranks = (def?.ranks || []).filter((r, i, a) => a.findIndex((x) => x.rank === r.rank) === i);
  const autoRows = ranks
    .map((r) => {
      const fx = threadEffects({ ranks: [r] }, r.rank, DB);
      return `<tr class="${r.rank <= ti.rank ? '' : 'faint'}"><td class="num">${r.rank}</td><td class="small">${esc(r.effect)}</td><td class="small">${Object.entries(fx).map(([k, v]) => `<span class="badge ${r.rank <= ti.rank ? 'green' : ''}">${esc(targetLabel(k))} ${/Set$|damageStep/.test(k) ? v : '+' + v}</span>`).join(' ') || '<span class="faint">text only</span>'}</td></tr>`;
    })
    .join('');
  const isWeapon = !!(D?.fx.damageStep || ti.damage || Object.keys(auto).includes('damageStep'));
  const defaults = isWeapon ? [{ uid: 'default', attack: ti.attackWith || 'melee-weapons', damageAttr: 'STR' }] : [];
  return `<div class="row" style="flex-wrap:wrap;align-items:flex-end">
      ${def ? `<div class="grow"><b>${esc(def.name)}</b> <span class="badge">${def.tier}</span> <span class="badge">max ${def.maxThreads} threads</span> <span class="badge">MD ${def.mysticDefense ?? '—'}</span></div>` : field('Name', txt('name', ti.name), 'flex:1;min-width:220px')}
      ${def ? '' : field('Tier', `<select data-p="tier">${TIERS.map((t) => `<option ${t === (ti.tier || 'Novice') ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
      ${def ? '' : field('Max threads', num('maxThreads', ti.maxThreads, 'min="1" max="10" style="width:70px"'))}
      ${def ? '' : field('Weapon damage step', num('damage', ti.damage, 'min="0" style="width:80px" title="Leave empty if it is not a weapon"'))}
      ${chk('active', ti.active !== false, 'Threads active')}</div>
    ${
      def
        ? `<div class="ed-section"><div class="panel-title"><h3>From the Companion</h3><span class="spacer"></span>${chk('autoEffects', ti.autoEffects !== false, 'Apply recognised bonuses automatically')}</div>
        <p class="muted small">Always-on bonuses are applied for ranks you have reached (green). Situational powers stay as text — add them below or roll them by hand.</p>
        <table class="ed-table"><thead><tr><th>Rank</th><th>Effect</th><th>Applied</th></tr></thead><tbody>${autoRows}</tbody></table></div>`
        : `<div class="ed-section"><div class="panel-title"><h3>Thread ranks</h3><span class="spacer"></span><button class="btn small" data-ed="add-ranknote">+ Rank</button></div>
        <p class="muted small">This item isn't in your Player's Guide or Companion (SecondStep items such as the Thread Wand come from the Gamemaster's Guide). Copy its Key Knowledges and effects here, then add the matching bonuses under “Your thread effects”.</p>
        ${(ti.rankNotes || []).map((r, i) => `<div class="row" style="margin-bottom:6px;align-items:flex-start">${num(`rankNotes.${i}.rank`, r.rank, 'min="1" max="10" style="width:56px" title="Thread rank"')}<textarea data-p="rankNotes.${i}.text" rows="2" class="grow" placeholder="Key Knowledge / Deed / Effect">${esc(r.text || '')}</textarea><button class="iconbtn" data-ed="del-ranknote" data-i="${i}">✕</button></div>`).join('') || '<p class="faint small">No ranks written down yet.</p>'}
        ${field('Description', `<textarea data-p="description" rows="2">${esc(ti.description || '')}</textarea>`)}</div>`
    }
    ${effectsSection(ti, { withRank: true })}
    ${isWeapon || ti.actions?.length ? '' : `<p class="small muted" style="margin-top:12px">Not a weapon? You can still give it an action (e.g. a power you roll) with “+ Action” below.</p>`}
    ${actionsSection(ti, defaults, D?.fx.damageStep || +ti.damage || 0)}`;
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= /^\d+$/.test(k) ? [] : {};
  const last = keys.at(-1);
  if (value === '' || value === null) delete o[last];
  else o[last] = value;
}

/** Open the editor for an equipment item (kind 'equipment') or thread item (kind 'thread'). */
export function openItemEditor(kind, itemUid) {
  const list = () => (kind === 'thread' ? (S.C.threadItems ||= []) : S.C.equipment);
  const get = () => list().find((x) => x.uid === itemUid);
  const title = () => {
    const it = get();
    return esc(kind === 'thread' ? DB.threadItems.byId[it.id]?.name || it.name || 'Thread item' : it.label || DB.equipment.byId[it.id]?.name || it.name || 'Item');
  };
  const m = modal({ title: title(), wide: true, body: '' });
  const draw = () => {
    const it = get();
    if (!it) return m.close();
    const scroll = m.body.scrollTop;
    m.body.innerHTML = kind === 'thread' ? threadBody(it) : equipmentBody(it);
    m.body.scrollTop = scroll;
    $('header h2', m.el).innerHTML = title();
  };
  const defaultsFor = (it) => {
    if (kind === 'thread') return S.D.threadItems.find((x) => x.uid === it.uid)?.fx.damageStep || it.damage ? [{ uid: uid(), attack: it.attackWith || 'melee-weapons', damageAttr: 'STR' }] : [];
    const type = DB.equipment.byId[it.id]?.type || it.type;
    return WEAPON_ATTACK[type] ? [{ uid: uid(), attack: WEAPON_ATTACK[type], damageAttr: 'STR' }] : [];
  };
  const change = (fn) => {
    commit(() => fn(get()));
    draw();
  };
  m.body.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-p]');
    if (!el) return;
    const p = el.dataset.p;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value;
    change((it) => {
      if (p.startsWith('actions.') && !it.actions) it.actions = defaultsFor(it);
      setPath(it, p, v);
    });
  });
  m.body.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ed]');
    if (!b) return;
    const i = +b.dataset.i;
    change((it) => {
      switch (b.dataset.ed) {
        case 'add-action':
          it.actions ??= defaultsFor(it);
          it.actions.push({ uid: uid(), label: '', attack: '', damageAttr: 'none' });
          it.inActions = true;
          break;
        case 'del-action':
          it.actions ??= defaultsFor(it);
          it.actions.splice(i, 1);
          break;
        case 'add-effect':
          (it.effects ||= []).push({ target: '', value: 1, rank: kind === 'thread' ? Math.max(1, +it.rank || 1) : undefined, active: true });
          break;
        case 'del-effect':
          it.effects.splice(i, 1);
          break;
        case 'add-ranknote':
          (it.rankNotes ||= []).push({ rank: (it.rankNotes?.length || 0) + 1, text: '' });
          break;
        case 'del-ranknote':
          it.rankNotes.splice(i, 1);
          break;
      }
    });
  });
  draw();
  return m;
}
