const { app, BrowserWindow, desktopCapturer, Tray, Menu, globalShortcut, ipcMain, nativeImage, safeStorage, screen, session, shell, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const { Brain, MODELS, DEFAULT_MODEL } = require('./brain');
const { Toolbox } = require('./tools');
const { fileTools } = require('./tools/files');
const { windowTools } = require('./tools/windows');
const { systemTools } = require('./tools/system');
const { gestureTool } = require('./tools/gesture');
const { Folders } = require('./tools/folders');
const { Explorer } = require('./tools/explorer');

// .env may sit in this folder or the one above it. Existing variables win.
for (const dir of ['..', '../..']) {
  try { process.loadEnvFile(path.join(__dirname, dir, '.env')); } catch { /* no .env here */ }
}

// Only the character scales; text and buttons stay readable at every size.
const SIZES = { tiny: { label: 'Tiny', scale: .3 }, smaller: { label: 'Extra small', scale: .38 }, small: { label: 'Small', scale: .48 }, medium: { label: 'Medium', scale: .62 }, large: { label: 'Large', scale: 1 } };
const ENERGY = { calm: 'Calm', normal: 'Normal', lively: 'Lively' }; // how much she moves when left alone
function layout() { // top: her head's distance from the window's bottom edge
  const { scale } = SIZES[settings.size];
  const k = scale * .5218; // screen pixels per artwork pixel
  return { width: Math.round(1072 * k), height: Math.round(988 * k), top: Math.round(908 * k) }; // cleo.png plus the rig's padding
}
const windowSize = () => {
  const { width, top } = layout();
  return { width: Math.max(320, width), height: top + 200 };
};
const HOTKEY = 'Control+Shift+Space';
const VOICES = { af_heart: 'Heart (warm)', af_bella: 'Bella (sultry)', af_nicole: 'Nicole (whispery)', af_nova: 'Nova (cool)', bf_emma: 'Emma (British)' };

let win, tray, tts, ears, brain;
let dragOffset = null;
let interactive = null;

// ---------- settings ----------
const file = (name) => path.join(app.getPath('userData'), name);
const readJson = (name, fallback) => {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return fallback; }
};
const writeJson = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data, null, 2));

const portraitPaths = new Map(['Jinx', 'Vexa']
  .map(name => [name, path.join(__dirname, '..', 'ui', name === 'Vexa' ? 'vexa.jpeg' : 'jinx.png')])
  .filter(([, file]) => fs.existsSync(file)));
const characters = ['Cleo', ...portraitPaths.keys()];
let settings;
function loadSettings() {
  settings = { model: DEFAULT_MODEL, voice: 'af_bella', speech: true, volume: .4, wake: true, glasses: true, energy: 'normal', size: 'medium', corner: null, openaiKey: null, places: { 'P drive': 'P:\\' }, nicknames: { 'P drive': ['my directory', 'personal directory'] }, ...readJson('settings.json', {}) };
  if (!characters.includes(settings.character)) settings.character = 'Cleo';
  if (!MODELS[settings.model]) settings.model = DEFAULT_MODEL;
  if (!VOICES[settings.voice]) settings.voice = 'af_bella';
  if (!(settings.volume >= 0 && settings.volume <= 1)) settings.volume = .4;
  if (!SIZES[settings.size]) settings.size = 'medium';
  if (!ENERGY[settings.energy]) settings.energy = 'normal';
  delete settings.position; // replaced by corner
}
const saveSettings = () => writeJson('settings.json', settings);
function apiKey() {
  if (!settings.openaiKey) return null;
  try { return safeStorage.decryptString(Buffer.from(settings.openaiKey, 'base64')); } catch { return null; }
}
// The key itself never goes to the UI, only whether one exists.
const glassesKey = name => name === 'Vexa' ? 'vexaGlasses' : 'glasses';
const glassesFor = name => settings[glassesKey(name)] === true;
const publicSettings = () => ({
  characters, character: settings.character, model: settings.model, voice: settings.voice, speech: settings.speech, volume: settings.volume, wake: settings.wake, glasses: glassesFor(settings.character), vexaGlasses: glassesFor("Vexa"), sharedGlasses: glassesFor("Cleo"), energy: settings.energy, energies: ENERGY, size: settings.size, layout: layout(),
  sizes: Object.fromEntries(Object.entries(SIZES).map(([k, { label }]) => [k, label])),
  hasKey: Boolean(settings.openaiKey || process.env.OPENAI_API_KEY), models: MODELS, voices: VOICES,
});

// ---------- window ----------
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };

