// A list of every folder on the PC, kept in memory by a background thread, so
// finding one by name takes a moment instead of a walk through whole drives.
// Only folder names are kept, never file contents, and nothing is written to disk.
const { Worker, isMainThread, parentPort } = require('worker_threads');
const path = require('path');

const STALE_MS = 10 * 60000, LIMIT = 200;
// Listed by name, but not looked into: enormous, and nobody's own folders.
const CLOSED = new Set(['$recycle.bin', 'system volume information', 'winsxs', 'node_modules', '__pycache__', 'site-packages']);

class Folders {
  constructor() { this.waiting = new Map(); this.id = 0; }
  start(drives) {
    const worker = this.worker = new Worker(__filename);
    worker.unref();
    worker.on('message', ({ id, ...answer }) => { this.waiting.get(id)?.(answer); this.waiting.delete(id); });
    const gone = () => { if (this.worker === worker) this.worker = null; for (const done of this.waiting.values()) done(null); this.waiting.clear(); };
    worker.on('error', (err) => { console.error('Folder list:', err.message); gone(); }).on('exit', gone);
    worker.postMessage({ drives });
  }
  // { ready, hits: [{ path, s }] }, or null if it can't answer in time.
  find(name, inside, drives) {
    if (!this.worker) this.start(drives);
    return new Promise((resolve) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.waiting.delete(id); resolve(null); }, 2500);
      this.waiting.set(id, (a) => { clearTimeout(timer); resolve(a); });
      this.worker.postMessage({ id, name, inside, drives });
    });
  }
  close() { this.worker?.terminate(); }
}

if (!isMainThread && parentPort) {
  const { score, inSystem, readFolder } = require('./names');
  let index = null, drives = [], built = 0, building = false;

  async function build() {
    building = true;
    const wanted = drives, fresh = new Map(); // folder name -> the folders it is in
    const stack = [...wanted];
    let n = 0;
    while (stack.length) {
      const dir = stack.pop();
      let items;
      try { items = readFolder(dir); } catch { continue; } // no permission: skip
      for (const e of items) {
        if (!e.isDirectory()) continue; // links are not directories here, so no loops
        const at = fresh.get(e.name);
        if (at) at.push(dir); else fresh.set(e.name, [dir]);
        if (!CLOSED.has(e.name.toLowerCase())) stack.push(path.join(dir, e.name));
      }
      if (++n % 100 === 0) await new Promise((r) => setTimeout(r, 2)); // stay light, and answer questions meanwhile
    }
    index = fresh; built = Date.now(); building = false;
    if (wanted !== drives) build();
  }

  parentPort.on('message', (m) => {
    const now = [...m.drives].sort(), changed = now.join() !== drives.join();
    if (changed) drives = now;
    if (m.id) {
      const hits = [], inside = m.inside && m.inside.toLowerCase().replace(/\\$/, '') + '\\';
      for (const [name, parents] of index || []) {
        const s = score(m.name, name);
        if (!s) continue;
        for (const p of parents) if (!inside || (p + '\\').toLowerCase().startsWith(inside)) hits.push({ path: path.join(p, name), s });
      }
      for (const h of hits) { h.system = inSystem(h.path); h.depth = h.path.split('\\').length; }
      hits.sort((a, b) => b.s - a.s || a.system - b.system || a.depth - b.depth);
      parentPort.postMessage({ id: m.id, ready: Boolean(index) && !changed, hits: hits.slice(0, LIMIT).map(({ path: p, s }) => ({ path: p, s })) });
    }
    if (!building && (changed || Date.now() - built > STALE_MS)) build();
  });
}

module.exports = { Folders };
