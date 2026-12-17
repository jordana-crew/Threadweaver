// Server API, debounced auto-save and live updates.
const CLIENT_ID = Math.random().toString(36).slice(2);
const listeners = new Set();
export const saveState = { status: 'idle', lastSaved: null, error: null, storageDir: '', cloud: false };

function emit(type, data) {
  for (const fn of listeners) fn(type, data);
}
export const onStore = (fn) => (listeners.add(fn), () => listeners.delete(fn));

export function clientName() {
  return localStorage.getItem('tw_player') || '';
}
export function setClientName(n) {
  localStorage.setItem('tw_player', n);
}

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_ID, 'X-Client-Name': encodeURIComponent(clientName()), ...(opts.headers || {}) },
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
  } catch {
    throw new Error(location.protocol === 'file:' ? 'Open Threadweaver through the server (http://localhost:3000), not as a file.' : "Can't reach the Threadweaver server. Is it still running? Start it again on the host computer (start.bat on Windows, start.command on a Mac).");
  }
  if (res.status === 401) {
    emit('login-required');
    throw new Error('login required');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw Object.assign(new Error(data?.error || res.statusText), { status: res.status, data });
  return data;
}

export const API = {
  status: () => api('/api/status'),
  login: (password) => api('/api/login', { method: 'POST', body: { password } }),
  list: () => api('/api/characters'),
  get: (id) => api('/api/characters/' + id),
  create: (c) => api('/api/characters', { method: 'POST', body: c }),
  remove: (id) => api('/api/characters/' + id, { method: 'DELETE' }),
  history: (id) => api(`/api/characters/${id}/history`),
  historyItem: (id, file) => api(`/api/characters/${id}/history/${file}`),
  snapshot: (id) => api(`/api/characters/${id}/snapshot`, { method: 'POST' }),
  trash: () => api('/api/trash'),
  restore: (file) => api(`/api/trash/${file}/restore`, { method: 'POST' }),
  setConfig: (cfg) => api('/api/config', { method: 'PUT', body: cfg }),
};

/* ---------------- auto-save ---------------- */
let current = null; // the character being edited
let timer = null;
let inflight = null;
let dirty = false;

export function editing(c) {
  flush();
  current = c;
  dirty = false;
  saveState.status = 'saved';
  saveState.lastSaved = c?.updatedAt ? new Date(c.updatedAt) : null;
  emit('save', saveState);
}
export const getCurrent = () => current;

export function markDirty(delay = 700) {
  if (!current) return;
  dirty = true;
  saveState.status = 'pending';
  emit('save', saveState);
  clearTimeout(timer);
  timer = setTimeout(save, delay);
}

async function save() {
  if (!current || !dirty) return;
  if (inflight) {
    // a save is already running; try again after it
    clearTimeout(timer);
    timer = setTimeout(save, 300);
    return;
  }
  dirty = false;
  const c = current;
  saveState.status = 'saving';
  emit('save', saveState);
  const body = { character: { ...c }, baseRevision: c.revision ?? null };
  delete body.character.revision;
  inflight = api('/api/characters/' + c.id, { method: 'PUT', body })
    .then((r) => {
      c.revision = r.revision;
      c.updatedAt = r.updatedAt;
      saveState.status = dirty ? 'pending' : 'saved';
      saveState.lastSaved = new Date(r.updatedAt);
      saveState.error = null;
      emit('save', saveState);
    })
    .catch((e) => {
      if (e.status === 409) {
        saveState.status = 'conflict';
        emit('conflict', { mine: c, theirs: e.data.current });
      } else {
        saveState.status = 'error';
        saveState.error = e.message;
        dirty = true;
        clearTimeout(timer);
        timer = setTimeout(save, 5000); // retry
      }
      emit('save', saveState);
    })
    .finally(() => (inflight = null));
  return inflight;
}
export function flush() {
  clearTimeout(timer);
  if (dirty) return save();
}
/** Resolve a conflict by keeping our version on top of theirs. */
export function forceSave(theirsRevision) {
  if (!current) return;
  current.revision = theirsRevision;
  dirty = true;
  return save();
}

window.addEventListener('beforeunload', (e) => {
  if (dirty || inflight) {
    flush();
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ---------------- live updates ---------------- */
export function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('character', (ev) => {
    const d = JSON.parse(ev.data);
    if (d.origin === CLIENT_ID) return;
    emit('remote-change', d);
  });
  es.addEventListener('deleted', (ev) => emit('remote-delete', JSON.parse(ev.data)));
  es.addEventListener('storage', (ev) => emit('storage', JSON.parse(ev.data)));
  es.onerror = () => {
    saveState.offline = true;
    emit('save', saveState);
  };
  es.onopen = () => {
    saveState.offline = false;
    emit('save', saveState);
  };
  return es;
}