// Her place is stored as the window's bottom-right corner, so resizing keeps
// her where she stands. Always kept fully on a screen.
function placement() {
  const { width, height } = windowSize();
  const c = settings.corner;
  const a = (c ? screen.getDisplayNearestPoint({ x: c.x - 40, y: c.y - 40 }) : screen.getPrimaryDisplay()).workArea;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    x: clamp((c ? c.x : Infinity) - width, a.x, a.x + a.width - width),
    y: clamp((c ? c.y : Infinity) - height, a.y, a.y + a.height - height),
    width, height,
  };
}

function createWindow() {
  win = new BrowserWindow({
    ...placement(),
    transparent: true, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, title: 'Cleo',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  // The microphone is the only permission her page can ever get.
  const micOnly = (wc, permission, details) => wc === win.webContents && permission === 'media' && !(details.mediaTypes || [details.mediaType]).includes('video');
  session.defaultSession.setPermissionRequestHandler((wc, permission, reply, details) => reply(micOnly(wc, permission, details)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => micOnly(wc, permission, details));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// One loop feeds eye tracking, click-through hit testing and dragging.
function trackCursor() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const c = screen.getCursorScreenPoint();
  if (dragOffset) {
    // Always pass the size: moving alone makes windows grow on scaled displays.
    win.setBounds({ x: c.x - dragOffset.x, y: c.y - dragOffset.y, ...windowSize() });
  }
  const b = win.getBounds();
  send('cursor', { x: c.x - b.x, y: c.y - b.y });
}

// Other always-on-top windows can still land above her, so look and climb back.
let lifting = false;
async function stayOnTop() {
  if (lifting || dragOffset || !win || win.isDestroyed() || !win.isVisible()) return;
  lifting = true;
  try {
    const r = await explorer.above(Number(win.getNativeWindowHandle().readBigUInt64LE()));
    if (!r || win.isDestroyed()) return;
    if (!r.topmost) { win.setAlwaysOnTop(false); win.setAlwaysOnTop(true, 'screen-saver'); }
    if (r.covered || !r.topmost) win.moveTop();
  } finally { lifting = false; }
}

function summon(channel = 'summon') {
  if (!win.isVisible()) win.show();
  win.focus();
  send(channel);
}
const talk = () => summon('listen');
const toggle = () => (win.isVisible() ? win.hide() : summon());

function resize(size) {
  if (!SIZES[size] || size === settings.size) return;
  settings.size = size;
  saveSettings();
  win.setBounds(placement());
  send('settings', publicSettings());
  tray.setContextMenu(trayMenu());
}

function wearGlasses(on) {
  if (glassesFor(settings.character) === on) return false;
  settings[glassesKey(settings.character)] = on;
  saveSettings();
  send('settings', publicSettings());
  tray.setContextMenu(trayMenu());
  return true;
}

// Moves she was asked for. Returns a note when there was nothing to do.
function move(name, quip) {
  if (name === 'glasses_off' || name === 'glasses_on') return wearGlasses(name === 'glasses_on') ? null : 'Already so.';
  if (name === 'smaller' || name === 'bigger') {
    const sizes = Object.keys(SIZES), next = sizes[sizes.indexOf(settings.size) + (name === 'bigger' ? 1 : -1)];
    if (!next) return `Already the ${name === 'bigger' ? 'largest' : 'smallest'} size.`;
    resize(next);
    return null;
  }
  if (name === 'button' && settings.character === 'Vexa') return 'This jacket has a zipper, no button to close.';
  send('gesture', quip === undefined ? name : { name, quip });
  return null;
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'ui', 'tray.png')));
  tray.setToolTip(`${settings.character}  (Ctrl+Shift+Space)`);
  tray.on('click', toggle);
  tray.setContextMenu(trayMenu());
}

// Full paths, as she may have been started with relative ones.
function restart() {
  const args = app.isPackaged ? process.argv.slice(1) : [app.getAppPath(), ...process.argv.slice(2)];
  app.relaunch({ execPath: process.execPath, args });
  app.quit();
}

