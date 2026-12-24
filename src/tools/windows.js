// Knowing which window is in front, and closing, minimising or switching windows.
// She learns only each window's app and title, never what is inside it.

// Closing these can lose more than one thing, so she asks first.
const TABS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc', 'zen']);
const RUNNING = new Set(['windowsterminal', 'cmd', 'powershell', 'pwsh', 'conhost', 'openconsole', 'mintty', 'code', 'cursor', 'windsurf', 'devenv', 'idea64', 'pycharm64']);
const PRIVATE_APP = /1password|bitwarden|keepass|lastpass|dashlane|protonpass/i;
const PRIVATE_TITLE = /inprivate|incognito|private browsing/i;
const DONE = { close: 'closed', minimize: 'minimized', maximize: 'maximized', restore: 'restored', switch_to: 'in front' };

// Does this window fit what the user actually said? Checked here because the
// model, asked to close an app that isn't open, may pick some other window.
const split = (s) => s.toLowerCase().normalize('NFKD').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const FILLER = new Set(split(`close shut quit exit kill dismiss minimize minimise maximize maximise restore hide switch bring go to down up out of off back front
  this that it its the a an my me one now please just can could would will you for i want need lets let us hey hi ok okay yes yeah no cleo clio leo jinx jinks vexa veksa
  current open opened window windows tab tabs app application program file document screen here thing is in on top again too also microsoft google adobe`));
// The words that name something, from the part of the sentence about the action.
function namedIn(said, verb) {
  const parts = said.split(/[,.;!?]|\b(?:and|then)\b/i);
  return split(parts.find((x) => verb.test(x)) || said).filter((x) => !FILLER.has(x));
}
// Everyday words for a kind of app, so "minimize my browser" fits Chrome.
function kind(exe) {
  if (TABS.has(exe)) return 'browser internet web';
  if (/^(windowsterminal|cmd|powershell|pwsh|conhost|openconsole|mintty)$/.test(exe)) return 'terminal console command prompt';
  if (RUNNING.has(exe)) return 'code editor vscode vs';
  return exe === 'explorer' ? 'file explorer folder directory' : '';
}
function fits(want, w) {
  const have = split(`${w.app} ${w.exe} ${w.title} ${kind(w.exe.toLowerCase())}`), phrase = want.join('');
  return want.every((x) => have.some((h) => h.startsWith(x))) || (phrase.length > 3 && have.join('').includes(phrase));
}
const VERB = { close: /clos|shut|quit|exit|kill|dismiss/i, minimize: /minimi|hide/i, maximize: /maximi|full/i, restore: /restor/i, switch_to: /switch|bring|go/i };

// desktop: list() -> windows front to back; act(hwnd, pid, action) -> { ok, open }
function windowTools({ desktop, wait = 1500 }) {
  const ids = new Map(); // "hwnd:pid" -> the short number the model uses
  let known = new Map(); // number -> window
  let top = null;        // what was in front when the user spoke

  const label = (w) => ({
    id: w.id, app: w.app,
    title: PRIVATE_APP.test(w.app + w.exe) || PRIVATE_TITLE.test(w.title) ? '(private)' : w.title.slice(0, 120),
    ...(w.minimized && { minimized: true }),
  });
  async function look() {
    const list = (await desktop.list()) || [];
    for (const w of list) {
      const key = `${w.hwnd}:${w.pid}`;
      if (!ids.has(key)) ids.set(key, ids.size + 1);
      w.id = ids.get(key);
    }
    known = new Map(list.map((w) => [w.id, w]));
    return list;
  }

  const tools = [
    {
      name: 'list_windows',
      description: 'List the open windows (id, app and title), front to back. Use when the user means a window other than the one in front, or asks what is open.',
      parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
      status: () => 'Checking your windows…',
      async run() { return { result: { windows: (await look()).map(label) } }; },
    },
    {
      name: 'control_window',
      description: 'Close, minimize, maximize, restore or switch to one window. Works on whole windows, not single browser tabs.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['action', 'window'],
        properties: {
          action: { type: 'string', enum: Object.keys(DONE) },
          window: { type: ['integer', 'null'], description: 'The id from front_window or list_windows. Null for the window in front.' },
        },
      },
      status: (a) => ({ close: 'Closing…', minimize: 'Minimizing…', maximize: 'Maximizing…', restore: 'Restoring…', switch_to: 'Switching…' }[a.action] || 'Working…'),
      async run({ action, window: id }, { approve, signal, said = '' }) {
        if (!DONE[action]) throw new Error('Unknown action.');
        const w = id == null ? top : known.get(id) || (top?.id === id ? top : null);
        if (!w) throw new Error(id == null ? 'No window is in front.' : 'No such window. Use list_windows.');
        const want = namedIn(said, VERB[action]);
        const mismatch = want.length ? !fits(want, w) : w !== top && w.id !== top?.id; // "close this" can only be the one in front
        if (want.length && mismatch && action !== 'close') throw new Error(`That window is ${w.app}, which is not what the user named. Pick the right one from list_windows, or say it isn't open.`);
        const exe = w.exe.toLowerCase();
        if (action === 'close') {
          const why = mismatch ? `I'm not sure you mean ${w.app}.` : TABS.has(exe) || w.tabs > 1 ? 'That closes every tab in that window.' : RUNNING.has(exe) ? 'Anything still running in there will stop.' : null;
          if (why && !(await approve({ title: `Close ${w.app}?`, detail: w.title, say: `${why} Should I close it?`, verb: 'close' }))) {
            return { result: { closed: false, reason: 'You asked the user and they said no. Just acknowledge it briefly.' } };
          }
        }
        const r = await desktop.act(w.hwnd, w.pid, action);
        if (!r) throw new Error('Windows did not answer.');
        if (!r.open) { if (action === 'close') return { result: { done: 'closed' }, show: null }; throw new Error('That window is already gone.'); }
        if (!r.ok) throw new Error('Windows refused. That app may be running as administrator.');
        if (action !== 'close') return { result: { done: DONE[action] }, show: null };
        for (const end = Date.now() + wait; Date.now() < end && !signal?.aborted;) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (!(await desktop.act(w.hwnd, w.pid, 'check'))?.open) return { result: { done: 'closed' }, show: null };
        }
        return { result: { closed: false, reason: 'It is still open. It is probably asking whether to save something, so the user should look at it.' } };
      },
    },
  ];

  return {
    tools,
    async sync() { top = (await look()).find((w) => !w.minimized && !w.overlay) || null; },
    state: () => ({ front_window: top && label(top) }),
  };
}

module.exports = { windowTools };
