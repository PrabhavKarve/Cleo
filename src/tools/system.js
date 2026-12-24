// Screenshots, opening a few well-known apps, and closing everything (then
// shutting down). Nothing is ever forced: Office files are saved, windows are
// closed as if by their X, and if any app still wants an answer she stops there.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const pause = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done);
});
const SYSTEM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const APPS = { chrome: { label: 'Chrome', exe: 'chrome' }, notepad: { label: 'Notepad', exe: 'notepad' }, word: { label: 'Word', exe: 'winword' } };
// Checked against the user's own words, so no file or window name can cause this.
const SHUT_DOWN = /\b(shut|shutting|turn|turning|switch|power|powering)\b.{0,40}\b(down|off)\b|\bshutdown\b/i;
const CLOSE_ALL = /\b(all|every\w*)\b/i;
const NOT = /\b(don'?t|do not|never|without)\b/i;

// ---------- the real thing ----------
function findApp(exe) { // where Windows says the app is installed
  if (exe === 'notepad') return Promise.resolve(path.join(SYSTEM, 'notepad.exe'));
  const ask = (root) => new Promise((resolve) => execFile(path.join(SYSTEM, 'reg.exe'),
    ['query', `${root}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${exe}.exe`, '/ve'], { windowsHide: true },
    (err, out) => resolve(err ? null : /REG_\w+\s+"?(.+?\.exe)"?\s*$/im.exec(out)?.[1] || null)));
  return ask('HKCU').then((p) => p || ask('HKLM')).then((p) => (p && fs.existsSync(p) ? p : null));
}
async function launch(exe) {
  const file = await findApp(exe);
  if (!file) return false;
  return new Promise((resolve) => {
    const child = spawn(file, [], { detached: true, stdio: 'ignore' });
    child.on('error', () => resolve(false)).on('spawn', () => { child.unref(); resolve(true); });
  });
}
// Saves open Word, Excel and PowerPoint files. Untitled ones go into folder.
function saveOffice(folder) {
  return new Promise((resolve) => execFile(path.join(SYSTEM, 'WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'save-office.ps1'), folder],
    { windowsHide: true, timeout: 60000 }, (err, out) => {
      try { resolve(JSON.parse(Buffer.from(out.trim(), 'base64').toString('utf8'))); } catch { resolve(null); }
    }));
}
// "/t 0" matters: any longer delay makes Windows force apps to close.
const shutDown = () => new Promise((resolve) => execFile(path.join(SYSTEM, 'shutdown.exe'), ['/s', '/t', '0'], { windowsHide: true }, (err) => resolve(!err)));

// ---------- tools ----------
// capture() -> paths of the saved pictures; desktop as in windows.js
function systemTools({ desktop, capture, openPath, saveFolder, start = launch, save = saveOffice, off = shutDown, patience = 10000, countdown = 20 }) {
  const list = async () => {
    const all = await desktop.list();
    if (!all) throw new Error('Windows did not answer, so nothing more was done.');
    return all;
  };
  const names = (windows) => [...new Set(windows.map((w) => w.app))];

  const tools = [
    {
      name: 'take_screenshot',
      description: 'Save a picture of the entire screen in Pictures\\Screenshots. You cannot see the picture yourself.',
      parameters: { type: 'object', additionalProperties: false, required: ['open_after'], properties: { open_after: { type: 'boolean', description: 'True only if the user also wants to look at it now.' } } },
      status: () => 'Taking a screenshot…',
      async run({ open_after: open }) {
        const files = await capture();
        if (!files.length) throw new Error('The screen could not be captured.');
        if (open) await openPath(files[0]);
        return { result: { saved: files.map((f) => path.basename(f)), folder: 'Pictures\\Screenshots' } };
      },
    },
    {
      name: 'open_app',
      description: 'Start Chrome, Notepad or Word.',
      parameters: { type: 'object', additionalProperties: false, required: ['app'], properties: { app: { type: 'string', enum: Object.keys(APPS) } } },
      status: ({ app }) => `Opening ${APPS[app]?.label || 'it'}…`,
      async run({ app }, { signal }) {
        if (!Object.hasOwn(APPS, app)) throw new Error('She can only start Chrome, Notepad and Word.');
        const { label, exe } = APPS[app], before = new Set((await list()).map((w) => w.hwnd));
        if (!(await start(exe))) throw new Error(`${label} does not seem to be installed.`);
        for (const end = Date.now() + patience; Date.now() < end && !signal?.aborted;) { // bring its window forward once it appears
          await pause(200, signal);
          const w = ((await desktop.list()) || []).find((x) => x.exe.toLowerCase() === exe && !before.has(x.hwnd));
          if (w) { await desktop.act(w.hwnd, w.pid, 'switch_to'); return { result: { opened: label }, show: null }; }
        }
        return { result: { started: label, note: 'Its window has not appeared yet.' }, show: null };
      },
    },
    {
      name: 'close_everything',
      description: 'Save open Office files, close every window and, if asked, shut the computer down. Use only when the user asks to close everything or to shut down. The user is asked to confirm, and it stops by itself if an app needs an answer.',
      parameters: { type: 'object', additionalProperties: false, required: ['shut_down'], properties: { shut_down: { type: 'boolean', description: 'True only if the user asked to shut down or turn off the computer.' } } },
      status: () => 'Checking what is open…',
      async run({ shut_down: shut }, { approve, signal, said = '', onStatus = () => {} }) {
        if (NOT.test(said) || !(SHUT_DOWN.test(said) || (!shut && CLOSE_ALL.test(said)))) throw new Error(`The user did not clearly ask to ${shut ? 'shut down' : 'close everything'}. Ask them.`);
        const open = await list(), apps = names(open);
        if (!open.length && !shut) return { result: { note: 'Nothing is open.' } };
        const ok = await approve({
          title: shut ? 'Close everything and shut down?' : 'Close everything?',
          detail: apps.length ? `Open now: ${apps.join(', ')}` : 'No windows are open.',
          say: shut ? "I'll save your Office files, close everything and shut down. Should I do it?" : "I'll save your Office files and close every window. Should I do it?",
          verb: 'do',
        });
        if (!ok) return { result: { done: false, reason: 'You asked the user and they said no. Just acknowledge it briefly.' } };

        onStatus('Saving your files…');
        const saved = await save(saveFolder);
        const report = { ...(saved?.saved.length && { saved: saved.saved }), ...(saved?.untitled && { untitled_files_are_in: 'Documents\\Saved by Cleo' }) };
        if (signal?.aborted) return { result: { stopped: true } };
        if (!saved || saved.failed.length) return { result: { ...report, done: false, could_not_save: saved?.failed || 'Office did not answer', reason: 'Nothing was closed. Tell the user what could not be saved.' } };

        onStatus('Closing windows…');
        let left = await list();
        for (const w of left) { if (signal?.aborted) return { result: { stopped: true } }; await desktop.act(w.hwnd, w.pid, 'close'); }
        const blocking = async () => (await list()).filter((w) => !w.overlay); // always-on-top gadgets may stay
        for (const end = Date.now() + patience; ; ) {
          left = await blocking();
          if (!left.length || Date.now() > end || signal?.aborted) break;
          await pause(300, signal);
        }
        if (signal?.aborted) return { result: { stopped: true } };
        if (left.length) return { result: { ...report, done: false, still_open: names(left), reason: `These probably need an answer from the user, such as whether to save.${shut ? ' The computer was not shut down.' : ''}` } };
        if (!shut) return { result: { ...report, done: true }, show: null };

        for (let s = countdown; s > 0; s--) { // stopping her in any way cancels it
          onStatus(`Shutting down in ${s}… press Stop to cancel`);
          await pause(1000, signal);
          if (signal?.aborted) return { result: { stopped: true } };
        }
        if ((left = await blocking()).length) return { result: { ...report, done: false, still_open: names(left), reason: 'Something was opened during the countdown, so the computer was not shut down.' } };
        if (signal?.aborted) return { result: { stopped: true } };
        if (!(await off())) throw new Error('Windows refused to shut down.');
        return { result: { ...report, done: true, shutting_down: true } };
      },
    },
  ];
  return { tools };
}

module.exports = { systemTools, saveOffice, findApp, launch };