function trayMenu() {
  const autostart = { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] };
  return Menu.buildFromTemplate([
    { label: `Talk to ${settings.character}`, accelerator: HOTKEY, click: talk },
    { label: 'Show / hide', click: toggle },
    { label: 'Back to corner', click: () => { settings.corner = null; saveSettings(); win.setBounds(placement()); } },
    { label: 'Size', submenu: Object.entries(SIZES).map(([key, { label }]) => ({ label, type: 'radio', checked: settings.size === key, click: () => resize(key) })) },
    { label: 'Energy', submenu: Object.entries(ENERGY).map(([key, label]) => ({ label, type: 'radio', checked: settings.energy === key, click: () => { settings.energy = key; saveSettings(); send('settings', publicSettings()); } })) },
    { label: 'Glasses', type: 'checkbox', checked: glassesFor(settings.character), click: (item) => wearGlasses(item.checked) },
    { label: `Listen for "Hey ${settings.character}"`, type: 'checkbox', checked: settings.wake, click: (item) => { settings.wake = item.checked; saveSettings(); send('settings', publicSettings()); } },
    { type: 'separator' },
    { label: 'Settings', click: () => { summon(); send('open-settings'); } },
    { label: 'Forget our conversation', click: () => { brain.reset(); files.reset(); send('cleared'); } },
    {
      label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings(autostart).openAtLogin,
      click: (item) => app.setLoginItemSettings({ ...autostart, openAtLogin: item.checked }),
    },
    { type: 'separator' },
    { label: 'Restart', click: restart },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

// ---------- voice ----------
function startVoice() {
  tts = utilityProcess.fork(path.join(__dirname, 'voice.js'), [path.join(__dirname, '..', 'models')], { serviceName: 'Cleo voice' });
  tts.on('message', (m) => send('voice', m));
  tts.on('exit', (code) => { tts = null; if (code) send('voice', { type: 'failed', error: `voice process exited (${code})` }); });
}

// ---------- hearing ----------
function startEars() {
  if (ears) return;
  ears = utilityProcess.fork(path.join(__dirname, 'ears.js'), [path.join(__dirname, '..', 'models')], { serviceName: 'Cleo ears' });
  ears.on('message', (m) => send('hearing', m));
  ears.on('exit', () => { ears = null; send('hearing', { type: 'error' }); });
}

// ---------- abilities ----------
// Asks on screen before anything risky. Only a click or a spoken yes allows it.
const approvals = new Map();
let approvalId = 0;
function approve(request, signal) {
  return new Promise((resolve) => {
    const id = ++approvalId;
    const answer = (ok) => { if (approvals.delete(id)) { signal?.removeEventListener('abort', cancel); resolve(ok); } };
    const cancel = () => answer(false);
    approvals.set(id, answer);
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel);
    if (!win.isVisible()) win.showInactive();
    send('approval', { id, ...request });
  });
}
// One line per action, so there is always a record of what she did.
function logAction(entry) {
  try { fs.appendFileSync(file('activity.log'), JSON.stringify({ time: new Date().toISOString(), ...entry }) + '\n'); } catch (err) { console.error('Activity log:', err.message); }
}
// Saves a picture of every screen, without Cleo in it.
async function capture() {
  const folder = path.join(app.getPath('pictures'), 'Screenshots');
  fs.mkdirSync(folder, { recursive: true });
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
  const files = [];
  win.setContentProtection(true); // hides her from the capture only
  try {
    await new Promise((resolve) => setTimeout(resolve, 150));
    for (const [i, display] of screen.getAllDisplays().entries()) {
      const { width, height } = display.size, k = display.scaleFactor;
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * k), height: Math.round(height * k) } });
      const source = sources.find((s) => s.display_id === String(display.id)) || (sources.length === 1 ? sources[0] : null);
      if (!source || source.thumbnail.isEmpty()) continue;
      const to = path.join(folder, `Screenshot ${stamp}${i ? ` (screen ${i + 1})` : ''}.png`);
      fs.writeFileSync(to, source.thumbnail.toPNG());
      files.push(to);
    }
  } finally { win.setContentProtection(false); }
  return files;
}
// Every drive that answers, so a sleeping network drive can't hold her up.
async function drives() {
  const all = await Promise.all([...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => Promise.race([
    fs.promises.access(`${l}:\\`).then(() => `${l}:\\`, () => null), new Promise((resolve) => setTimeout(resolve, 1000, null)),
  ])));
  return all.filter(Boolean);
}
let files, explorer, folders;
function startBrain() {
  explorer = new Explorer();
  folders = new Folders();
  setTimeout(async () => { const d = await drives(); if (!folders.worker) folders.start(d); }, 5000); // after she has settled in
  files = fileTools({
    explorer, drives, folders,
    places: { ...settings.places, Desktop: app.getPath('desktop'), Documents: app.getPath('documents'), Downloads: app.getPath('downloads'), Pictures: app.getPath('pictures'), Music: app.getPath('music'), Videos: app.getPath('videos'), 'Home folder': app.getPath('home') },
    nicknames: { Pictures: ['gallery'], ...settings.nicknames },
    openPath: (p) => shell.openPath(p),
  });
  const windows = windowTools({ desktop: explorer });
  const system = systemTools({ desktop: explorer, capture, openPath: (p) => shell.openPath(p), saveFolder: path.join(app.getPath('documents'), 'Saved by Cleo') });
  brain = new Brain({
    load: () => readJson('memory.json', []), save: (h) => writeJson('memory.json', h),
    toolbox: new Toolbox({ tools: [...files.tools, ...windows.tools, ...system.tools, gestureTool(move, () => settings.character)], approve, log: logAction }), state: async () => { await Promise.all([files.sync(), windows.sync()]); return { ...windows.state(), ...files.state() }; },
  });
}

