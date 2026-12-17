import { loadDB, DB } from './db.js';
import { API, onStore, saveState, connectEvents, editing, getCurrent, forceSave, clientName, setClientName, flush } from './store.js';
import { esc, $, $$, toast, modal, confirmDialog, ago, toggleDiceTray, closeDrawer, promptDialog } from './ui.js';
import { fromSecondStep, isSecondStep, isThreadweaver } from './importer.js';
import { renderSheet, S as SHEET } from './sheet.js';
import { renderBuilder } from './builder.js';
import { renderLibrary } from './library.js';
import { derive } from './rules.js';

const app = $('#app');
let status = {};
let lastRouteKey = null;

/* ---------------- routing ---------------- */
async function route(ev) {
  closeDrawer();
  const hash = location.hash.replace(/^#\/?/, '');
  const [page, a, b] = hash.split('/');
  $$('.mainnav a').forEach((x) => x.classList.toggle('active', x.dataset.nav === (page === 'library' ? 'library' : page === 'settings' ? 'settings' : 'home')));
  if (page !== 'c') {
    await flush();
    editing(null);
    SHEET.C = null; // re-open (and re-register for auto-save) when coming back
  }
  // Land at the top of a new page; when only the sheet tab changes, keep the tab bar in view.
  const key = page === 'c' ? 'c/' + a : page + '/' + (a || '');
  const newPage = key !== lastRouteKey;
  const tabSwitch = !newPage && page === 'c' && ev?.type === 'hashchange';
  lastRouteKey = key;
  if (newPage) scrollTo(0, 0);
  try {
    if (!page) return await renderHome();
    if (page === 'new') return renderBuilder(app);
    if (page === 'c') {
      await renderSheet(app, a, b || 'overview');
      const tabs = tabSwitch && document.querySelector('.tabs');
      if (tabs && tabs.getBoundingClientRect().top < 60) scrollTo(0, tabs.getBoundingClientRect().top + scrollY - 64);
      return;
    }
    if (page === 'library') return renderLibrary(app, a || 'talents', b);
    if (page === 'settings') return await renderSettings();
    app.innerHTML = '<div class="empty">Page not found.</div>';
  } catch (e) {
    if (e.message === 'login required') return;
    console.error(e);
    app.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);

/* ---------------- home ---------------- */
async function renderHome() {
  const list = await API.list();
  const discName = (id) => DB.disciplines.byId[id]?.name || id;
  app.innerHTML = `
    <div class="hero"><div><h1>Your adventurers</h1><div class="muted">${list.length ? `${list.length} character${list.length > 1 ? 's' : ''} · ` : ''}auto-saved to <span class="mono small">${esc(status.storageDir || '')}</span></div></div>
      <span class="spacer"></span><button class="btn" id="import-btn">Import JSON…</button><a class="btn primary" href="#/new">+ New character</a></div>
    <div class="cards">
      ${list
        .map(
          (c) => `<a class="charcard" href="#/c/${c.id}">
        <div class="portrait" style="${c.portraitUrl ? `background-image:url('${esc(c.portraitUrl)}')` : ''}">${c.portraitUrl ? '' : esc((c.name || '?')[0])}</div>
        <div class="grow"><h3>${esc(c.name)}</h3>
          <div class="meta">${esc(DB.races.byId[c.race]?.name || '')} ${c.disciplines.map((d) => `${esc(discName(d.id))} <b>${d.circle}</b>`).join(' / ')}</div>
          <div class="meta">${c.player ? `Played by ${esc(c.player)} · ` : ''}${ago(c.updatedAt)}</div></div></a>`
        )
        .join('')}
      <a class="charcard newcard" href="#/new">+ Create a new adventurer</a>
    </div>
    <div class="dropzone" id="drop" style="margin-top:22px">Drop a <b>SecondStep</b> export or <b>Threadweaver</b> JSON file here to import it.</div>
    <p class="muted small" style="margin-top:18px">Deleted characters go to the trash folder and can be restored from <a href="#/settings">Settings</a>.</p>`;
  $('#import-btn').onclick = pickImport;
  const drop = $('#drop');
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    [...e.dataTransfer.files].forEach(importFile);
  };
}

function pickImport() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.multiple = true;
  inp.onchange = () => [...inp.files].forEach(importFile);
  inp.click();
}

