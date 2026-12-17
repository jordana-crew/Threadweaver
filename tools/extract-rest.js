/* Races, disciplines, knacks, equipment and thread items. Loaded by extract.js. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const X = require('./extract.js');
const { lines, clean, reflow, slug, CIRCLES, talentById, talents } = X;

const CACHE = path.join(__dirname, '.cache');

/* ---------------- table-mode text ---------------- */
function tablePages(book) {
  const name = book === 'PG' ? 'pg' : 'comp';
  const out = path.join(CACHE, name + '.table.txt');
  if (!fs.existsSync(out)) {
    const pdf = process.argv[book === 'PG' ? 2 : 3];
    execFileSync('pdftotext', ['-enc', 'UTF-8', '-table', pdf, out]);
  }
  return fs.readFileSync(out, 'utf8').split('\f');
}
const TABLE = { PG: tablePages('PG'), C: tablePages('C') };
const OFFSET = { PG: 9, C: 0 };
function tableLines(book, from, to) {
  const res = [];
  for (let p = from; p <= to; p++) for (const l of (TABLE[book][p + OFFSET[book]] || '').split('\n')) if (l.trim()) res.push({ t: l.replace(/\s+$/, ''), page: p });
  return res;
}

/* ---------------- races ---------------- */
const RACE_NAMES = [
  ['dwarf', 'Dwarf', 'Dwarfs'],
  ['elf', 'Elf', 'Elves'],
  ['human', 'Human', 'Humans'],
  ['obsidiman', 'Obsidiman', 'Obsidimen'],
  ['ork', 'Ork', 'Orks'],
  ['troll', 'Troll', 'Trolls'],
  ['tskrang', "T'skrang", "T'skrang"],
  ['windling', 'Windling', 'Windlings'],
];
// Mechanical effects of racial abilities (from the ability text, PG p.43-56)
const RACE_MECH = {
  dwarf: { carryingStrBonus: 2 },
  obsidiman: { woundThreshold: 3, naturalArmor: 3 },
  windling: { physicalDefense: 2, racialTalents: ['astral-sight'] },
  human: { racialTalents: ['versatility'] },
};

function parseRaces() {
  const raw = lines('PG', 43, 56);
  const text = clean(raw.map((l) => l.t).join(' ')).replace(/(\w)- (\w)/g, '$1$2');
  const races = [];
  let pos = 0;
  for (let k = 0; k < RACE_NAMES.length; k++) {
    const [id, name] = RACE_NAMES[k];
    const gi = text.indexOf('Game Information Starting Attribute Values', pos);
    const ri = text.indexOf('Racial Abilities', gi);
    const statText = text.slice(gi, ri);
    const attrs = {};
    for (const a of ['DEX', 'STR', 'TOU', 'PER', 'WIL', 'CHA']) attrs[a] = +new RegExp(a + ' (\\d+)').exec(statText)[1];
    const mv = /Movement Rate: (\d+)(?:\/(\d+))?/.exec(statText);
    const km = /Karma Modifier: (\d+)/.exec(statText);
    // abilities run until the next race heading
    let end = text.length;
    if (k + 1 < RACE_NAMES.length) {
      const nextPlural = RACE_NAMES[k + 1][2];
      const re = new RegExp("\\s" + nextPlural.replace("'", "'") + "\\s+(?:[A-Z\"—]|We |Much |Why |Do )", 'g');
      re.lastIndex = ri;
      const m = re.exec(text);
      if (m) end = m.index;
    } else {
      const m = /\s(?:Creating a Character|CREATING A CHARACTER)/.exec(text.slice(ri));
      if (m) end = ri + m.index;
    }
    const abText = text.slice(ri + 'Racial Abilities'.length, end).trim();
    const abilities = [];
    const abRe = /(?:^|(?<=[.)]\s))([A-Z][A-Za-z-]+(?: [A-Z][A-Za-z-]+){0,3}): /g;
    const marks = [];
    let m;
    while ((m = abRe.exec(abText))) marks.push({ name: m[1], s: m.index, v: m.index + m[0].length });
    marks.forEach((mk, x) => abilities.push({ name: mk.name, text: abText.slice(mk.v, x + 1 < marks.length ? marks[x + 1].s : abText.length).trim() }));
    // description: from race heading to "Game Information"
    races.push({
      id,
      name,
      attributes: attrs,
      movement: +mv[1],
      flyingMovement: mv[2] ? +mv[2] : null,
      karmaModifier: +km[1],
      abilities,
      ...(RACE_MECH[id] || {}),
      source: `PG${raw.find((l) => l.t.includes('Starting Attribute Values') && raw.indexOf(l) >= 0 && text.indexOf(clean(l.t)) >= gi - 5)?.page || 43}`,
    });
    pos = ri + 10;
  }
  return races;
}

