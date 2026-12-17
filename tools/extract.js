#!/usr/bin/env node
/*
 * Builds data/*.json from your own Earthdawn 4E PDFs.
 *
 *   node tools/extract.js "<Player's Guide.pdf>" "<Companion.pdf>"
 *
 * Requires `pdftotext` (poppler) on PATH. Git for Windows ships it in /ucrt64/bin.
 * The text dumps are cached in tools/.cache so re-runs are fast.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(__dirname, '.cache');
const OUT = path.join(ROOT, 'data');

const [pgPdf, compPdf] = process.argv.slice(2);
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function dump(pdf, name, layout) {
  const out = path.join(CACHE, name + (layout ? '.layout' : '') + '.txt');
  if (!fs.existsSync(out)) {
    if (!pdf) throw new Error(`Missing PDF path for ${name}; pass both PDFs on the command line.`);
    const args = ['-enc', 'UTF-8'];
    if (layout) args.push('-layout');
    execFileSync('pdftotext', [...args, pdf, out]);
  }
  return fs.readFileSync(out, 'utf8').split('\f');
}

// Printed page = PDF page index - offset
const BOOKS = {
  PG: { raw: dump(pgPdf, 'pg'), layout: dump(pgPdf, 'pg', true), offset: 9 },
  C: { raw: dump(compPdf, 'comp'), layout: dump(compPdf, 'comp', true), offset: 0 },
};

/* ---------------- helpers ---------------- */

function lines(book, from, to, mode = 'raw') {
  const b = BOOKS[book];
  const res = [];
  for (let p = from; p <= to; p++) {
    const txt = b[mode][p + b.offset] || '';
    for (let l of txt.split('\n')) {
      l = l.replace(/\s+$/, '');
      const t = l.trim();
      if (!t) continue;
      if (mode === 'raw' && /^\d{1,3}$/.test(t)) continue; // page numbers
      res.push({ t: mode === 'raw' ? t : l, page: p });
    }
  }
  return res;
}

