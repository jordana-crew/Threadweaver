import { DB } from '../db.js';
import { esc, modal, $, $$, toast, fmt, confirmDialog } from '../ui.js';
import { TIERS, tierOfCircle, optionPool, uid, talentRankCost, knackCost, ATTR_NAMES } from '../rules.js';
import { S, commit, stepChip } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { showDetail } from '../details.js';

export const MATRIX_IDS = new Set(['standard-matrix', 'enhanced-matrix', 'armored-matrix', 'shared-matrix']);
const KIND_BADGE = { free: '<span class="badge green">free</span>', option: '<span class="badge blue">option</span>', racial: '<span class="badge violet">racial</span>', versatility: '<span class="badge violet">versatility</span>', custom: '<span class="badge">custom</span>' };

function row(t) {
  const { C, D } = S;
  const creation = C.creation?.active;
  const isFree = t.kind === 'free';
  const canDec = !isFree && (t.rank > (+t.freeRanks || 0) || (creation && t.freeRanks > 0));
  const spentTxt = isFree ? '<span class="cost free">free · = Circle</span>' : `<span class="cost ${t.spent ? '' : 'free'}" title="LP spent on ranks above the free starting ranks">${[t.freeRanks ? `${t.freeRanks} free` : '', t.spent ? fmt(t.spent) + ' LP' : ''].filter(Boolean).join(' + ') || '—'}</span>`;
  const next = !isFree && t.rank < 15 ? `next ${fmt(t.nextCost)}` : '';
  let matrix = '';
  if (MATRIX_IDS.has(t.id)) {
    const opts = D.spells.filter((s) => s.def.circle <= Math.max(1, t.rank));
    matrix = `<div style="margin-top:4px"><select data-matrix="${t.uid}" class="small" style="padding:3px 6px"><option value="">— empty matrix —</option>${opts.map((s) => `<option value="${s.id}" ${t.spellId === s.id ? 'selected' : ''}>${esc(s.def.name)} (C${s.def.circle})</option>`).join('')}</select>
      ${t.spellId && DB.spells.byId[t.spellId] ? ` <a href="#" data-detail="spells:${t.spellId}" class="small">view</a>` : ''}</div>`;
  }
  return `<tr><td><span class="tname" data-detail="talents:${t.id}">${esc(t.displayName)}</span> ${KIND_BADGE[t.kind] || ''}${t.def?.skillUse ? '' : ''}${matrix}</td>
    <td class="small muted">${esc(t.def?.action || '')}</td><td class="num small">${esc(t.def?.strain ?? '')}</td>
    <td><span class="rankctl"><button class="iconbtn" data-act="talent-dec" data-uid="${t.uid}" ${canDec ? '' : 'disabled'}>−</button><span class="r">${t.rank}</span>${t.itemRank ? ` <span class="badge blue" title="${esc((S.D.modSources['rank:' + t.id] || []).map((x) => x.name + ' +' + x.value).join(', '))}">+${t.itemRank}</span>` : ''}<button class="iconbtn" data-act="talent-inc" data-uid="${t.uid}" ${isFree || t.rank >= 15 ? 'disabled' : ''} title="${next}">+</button></span></td>
    <td class="small">${t.attribute ? ATTR_NAMES[t.attribute].slice(0, 3).toUpperCase() : '—'}</td>
    <td>${t.attribute ? stepChip(t.displayName, t.step) : '<span class="faint">—</span>'}</td>
    <td>${spentTxt}<div class="cost">${next}</div></td>
    <td>${['option', 'custom', 'versatility'].includes(t.kind) ? `<button class="iconbtn" data-act="talent-remove" data-uid="${t.uid}" title="Remove">✕</button>` : ''}</td></tr>`;
}