/* ---------------- disciplines ---------------- */
const DISCIPLINES = ['Air Sailor', 'Archer', 'Beastmaster', 'Cavalryman', 'Elementalist', 'Illusionist', 'Nethermancer', 'Scout', 'Sky Raider', 'Swordmaster', 'Thief', 'Troubadour', 'Warrior', 'Weaponsmith', 'Wizard'];
const CIRCLE_RE = new RegExp('\\b(' + CIRCLES.join('|') + ') Circle\\b', 'g');
const OPTIONS_RE = /\b(Novice|Initiate|Journeyman|Warden|Master) Talent Options:?/g;

const SKILL_IDS = new Set(require('../data/skills.json').map((x) => x.id));
const allNames = () => talents.map((t) => t.name).sort((a, b) => b.length - a.length);

/** Resolve "Thread Weaving (Nethermancy)" / "Summon [Ally Spirits]" / "Acro- batic Defense" to talent ids */
function resolveTalent(s) {
  s = clean(s).replace(/(\w)- (\w)/g, '$1$2');
  const m = /^(.*?)\s*[\(\[]([^\)\]]+)[\)\]]\s*$/.exec(s);
  let base = m ? m[1] : s;
  const variant = m ? m[2] : null;
  let id = slug(base);
  if (!talentById[id] && talentById[slug(base.replace(/-/g, ' '))]) id = slug(base.replace(/-/g, ' '));
  if (!talentById[id] && SKILL_IDS.has(id)) return { id, name: base, variant, skill: true };
  if (base === 'Read and Write Language' || base === 'Read/Write Language') id = 'read-and-write-language';
  const t = talentById[id];
  return { id: t ? id : null, name: base, variant };
}

/** Greedily read a comma-separated list of talent names from the start of s. */
function readTalentList(s) {
  s = clean(s).replace(/(\w)- (\w)/g, '$1$2');
  const names = allNames();
  const out = [];
  let rest = s;
  while (rest.length) {
    rest = rest.replace(/^(and |, |,)\s*/, '');
    const hit = names.find((n) => (rest.startsWith(n) || rest.replace(/-/g, ' ').startsWith(n)) && !/^[a-z]/.test(rest.slice(n.length, n.length + 1)));
    if (!hit) {
      // allow unknown skill-ish names up to the next comma (e.g. "Speak Language")
      const mm = /^([A-Z][A-Za-z'/ ]+?)(?:,|$)/.exec(rest);
      if (mm && mm[1].split(' ').length <= 4 && out.length) {
        out.push(resolveTalent(mm[1]));
        rest = rest.slice(mm[1].length);
        continue;
      }
      break;
    }
    let item = hit;
    let after = rest.slice(hit.length);
    const v = /^\s*([\(\[][^\)\]]+[\)\]])/.exec(after);
    if (v) {
      item += ' ' + v[1];
      after = after.slice(v[0].length);
    }
    out.push(resolveTalent(item));
    rest = after;
    if (!/^\s*(,|and )/.test(rest)) break;
  }
  return { list: out, rest: rest.trim() };
}

