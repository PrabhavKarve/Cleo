// Looking around and opening things. Nothing here can change or delete a file.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { plain, score, inSystem, isCloudFolder, asFolder } = require('./names');

const MAX_LIST = 60, MAX_FOUND = 20;
const SEARCH_MS = 8000, AFTER_HIT_MS = 600, NEW_MS = 2500, SIZE_MS = 3000;

const KINDS = {
  document: ['.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.md', '.epub', '.xls', '.xlsx', '.ods', '.csv', '.ppt', '.pptx', '.odp'],
  image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.heic', '.avif'],
  video: ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.wmv', '.m4v'],
  audio: ['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.wma'],
  archive: ['.zip', '.rar', '.7z', '.tar', '.gz'],
};
// Only these open without asking. A list of safe types, because a list of
// dangerous ones always misses some (.js and .py run when opened on Windows).
const SAFE = new Set([...KINDS.document, ...KINDS.image, ...KINDS.video, ...KINDS.audio, ...KINDS.archive, '.log', '.json', '.srt']);
// Skipped by searches: huge, and never what someone is looking for.
const NOISE = new Set(['node_modules', '__pycache__', 'venv', 'site-packages', 'system volume information']);

const kindOf = (name) => {
  const ext = path.extname(name).toLowerCase();
  return Object.keys(KINDS).find((k) => KINDS[k].includes(ext)) || 'other';
};
const hidden = (name) => /^[.$~]/.test(name) || /^(desktop\.ini|thumbs\.db|system volume information)$/i.test(name);
const size = (n) => {
  for (const unit of ['bytes', 'KB', 'MB', 'GB']) { if (n < 1024) return `${unit === 'bytes' ? n : n.toFixed(1)} ${unit}`; n /= 1024; }
  return `${n.toFixed(1)} TB`;
};

