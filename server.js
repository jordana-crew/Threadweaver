#!/usr/bin/env node
/*
 * Threadweaver — Earthdawn 4E character manager for a private group.
 * Zero dependencies: run with `node server.js` (Node 18+).
 *
 * Characters are saved as JSON files in the storage folder: by default ./saves next to this file,
 * on this computer only. (Point storageDir at a synced folder later if you want cloud backup.)
 */
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = __dirname;
const CONFIG_FILE = path.join(ROOT, 'config.json');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');

/* ---------------- config ---------------- */
// Saves stay on this computer. A relative storageDir in config.json is relative to this folder.
const DEFAULT_STORAGE = 'saves';
function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {}
  cfg = {
    port: 3000,
    host: '0.0.0.0',
    storageDir: DEFAULT_STORAGE,
    groupPassword: '',
    historyLimit: 50,
    historyIntervalMinutes: 10,
    ...cfg,
  };
  if (!fs.existsSync(CONFIG_FILE)) fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  cfg.storageDir = path.resolve(ROOT, cfg.storageDir || DEFAULT_STORAGE);
  return cfg;
}
let config = loadConfig();
if (process.env.PORT) config.port = +process.env.PORT;
// --storage <dir> overrides the save folder for this run only (handy for testing)
const argStorage = process.argv.indexOf('--storage');
if (argStorage > 0 && process.argv[argStorage + 1]) config.storageDir = path.resolve(process.argv[argStorage + 1]);

const charDir = () => path.join(config.storageDir, 'characters');
const histDir = (id) => path.join(config.storageDir, 'history', id);
const trashDir = () => path.join(config.storageDir, 'trash');
function ensureDirs() {
  for (const d of [charDir(), path.join(config.storageDir, 'history'), trashDir()]) fs.mkdirSync(d, { recursive: true });
}
ensureDirs();

/* ---------------- storage ---------------- */
const SAFE_ID = /^[a-z0-9][a-z0-9-]{2,80}$/;
const charPath = (id) => path.join(charDir(), id + '.json');
const lastSnapshot = new Map(); // id -> ms
const recentWrites = new Map(); // id -> ms (ignore our own fs.watch events)

async function atomicWrite(file, text) {
  const tmp = file + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file);
}

async function listCharacters() {
  const out = [];
  let files = [];
  try {
    files = await fsp.readdir(charDir());
  } catch {}
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    try {
      const c = JSON.parse(await fsp.readFile(path.join(charDir(), f), 'utf8'));
      out.push({
        id: c.id,
        name: c.name || 'Unnamed',
        player: c.player || '',
        race: c.race || '',
        disciplines: (c.disciplines || []).map((d) => ({ id: d.id, circle: d.circle })),
        portraitUrl: c.portraitUrl || '',
        updatedAt: c.updatedAt,
        revision: c.revision || 0,
      });
    } catch (e) {
      out.push({ id: f.replace(/\.json$/, ''), name: f + ' (unreadable)', error: String(e.message) });
    }
  }
  out.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return out;
}

async function readCharacter(id) {
  return JSON.parse(await fsp.readFile(charPath(id), 'utf8'));
}

async function snapshot(id, text, force) {
  const now = Date.now();
  const last = lastSnapshot.get(id) || 0;
  if (!force && now - last < config.historyIntervalMinutes * 60000) return;
  lastSnapshot.set(id, now);
  const dir = histDir(id);
  await fsp.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.writeFile(path.join(dir, stamp + '.json'), text);
  const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - config.historyLimit))) await fsp.unlink(path.join(dir, f)).catch(() => {});
}

async function saveCharacter(id, body, baseRevision, client) {
  let current = null;
  try {
    current = await readCharacter(id);
  } catch {}
  if (current && baseRevision != null && current.revision !== baseRevision) {
    const err = new Error('conflict');
    err.status = 409;
    err.current = current;
    throw err;
  }
  const doc = { ...body, id, revision: (current?.revision || 0) + 1, updatedAt: new Date().toISOString(), updatedBy: client || '' };
  const text = JSON.stringify(doc, null, 2);
  // keep a snapshot of the previous version before overwriting (throttled)
  if (current) await snapshot(id, JSON.stringify(current, null, 2), false);
  recentWrites.set(id, Date.now());
  await atomicWrite(charPath(id), text);
  return doc;
}

/* ---------------- live updates (SSE) ---------------- */
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => broadcast('ping', { t: Date.now() }), 25000);

