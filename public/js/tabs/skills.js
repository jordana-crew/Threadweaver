import { DB } from '../db.js';
import { esc, modal, $, toast, fmt } from '../ui.js';
import { ATTRS, ATTR_NAMES, uid, skillPoolOf } from '../rules.js';
import { S, commit, stepChip } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { showDetail } from '../details.js';

const TEMPLATE = new Set(['knowledge', 'artisan']);
const LANG = new Set(['speak-language', 'read-write-language']);
const POOL_LABEL = { General: 'General', Knowledge: 'Knowledge', Artisan: 'Artisan', Speak: 'Languages', Read: 'Languages' };

function row(s) {
  const creation = S.C.creation?.active;
  const pool = skillPoolOf(s, DB);
  const nameCell = TEMPLATE.has(s.id)
    ? `<span class="tname" data-detail="skills:${s.id}">${s.id === 'knowledge' ? 'Knowledge' : 'Artisan'}:</span> <input class="inline" style="display:block;width:100%" data-skill-name="${s.uid}" value="${esc(s.name && !/^(Knowledge|Artisan)$/.test(s.name) ? s.name : '')}" placeholder="${s.id === 'knowledge' ? 'e.g. Creature Lore' : 'e.g. Wood Carving'}">`
    : `<span class="tname" data-detail="skills:${s.id}">${esc(s.def.name || s.name)}</span>${s.freeTalent ? ' <span class="badge green">discipline</span>' : ''}${s.def.tier && s.def.tier !== 'Novice' ? ` <span class="badge">${s.def.tier}</span>` : ''}`;
  const langs = LANG.has(s.id) ? `<div><input class="inline small" style="width:100%" data-skill-langs="${s.uid}" value="${esc(s.languages || '')}" placeholder="Languages known (one per rank)…"></div>` : '';
  const free = +s.freeRanks || 0;
  const canDec = s.rank > free || (creation && free > 0);
  return `<tr><td>${nameCell}${langs}</td><td class="small muted">${esc(s.def.action || '')}</td>
    <td><select data-skill-attr="${s.uid}" class="small" style="padding:2px 4px">${ATTRS.map((a) => `<option ${a === s.attribute ? 'selected' : ''}>${a}</option>`).join('')}</select></td>
    <td><span class="rankctl"><button class="iconbtn" data-act="skill-dec" data-uid="${s.uid}" ${canDec ? '' : 'disabled'}>−</button><span class="r">${s.rank}</span>${s.itemRank ? ` <span class="badge blue" title="${esc((S.D.modSources['rank:' + s.id] || []).map((x) => x.name + ' +' + x.value).join(', '))}">+${s.itemRank}</span>` : ''}<button class="iconbtn" data-act="skill-inc" data-uid="${s.uid}" ${s.rank >= 10 ? 'disabled' : ''}>+</button></span></td>
    <td>${s.rank > 0 ? stepChip(s.name, s.step) : '<span class="faint">untrained</span>'}</td>
    <td><span class="cost ${s.spent ? '' : 'free'}">${s.spent ? fmt(s.spent) + ' LP' : free ? `${free} free (${POOL_LABEL[pool]})` : '—'}</span><div class="cost">${s.rank < 10 ? 'next ' + fmt(s.nextCost) : ''}</div></td>
    <td><button class="iconbtn" data-act="skill-remove" data-uid="${s.uid}" title="Remove">✕</button></td></tr>`;
}

export const skillsTab = {
  html({ D }) {
    const groups = { 'Action & general': [], Knowledge: [], Artisan: [], Language: [] };
    for (const s of D.skills) {
      const p = skillPoolOf(s, DB);
      (p === 'Knowledge' ? groups.Knowledge : p === 'Artisan' ? groups.Artisan : p === 'Speak' || p === 'Read' ? groups.Language : groups['Action & general']).push(s);
    }
    Object.values(groups).forEach((g) => g.sort((a, b) => a.name.localeCompare(b.name)));
    const head = '<colgroup><col><col style="width:76px"><col style="width:66px"><col style="width:104px"><col style="width:96px"><col style="width:128px"><col style="width:34px"></colgroup><thead><tr><th>Skill</th><th>Action</th><th>Attr</th><th>Rank</th><th>Step</th><th>LP</th><th></th></tr></thead>';
    const body = Object.entries(groups)
      .map(([g, list]) => `<tr class="group"><td colspan="7">${g}</td></tr>${list.map(row).join('') || '<tr><td colspan="7" class="muted small">None yet.</td></tr>'}`)
      .join('');
    return `<div class="panel"><div class="panel-title"><h2>Skills</h2><span class="muted small">${S.C.creation?.active ? 'Creation: ranks come from the skill pools above (max rank 3).' : 'Cost uses the skill table (PG p.447); Journeyman skills cost one row more.'}</span><span class="spacer"></span>
      <button class="btn small" data-act="add-skill" data-cat="Knowledge">+ Knowledge</button><button class="btn small" data-act="add-skill" data-cat="Artisan">+ Artisan</button><button class="btn small primary" data-act="add-skill">+ Add skill</button></div>
      <div style="overflow-x:auto"><table class="fixed" style="min-width:640px">${head}<tbody>${body}</tbody></table></div>
      <p class="muted small" style="margin-top:10px">Untrained tests use the attribute step alone. Knowledge and Artisan skills are named by you; ask your gamemaster for the scope.</p></div>`;
  },
  bind() {
    const on = (attr, fn) => document.querySelectorAll(`[${attr}]`).forEach((el) => (el.onchange = () => commit((c) => fn(c.skills.find((s) => s.uid === el.getAttribute(attr)), el.value))));
    on('data-skill-name', (s, v) => (s.name = v.trim() || undefined));
    on('data-skill-langs', (s, v) => (s.languages = v));
    on('data-skill-attr', (s, v) => (s.attribute = v));
  },
};

