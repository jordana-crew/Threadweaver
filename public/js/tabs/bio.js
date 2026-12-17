import { esc, toast, fmt, ago, confirmDialog, modal } from '../ui.js';
import { S, commit, bindVal } from '../sheet.js';
import { ACTIONS } from '../actions.js';
import { API, flush, editing } from '../store.js';

const DETAILS = [
  ['gender', 'Gender'],
  ['age', 'Age'],
  ['height', 'Height'],
  ['weight', 'Weight'],
  ['hair', 'Hair'],
  ['skin', 'Skin'],
  ['eyes', 'Eyes'],
  ['passion', 'Passion'],
];

export const bioTab = {
  html({ C }) {
    return `<div class="grid cols-3">
      <div class="panel"><div class="panel-title"><h2>Details</h2></div>
        <label class="field">Player<input data-bind="player" value="${bindVal('player')}"></label>
        <label class="field">Portrait image URL<input data-bind="portraitUrl" data-rerender value="${bindVal('portraitUrl')}" placeholder="https://…"></label>
        <div class="grid cols-2" style="gap:8px">${DETAILS.map(([k, l]) => `<label class="field">${l}<input data-bind="details.${k}" value="${bindVal('details.' + k)}"></label>`).join('')}</div>
        <label class="field">Traits & mannerisms<textarea data-bind="details.traits" rows="3">${bindVal('details.traits')}</textarea></label></div>
      <div class="panel" style="grid-column:span 2"><div class="panel-title"><h2>Description & backstory</h2></div>
        <textarea data-bind="description" rows="9" placeholder="Where they came from, what drives them…">${bindVal('description')}</textarea>
        <div class="panel-title" style="margin-top:14px"><h2>Journal</h2><span class="muted small">Session notes, contacts, debts, rumors</span></div>
        <textarea data-bind="journal" rows="14" placeholder="Session 1 — …">${bindVal('journal')}</textarea>
        <p class="muted small">Everything saves automatically as you type.</p></div>
    </div>`;
  },
};

let histCache = null;
export const historyTab = {
  html({ C }) {
    return `<div class="grid cols-2">
      <div class="panel"><div class="panel-title"><h2>Saved versions</h2><span class="spacer"></span><button class="btn small" data-act="snapshot">Save a version now</button></div>
        <p class="muted small">A copy of the previous version is kept automatically at most every few minutes while you edit (the newest ${'50'} are kept). Restoring creates a new version, so nothing is lost.</p>
        <div id="hist-list"><div class="loading">Loading…</div></div></div>
      <div class="panel"><div class="panel-title"><h2>This character</h2></div>
        <table><tbody>
          <tr><td>Revision</td><td class="num">${C.revision || 0}</td></tr>
          <tr><td>Last saved</td><td class="num">${C.updatedAt ? `${ago(C.updatedAt)}${C.updatedBy ? ' by ' + esc(C.updatedBy) : ''}` : '—'}</td></tr>
          <tr><td>Created</td><td class="num">${C.createdAt ? new Date(C.createdAt).toLocaleDateString() : '—'}</td></tr>
          <tr><td>File id</td><td class="num small"><code>${esc(C.id)}</code></td></tr></tbody></table>
        <div class="row" style="margin-top:12px"><button class="btn" data-act="export-json">Download JSON</button><button class="btn" data-act="print">Print sheet</button><button class="btn" data-act="duplicate">Duplicate</button><span class="spacer"></span><button class="btn danger" data-act="delete-char">Delete…</button></div>
        <p class="muted small" style="margin-top:10px">Deleted characters go to the trash folder and can be restored from Settings.</p></div>
    </div>`;
  },
  async bind({ C }) {
    const el = document.getElementById('hist-list');
    try {
      const list = await API.history(C.id);
      histCache = list;
      if (!document.getElementById('hist-list')) return;
      el.innerHTML = list.length
        ? `<table><thead><tr><th>When</th><th>By</th><th class="num">Rev</th><th class="num">LP</th><th></th></tr></thead><tbody>${list
            .map((h) => `<tr><td title="${esc(h.updatedAt || '')}">${h.updatedAt ? ago(h.updatedAt) : esc(h.file)}</td><td class="small">${esc(h.updatedBy || '')}</td><td class="num">${h.revision ?? ''}</td><td class="num">${fmt(h.legendPoints)}</td>
              <td><button class="btn small ghost" data-act="hist-view" data-file="${esc(h.file)}">View</button><button class="btn small" data-act="hist-restore" data-file="${esc(h.file)}">Restore</button></td></tr>`)
            .join('')}</tbody></table>`
        : '<p class="faint">No earlier versions yet.</p>';
    } catch (e) {
      el.innerHTML = `<p class="muted">Couldn't load history: ${esc(e.message)}</p>`;
    }
  },
};

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

Object.assign(ACTIONS, {
  snapshot: async () => {
    flush();
    await API.snapshot(S.C.id);
    toast('Version saved');
    historyTab.bind(S);
  },
  'hist-view': async (d) => {
    const snap = await API.historyItem(S.C.id, d.file);
    modal({ title: `${esc(snap.name)} · revision ${snap.revision}`, wide: true, body: `<pre style="max-height:60vh;overflow:auto;font-size:12px">${esc(JSON.stringify(snap, null, 2))}</pre>` });
  },
  'hist-restore': async (d) => {
    const snap = await API.historyItem(S.C.id, d.file);
    if (!(await confirmDialog('Restore this version?', `Revert <b>${esc(S.C.name)}</b> to revision ${snap.revision} (${snap.updatedAt ? ago(snap.updatedAt) : ''})? The current version is kept in history.`, 'Restore'))) return;
    await API.snapshot(S.C.id);
    const keep = { id: S.C.id, revision: S.C.revision, createdAt: S.C.createdAt };
    commit((c) => {
      for (const k of Object.keys(c)) delete c[k];
      Object.assign(c, snap, keep);
    });
    toast('Version restored');
  },
  'export-json': () => download(`${(S.C.name || 'character').replace(/[^\w-]+/g, '_')}.threadweaver.json`, JSON.stringify(S.C, null, 2)),
  print: () => window.print(),
  duplicate: async () => {
    flush();
    const copy = JSON.parse(JSON.stringify(S.C));
    delete copy.id;
    delete copy.revision;
    copy.name = `${copy.name} (copy)`;
    const made = await API.create(copy);
    toast('Duplicated');
    location.hash = `#/c/${made.id}/overview`;
  },
  'delete-char': async () => {
    if (!(await confirmDialog('Delete character?', `<b>${esc(S.C.name)}</b> will be moved to the trash folder. You can restore it from Settings.`, 'Delete', true))) return;
    const id = S.C.id;
    editing(null);
    await API.remove(id);
    S.C = null;
    location.hash = '#/';
  },
});