async function importFile(file) {
  try {
    const j = JSON.parse(await file.text());
    let c;
    let warnings = [];
    if (isSecondStep(j)) ({ character: c, warnings } = fromSecondStep(j));
    else if (isThreadweaver(j)) {
      c = { ...j };
      delete c.id;
      delete c.revision;
    } else throw new Error('Not a SecondStep or Threadweaver character file.');
    const created = await API.create(c);
    const d = derive(created, DB);
    toast(`Imported <b>${esc(created.name)}</b> · ${d.lp.current.toLocaleString()} / ${d.lp.total.toLocaleString()} LP`, 'success');
    if (warnings.length)
      modal({
        title: `Imported ${esc(created.name)}`,
        body: `<p>A few things weren't in the book data and were kept as custom entries (you can edit them on the sheet):</p><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`,
        footer: `<a class="btn primary" href="#/c/${created.id}" data-close>Open character</a>`,
      });
    else location.hash = `#/c/${created.id}`;
    if (!location.hash.startsWith('#/c/')) renderHome();
  } catch (e) {
    toast(`Couldn't import ${esc(file.name)}: ${esc(e.message)}`, 'error');
  }
}

/* ---------------- settings ---------------- */
async function renderSettings() {
  status = await API.status();
  const trash = await API.trash().catch(() => []);
  app.innerHTML = `<h1>Settings</h1>
    <div class="grid cols-2">
      <div class="panel stack">
        <h2>Cloud save folder</h2>
        <p class="muted">Every change is saved automatically to this folder within a second. Put it inside OneDrive, Google Drive or Dropbox and your characters are backed up to the cloud and synced between computers. A version history snapshot is kept every ${status.historyIntervalMinutes} minutes of editing.</p>
        <label class="field">Folder on the host computer<input id="dir" value="${esc(status.storageDir)}" ${status.canConfigure ? '' : 'disabled'}></label>
        <div class="row">${status.cloud ? '<span class="badge green">☁ Cloud-synced folder</span>' : '<span class="badge red">Local folder only — not backed up to the cloud</span>'}
          <span class="spacer"></span><button class="btn primary" id="save-dir" ${status.canConfigure ? '' : 'disabled'}>Save folder</button></div>
        ${status.canConfigure ? '<p class="muted small">Existing characters are copied to the new folder.</p>' : '<p class="muted small">Only the computer running the server can change this.</p>'}
      </div>
      <div class="panel stack">
        <h2>Group access</h2>
        <p class="muted">Players on your network open the address printed when the server starts. Set a group password so only your table can get in.</p>
        <label class="field">Group password<input id="pw" type="password" placeholder="${status.passwordRequired ? '•••••• (set)' : 'none'}" ${status.canConfigure ? '' : 'disabled'}></label>
        <div class="row"><span class="spacer"></span><button class="btn" id="save-pw" ${status.canConfigure ? '' : 'disabled'}>Update password</button></div>
        <label class="field">Your name (shown when you edit a sheet)<input id="me" value="${esc(clientName())}" placeholder="e.g. Jordan"></label>
      </div>
      <div class="panel stack">
        <h2>Trash</h2>
        ${trash.length ? `<div class="itemlist">${trash.map((t) => `<div class="item"><div class="grow"><div class="title">${esc(t.id)}</div><div class="desc">Deleted ${esc(t.deletedAt?.replace(/T(\d+)-(\d+).*/, ' $1:$2'))}</div></div><button class="btn small" data-restore="${esc(t.file)}">Restore</button></div>`).join('')}</div>` : '<p class="muted">Nothing in the trash.</p>'}
      </div>
      <div class="panel stack">
        <h2>Game data</h2>
        <p class="muted">Extracted from your Player's Guide and Companion PDFs.</p>
        <div class="chips">${['talents', 'skills', 'spells', 'knacks', 'disciplines', 'races', 'equipment', 'threadItems'].map((k) => `<span class="badge">${DB[k].list.length} ${k.replace('threadItems', 'thread items')}</span>`).join('')}</div>
      </div>
    </div>`;
  $('#me').onchange = (e) => {
    setClientName(e.target.value.trim());
    toast('Saved');
  };
  $('#save-dir').onclick = async () => {
    try {
      const r = await API.setConfig({ storageDir: $('#dir').value.trim() });
      toast(`Now saving to ${esc(r.storageDir)}`, 'success');
      status = await API.status();
      renderSettings();
    } catch (e) {
      toast(esc(e.message), 'error');
    }
  };
  $('#save-pw').onclick = async () => {
    await API.setConfig({ groupPassword: $('#pw').value });
    toast($('#pw').value ? 'Group password set' : 'Password removed', 'success');
  };
  $$('[data-restore]').forEach(
    (b) =>
      (b.onclick = async () => {
        const r = await API.restore(b.dataset.restore);
        toast('Restored', 'success');
        location.hash = '#/c/' + r.id;
      })
  );
}