// ---------- ipc ----------
function wireIpc() {
  ipcMain.on('hit', (_e, over) => {
    if (over === interactive) return;
    interactive = over;
    win.setIgnoreMouseEvents(!over);
  });
  ipcMain.on('drag', (_e, on) => {
    if (on) {
      const c = screen.getCursorScreenPoint();
      const b = win.getBounds();
      dragOffset = { x: c.x - b.x, y: c.y - b.y };
    } else if (dragOffset) {
      dragOffset = null;
      const b = win.getBounds();
      settings.corner = { x: b.x + b.width, y: b.y + b.height };
      saveSettings();
    }
  });
  ipcMain.on('speak', (_e, { id, text }) => {
    if (tts) tts.postMessage({ type: 'speak', id, text: String(text), voice: settings.voice });
    else send('voice', { type: 'error', id });
  });
  ipcMain.on('transcribe', (_e, { id, samples, warm }) => {
    startEars();
    ears.postMessage({ type: 'transcribe', id, samples });
    if (warm) brain.warm({ model: settings.model, apiKey: apiKey() }); // never for sounds she is only checking for her name
  });
  ipcMain.on('appear', () => { if (!win.isVisible()) win.showInactive(); });
  ipcMain.on('hush', () => tts?.postMessage({ type: 'cancel' }));
  ipcMain.on('stop', () => brain.stop());
  ipcMain.on('reaction', (_e, line) => {
    if (settings.character === 'Vexa') brain.rememberReaction(line);
  });
  ipcMain.on('restart', restart);
  ipcMain.on('quit', () => app.quit());
  ipcMain.on('approval:answer', (_e, { id, ok }) => approvals.get(id)?.(ok === true));
  ipcMain.on('ask', (_e, { id, text }) => {
    brain.ask(String(text), {
      character: settings.character,
      model: settings.model, apiKey: apiKey(),
      onText: (delta) => send('reply', { type: 'delta', id, delta }),
      onStatus: (text) => send('reply', { type: 'status', id, text }),
      onShow: (list) => send('reply', { type: 'list', id, list }),
    }).then((r) => send('reply', { type: 'done', id, ...r }));
  });
  // Her paintings: the usual one, plus one for each arm position if present.
  ipcMain.handle('art', () => {
    const ui = path.join(__dirname, '..', 'ui');
    const read = (name) => { try { return fs.readFileSync(path.join(ui, 'poses', `${name}.webp`)); } catch { return null; } };
    const strip = (name, length) => Array.from({ length }, (_, i) => read(`${name}_${String(i).padStart(2, '0')}`));
    const poses = [...strip('arms', 31), ...strip('glass', 13)], raised = strip('hand', 13);
    const base = read('base');
    const portraits = Object.fromEntries([...portraitPaths].map(([name, file]) => [name, fs.readFileSync(file)]));
    return base && [...poses, ...raised].every(Boolean) ? { base, poses, raised, portraits } : { base: fs.readFileSync(path.join(ui, 'cleo.png')), poses: null, portraits };
  });
  ipcMain.handle('settings:get', publicSettings);
  ipcMain.handle('settings:set', (_e, patch) => {
    if (MODELS[patch.model]) settings.model = patch.model;
    if (VOICES[patch.voice]) settings.voice = patch.voice;
    if (typeof patch.speech === 'boolean') settings.speech = patch.speech;
    if (Object.hasOwn(ENERGY, patch.energy ?? '')) settings.energy = patch.energy;
    if (typeof patch.wake === 'boolean') settings.wake = patch.wake;
    if (patch.volume >= 0 && patch.volume <= 1) settings.volume = Number(patch.volume);
    if (typeof patch.key === 'string' && patch.key.trim()) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is unavailable, so the key was not saved.');
      settings.openaiKey = safeStorage.encryptString(patch.key.trim()).toString('base64');
    }
    if (characters.includes(patch.character)) settings.character = patch.character;
    if (typeof patch.glasses === 'boolean') settings[glassesKey(settings.character)] = patch.glasses;
    tray.setToolTip(`${settings.character}  (Ctrl+Shift+Space)`);
    saveSettings();
    resize(patch.size);
    tray.setContextMenu(trayMenu());
    return publicSettings();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => win && summon());
  app.whenReady().then(() => {
    loadSettings();
    startBrain();
    wireIpc();
    createWindow();
    buildTray();
    startVoice();
    startEars();
    setInterval(trackCursor, 33);
    setInterval(stayOnTop, 200);
    if (!globalShortcut.register(HOTKEY, talk)) console.warn(`${HOTKEY} is already used by another app`);
  });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); tts?.kill(); ears?.kill(); explorer?.close(); folders?.close(); });
  app.on('window-all-closed', () => app.quit());
}