export const talentsTab = {
  html({ C, D }) {
    const head = `<colgroup><col><col style="width:80px"><col style="width:52px"><col style="width:116px"><col style="width:46px"><col style="width:104px"><col style="width:112px"><col style="width:32px"></colgroup><thead><tr><th>Talent</th><th>Action</th><th class="num">Strain</th><th>Rank</th><th>Attr</th><th>Step</th><th>LP</th><th></th></tr></thead>`;
    let out = '';
    for (const d of D.discs) {
      let rows = '';
      for (let circle = 1; circle <= d.circle; circle++) {
        const here = D.talents.filter((t) => t.disciplineId === d.id && +t.circle === circle && !['racial', 'versatility', 'custom'].includes(t.kind));
        const hasOption = here.some((t) => t.kind === 'option');
        const tierName = TIERS[tierOfCircle(circle)];
        rows += `<tr class="group"><td colspan="8">Circle ${circle} <span class="muted small" style="font-family:var(--sans)">· ${tierName}</span>
          ${hasOption ? '' : `<button class="btn small" style="float:right" data-act="choose-option" data-disc="${d.id}" data-circle="${circle}">+ Choose talent option</button>`}</td></tr>`;
        rows += here.map(row).join('');
      }
      out += `<div class="panel" style="margin-bottom:16px"><div class="panel-title"><h2>${esc(d.def.name)}</h2><span class="badge gold">Circle ${d.circle}</span><span class="spacer"></span><span class="muted small">Discipline talents must reach rank ${d.circle + 1} to advance</span></div>
        <div style="overflow-x:auto"><table class="fixed" style="min-width:680px">${head}<tbody>${rows}</tbody></table></div></div>`;
    }
    const other = D.talents.filter((t) => ['racial', 'versatility', 'custom'].includes(t.kind));
    const vers = D.talents.find((t) => t.id === 'versatility');
    out += `<div class="panel" style="margin-bottom:16px"><div class="panel-title"><h2>Other talents</h2><span class="spacer"></span>
        ${vers && vers.rank > 0 ? `<button class="btn small" data-act="add-versatility">+ Versatility talent (${other.filter((t) => t.kind === 'versatility').length}/${vers.rank})</button>` : ''}
        <button class="btn small" data-act="add-custom-talent" title="A talent granted by your gamemaster, a path or a thread item">+ Other talent</button></div>
        ${other.length ? `<div style="overflow-x:auto"><table class="fixed" style="min-width:680px">${head}<tbody>${other.map(row).join('')}</tbody></table></div>` : '<p class="muted">Racial, Versatility and gamemaster-granted talents appear here.</p>'}</div>`;

    out += `<div class="panel"><div class="panel-title"><h2>Knacks</h2><span class="muted small">Companion p.75 — cost as a Novice talent of the required rank</span><span class="spacer"></span><button class="btn small" data-act="add-knack">+ Learn knack</button></div>
      ${
        D.knacks.length
          ? `<table><thead><tr><th>Knack</th><th>Talent</th><th>Action</th><th>Strain</th><th>Step</th><th>LP</th><th></th></tr></thead><tbody>${D.knacks
              .map((k) => {
                const base = D.talents.find((t) => k.def.talentIds.includes(t.id));
                const step = base && k.def.attribute ? base.rank + D.attrs[k.def.attribute].step : base?.step;
                return `<tr><td><span class="tname" data-detail="knacks:${k.id}">${esc(k.def.name)}</span></td><td class="small">${esc(k.def.talent)}</td><td class="small">${esc(k.def.action)}</td><td class="num small">${esc(k.def.strain)}</td>
                <td>${step ? stepChip(k.def.name, step) : '—'}</td><td class="cost">${k.free ? 'free' : fmt(knackCost(k.def.minRank))}</td><td><button class="iconbtn" data-act="knack-remove" data-uid="${k.uid}">✕</button></td></tr>`;
              })
              .join('')}</tbody></table>`
          : '<p class="muted">No knacks yet. Knacks become available once a talent reaches the required rank.</p>'
      }</div>`;
    return out;
  },
  bind() {
    $$('[data-matrix]').forEach(
      (sel) =>
        (sel.onchange = () =>
          commit((c) => {
            const t = c.talents.find((x) => x.uid === sel.dataset.matrix);
            t.spellId = sel.value || undefined;
          }))
    );
  },
};

const T = (uid) => S.C.talents.find((t) => t.uid === uid);