function parseCircleText(circle, t) {
  const c = { circle, durability: null, disciplineTalents: [], freeTalents: [], bonuses: {}, text: t };
  const du = /Durability (\d+)/.exec(t);
  if (du) c.durability = +du[1];
  const dt = /Discipline Talents?: (.*)$/.exec(t);
  if (dt) c.disciplineTalents = readTalentList(dt[1]).list;
  const ftRe = /Free Talent: ([^.]*?)(?=\s+Durability|\s+Free Talent|\s+Discipline Talent|\s+Karma:|\s+Defense:|\.|$)/g;
  let m;
  while ((m = ftRe.exec(t))) {
    const r = resolveTalent(m[1]);
    if (/upgraded to an Enhanced Matrix/.test(m[0] + t.slice(m.index, m.index + 120))) c.freeTalents.push({ id: 'enhanced-matrix', name: 'Enhanced Matrix', upgrade: 'standard-matrix' });
    else c.freeTalents.push(r);
  }
  const b = c.bonuses;
  const add = (k, v) => (b[k] = (b[k] || 0) + v);
  for (const d of t.matchAll(/adds \+(\d+) to (?:his|their) (Physical|Mystic|Social) Defense/g)) add(d[2].toLowerCase() + 'Defense', +d[1]);
  for (const d of t.matchAll(/adds \+(\d+) (?:Step )?to (?:his|their) (?:base )?Initiative/g)) add('initiative', +d[1]);
  for (const d of t.matchAll(/adds \+(\d+) to (?:his|their) Mystic Armor/g)) add('mysticArmor', +d[1]);
  for (const d of t.matchAll(/adds \+(\d+) to (?:his|their) Physical Armor/g)) add('physicalArmor', +d[1]);
  for (const d of t.matchAll(/increases (?:his|their) Karma \+1 Step to a d(\d+)/g)) b.karmaDie = +d[1];
  for (const d of t.matchAll(/gains (an|\d+) additional Recovery tests?/g)) add('recoveryTests', d[1] === 'an' ? 1 : +d[1]);
  for (const d of t.matchAll(/permanently adds \+(\d+) to (?:his|their) (\w+) value/g)) b.attribute = { attr: d[2].slice(0, 3).toUpperCase(), value: +d[1] };
  if (circle === 9 && /ritual/.test(t)) {
    const bm = /(?:takes?|taking) (\d+) (?:points? of )?Blood Magic [Dd]amage/.exec(t);
    if (bm) b.bloodMagic = +bm[1];
  }
  return c;
}

