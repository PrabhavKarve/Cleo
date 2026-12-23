const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, safeStorage, screen, session, shell, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const { Brain, MODELS, DEFAULT_MODEL } = require('./brain');

// .env may sit in this folder or the one above it. Existing variables win.
for (const dir of ['..', '../..']) {
  try { process.loadEnvFile(path.join(__dirname, dir, '.env')); } catch { /* no .env here */ }
}

// Only the character scales; text and buttons stay readable at every size.
const SIZES = { small: { label: 'Small', scale: .48 }, medium: { label: 'Medium', scale: .62 }, large: { label: 'Large', scale: 1 } };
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

let settings;
function loadSettings() {
  settings = { model: DEFAULT_MODEL, voice: 'af_bella', speech: true, size: 'medium', corner: null, openaiKey: null, ...readJson('settings.json', {}) };
  if (!MODELS[settings.model]) settings.model = DEFAULT_MODEL;
  if (!VOICES[settings.voice]) settings.voice = 'af_bella';
  if (!SIZES[settings.size]) settings.size = 'medium';
  delete settings.position; // replaced by corner
}
const saveSettings = () => writeJson('settings.json', settings);
function apiKey() {
  if (!settings.openaiKey) return null;
  try { return safeStorage.decryptString(Buffer.from(settings.openaiKey, 'base64')); } catch { return null; }
}
// The key itself never goes to the UI, only whether one exists.
const publicSettings = () => ({
  model: settings.model, voice: settings.voice, speech: settings.speech, size: settings.size, layout: layout(),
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

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'ui', 'tray.png')));
  tray.setToolTip('Cleo  (Ctrl+Shift+Space)');
  tray.on('click', toggle);
  tray.setContextMenu(trayMenu());
}

function trayMenu() {
  const autostart = { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] };
  return Menu.buildFromTemplate([
    { label: 'Talk to Cleo', accelerator: HOTKEY, click: talk },
    { label: 'Show / hide', click: toggle },
    { label: 'Back to corner', click: () => { settings.corner = null; saveSettings(); win.setBounds(placement()); } },
    { label: 'Size', submenu: Object.entries(SIZES).map(([key, { label }]) => ({ label, type: 'radio', checked: settings.size === key, click: () => resize(key) })) },
    { type: 'separator' },
    { label: 'Settings', click: () => { summon(); send('open-settings'); } },
    { label: 'Forget our conversation', click: () => { brain.reset(); send('cleared'); } },
    {
      label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings(autostart).openAtLogin,
      click: (item) => app.setLoginItemSettings({ ...autostart, openAtLogin: item.checked }),
    },
    { type: 'separator' },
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
  ipcMain.on('transcribe', (_e, { id, samples }) => {
    startEars();
    ears.postMessage({ type: 'transcribe', id, samples });
    brain.warm({ model: settings.model, apiKey: apiKey() });
  });
  ipcMain.on('hush', () => tts?.postMessage({ type: 'cancel' }));
  ipcMain.on('stop', () => brain.stop());
  ipcMain.on('ask', (_e, { id, text }) => {
    brain.ask(String(text), {
      model: settings.model, apiKey: apiKey(),
      onText: (delta) => send('reply', { type: 'delta', id, delta }),
    }).then((r) => send('reply', { type: 'done', id, ...r }));
  });
  ipcMain.handle('art', () => fs.readFileSync(path.join(__dirname, '..', 'ui', 'cleo.png')));
  ipcMain.handle('settings:get', publicSettings);
  ipcMain.handle('settings:set', (_e, patch) => {
    if (MODELS[patch.model]) settings.model = patch.model;
    if (VOICES[patch.voice]) settings.voice = patch.voice;
    if (typeof patch.speech === 'boolean') settings.speech = patch.speech;
    if (typeof patch.key === 'string' && patch.key.trim()) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is unavailable, so the key was not saved.');
      settings.openaiKey = safeStorage.encryptString(patch.key.trim()).toString('base64');
    }
    saveSettings();
    resize(patch.size);
    return publicSettings();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => win && summon());
  app.whenReady().then(() => {
    loadSettings();
    brain = new Brain({ load: () => readJson('memory.json', []), save: (h) => writeJson('memory.json', h) });
    wireIpc();
    createWindow();
    buildTray();
    startVoice();
    startEars();
    setInterval(trackCursor, 33);
    if (!globalShortcut.register(HOTKEY, talk)) console.warn(`${HOTKEY} is already used by another app`);
  });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); tts?.kill(); ears?.kill(); });
  app.on('window-all-closed', () => app.quit());
}