Object.assign(ACTIONS, {
  'talent-inc': (d) =>
    commit(() => {
      const t = T(d.uid);
      const P = S.D.pools.talentPoints;
      const o = S.D.options;
      const startable = ['discipline', 'option', 'racial'].includes(t.kind) && +t.circle === 1;
      if (S.C.creation?.active && startable && (+t.freeRanks || 0) < o.maxStartingRank && P.used < P.total) {
        t.freeRanks = (+t.freeRanks || 0) + 1;
        t.rank = (+t.rank || 0) + 1;
      } else {
        const cost = S.D.talents.find((x) => x.uid === t.uid)?.nextCost || 0;
        if (S.C.creation?.active && cost > S.D.lp.current) {
          toast(
            P.used >= P.total ? 'No talent points left. Lower another talent, or finish creation and spend Legend Points.'
            : !startable ? 'Only First Circle talents can get starting ranks.'
            : `Starting ranks are capped at ${o.maxStartingRank}.`,
            'error'
          );
          return false;
        }
        t.rank = Math.min(15, (+t.rank || 0) + 1);
      }
    }),
  'talent-dec': (d) =>
    commit(() => {
      const t = T(d.uid);
      if (t.rank > (+t.freeRanks || 0)) t.rank--;
      else if (S.C.creation?.active && t.freeRanks > 0) {
        t.freeRanks--;
        t.rank--;
      }
    }),
  'talent-remove': async (d) => {
    const t = T(d.uid);
    if (t.rank > 0 && !(await confirmDialog('Remove talent?', `Remove <b>${esc(DB.talents.byId[t.id]?.name || t.name)}</b>? Its ${t.rank} rank(s) will be refunded.`, 'Remove', true))) return;
    commit((c) => (c.talents = c.talents.filter((x) => x.uid !== d.uid)));
  },
  'choose-option': (d) => {
    const disc = DB.disciplines.byId[d.disc];
    const circle = +d.circle;
    const known = new Set(S.C.talents.map((t) => t.id));
    const pool = optionPool(disc, circle);
    const m = modal({
      title: `${esc(disc.name)} talent option · Circle ${circle}`,
      body: `<p class="muted small">Pick one talent from the ${TIERS[tierOfCircle(circle)]} pool or lower. Its LP cost follows the Circle it was learned at (${TIERS[tierOfCircle(circle)]}: rank 1 = ${fmt(talentRankCost(1, tierOfCircle(circle)))} LP).</p>
        <div class="picklist">${pool
          .map((o) => {
            const def = DB.talents.byId[o.id];
            const dup = known.has(o.id) && !MATRIX_IDS.has(o.id);
            return `<button class="pick ${dup ? 'disabled' : ''}" data-pick="${o.id}" ${dup ? 'disabled' : ''}><div class="grow"><div class="title">${esc(o.name)} <span class="badge">${o.tier}</span></div>
              <div class="small muted">${esc(def ? `${def.step} · ${def.action}${def.strain && def.strain !== '0' ? ' · Strain ' + def.strain : ''}` : '')}${dup ? ' · already known' : ''}</div></div><a href="#" class="small" data-info="${o.id}">info</a></button>`;
          })
          .join('')}</div>`,
    });
    m.el.addEventListener('click', (e) => {
      const info = e.target.closest('[data-info]');
      if (info) {
        e.preventDefault();
        e.stopPropagation();
        return showDetail('talents', info.dataset.info);
      }
      const p = e.target.closest('[data-pick]');
      if (!p || p.disabled) return;
      m.close();
      commit((c) => c.talents.push({ uid: uid(), id: p.dataset.pick, disciplineId: disc.id, circle, kind: 'option', tier: tierOfCircle(circle), rank: 0, freeRanks: 0 }));
    });
  },
  'add-custom-talent': () => pickTalent('Add a talent', 'Talents granted by your gamemaster, a Path or other sources. Costs as a talent of the Circle you choose.', (id, circle) => commit((c) => c.talents.push({ uid: uid(), id, disciplineId: c.disciplines[0]?.id, circle, kind: 'custom', tier: tierOfCircle(circle), rank: 1, freeRanks: 0 }))),
  'add-versatility': () =>
    pickTalent('Versatility talent', 'Humans may learn talents from other Disciplines; the LP cost is one tier higher (PG p.177).', (id, circle) =>
      commit((c) => c.talents.push({ uid: uid(), id, disciplineId: c.disciplines[0]?.id, circle, kind: 'versatility', tier: Math.min(3, tierOfCircle(circle) + 1), rank: 1, freeRanks: 0 }))
    ),
  'add-knack': () => {
    const { D } = S;
    const known = new Set(S.C.knacks.map((k) => k.id));
    const rankOf = (ids) => Math.max(0, ...D.talents.filter((t) => ids.includes(t.id)).map((t) => t.rank));
    const list = DB.knacks.list
      .map((k) => ({ k, r: rankOf(k.talentIds) }))
      .filter((x) => x.r > 0)
      .sort((a, b) => (a.r >= (a.k.minRank || 0) ? 0 : 1) - (b.r >= (b.k.minRank || 0) ? 0 : 1) || a.k.talent.localeCompare(b.k.talent) || (a.k.minRank || 0) - (b.k.minRank || 0));
    const m = modal({
      title: 'Learn a knack',
      wide: true,
      body: `<input class="search" placeholder="Filter knacks…" id="kq" style="margin-bottom:10px"><p class="muted small">Showing knacks for talents you know. Requirements and restrictions still need your gamemaster's OK.</p><div class="picklist" id="kl"></div>`,
    });
    const draw = (q = '') => {
      $('#kl', m.el).innerHTML =
        list
          .filter(({ k }) => !q || (k.name + ' ' + k.talent).toLowerCase().includes(q))
          .map(({ k, r }) => {
            const ok = r >= (k.minRank || 0) && !known.has(k.id);
            return `<button class="pick ${ok ? '' : 'disabled'}" data-k="${k.id}" ${ok ? '' : 'disabled'}><div class="grow"><div class="title">${esc(k.name)} <span class="badge">${esc(k.talent)} ${k.minRank ?? ''}</span>${k.restrictions && k.restrictions !== 'None' ? ` <span class="badge red">${esc(k.restrictions)}</span>` : ''}</div>
            <div class="small muted">${esc(k.description.slice(0, 160))}…</div></div><span class="cost">${fmt(knackCost(k.minRank))} LP</span><a href="#" class="small" data-info="${k.id}">info</a></button>`;
          })
          .join('') || '<div class="empty">No knacks available yet.</div>';
    };
    draw();
    $('#kq', m.el).oninput = (e) => draw(e.target.value.toLowerCase());
    m.el.addEventListener('click', (e) => {
      const info = e.target.closest('[data-info]');
      if (info) {
        e.preventDefault();
        e.stopPropagation();
        return showDetail('knacks', info.dataset.info);
      }
      const p = e.target.closest('[data-k]');
      if (!p || p.disabled) return;
      m.close();
      commit((c) => c.knacks.push({ uid: uid(), id: p.dataset.k }));
      toast('Knack learned');
    });
  },
  'knack-remove': (d) => commit((c) => (c.knacks = c.knacks.filter((k) => k.uid !== d.uid))),
});