function splitDiscipline(text) {
  // markers: circles and talent options
  const marks = [];
  let m;
  CIRCLE_RE.lastIndex = 0;
  while ((m = CIRCLE_RE.exec(text))) {
    // ignore prose like "his First Circle talents"
    const before = text.slice(Math.max(0, m.index - 12), m.index);
    if (/(his|their|the|a|of|to) $/i.test(before)) continue;
    if (/^ (talents?|spells?|Discipline|adepts?)/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue;
    marks.push({ kind: 'circle', n: CIRCLES.indexOf(m[1]) + 1, s: m.index, v: m.index + m[0].length });
  }
  OPTIONS_RE.lastIndex = 0;
  while ((m = OPTIONS_RE.exec(text))) marks.push({ kind: 'options', tier: m[1], s: m.index, v: m.index + m[0].length });
  marks.sort((a, b) => a.s - b.s);
  const circles = [];
  const options = {};
  marks.forEach((mk, i) => {
    const seg = text.slice(mk.v, i + 1 < marks.length ? marks[i + 1].s : text.length).trim();
    if (mk.kind === 'circle') {
      if (!circles.find((c) => c.circle === mk.n)) circles.push(parseCircleText(mk.n, seg));
    } else {
      const { list } = readTalentList(seg);
      options[mk.tier === 'Initiate' ? 'Novice' : mk.tier] = list;
    }
  });
  return { circles, options, firstMark: marks.length ? marks[0].s : text.length };
}

function parseDisciplines() {
  // Player's Guide: circles 1-8
  const pg = lines('PG', 88, 118);
  const comp = lines('C', 21, 44);
  const out = [];
  const pgIdx = DISCIPLINES.map((d) => pg.findIndex((l) => l.t === d));
  const cIdx = DISCIPLINES.map((d) => comp.findIndex((l) => l.t === d.toUpperCase()));
  DISCIPLINES.forEach((name, k) => {
    const pText = clean(pg.slice(pgIdx[k] + 1, k + 1 < DISCIPLINES.length ? pgIdx[k + 1] : pg.length).map((l) => l.t).join(' ')).replace(/(\w)- (\w)/g, '$1$2');
    const cText = clean(comp.slice(cIdx[k] + 1, k + 1 < DISCIPLINES.length ? cIdx[k + 1] : comp.length).map((l) => l.t).join(' ')).replace(/(\w)- (\w)/g, '$1$2');
    const p = splitDiscipline(pText);
    const c = splitDiscipline(cText);
    const intro = pText.slice(0, p.firstMark);
    const field = (label, next) => {
      const re = new RegExp(label + ':\\s*(.*?)\\s*(?=' + next + ')');
      const mm = re.exec(intro);
      return mm ? mm[1].trim() : '';
    };
    const desc = intro.slice(0, intro.indexOf('Important Attributes:')).trim();
    const circles = [...p.circles.filter((x) => x.circle <= 8), ...c.circles.filter((x) => x.circle >= 9)].sort((a, b) => a.circle - b.circle);
    const tw = circles[0]?.disciplineTalents.find((t) => t.id === 'thread-weaving');
    const spellcaster = circles[0]?.disciplineTalents.some((t) => t.id === 'spellcasting');
    out.push({
      id: slug(name),
      name,
      description: desc,
      importantAttributes: field('Important Attributes', 'Karma Ritual:'),
      karmaRitual: field('Karma Ritual', 'Artisan Skills:'),
      artisanSkills: field('Artisan Skills', 'Half-Magic:'),
      halfMagic: field('Half-Magic', 'Talents and Abilities'),
      threadWeaving: tw ? tw.variant : null,
      spellcaster: !!spellcaster,
      spellDiscipline: spellcaster ? name : null,
      talentOptions: { ...p.options, ...c.options },
      circles,
      source: `PG${pg[pgIdx[k]].page}` + (cIdx[k] >= 0 ? `, C${comp[cIdx[k]].page}` : ''),
    });
  });
  return out;
}

/* ---------------- knacks ---------------- */
const KLABELS = ['Talent', 'Requirements', 'Restrictions', 'Step', 'Action', 'Strain', 'Skill Use', 'Skill'];
function parseKnacks() {
  const ls = lines('C', 76, 117).filter((l) => !/^[A-Z][A-Z' ’\-()]+$/.test(l.t) || /^[A-Z]{1,3}$/.test(l.t)); // drop ALLCAPS talent headings
  const starts = [];
  ls.forEach((l, i) => {
    const m = /^(?:(.{2,45}?) )?Talent: /.exec(l.t);
    if (m && (m[1] || i > 0)) starts.push({ i, inlineName: m[1] || null });
  });
  const knacks = [];
  starts.forEach((st, k) => {
    const name = clean(st.inlineName || ls[st.i - 1].t);
    const stopIdx = k + 1 < starts.length ? (starts[k + 1].inlineName ? starts[k + 1].i : starts[k + 1].i - 1) : ls.length;
    const header = {};
    const desc = [];
    let inHeader = true;
    for (let j = st.i; j < stopIdx; j++) {
      let t = ls[j].t;
      if (j === st.i && st.inlineName) t = t.slice(st.inlineName.length + 1);
      const isHeader = /^(Talent|Requirements|Restrictions|Step|Action|Strain|Skill Use|Skill):/.test(t);
      if (isHeader || (inHeader && j === st.i)) {
        // split labelled values
        const re = /(Talent|Requirements|Restrictions|Step|Action|Strain|Skill Use|Skill):\s*/g;
        const marks = [];
        let m;
        while ((m = re.exec(t))) marks.push({ k: m[1], s: m.index, v: m.index + m[0].length });
        marks.forEach((mk, x) => {
          let v = t.slice(mk.v, x + 1 < marks.length ? marks[x + 1].s : t.length).trim();
          if (mk.k === 'Skill Use' || mk.k === 'Skill') {
            const sm = /^(Yes|No|NA|N\/A)(\s*\((?:Novice|Journeyman|Warden|Master)\))?\s*(.*)$/.exec(v);
            if (sm) {
              v = (sm[1] + (sm[2] || '')).trim();
              if (sm[3]) desc.push(sm[3]);
            }
          }
          header[mk.k === 'Skill' ? 'Skill Use' : mk.k] = v;
        });
      } else {
        inHeader = false;
        desc.push(t);
      }
    }
    const req = /Rank (\d+)/.exec(header.Requirements || '');
    knacks.push({
      id: slug('knack ' + name + ' ' + (header.Talent || '')),
      name,
      talent: header.Talent || '',
      talentIds: [...new Set((header.Talent || '').split(/,| or /).map((s) => (TW_VARIANTS.has(s.trim()) || /Thread Weaving|Magician/.test(s) ? 'thread-weaving' : resolveTalent(s.trim()).id)).filter(Boolean))],
      requirements: header.Requirements || '',
      minRank: req ? +req[1] : null,
      restrictions: header.Restrictions || '',
      step: header.Step || '',
      attribute: X.parseStep(header.Step),
      action: header.Action || '',
      strain: header.Strain || '',
      skillUse: header['Skill Use'] || '',
      description: reflow(desc),
      source: `C${ls[st.i].page}`,
    });
  });
  return knacks.filter((k) => k.talent && k.name.length <= 40);
}

/* ---------------- equipment ---------------- */
const num = (s) => {
  if (s == null) return null;
  s = String(s).trim();
  if (/^(NA|Neg\.?|-|—)$/i.test(s)) return 0;
  const cp = /^([\d.,]+)\s*cp$/.exec(s);
  if (cp) return +(parseFloat(cp[1].replace(/,/g, '')) / 10).toFixed(2);
  const oz = /^([\d.]+)\s*oz$/.exec(s);
  if (oz) return +(parseFloat(oz[1]) / 16).toFixed(3);
  const n = parseFloat(s.replace(/,/g, ''));
  return isNaN(n) ? null : n;
};
const AVAIL = /(Everyday|Average|Unusual|Very Rare|Rare)\s*$/;

/**
 * Parse a -table mode block. cols: names of numeric columns between the item name and availability.
 * Handles "Group:" headings with indented sub-items and wrapped item names.
 */
function parseTable(book, page, title, cols, opts = {}) {
  const ls = tableLines(book, page, page + (opts.span || 0));
  const ti = ls.findIndex((l) => l.t.replace(/\s+/g, ' ').includes(title));
  if (ti < 0) throw new Error('table not found: ' + title);
  const rows = [];
  let group = null;
  let i = ti + 1;
  // skip header lines (until first line with a cost-ish number)
  while (i < ls.length && !/\s{2,}[\d+\-]/.test(ls[i].t) && !/:\s*$/.test(ls[i].t)) i++;
  let groupLeft = 0; // sub-rows remaining in the current group (when indentation is lost)
  const isValue = (p) => /^([\d+\-—–]|NA$|Neg|Rank|\d)/.test(p);
  for (; i < ls.length; i++) {
    const raw = ls[i].t;
    const t = raw.trim();
    if (/^\d{3}$/.test(t)) continue; // page number
    if (/Table$/.test(t.replace(/\s+/g, ' ')) || (opts.stop && opts.stop.test(t))) break;
    if (/^\*|^!/.test(t)) break; // footnotes
    if (/^[A-Z][A-Za-z’' ]+:\s*$/.test(t)) {
      group = clean(t.replace(/:\s*$/, ''));
      groupLeft = (opts.groups && opts.groups[group]) || 0;
      continue;
    }
    const parts = t.split(/\s{2,}/);
    const avail = AVAIL.exec(t);
    const firstVal = parts.findIndex((p, x) => x > 0 && isValue(p));
    if (firstVal < 0 || (!avail && !opts.noAvail)) {
      // continuation of a wrapped name
      if (rows.length) rows[rows.length - 1].name += ' ' + t.replace(/\s{2,}/g, ' ');
      continue;
    }
    const name = parts.slice(0, firstVal).join(' ');
    const indented = /^\s{3,}/.test(raw) || groupLeft > 0;
    if (groupLeft > 0) groupLeft--;
    let values = parts.slice(firstVal);
    if (avail && !opts.noAvail) {
      const last = values[values.length - 1].replace(AVAIL, '').trim();
      if (last) values[values.length - 1] = last;
      else values.pop();
    }
    const row = { name, group: indented ? group : null, availability: avail ? avail[1] : null };
    if (!indented) group = null;
    cols.forEach((c, x) => (row[c] = values[x] ?? null));
    rows.push(row);
  }
  return rows.map((r) => {
    let name = clean(r.name.replace(/(\w)- (\w)/g, '$1$2'));
    let contents = null;
    if (r.group) {
      if (/^With /.test(name)) name = `${r.group} (${name.toLowerCase()})`;
      else if (name.includes(',')) {
        contents = name;
        name = r.group;
      } else name = `${r.group}, ${name}`;
    }
    return { ...r, name, contents };
  });
}

const norm = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/'s\b/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/s$/, '');

/** "Name: text" descriptions, possibly several per line, matched against known item names. */
function itemDescriptions(knownNames) {
  const ls = lines('PG', 401, 432);
  let text = '';
  const pageAt = [];
  for (const l of ls) {
    pageAt.push([text.length, l.page]);
    text += clean(l.t).replace(/^.*? Descriptions /, '') + ' ';
  }
  const known = new Set(knownNames.map(norm));
  const labelRe = /([A-Z][A-Za-z',() \/-]{1,45}?): /g;
  const marks = [];
  let m;
  while ((m = labelRe.exec(text))) {
    // the label may be preceded by other capitalised words ("Blood Charm Descriptions Absorb Blow")
    const words = m[1].split(' ');
    for (let k = 0; k < words.length; k++) {
      const label = words.slice(k).join(' ');
      if (known.has(norm(label))) {
        marks.push({ key: norm(label), s: m.index + m[1].length - label.length, v: m.index + m[0].length });
        break;
      }
    }
  }
  const map = {};
  marks.forEach((mk, x) => {
    if (map[mk.key]) return;
    let body = text.slice(mk.v, x + 1 < marks.length ? marks[x + 1].s : mk.v + 1500).trim();
    // stop at section headings that start a new block
    body = body.replace(/\s(Adventuring Equipment|Services|Mounts|Transport|Clothing|Provender|Lodging|Armor and Shields|Weapons)\s[A-Z][a-z][\s\S]*$/, '').trim();
    const page = pageAt.filter(([o]) => o <= mk.s).pop()[1];
    map[mk.key] = { text: body, page };
  });
  return map;
}

function parseEquipment() {
  const allNames = [];
  const T = [];
  const table = (...args) => {
    const rows = parseTable(...args);
    rows.forEach((r) => allNames.push(r.name, r.name.split(',')[0], r.group || r.name, r.name.replace(/, (\w+)$/, ' $1')));
    T.push(rows);
    return rows;
  };
  // pass 1: collect names so descriptions can be matched; tables are re-read below (cheap)
  const specs = [
    ['PG', 433, 'Melee Weapons Table', ['damage', 'strMin', 'size', 'cost', 'weight']],
    ['PG', 434, 'Missile Weapons Table', ['damage', 'strMin', 'size', 'shortRange', 'longRange', 'cost', 'weight']],
    ['PG', 434, 'Throwing Weapons Table', ['damage', 'strMin', 'size', 'shortRange', 'longRange', 'cost', 'weight']],
    ['PG', 435, 'Armor Table', ['physicalArmor', 'mysticArmor', 'initiativePenalty', 'cost', 'weight']],
    ['PG', 435, 'Shield Table', ['physicalDefense', 'mysticDefense', 'initiativePenalty', 'shatter', 'cost', 'weight']],
    ['PG', 436, 'Common Magic Item Table', ['cost', 'weight']],
    ['PG', 437, 'Blood Charm Table', ['cost', 'weight']],
    ['PG', 437, 'Healing Aid Table', ['cost', 'weight']],
    ['PG', 438, 'Adventuring Equipment Table', ['cost', 'weight'], { span: 1, stop: /Transport Table/, groups: { 'Musical Instrument': 5, "Physician's Kit": 2 } }],
    ['PG', 439, 'Transport Table', ['cost'], { stop: /^\*/ }],
    ['PG', 440, 'Mounts Table', ['feed', 'stable', 'carrying', 'speed', 'mountWeight', 'lifespan', 'cost']],
    ['PG', 441, 'Provender Table', ['cost', 'weight']],
    ['PG', 442, 'Clothing Table', ['cost', 'weight'], { span: 1, groups: { Jacket: 3, "Peasant's Garb": 2, Robe: 2, Shirt: 3, Shoes: 2, "Traveler's Garb": 2, "Wealthy Traveler's Garb": 2 } }],
  ];
  specs.forEach((s) => table(...s));
  const desc = itemDescriptions(allNames);
  const items = [];
  const push = (type, page, r, extra = {}) => {
    const d = [r.name, r.group, r.name.split(',')[0], r.name.replace(/, (\w+)$/, ' $1')].filter(Boolean).map((n) => desc[norm(n)]).find(Boolean);
    if (r.contents) extra = { ...extra, contents: r.contents };
    r = { ...r, name: r.name.replace(/ Transport \(person.*$/, '') };
    if (r.name === 'As above, with tent') r.name = 'Adventuring Kit (with tent)';
    const kit = /^([^:]+): (.+)$/.exec(r.name);
    if (kit) {
      r.name = kit[1];
      extra = { ...extra, contents: kit[2] };
    }
    items.push({
      id: slug(type + ' ' + r.name),
      name: r.name,
      type,
      cost: num(r.cost),
      costText: r.cost,
      weight: num(r.weight),
      availability: r.availability,
      ...extra,
      description: d ? d.text : '',
      source: `PG${d ? d.page + ', ' : ''}${page}`,
    });
  };
  const [melee, missile, thrown, armor, shields, magic, charms, healing, adv, transport, mounts, prov, clothing] = T;
  for (const r of melee) push('Melee Weapon', 433, r, { damage: num(r.damage), strMin: r.strMin, size: r.size });
  for (const r of missile) {
    if (r.cost == null) push('Ammunition', 434, { ...r, cost: r.damage, weight: r.strMin });
    else push('Missile Weapon', 434, r, { damage: num(r.damage), strMin: r.strMin, size: r.size, range: `${r.shortRange} / ${r.longRange}` });
  }
  for (const r of thrown) push('Throwing Weapon', 434, r, { damage: num(r.damage), strMin: r.strMin, size: r.size, range: `${r.shortRange} / ${r.longRange}` });
  for (const r of armor) push('Armor', 435, r, { physicalArmor: num(r.physicalArmor), mysticArmor: num(r.mysticArmor), initiativePenalty: num(r.initiativePenalty) });
  for (const r of shields) push('Shield', 435, r, { physicalDefense: num(r.physicalDefense), mysticDefense: num(r.mysticDefense), initiativePenalty: num(r.initiativePenalty), shatter: num(r.shatter) });
  for (const r of magic) push('Magic Item', 436, r);
  for (const r of charms) push('Blood Charm', 437, r, bloodCharmMagic(desc[norm(r.name)]));
  for (const r of healing) push('Healing Aid', 437, r);
  for (const r of adv) push('Adventuring', 438, r);
  for (const r of transport) if (r.cost) push('Transport', 439, r);
  for (const r of mounts) push('Mount', 440, { ...r, weight: null }, { carrying: r.carrying, speed: r.speed });
  for (const r of prov) push('Provender', 441, r);
  for (const r of clothing) push('Clothing', 442, r);
  // Currency
  items.push({ id: 'valuable-silver', name: 'Silver', type: 'Valuable', cost: 1, weight: 1 / 64, availability: 'Everyday', description: 'Silver piece.', source: 'PG404' });
  items.push({ id: 'valuable-copper', name: 'Copper', type: 'Valuable', cost: 0.1, weight: 1 / 64, availability: 'Everyday', description: 'Copper piece (10 cp = 1 sp).', source: 'PG404' });
  items.push({ id: 'valuable-gold', name: 'Gold', type: 'Valuable', cost: 10, weight: 1 / 64, availability: 'Everyday', description: 'Gold piece (1 gp = 10 sp).', source: 'PG404' });
  return items.filter((i) => i.name && !/^Item$|^Weapon$/.test(i.name));
}
function bloodCharmMagic(d) {
  if (!d) return {};
  const m = /(\d+) (?:points? of )?Blood Magic Damage/i.exec(d.text);
  return m ? { bloodMagic: +m[1] } : {};
}

/* ---------------- thread items (Companion) ---------------- */
const RANKS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen'];
function parseThreadItems() {
  const ls = lines('C', 177, 242);
  const items = [];
  const heads = [];
  const used = new Set();
  const isCaps = (t) => !/[a-z]/.test(t) && /[A-Z]{3}/.test(t) && t.length < 50 && !/^(THREAD RANK|KEY KNOWLEDGE)/.test(t);
  ls.forEach((l, i) => {
    if (!/^Maximum Threads:/.test(l.t)) return;
    let h = -1;
    for (let j = i - 1; j >= Math.max(0, i - 25); j--) if (isCaps(ls[j].t) && !used.has(j)) { h = j; break; }
    if (h >= 0) used.add(h);
    heads.push({ start: i, nameIdx: h });
  });
  heads.forEach((hd, k) => {
    const h = hd.nameIdx >= 0 ? hd.nameIdx : hd.start;
    const end = k + 1 < heads.length ? (heads[k + 1].nameIdx >= 0 && heads[k + 1].nameIdx > hd.start ? heads[k + 1].nameIdx : heads[k + 1].start) : ls.length;
    const text = clean(ls.slice(hd.start, end).filter((l, x) => !used.has(hd.start + x)).map((l) => l.t).join(' '));
    const mt = /Maximum Threads: (\d+)/.exec(text);
    const md = /Mystic Defense: (\d+)/.exec(text);
    const tier = /Tier: (Novice|Journeyman|Warden|Master)/.exec(text);
    const rankRe = new RegExp('Thread Rank (' + RANKS.join('|') + ')\\b', 'g');
    const marks = [...text.matchAll(rankRe)];
    const descStart = tier ? text.indexOf(tier[0]) + tier[0].length : 0;
    const description = text.slice(descStart, marks.length ? marks[0].index : text.length).trim();
    const ranks = marks.map((m, x) => {
      const body = text.slice(m.index + m[0].length, x + 1 < marks.length ? marks[x + 1].index : text.length).trim();
      const kk = /Key Knowledge: (.*?)(?=(Deed:|Effect:|$))/.exec(body);
      const dd = /Deed: (.*?)(?=(Effect:|$))/.exec(body);
      const ee = /Effect: (.*)$/.exec(body);
      return { rank: RANKS.indexOf(m[1]) + 1, keyKnowledge: kk ? kk[1].trim() : '', deed: dd ? dd[1].trim() : '', effect: ee ? ee[1].trim() : body };
    });
    const name = clean(hd.nameIdx >= 0 ? ls[h].t : 'UNNAMED ITEM')
      .toLowerCase()
      .replace(/(^|[\s\-])([a-z])/g, (a, b, c) => b + c.toUpperCase())
      .replace(/\b(Of|The|And|In)\b/g, (w) => w.toLowerCase())
      .replace(/^./, (c) => c.toUpperCase());
    items.push({
      id: slug('thread ' + name),
      name,
      type: 'Thread Item',
      maxThreads: mt ? +mt[1] : null,
      mysticDefense: md ? +md[1] : null,
      tier: tier ? tier[1] : 'Novice',
      description,
      ranks,
      source: `C${ls[hd.start].page}`,
    });
  });
  return items;
}

const races = parseRaces();
const disciplines = parseDisciplines();
const TW_VARIANTS = new Set(disciplines.map((d) => d.threadWeaving).filter(Boolean));
{
  const sw = disciplines.find((d) => d.id === 'swordmaster').circles.find((c) => c.circle === 10);
  if (!sw.disciplineTalents.length) {
    sw.disciplineTalents = [resolveTalent('Defensive Posture')];
    sw.text = 'Defense: The adept adds +3 to their Social Defense. Recovery: The adept gains an additional Recovery test per day. Discipline Talent: Defensive Posture';
  }
}
const knacks = parseKnacks();
const equipment = parseEquipment();
const threadItems = parseThreadItems();

module.exports = { races, disciplines, knacks, equipment, threadItems };