// Pick up changes that arrive through the cloud sync (edits made on another computer).
let watcher = null;
function watchStorage() {
  if (watcher) watcher.close();
  try {
    const pending = new Map();
    watcher = fs.watch(charDir(), (ev, file) => {
      if (!file || !file.endsWith('.json')) return;
      const id = file.replace(/\.json$/, '');
      if (Date.now() - (recentWrites.get(id) || 0) < 3000) return;
      clearTimeout(pending.get(id));
      pending.set(
        id,
        setTimeout(async () => {
          try {
            const c = await readCharacter(id);
            broadcast('character', { id, revision: c.revision, updatedAt: c.updatedAt, updatedBy: 'cloud sync', name: c.name });
          } catch {
            broadcast('deleted', { id });
          }
        }, 500)
      );
    });
  } catch (e) {
    console.warn('Cannot watch storage folder:', e.message);
  }
}
watchStorage();

/* ---------------- auth (optional group password) ---------------- */
const SESSION_SECRET = crypto.createHash('sha256').update('tw:' + (config.groupPassword || '') + ':' + config.storageDir).digest('hex');
function authed(req) {
  if (!config.groupPassword) return true;
  const cookie = req.headers.cookie || '';
  return cookie.split(/;\s*/).includes('tw_session=' + SESSION_SECRET);
}
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