const clean = (s) =>
  s
    .replace(/­/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Re-flow hard-wrapped PDF lines into paragraphs. pdftotext emits whole paragraphs on
 * one long line for some pages and ~70-90 char column lines for others. A column line of
 * full width is a wrap; a short line or a very long line ending a sentence ends a paragraph.
 */
function reflow(ls) {
  const paras = [];
  let cur = '';
  let prevRaw = '';
  for (let i = 0; i < ls.length; i++) {
    const l = clean(ls[i]);
    if (!cur) {
      cur = l;
    } else if (/[a-z]-$/.test(cur) && /^[a-z]/.test(l)) {
      cur = cur.slice(0, -1) + l; // de-hyphenate
    } else {
      const pl = clean(prevRaw).length;
      const endsSentence = /[.!?:"')\]]$/.test(cur);
      const fullWidthWrap = pl >= 66 && pl <= 100;
      if (!endsSentence || fullWidthWrap) {
        if (/[—–-]$/.test(cur)) cur += l;
        else cur += ' ' + l;
      } else {
        paras.push(cur);
        cur = l;
      }
    }
    prevRaw = ls[i];
  }
  if (cur) paras.push(cur);
  return paras.join('\n\n');
}

const slug = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const ATTR = { DEX: 'DEX', STR: 'STR', TOU: 'TOU', PER: 'PER', WIL: 'WIL', CHA: 'CHA' };
function parseStep(s) {
  const m = /Rank\s*\+\s*([A-Za-z]{3})/i.exec(s || '');
  return m ? ATTR[m[1].toUpperCase()] || null : null;
}

const CIRCLES = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth'];

/* ---------------- talents & skills ---------------- */

const HEADER_RE = /^(Step|Action|Strain|Skill Use|Cost|Restrictions|Requirements|Talent):/;

/** Split "Claw Shape Step: Rank+STR Action: Simple Strain: 0 Skill Use: No The adept..." into separate lines. */
function normalizeAbilityLines(src) {
  const out = [];
  for (const l of src) {
    let t = l.t;
    const inl = /^([A-Z][A-Za-z'’\- ]{1,40}?)\s+(Step:\s.*)$/.exec(t);
    if (inl && inl[1].split(' ').length <= 5 && !/^(Step|Action|Strain|Skill Use|Cost)$/.test(inl[1])) {
      out.push({ t: inl[1], page: l.page });
      t = inl[2];
    }
    const tail = /^(.*?(?:Skill Use:\s*(?:Yes|No)(?:\s*\((?:Novice|Journeyman|Warden|Master)\))?(?:\s*\(see text\))?|Cost:\s*(?:Novice|Journeyman|Warden|Master)))\s+(\S.*)$/.exec(t);
    if (/^(Step|Strain|Skill Use|Cost|Action):/.test(t) && tail) {
      out.push({ t: tail[1], page: l.page });
      out.push({ t: tail[2], page: l.page });
    } else out.push({ t, page: l.page });
  }
  return out;
}

function parseAbilityBlocks(book, from, to, kind) {
  const ls = normalizeAbilityLines(lines(book, from, to));
  const starts = [];
  ls.forEach((l, i) => {
    if (/^Step:/.test(l.t) && i > 0) starts.push(i);
  });
  const out = [];
  starts.forEach((si, k) => {
    let nameIdx = si - 1;
    // skip header-ish lines above Step: (e.g. knacks list Talent:/Requirements: first)
    while (nameIdx > 0 && HEADER_RE.test(ls[nameIdx].t)) nameIdx--;
    let name = clean(ls[nameIdx].t);
    if (/Table$/.test(name) || name.length > 40) return;
    const header = [];
    for (let j = nameIdx + 1; j < si; j++) header.push(ls[j].t);
    let j = si;
    while (j < ls.length && (HEADER_RE.test(ls[j].t) || /^(Skill Use|Strain|Action):/.test(ls[j].t))) header.push(ls[j++].t);
    const nextStart = k + 1 < starts.length ? starts[k + 1] : ls.length + 1;
    let end = nextStart - 1; // the next name line
    if (k + 1 < starts.length) {
      while (end > j && HEADER_RE.test(ls[end].t)) end--;
    } else end = ls.length;
    const body = ls.slice(j, end).map((l) => l.t);
    const h = clean(header.join(' '));
    const get = (label) => {
      const m = new RegExp(label + ':\\s*(.*?)(?=\\s*(Step|Action|Strain|Skill Use|Cost|Restrictions|Requirements|Talent):|$)').exec(h);
      return m ? m[1].trim() : '';
    };
    out.push({
      name,
      page: ls[nameIdx].page,
      step: get('Step'),
      attribute: parseStep(get('Step')),
      action: get('Action'),
      strain: get('Strain'),
      skillUse: get('Skill Use'),
      cost: get('Cost'),
      restrictions: get('Restrictions'),
      requirements: get('Requirements'),
      talent: get('Talent'),
      description: reflow(body),
    });
  });
  return out;
}

const pgTalents = parseAbilityBlocks('PG', 124, 182);
const compTalents = parseAbilityBlocks('C', 46, 74);
const skillOnly = parseAbilityBlocks('PG', 191, 201);

// Talents available as skills (PG p.185)
const p185 = clean(lines('PG', 185, 185).map((l) => l.t).join(' '));
function listBetween(text, a, b) {
  const i = text.indexOf(a);
  const j = b ? text.indexOf(b, i + a.length) : text.length;
  return text.slice(i + a.length, j);
}
const noviceSkillText = listBetween(p185, 'Novice Skills', 'Journeyman Skills').replace('Talents Available as Skills', '');
const journeymanSkillText = listBetween(p185, 'Journeyman Skills', null);

function matchNames(text, names) {
  // greedy: find each known name in the text
  return names.filter((n) => new RegExp('(^|\\s)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)').test(text));
}

const talents = [];
const talentById = {};
function addTalent(t, book) {
  const id = slug(t.name);
  if (talentById[id]) return talentById[id];
  const o = {
    id,
    name: clean(t.name),
    source: `${book}${t.page}`,
    attribute: t.attribute,
    step: t.step,
    action: t.action,
    strain: t.strain,
    skillUse: /^Yes/i.test(t.skillUse) ? true : false,
    skillTier: null,
    description: t.description,
  };
  const tier = /\((Novice|Journeyman|Warden|Master)\)/.exec(t.skillUse || '');
  if (tier) o.skillTier = tier[1];
  talents.push(o);
  talentById[id] = o;
  return o;
}
pgTalents.forEach((t) => addTalent(t, 'PG'));
compTalents.forEach((t) => addTalent(t, 'C'));

const allTalentNames = talents.map((t) => t.name).sort((a, b) => b.length - a.length);
for (const n of matchNames(noviceSkillText, allTalentNames)) {
  const t = talentById[slug(n)];
  t.skillUse = true;
  t.skillTier = t.skillTier || 'Novice';
}
for (const n of matchNames(journeymanSkillText, allTalentNames)) {
  const t = talentById[slug(n)];
  t.skillUse = true;
  t.skillTier = t.skillTier || 'Journeyman';
}

const skills = [];
for (const t of talents.filter((t) => t.skillUse)) {
  skills.push({
    id: t.id,
    name: t.name,
    category: 'General',
    attribute: t.attribute,
    action: t.action,
    strain: t.strain,
    tier: t.skillTier || 'Novice',
    source: t.source,
    talentEquivalent: true,
    description: t.description,
  });
}
for (const s of skillOnly) {
  const id = slug(s.name);
  if (skills.find((x) => x.id === id)) continue;
  let category = 'General';
  if (/^Knowledge$/.test(s.name)) category = 'Knowledge';
  if (/^Artisan$/.test(s.name)) category = 'Artisan';
  if (/Language/.test(s.name)) category = 'Language';
  if (/can be used as an Artisan skill/.test(s.description)) category = 'General';
  skills.push({
    id,
    name: clean(s.name),
    category,
    attribute: s.attribute,
    action: s.action,
    strain: s.strain,
    tier: (/(Novice|Journeyman)/.exec(s.cost) || [, 'Novice'])[1],
    source: `PG${s.page}`,
    talentEquivalent: false,
    description: s.description,
  });
}

/* ---------------- spells ---------------- */

const SPELL_SECTIONS = [
  ['Elementalist', 271, 293],
  ['Illusionist', 294, 316],
  ['Nethermancer', 317, 341],
  ['Wizard', 342, 363],
];
const SPELL_FIELDS = ['Threads', 'Weaving', 'Casting', 'Range', 'Duration', 'Area of Effect', 'Effect'];
const FIELD_RE = new RegExp('\\b(' + SPELL_FIELDS.join('|') + '):', 'g');

function parseSpells() {
  const spells = [];
  for (const [disc, a, b] of SPELL_SECTIONS) {
    // include the tail of the previous page so the first spell's header is complete
    const ls = lines('PG', a, b + (disc === 'Wizard' ? 1 : 0));
    // start at the "<Disc> Spells" heading
    let i0 = ls.findIndex((l) => l.t === `${disc} Spells`);
    let circle = 0;
    const entries = [];
    for (let i = i0; i < ls.length; i++) {
      const t = ls[i].t;
      const cm = /^(First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth) Circle$/.exec(t);
      if (cm) {
        circle = CIRCLES.indexOf(cm[1]) + 1;
        entries.push({ marker: true, i });
        continue;
      }
      if (/ Spells$/.test(t) && i !== i0) {
        entries.push({ marker: true, end: true, i });
        break;
      }
      const tm = /(^|\s)Threads:\s*\d/.exec(t);
      if (tm && circle) {
        let name, nameIdx;
        if (tm.index > 0) {
          name = t.slice(0, tm.index).trim();
          nameIdx = i;
        } else {
          name = ls[i - 1].t;
          nameIdx = i - 1;
        }
        entries.push({ i, nameIdx, name, circle, page: ls[nameIdx].page });
      }
    }
    for (let k = 0; k < entries.length; k++) {
      const e = entries[k];
      if (e.marker) continue;
      const next = entries[k + 1];
      const stop = next ? (next.marker ? next.i : next.nameIdx) : ls.length;
      // header: consume lines containing field labels
      let j = e.i;
      let header = ls[j].t.slice(ls[j].t.indexOf('Threads:'));
      j++;
      let pendingEffect = /Effect:\s*$/.test(header);
      while (j < stop) {
        const t = ls[j].t;
        FIELD_RE.lastIndex = 0;
        if (/^(Threads|Weaving|Casting|Range|Duration|Area of Effect|Effect):/.test(t) || (FIELD_RE.test(t) && t.length < 120 && !/[.]$/.test(t))) {
          header += ' ' + t;
          pendingEffect = /Effect:\s*$/.test(t);
          j++;
        } else if (pendingEffect) {
          header += ' ' + t;
          pendingEffect = false;
          j++;
        } else break;
      }
      const fields = {};
      const h = clean(header);
      const re = new RegExp('(' + SPELL_FIELDS.join('|') + '):\\s*', 'g');
      let m;
      const marks = [];
      while ((m = re.exec(h))) marks.push({ k: m[1], s: m.index, v: m.index + m[0].length });
      marks.forEach((mk, x) => (fields[mk.k] = h.slice(mk.v, x + 1 < marks.length ? marks[x + 1].s : h.length).trim()));
      const body = ls.slice(j, stop).map((l) => l.t);
      let text = reflow(body);
      let successLevels = '';
      let extraThreads = '';
      const sl = /Success Levels:\s*([\s\S]*?)(?=Extra Threads:|$)/.exec(text);
      if (sl) successLevels = clean(sl[1]);
      const et = /Extra Threads:\s*([\s\S]*)$/.exec(text);
      if (et) extraThreads = clean(et[1]);
      text = text.replace(/Success Levels:[\s\S]*$/, '').replace(/Extra Threads:[\s\S]*$/, '').trim();
      const keywords = [];
      const kw = /^((?:Illusion|Ritual|Elemental|Summon|Binding|Divination|Glamour)(?:, (?:Illusion|Ritual|Elemental|Summon|Binding|Divination|Glamour))*)\.\s/.exec(text);
      if (kw) keywords.push(...kw[1].split(', '));
      const [weave, reattune] = (fields.Weaving || '').split('/').map((s) => s.trim());
      spells.push({
        id: slug(disc[0] + ' ' + e.name),
        name: clean(e.name),
        discipline: disc,
        circle: e.circle,
        threads: fields.Threads || '',
        weaving: (fields.Weaving || '').replace(/\s*\/\s*/, '/'),
        weavingDifficulty: parseInt(weave) || null,
        reattuneDifficulty: parseInt(reattune) || null,
        casting: fields.Casting || '',
        range: fields.Range || '',
        duration: fields.Duration || '',
        area: fields['Area of Effect'] || '',
        effect: fields.Effect || '',
        keywords,
        description: text,
        successLevels,
        extraThreads,
        source: `PG${e.page}`,
      });
    }
  }
  return spells;
}
const spells = parseSpells();

module.exports = { BOOKS, lines, clean, reflow, slug, CIRCLES, parseStep, talents, talentById, skills, spells, parseAbilityBlocks };

if (require.main === module) {
  const rest = require('./extract-rest.js');
  const all = { talents, skills, spells, ...rest };
  for (const [k, v] of Object.entries(all)) {
    fs.writeFileSync(path.join(OUT, k + '.json'), JSON.stringify(v, null, 1));
    console.log(k.padEnd(14), Array.isArray(v) ? v.length : Object.keys(v).length);
  }
}
