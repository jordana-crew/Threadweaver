// Searchable compendium of the rulebook data.
import { DB } from './db.js';
import { esc, $, $$ } from './ui.js';
import { KINDS, showDetail } from './details.js';

const summary = {
  talents: (t) => `${t.step || ''} · ${t.action || ''}${t.strain && t.strain !== '0' ? ` · Strain ${t.strain}` : ''}${t.skillUse ? ' · skill' : ''}`,
  spells: (s) => `${s.discipline} ${s.circle} · ${s.effect}`,
  skills: (s) => `${s.category} · ${s.attribute || ''} · ${s.tier}`,
  knacks: (k) => `${k.talent} rank ${k.minRank ?? '?'} · ${k.description.slice(0, 120)}`,
  equipment: (e) => `${e.type} · ${e.costText || e.cost || ''} sp${e.damage != null ? ` · Dmg ${e.damage}` : ''}${e.physicalArmor != null ? ` · PA ${e.physicalArmor} / MA ${e.mysticArmor}` : ''}`,
  threadItems: (t) => `${t.tier} · ${t.maxThreads} threads · ${t.description.slice(0, 100)}`,
  disciplines: (d) => `${d.importantAttributes} · ${d.description.slice(0, 110)}`,
  races: (r) => `${Object.entries(r.attributes).map(([k, v]) => `${k} ${v}`).join(' ')} · ${r.abilities.map((a) => a.name).join(', ')}`,
};

const filters = {
  spells: () => ({ key: 'discipline', values: ['Elementalist', 'Illusionist', 'Nethermancer', 'Wizard'] }),
  equipment: () => ({ key: 'type', values: DB.equipment.types }),
  threadItems: () => ({ key: 'tier', values: ['Novice', 'Journeyman', 'Warden', 'Master'] }),
  skills: () => ({ key: 'category', values: ['General', 'Knowledge', 'Artisan', 'Language'] }),
  talents: () => ({ key: 'source', values: ["Player's Guide", 'Companion'], test: (x, v) => (v === 'Companion' ? x.source.startsWith('C') : x.source.startsWith('PG')) }),
};

export function renderLibrary(app, kind, openId) {
  if (!KINDS[kind]) kind = 'talents';
  let q = sessionStorage.getItem('lib_q_' + kind) || '';
  let filter = sessionStorage.getItem('lib_f_' + kind) || '';
  app.innerHTML = `<div class="lib"><nav>${Object.entries(KINDS)
    .map(([k, v]) => `<a href="#/library/${k}" class="${k === kind ? 'active' : ''}">${v.label}<span class="faint small">${DB[k].list.length}</span></a>`)
    .join('')}</nav>
    <div><input class="search" id="lib-q" placeholder="Search ${KINDS[kind].label.toLowerCase()}… (name or text)" value="${esc(q)}">
    <div class="chips" id="lib-f" style="margin:10px 0"></div><div class="small muted" id="lib-also" style="margin:-2px 0 10px"></div><div class="lib-results" id="lib-r"></div></div></div>`;

  const F = filters[kind]?.();
  if (F) {
    $('#lib-f').innerHTML = `<span class="chip ${filter ? '' : 'active'}" data-f="">All</span>` + F.values.map((v) => `<span class="chip ${filter === v ? 'active' : ''}" data-f="${esc(v)}">${esc(v)}</span>`).join('');
    $$('#lib-f .chip').forEach(
      (c) =>
        (c.onclick = () => {
          filter = c.dataset.f;
          sessionStorage.setItem('lib_f_' + kind, filter);
          $$('#lib-f .chip').forEach((x) => x.classList.toggle('active', x === c));
          draw();
        })
    );
  }

  const matches = (x, words) => {
    const hay = x.name.toLowerCase() + ' ' + JSON.stringify(x).toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  function drawAlso(words) {
    const el = $('#lib-also');
    if (!words.length) return (el.innerHTML = '');
    const other = Object.keys(KINDS)
      .filter((k) => k !== kind)
      .map((k) => [k, DB[k].list.filter((x) => matches(x, words)).length])
      .filter(([, n]) => n);
    el.innerHTML = other.length ? 'Also found in: ' + other.map(([k, n]) => `<a href="#/library/${k}" data-carry="${k}">${KINDS[k].label} (${n})</a>`).join(' · ') : '';
  }
  $('#lib-also').onclick = (e) => {
    const a = e.target.closest('[data-carry]');
    if (a) sessionStorage.setItem('lib_q_' + a.dataset.carry, q);
  };
  function draw() {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    drawAlso(words);
    let list = DB[kind].list;
    if (F && filter) list = list.filter((x) => (F.test ? F.test(x, filter) : x[F.key] === filter));
    if (words.length) {
      const scored = [];
      for (const x of list) {
        const name = x.name.toLowerCase();
        const hay = (name + ' ' + JSON.stringify(x).toLowerCase());
        if (!words.every((w) => hay.includes(w))) continue;
        scored.push([words.every((w) => name.includes(w)) ? 0 : 1, x]);
      }
      list = scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map((s) => s[1]);
    } else if (kind === 'spells') list = [...list].sort((a, b) => a.discipline.localeCompare(b.discipline) || a.circle - b.circle || a.name.localeCompare(b.name));
    else list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    $('#lib-r').innerHTML =
      list
        .slice(0, 400)
        .map((x) => `<div class="lib-row" data-id="${esc(x.id)}"><span class="title">${esc(x.name)}</span><span class="desc">${esc(summary[kind](x))}</span><span class="src">${esc(x.source || '')}</span></div>`)
        .join('') || '<div class="empty">Nothing matches.</div>';
  }
  $('#lib-q').oninput = (e) => {
    q = e.target.value;
    sessionStorage.setItem('lib_q_' + kind, q);
    draw();
  };
  $('#lib-r').onclick = (e) => {
    const row = e.target.closest('.lib-row');
    if (row) showDetail(kind, row.dataset.id);
  };
  draw();
  if (openId) showDetail(kind, openId);
  else if (matchMedia('(pointer: fine)').matches) $('#lib-q').focus(); // no pop-up keyboard on phones
}