/* ---------------- http ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isObj ? MIME['.json'] : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
async function readBody(req, limit = 10 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(c);
  }
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}
async function serveFile(res, file, cache) {
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache || 'no-cache' });
    res.end(data);
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    // login
    if (p === '/api/login' && req.method === 'POST') {
      const { password } = await readBody(req);
      if (!config.groupPassword || password === config.groupPassword)
        return send(res, 200, { ok: true }, { 'Set-Cookie': `tw_session=${SESSION_SECRET}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000` });
      return send(res, 401, { error: 'Wrong password' });
    }
    if (p.startsWith('/api/') && !authed(req)) return send(res, 401, { error: 'login required' });

    if (p === '/api/status') {
      return send(res, 200, {
        storageDir: config.storageDir,
        cloud: /OneDrive|Google Drive|My Drive|Dropbox|iCloud/i.test(config.storageDir),
        canConfigure: isLocal(req),
        passwordRequired: !!config.groupPassword,
        historyIntervalMinutes: config.historyIntervalMinutes,
      });
    }
    if (p === '/api/config' && req.method === 'PUT') {
      if (!isLocal(req)) return send(res, 403, { error: 'Settings can only be changed on the host computer.' });
      const body = await readBody(req);
      if (body.storageDir) {
        const dir = path.resolve(body.storageDir);
        fs.mkdirSync(path.join(dir, 'characters'), { recursive: true });
        // carry existing characters over to the new folder
        if (body.migrate !== false && dir !== config.storageDir) {
          for (const f of await fsp.readdir(charDir()).catch(() => [])) {
            const dest = path.join(dir, 'characters', f);
            if (!fs.existsSync(dest)) await fsp.copyFile(path.join(charDir(), f), dest);
          }
        }
        config.storageDir = dir;
      }
      if (typeof body.groupPassword === 'string') config.groupPassword = body.groupPassword;
      const rel = path.relative(ROOT, config.storageDir);
      const portable = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : config.storageDir;
      fs.writeFileSync(CONFIG_FILE, JSON.stringify({ ...config, storageDir: portable }, null, 2));
      ensureDirs();
      watchStorage();
      broadcast('storage', { storageDir: config.storageDir });
      return send(res, 200, { ok: true, storageDir: config.storageDir });
    }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/characters' && req.method === 'GET') return send(res, 200, await listCharacters());
    if (p === '/api/characters' && req.method === 'POST') {
      const body = await readBody(req);
      const base = (body.name || 'adventurer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'adventurer';
      const id = `${base}-${crypto.randomBytes(3).toString('hex')}`;
      const doc = await saveCharacter(id, { ...body, createdAt: new Date().toISOString() }, null, req.headers['x-client-name']);
      broadcast('character', { id, revision: doc.revision, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy, name: doc.name });
      return send(res, 201, doc);
    }
    let m = /^\/api\/characters\/([^/]+)(\/.*)?$/.exec(p);
    if (m) {
      const id = m[1];
      const sub = m[2] || '';
      if (!SAFE_ID.test(id)) return send(res, 400, { error: 'bad id' });
      if (!sub && req.method === 'GET') return send(res, 200, await readCharacter(id));
      if (!sub && req.method === 'PUT') {
        const body = await readBody(req);
        const base = body.baseRevision ?? null;
        delete body.baseRevision;
        try {
          const doc = await saveCharacter(id, body.character || body, base, req.headers['x-client-name']);
          broadcast('character', { id, revision: doc.revision, updatedAt: doc.updatedAt, updatedBy: doc.updatedBy, name: doc.name, origin: req.headers['x-client-id'] || '' });
          return send(res, 200, { revision: doc.revision, updatedAt: doc.updatedAt });
        } catch (e) {
          if (e.status === 409) return send(res, 409, { error: 'conflict', current: e.current });
          throw e;
        }
      }
      if (!sub && req.method === 'DELETE') {
        const src = charPath(id);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        await fsp.rename(src, path.join(trashDir(), `${id}__${stamp}.json`));
        recentWrites.set(id, Date.now());
        broadcast('deleted', { id });
        return send(res, 200, { ok: true, movedToTrash: true });
      }
      if (sub === '/history' && req.method === 'GET') {
        const dir = histDir(id);
        const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json')).sort().reverse();
        const list = [];
        for (const f of files) {
          try {
            const c = JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8'));
            list.push({ file: f, updatedAt: c.updatedAt, revision: c.revision, legendPoints: c.legendPoints?.total, updatedBy: c.updatedBy });
          } catch {}
        }
        return send(res, 200, list);
      }
      m = /^\/history\/([\w.-]+\.json)$/.exec(sub);
      if (m && req.method === 'GET') return send(res, 200, JSON.parse(await fsp.readFile(path.join(histDir(id), m[1]), 'utf8')));
      if (sub === '/snapshot' && req.method === 'POST') {
        const c = await readCharacter(id);
        await snapshot(id, JSON.stringify(c, null, 2), true);
        return send(res, 200, { ok: true });
      }
    }
    if (p === '/api/trash' && req.method === 'GET') {
      const files = (await fsp.readdir(trashDir()).catch(() => [])).filter((f) => f.endsWith('.json')).sort().reverse();
      return send(res, 200, files.map((f) => ({ file: f, id: f.split('__')[0], deletedAt: f.split('__')[1]?.replace('.json', '') })));
    }
    m = /^\/api\/trash\/([\w.-]+\.json)\/restore$/.exec(p);
    if (m && req.method === 'POST') {
      const id = m[1].split('__')[0];
      if (!SAFE_ID.test(id)) return send(res, 400, { error: 'bad id' });
      const dest = fs.existsSync(charPath(id)) ? charPath(id + '-restored') : charPath(id);
      await fsp.rename(path.join(trashDir(), m[1]), dest);
      broadcast('character', { id: path.basename(dest, '.json') });
      return send(res, 200, { ok: true, id: path.basename(dest, '.json') });
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'not found' });

    // game data
    if (p.startsWith('/data/')) {
      const f = path.join(DATA, path.basename(p));
      if (!authed(req)) return send(res, 401, 'login required');
      return serveFile(res, f, 'public, max-age=3600');
    }
    // static
    let f = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUBLIC)) return send(res, 403, 'Forbidden');
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUBLIC, 'index.html');
    return serveFile(res, f);
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, { error: 'not found' });
    console.error(e);
    return send(res, e.status || 500, { error: e.message });
  }
});

// Port taken: usually Threadweaver itself is already running in another window.
server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  const url = `http://localhost:${config.port}`;
  http
    .get(`http://127.0.0.1:${config.port}/api/status`, (r) => {
      r.resume();
      const ours = r.statusCode === 200 || r.statusCode === 401;
      console.log(
        ours
          ? `\n  Threadweaver is already running. Open ${url} in your browser.\n  (Only one copy can run at a time. Close the other Threadweaver window first if you want to restart it.)\n`
          : `\n  Port ${config.port} is used by another program.\n  Change "port" in config.json (for example to ${config.port + 1}) and start again.\n`
      );
      process.exit(ours ? 0 : 1);
    })
    .on('error', () => {
      console.log(`\n  Port ${config.port} is used by another program.\n  Change "port" in config.json (for example to ${config.port + 1}) and start again.\n`);
      process.exit(1);
    });
});

server.listen(config.port, config.host, () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  console.log('\n  Threadweaver is running');
  console.log(`  This computer:   http://localhost:${config.port}`);
  for (const ip of ips) console.log(`  Your group (LAN): http://${ip}:${config.port}`);
  console.log(`  Saving to:       ${config.storageDir}`);
  if (!config.groupPassword) console.log('  Tip: set "groupPassword" in config.json to require a password for your group.');
  console.log('');
});