// nicknames: { 'P drive': ['my directory'] } - what the user calls those places.
// places: { 'P drive': 'P:\\', Downloads: 'C:\\...' } - the user's main places, searched first.
// drives() -> ['C:\\', ...] lets her see whole drives. Without it, only the places.
// folders (optional) is the background list of every folder, see folders.js.
// openPath opens a file, or a folder in a new window. explorer (optional) is the
// window already on screen: where() tells its folder, go(path) moves it.
function fileTools({ places, nicknames = {}, openPath, explorer = null, drives = null, folders = null }) {
  const roots = Object.entries(places).filter(([, p]) => fs.existsSync(p)).map(([label, p]) => ({ label, path: path.resolve(p), real: fs.realpathSync(p), nicknames: nicknames[label] || [] }));
  let checked = 0;
  async function findDrives() { // a USB stick may come and go
    if (!drives || Date.now() - checked < 30000) return;
    checked = Date.now();
    const now = await drives();
    for (let i = roots.length; i--;) if (roots[i].drive && !now.includes(roots[i].path)) roots.splice(i, 1);
    for (const d of now) if (!roots.some((r) => r.path.toLowerCase() === d.toLowerCase())) roots.push({ label: `${d[0]} drive`, path: d, real: d, nicknames: [], drive: true });
  }
  // The part below the nearest of the user's places, so a place kept inside AppData still counts as theirs.
  const ownPart = (p) => path.relative(roots.filter((r) => within(r.path, p)).reduce((a, r) => (r.path.length > a.length ? r.path : a), path.parse(p).root), p);
  const driveList = () => [...new Set(roots.map((r) => path.parse(r.path).root))];
  const placeList = () => roots.map((r) => ({ name: r.label, path: r.path, ...(r.nicknames.length && { also_called: r.nicknames }) }));
  // "my personal folder", "the personal drive" and "personal directory" are the same thing.
  const spoken = (s) => plain(s.toLowerCase().replace(/^(the|my)\s+(?=\S+\s)/, '').replace(/\b(folder|dir|drive)$/, 'directory'));
  const trail = [];   // visited folders: { path, shown }, the last one is current
  let listed = [];    // what the user last saw, so "the second one" means something

  let lastSeen = null; // where the Explorer window was when we last knew
  let away = false;    // the user took that window somewhere she may not look
  const current = () => (away ? null : trail.at(-1)?.path || null);
  const within = (parent, child) => { const r = path.relative(parent, child); return !r || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };
  const visit = (folder, shown) => {
    away = false;
    if (trail.at(-1)?.path === folder) trail.at(-1).shown ||= shown;
    else { trail.push({ path: folder, shown }); if (trail.length > 50) trail.shift(); }
  };

  // Follows links before checking, so a shortcut folder can't lead outside.
  async function allow(target) {
    if (/^[\\/]{2}/.test(target) || target.slice(2).includes(':')) throw new Error('That kind of path is not allowed.');
    const full = path.resolve(target);
    if (!roots.some((r) => within(r.path, full) || within(r.real, full))) throw new Error(`Outside the allowed folders. Allowed: ${roots.map((r) => r.label).join(', ')}.`);
    let real;
    try { real = await fsp.realpath(full); } catch (err) {
      throw new Error(err.code === 'ENOENT' ? `"${full}" does not exist. Use find to look for it.` : `Windows would not let me look at "${full}".`);
    }
    if (!roots.some((r) => within(r.real, real))) throw new Error('That is a link to somewhere outside the allowed folders.');
    return real.toLowerCase() === full.toLowerCase() ? real : full; // real has the proper capitals
  }

  const read = async (folder) => (await fsp.readdir(folder, { withFileTypes: true })).map((e) => (e.isSymbolicLink() && isCloudFolder(path.join(folder, e.name)) ? asFolder(e) : e));
  const entries = async (folder) => (await read(folder)).filter((e) => !hidden(e.name));

  // Turns what the model asked for into one real path.
  async function resolve(input) {
    const wanted = String(input || '').trim().replace(/^["']|["']$/g, '');
    if (!wanted) throw new Error('No path given.');
    // What's in the open folder comes first: "go in Downloads" means the one right here.
    const here = current();
    if (here && !/[\\/:]/.test(wanted) && /[\p{L}\p{N}]/u.test(wanted)) {
      const same = (await entries(here).catch(() => [])).filter((e) => plain(e.name) === plain(wanted));
      const hit = same.find((e) => e.isDirectory()) || same[0];
      if (hit) return allow(path.join(here, hit.name));
    }
    const placeCalled = (s) => roots.find((r) => plain(r.label) === plain(s) || plain(r.path) === plain(s) || r.nicknames.some((n) => spoken(n) === spoken(s)));
    const place = placeCalled(wanted);
    if (place) return place.path;
    const [first, ...rest] = wanted.split(/[\\/]+/); // "Pictures\\Screenshots"
    if (first && rest.length && !first.includes(':') && !first.startsWith('.') && placeCalled(first)) {
      const full = path.join(placeCalled(first).path, ...rest);
      if (fs.existsSync(full)) return allow(full);
    }
    if (/^[a-z]:/i.test(wanted) || /^[\\/]/.test(wanted)) return allow(/^[a-z]:$/i.test(wanted) ? wanted + '\\' : wanted);
    const base = current();
    const number = wanted.match(/^#?(\d{1,2})\.?$/)?.[1]; // "2" is the second item on screen, unless something here is really called 2
    if (number && listed[number - 1] && !(base && fs.existsSync(path.join(base, wanted)))) return allow(listed[number - 1]);
    if (!base) throw new Error('No folder is open yet, so I need the full path. Use find to get it.');
    const exact = path.resolve(base, wanted);
    if (fs.existsSync(exact)) return allow(exact);
    const near = (await entries(base)).map((e) => ({ name: e.name, s: score(wanted, e.name) })).filter((e) => e.s).sort((a, b) => b.s - a.s);
    if (near.length && (near.length === 1 || near[0].s > near[1].s)) return allow(path.join(base, near[0].name));
    if (near.length) throw new Error(`Several things in ${base} match: ${near.slice(0, 6).map((e) => e.name).join('; ')}. Ask which one.`);
    throw new Error(`Nothing called "${wanted}" in ${base}. Now use find to look everywhere (inside: null). If one match is clearly right, do what the user asked with it straight away; if several fit, ask which.`);
  }

  // Notices when the user clicked into another folder themselves.
  async function sync() {
    await findDrives();
    const at = await explorer?.where();
    if (!at || at.toLowerCase() === lastSeen?.toLowerCase()) return;
    lastSeen = at;
    try { await list(await allow(at), true); } catch { away = true; }
  }

  const remember = (paths) => { listed = paths.slice(0, 30); };

  async function list(folder, shown) {
    const items = (await entries(folder)).map((e) => ({ name: e.name, folder: e.isDirectory() }));
    items.sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name, undefined, { numeric: true }));
    visit(folder, shown);
    remember(items.map((i) => path.join(folder, i.name)));
    const counts = {};
    for (const i of items) { const k = i.folder ? 'folder' : kindOf(i.name); counts[k] = (counts[k] || 0) + 1; }
    const names = items.slice(0, MAX_LIST).map((i) => (i.folder ? i.name + '\\' : i.name));
    return {
      result: { folder, total: items.length, counts, items: names, ...(items.length > MAX_LIST && { note: `Only the first ${MAX_LIST} are listed.` }) },
      show: { title: folder, items: names, more: items.length - names.length },
    };
  }

  const text = (description) => ({ type: ['string', 'null'], description });
  const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

  const tools = [
    {
      name: 'list_folder',
      description: 'See what is inside a folder without opening a window. The items appear on the user\'s screen. Moves to that folder. Null path lists the places you can access (drives and main folders).',
      parameters: object({ path: text('Full path, a place name such as "Downloads", or a name inside the current folder. ".." is the parent. Null for the top level.') }),
      status: (a) => (a.path ? `Looking in ${a.path}…` : 'Looking at your drives…'),
      async run({ path: p }) {
        if (p) return list(await resolve(p), false);
        remember(roots.map((r) => r.path));
        return { result: { places: placeList() }, show: { title: 'Places', items: roots.map((r) => r.label), more: 0 } };
      },
    },
    {
      name: 'find',
      description: 'Search the whole computer for files or folders by name, kind or date, including subfolders. Tolerates misspelled or misheard names. Results appear on the user\'s screen.',
      parameters: object({
        name: text('Words from the name, or null to match any name.'),
        kind: { type: 'string', enum: ['any', 'folder', 'file', ...Object.keys(KINDS)], description: 'What to look for.' },
        extension: text('Exact file extension such as "pdf", or null.'),
        inside: text('Folder to search in (full path or place name), or null for everywhere. Use null unless the user named a place.'),
        changed_within_days: { type: ['integer', 'null'], description: 'Only things changed in the last N days, or null.' },
        sort: { type: 'string', enum: ['best_match', 'newest'], description: 'Use newest for "latest" or "recent".' },
      }),
      status: (a) => `Searching for ${a.name || a.extension || a.kind}…`,
      async run(a, { signal }) {
        if (!a.name && !a.extension && !a.changed_within_days && ['any', 'file', 'folder'].includes(a.kind)) throw new Error('Give a name, a kind, an extension or a date to search for.');
        await findDrives();
        const inside = a.inside ? await resolve(a.inside) : null;
        // The user's own places first, then whole drives, then where Windows and apps keep things.
        const turns = inside ? [[inside]] : [roots.filter((r) => !r.drive).map((r) => r.path), roots.filter((r) => r.drive).map((r) => r.path), []];
        const ext = a.extension && '.' + a.extension.toLowerCase().replace(/^\*?\./, '');
        const since = a.changed_within_days ? Date.now() - a.changed_within_days * 864e5 : 0;
        const quick = a.name && a.sort === 'best_match' && !since;
        let deadline = Date.now() + SEARCH_MS, hit = false;
        const found = [], seen = new Set();
        let complete = true, known = false;
        if (folders && a.name && !ext && ['any', 'folder'].includes(a.kind)) {
          const answer = await folders.find(a.name, inside, driveList());
          const there = await Promise.all((answer?.hits || []).map((h) => fsp.access(h.path).then(() => true, () => false)));
          for (const [i, h] of (answer?.hits || []).entries()) if (there[i]) found.push({ path: h.path, folder: true, s: h.s });
          if (quick && found.some((f) => f.s === 100)) { hit = true; deadline = Date.now() + AFTER_HIT_MS; }
          else if (answer?.ready && a.kind === 'folder') deadline = Date.now() + NEW_MS; // only something brand new can be missing
          known = quick && a.kind === 'folder' && answer?.ready && found.some((f) => f.s >= 65);
        }
        const listedAlready = new Set(found.map((f) => f.path.toLowerCase()));
        for (let queue = known ? [] : turns.shift(); queue; queue = queue.length ? queue : known ? null : turns.shift()) { // level by level, so nearby things are found first
          const next = [];
          for (let i = 0; i < queue.length; i += 32) {
            if (signal?.aborted) throw new Error('Stopped.');
            if (Date.now() > deadline) { complete = false; break; }
            await Promise.all(queue.slice(i, i + 32).map(async (dir) => {
              if (seen.has(dir.toLowerCase())) return;
              seen.add(dir.toLowerCase());
              let items;
              try { items = await entries(dir); } catch { return; } // no permission: skip
              for (const e of items) {
                if (e.isSymbolicLink()) continue;
                const isDir = e.isDirectory(), full = path.join(dir, e.name);
                if (isDir && !NOISE.has(e.name.toLowerCase())) (!inside && turns.length && inSystem(e.name) ? turns.at(-1) : next).push(full);
                if (a.kind === 'folder' ? !isDir : a.kind !== 'any' && isDir) continue;
                if (KINDS[a.kind] && !KINDS[a.kind].includes(path.extname(e.name).toLowerCase())) continue;
                if (ext && (isDir || path.extname(e.name).toLowerCase() !== ext)) continue;
                const s = a.name ? score(a.name, e.name) : 1;
                if (s && !listedAlready.has(full.toLowerCase())) found.push({ path: full, folder: isDir, s });
                // The name matched exactly: look only a moment longer for twins.
                if (s === 100 && quick && !hit) { hit = true; deadline = Math.min(deadline, Date.now() + AFTER_HIT_MS); }
              }
            }));
          }
          if (!complete) break;
          queue = next;
        }
        // Same name in several places: the user's own come before the system's, then the least buried.
        for (const f of found) { f.system = inSystem(ownPart(f.path)); f.depth = f.path.split(path.sep).length; }
        found.sort((x, y) => y.s - x.s || x.system - y.system || x.depth - y.depth);
        const own = Math.max(0, ...found.filter((f) => !f.system).map((f) => f.s));
        let best = inside ? found : found.filter((f) => !f.system || f.s > own);
        const buried = found.length - best.length;
        if (since || a.sort === 'newest') {
          // A weak spelling match must not win just because it is newer.
          if (a.name && best.length && !since) { const enough = Math.min(65, best[0].s); best = best.filter((f) => f.s >= enough); }
          for (let i = 0; i < best.length; i += 64) {
            if (signal?.aborted) throw new Error('Stopped.');
            await Promise.all(best.slice(i, i + 64).map(async (f) => { try { f.time = (await fsp.stat(f.path)).mtimeMs; } catch { f.time = 0; } }));
          }
          best = best.filter((f) => f.time >= since);
          if (a.sort === 'newest') best.sort((x, y) => y.time - x.time);
        }
        const top = best.slice(0, MAX_FOUND);
        remember(top.map((f) => f.path));
        return {
          result: {
            matches: best.length,
            items: top.map((f) => ({ path: f.path, type: f.folder ? 'folder' : 'file', ...(f.time && { changed: new Date(f.time).toLocaleString() }) })),
            ...(buried > 0 && { also_in_system_folders: buried }),
            ...(!complete && { note: hit ? 'Stopped early after an exact match; there may be others deeper down.' : 'The search ran out of time, so there may be more. Searching inside a specific folder is more thorough.' }),
          },
          show: top.length ? { title: `${best.length} found`, items: top.map((f) => f.path), more: best.length - top.length } : null,
        };
      },
    },
    {
      name: 'get_info',
      description: 'Size, type and last-changed date of one file or folder.',
      parameters: object({ path: { type: 'string', description: 'Full path, or a name inside the current folder.' } }),
      status: (a) => `Checking ${path.basename(a.path) || a.path}…`,
      async run({ path: p }, { signal }) {
        const full = await resolve(p), st = await fsp.stat(full);
        const info = { path: full, type: st.isDirectory() ? 'folder' : kindOf(full), changed: st.mtime.toLocaleString(), created: st.birthtime.toLocaleString() };
        if (!st.isDirectory()) return { result: { ...info, size: size(st.size) } };
        const deadline = Date.now() + SIZE_MS, stack = [full];
        let bytes = 0, files = 0, folders = 0;
        while (stack.length && Date.now() < deadline) {
          if (signal?.aborted) throw new Error('Stopped.');
          await Promise.all(stack.splice(-32).map(async (dir) => {
            let items;
            try { items = await read(dir); } catch { return; }
            await Promise.all(items.map(async (e) => {
              if (e.isSymbolicLink()) return;
              if (e.isDirectory()) { folders++; stack.push(path.join(dir, e.name)); return; }
              files++;
              try { const st = await fsp.stat(path.join(dir, e.name)); bytes += st.size; } catch { /* vanished or locked */ }
            }));
          }));
        }
        return { result: { ...info, size: (stack.length ? 'at least ' : '') + size(bytes), files, folders, ...(stack.length && { note: 'Too big to count fully in time.' }) } };
      },
    },
    {
      name: 'open',
      description: 'Open a folder in File Explorer, or a file in its usual app. Use when the user says open, show me, go to or go in. Pass just the name the user said: the current folder is checked first, then the known places. Moves the Explorer window that is already open.',
      parameters: object({ path: { type: 'string', description: 'Full path, a place name such as "Downloads", a name inside the current folder, or the number of an item last shown. ".." goes up to the parent folder.' }, new_window: { type: 'boolean', description: 'True only if the user asks for a new or separate window.' } }),
      status: (a) => `Opening ${a.path === '..' ? 'the parent folder' : path.basename(a.path) || a.path}…`,
      async run({ path: p, new_window: separate }, { approve }) {
        const full = await resolve(p);
        if ((await fsp.stat(full)).isDirectory()) return { ...(await show(full, separate)), show: null };
        const ext = path.extname(full).toLowerCase();
        if (!SAFE.has(ext) && !(await approve({ title: `Open ${path.basename(full)}?`, detail: full, say: `That's ${ext ? `a ${ext.slice(1)} file` : 'an unknown type of file'}, so it could run something. Should I open it?` }))) {
          return { result: { opened: false, reason: 'You asked the user and they said no. Just acknowledge it briefly.' } };
        }
        const problem = await openPath(full);
        if (problem) throw new Error(problem);
        return { result: { opened: full }, show: null };
      },
    },
    {
      name: 'go_back',
      description: 'Return to the folder visited before the current one, like a browser Back button. Use for "back" or "previous". For "up", use open with "..".',
      parameters: object({}),
      status: () => 'Going back…',
      async run() {
        if (trail.length < (away ? 1 : 2)) throw new Error('There is no earlier folder to go back to.');
        const left = away ? { shown: true } : trail.pop(), to = trail.pop();
        const folder = await allow(to.path);
        return left.shown ? { ...(await show(folder)), show: null } : list(folder, false);
      },
    },
  ];

  async function show(folder, separate = false) {
    if (separate || !(await explorer?.go(folder))) {
      const problem = await openPath(folder);
      if (problem) throw new Error(problem);
    }
    lastSeen = folder;
    await list(folder, true); // so "open the second one" works next
    return { result: { opened: folder } }; // the user can see the window, so there is nothing to describe
  }

  return {
    tools,
    sync,
    state: () => ({ places: placeList(), current_folder: current(), previous_folder: trail.at(-2)?.path || null, last_shown_items: listed.map((p, i) => `${i + 1}. ${p}`) }),
    reset: () => { trail.length = 0; listed = []; lastSeen = null; away = false; },
  };
}

module.exports = { fileTools };