const SK = (u) => S.C.skills.find((s) => s.uid === u);

Object.assign(ACTIONS, {
  'skill-inc': (d) =>
    commit(() => {
      const s = SK(d.uid);
      const pool = S.D.pools.skills[skillPoolOf(s, DB)];
      const free = +s.freeRanks || 0;
      if (S.C.creation?.active && pool && pool.used < pool.total && free < 3 && s.rank === free) {
        s.freeRanks = free + 1;
        s.rank = free + 1;
      } else {
        const cost = S.D.skills.find((x) => x.uid === s.uid)?.nextCost || 0;
        if (S.C.creation?.active && cost > S.D.lp.current) {
          toast(free >= 3 ? 'Starting skill ranks are capped at 3.' : `No ${POOL_LABEL[skillPoolOf(s, DB)] || ''} skill points left. Lower another skill, or finish creation and spend Legend Points.`, 'error');
          return false;
        }
        s.rank = Math.min(10, (+s.rank || 0) + 1);
      }
    }),
  'skill-dec': (d) =>
    commit(() => {
      const s = SK(d.uid);
      const free = +s.freeRanks || 0;
      if (s.rank > free) s.rank--;
      else if (S.C.creation?.active && free > 0) {
        s.freeRanks = free - 1;
        s.rank--;
      }
    }),
  'skill-remove': (d) => commit((c) => (c.skills = c.skills.filter((s) => s.uid !== d.uid))),
  'add-skill': (d) => {
    if (d.cat) {
      commit((c) => c.skills.push({ uid: uid(), id: d.cat.toLowerCase(), name: '', category: d.cat, rank: 0, freeRanks: 0 }));
      return;
    }
    const have = new Set(S.C.skills.map((s) => s.id));
    const m = modal({
      title: 'Add a skill',
      wide: true,
      body: `<input class="search" id="sq" placeholder="Search skills…" style="margin-bottom:10px"><div class="picklist" id="sl"></div>`,
    });
    const draw = (q = '') => {
      $('#sl', m.el).innerHTML = DB.skills.list
        .filter((s) => (!have.has(s.id) || TEMPLATE.has(s.id)) && (!q || s.name.toLowerCase().includes(q)))
        .map(
          (s) => `<button class="pick" data-s="${s.id}"><div class="grow"><div class="title">${esc(s.name)} ${s.tier !== 'Novice' ? `<span class="badge">${s.tier}</span>` : ''}${s.talentEquivalent ? ' <span class="badge blue">talent skill</span>' : ''}</div>
          <div class="small muted">${ATTR_NAMES[s.attribute] || ''} · ${esc(s.action || '')} · <span class="src">${esc(s.source)}</span></div></div><a href="#" class="small" data-info="${s.id}">info</a></button>`
        )
        .join('');
    };
    draw();
    $('#sq', m.el).oninput = (e) => draw(e.target.value.toLowerCase());
    $('#sq', m.el).focus();
    m.el.addEventListener('click', (e) => {
      const info = e.target.closest('[data-info]');
      if (info) {
        e.preventDefault();
        e.stopPropagation();
        return showDetail('skills', info.dataset.info);
      }
      const p = e.target.closest('[data-s]');
      if (!p) return;
      m.close();
      const def = DB.skills.byId[p.dataset.s];
      commit((c) => c.skills.push({ uid: uid(), id: def.id, category: def.category, rank: 0, freeRanks: 0 }));
      toast(`${def.name} added — raise its rank to train it`);
    });
  },
});
