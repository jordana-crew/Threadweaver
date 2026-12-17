// Small UI helpers: escaping, modals, drawer, toasts, dice tray.
import { rollStep, rollDice, stepDice, prettyDice } from './rules.js';

export const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function prose(text) {
  if (!text) return '';
  return String(text)
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function plural(n, w) {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}
export const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString());
export function ago(d) {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 10) return 'just now';
  if (s < 60) return `${Math.floor(s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(d).toLocaleDateString();
}

/* ---------------- toasts ---------------- */
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3000);
}

/* ---------------- modal ---------------- */
export function modal({ title, body, footer = '', wide = false, onMount }) {
  const root = $('#modal-root');
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <header><h2>${title}</h2><span class="spacer"></span><button class="iconbtn" data-close aria-label="Close">✕</button></header>
    <div class="body">${body}</div>${footer ? `<footer>${footer}</footer>` : ''}</div>`;
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  // Enter in a text field confirms: the dialog's primary button, or the first result of a search list.
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey) return;
    const t = e.target;
    if (t.tagName !== 'INPUT' || ['checkbox', 'radio', 'button', 'file'].includes(t.type)) return;
    const target = t.classList.contains('search') ? $('.pick:not([disabled])', wrap) : $('footer .btn.primary, footer .btn.danger', wrap);
    if (target && !target.disabled) {
      e.preventDefault();
      t.dispatchEvent(new Event('change', { bubbles: true })); // keep what was just typed
      target.click();
    }
  });
  root.appendChild(wrap);
  const api = { el: wrap, close, body: $('.body', wrap) };
  onMount && onMount(api);
  const first = $('input, select, textarea', wrap);
  if (first) setTimeout(() => first.focus(), 30);
  return api;
}

export function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<div class="prose">${text}</div>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okLabel)}</button>`,
    });
    m.el.querySelector('[data-ok]').onclick = () => {
      m.close();
      resolve(true);
    };
    m.el.addEventListener('click', (e) => e.target.closest('[data-close]') && resolve(false));
  });
}

export function promptDialog(title, label, value = '', { type = 'text', placeholder = '' } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<label class="field">${esc(label)}<input type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn primary" data-ok>OK</button>`,
    });
    const input = m.el.querySelector('input');
    const ok = () => {
      m.close();
      resolve(input.value);
    };
    m.el.querySelector('[data-ok]').onclick = ok;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        ok();
      }
    });
    m.el.addEventListener('click', (e) => e.target.closest('[data-close]') && resolve(null));
  });
}

/* ---------------- drawer ---------------- */
export function drawer(title, html, { sub = '', actions = '' } = {}) {
  const d = $('#drawer');
  d.hidden = false;
  d.innerHTML = `<header><div class="grow"><h2>${title}</h2>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>${actions}<button class="iconbtn" data-close-drawer aria-label="Close">✕</button></header><div class="body">${html}</div>`;
  d.querySelector('[data-close-drawer]').onclick = closeDrawer;
  return d;
}
export function closeDrawer() {
  const d = $('#drawer');
  d.hidden = true;
  d.innerHTML = '';
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal-root').children.length) closeDrawer();
});

/* ---------------- dice tray ---------------- */
const rollLog = [];
let karmaOn = false;
let karmaDieSize = 6;
let karmaSpend = null; // callback to deduct karma on the active character

export function setKarmaSource(die, spendFn) {
  karmaDieSize = die || 6;
  karmaSpend = spendFn;
}

export function toggleDiceTray(force) {
  const t = $('#dice-tray');
  t.hidden = force != null ? !force : !t.hidden;
  if (!t.hidden) renderTray();
}

function renderTray() {
  const t = $('#dice-tray');
  t.innerHTML = `<header><b>Dice</b><span class="spacer"></span>
      <label class="check small" title="Add a Karma die to the next roll"><input type="checkbox" id="karma-next" ${karmaOn ? 'checked' : ''}> + Karma (d${karmaDieSize})</label>
      <button class="iconbtn" id="tray-close" aria-label="Close">✕</button></header>
    <div class="log">${rollLog.slice().reverse().map(rollHtml).join('') || '<div class="muted small">Click any step on a sheet to roll it. Dice explode on their highest face.</div>'}</div>
    <div class="controls"><input id="tray-step" type="number" min="1" max="100" placeholder="Step" style="width:80px"><input id="tray-dn" type="number" min="1" placeholder="vs DN" style="width:80px"><button class="btn small primary" id="tray-roll">Roll</button><button class="btn small ghost" id="tray-clear">Clear</button></div>`;
  $('#tray-close', t).onclick = () => toggleDiceTray(false);
  $('#karma-next', t).onchange = (e) => (karmaOn = e.target.checked);
  $('#tray-clear', t).onclick = () => {
    rollLog.length = 0;
    renderTray();
  };
  const go = () => {
    const s = +$('#tray-step', t).value;
    if (s > 0) roll(`Step ${s}`, s, { dn: +$('#tray-dn', t).value || null });
  };
  $('#tray-roll', t).onclick = go;
  $('#tray-step', t).onkeydown = (e) => e.key === 'Enter' && go();
}

function rollHtml(r) {
  const parts = r.rolls.map((d) => `d${d.sides}:${d.chain.map((v, i) => (i < d.chain.length - 1 ? `<span class="boom">${v}!</span>` : v)).join('+')}`).join('  ');
  let verdict = '';
  if (r.dn) {
    const succ = r.total >= r.dn ? 1 + Math.floor((r.total - r.dn) / 5) : 0;
    verdict = succ ? `<span class="badge green">${succ} success${succ > 1 ? 'es' : ''} vs ${r.dn}</span>` : `<span class="badge red">fail vs ${r.dn}</span>`;
  }
  return `<div class="roll ${r.ruleOfOne ? 'one' : ''}"><div class="row"><span class="label grow">${esc(r.label)}</span><span class="muted small">Step ${r.step} · ${prettyDice(r.dice)}${r.karma ? ` + d${r.karma}` : ''}</span></div>
    <div class="row"><span class="total">${r.total}</span>${r.ruleOfOne ? '<span class="badge red">Rule of One</span>' : ''}${verdict}<span class="spacer"></span></div>
    <div class="breakdown">${parts}${r.modifier ? ` ${r.modifier > 0 ? '+' : ''}${r.modifier}` : ''}</div></div>`;
}

export function roll(label, step, { dn = null, karma = null, modifier = 0 } = {}) {
  const useKarma = karma != null ? karma : karmaOn;
  let kd = 0;
  if (useKarma) {
    if (karmaSpend && karmaSpend() === false) toast('No Karma left — rolled without it.', 'error');
    else kd = karmaDieSize;
  }
  const r = { label, ...rollStep(step, kd), karma: kd, dn };
  if (modifier) {
    r.modifier = modifier;
    r.total = Math.max(1, r.total + modifier);
  }
  rollLog.push(r);
  if (rollLog.length > 60) rollLog.shift();
  if (karmaOn) karmaOn = false;
  toggleDiceTray(true);
  return r;
}

export function rollFormula(label, formula) {
  const r = { label, step: '—', dice: formula, ...rollDice(formula), karma: 0 };
  rollLog.push(r);
  toggleDiceTray(true);
}

export { stepDice, prettyDice };