function pickTalent(title, help, done) {
  const m = modal({
    title,
    wide: true,
    body: `<p class="muted small">${help}</p><div class="row" style="margin-bottom:10px"><input class="search grow" id="tq" placeholder="Search talents…"><label class="field" style="width:130px">Circle learned<input id="tc" type="number" min="1" max="15" value="${S.D.maxCircle || 1}"></label></div><div class="picklist" id="tl"></div>`,
  });
  const draw = (q = '') => {
    $('#tl', m.el).innerHTML = DB.talents.list
      .filter((t) => !q || t.name.toLowerCase().includes(q))
      .slice(0, 80)
      .map((t) => `<button class="pick" data-t="${t.id}"><div class="grow"><div class="title">${esc(t.name)}</div><div class="small muted">${esc(t.step)} · ${esc(t.action)} · <span class="src">${esc(t.source)}</span></div></div></button>`)
      .join('');
  };
  draw();
  $('#tq', m.el).oninput = (e) => draw(e.target.value.toLowerCase());
  m.el.addEventListener('click', (e) => {
    const p = e.target.closest('[data-t]');
    if (!p) return;
    const circle = Math.max(1, Math.min(15, +$('#tc', m.el).value || 1));
    m.close();
    done(p.dataset.t, circle);
  });
}