/* ---------------- save status & live sync ---------------- */
function renderSaveStatus() {
  const el = $('#save-status');
  const where = status.cloud ? 'cloud' : 'disk';
  const s = saveState.offline ? 'error' : saveState.status;
  const text =
    saveState.offline ? 'Server unreachable'
    : s === 'pending' ? 'Unsaved changes…'
    : s === 'saving' ? 'Saving…'
    : s === 'saved' && saveState.lastSaved ? `Saved to ${where} · ${ago(saveState.lastSaved)}`
    : s === 'error' ? 'Save failed — retrying'
    : s === 'conflict' ? 'Edit conflict'
    : '';
  el.className = 'save-status ' + s;
  el.innerHTML = text ? `<span class="dot"></span><span class="st-text">${esc(text)}</span>` : '';
  el.title = (text ? text + ' — ' : '') + (status.storageDir || '');
}
setInterval(renderSaveStatus, 15000);

onStore(async (type, data) => {
  if (type === 'save') renderSaveStatus();
  if (type === 'login-required') showLogin();
  if (type === 'conflict') {
    const m = modal({
      title: 'Someone else changed this character',
      body: `<p>${esc(data.theirs.updatedBy || 'Another session')} saved <b>${esc(data.theirs.name)}</b> ${ago(data.theirs.updatedAt)} while you were editing.</p><p>Keep your version (overwrites theirs — theirs stays in History) or load theirs (discards your unsaved edit)?</p>`,
      footer: `<button class="btn" data-theirs>Load theirs</button><button class="btn primary" data-mine>Keep mine</button>`,
    });
    m.el.querySelector('[data-mine]').onclick = () => {
      m.close();
      forceSave(data.theirs.revision);
    };
    m.el.querySelector('[data-theirs]').onclick = () => {
      m.close();
      SHEET.C = null;
      route();
    };
  }
  if (type === 'remote-change') {
    const cur = getCurrent();
    if (cur && cur.id === data.id && data.revision !== cur.revision && saveState.status === 'saved') {
      toast(`${esc(data.name)} was updated${data.updatedBy ? ' by ' + esc(decodeURIComponent(data.updatedBy)) : ''} — reloaded.`);
      SHEET.C = null;
      route();
    } else if (!location.hash.replace(/^#\/?/, '')) renderHome();
  }
  if (type === 'remote-delete' && getCurrent()?.id === data.id) {
    toast('This character was deleted elsewhere.', 'error');
    location.hash = '#/';
  }
});

function showLogin() {
  if ($('#login-pw')) return;
  const m = modal({
    title: 'Group password',
    body: `<p class="muted">This table is private. Enter the group password.</p><input id="login-pw" type="password" style="width:100%">`,
    footer: `<button class="btn primary" id="login-go">Enter</button>`,
  });
  const go = async () => {
    try {
      await API.login($('#login-pw').value);
      m.close();
      location.reload();
    } catch {
      toast('Wrong password', 'error');
    }
  };
  $('#login-go').onclick = go;
  $('#login-pw').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      go();
    }
  };
}

/* ---------------- boot ---------------- */
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'd' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) toggleDiceTray();
});
$('#dice-toggle').onclick = () => toggleDiceTray();

(async function boot() {
  try {
    status = await API.status();
  } catch (e) {
    if (e.message === 'login required') return showLogin();
    app.innerHTML = '<div class="empty">Cannot reach the Threadweaver server. Is it running?</div>';
    return;
  }
  await loadDB();
  connectEvents();
  if (!clientName()) {
    const n = await promptDialog('Welcome to Threadweaver', 'What should we call you? (shown to your group when you edit a sheet)', '', { placeholder: 'Your name' });
    if (n) setClientName(n.trim());
  }
  route();
})();

export { renderHome, status };
