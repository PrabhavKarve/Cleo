const test = require('node:test');
const assert = require('node:assert/strict');
const { systemTools } = require('../src/tools/system');
const { Toolbox } = require('../src/tools');

function setup({ allow = true, stubborn = [], saved = { saved: ['Essay.docx'], failed: [], untitled: false }, countdown = 0, open: apps = ['chrome', 'winword'], silent = false } = {}) {
  let open = apps.map((exe, i) => ({ hwnd: i + 1, pid: 10 + i, app: exe, exe, title: exe, overlay: exe === 'gadget' }));
  const did = [], asked = [], status = [];
  const desktop = {
    list: async () => (silent ? null : [...open]),
    act: async (hwnd, pid, action) => { const w = open.find((x) => x.hwnd === hwnd); did.push(`${action} ${w.exe}`); if (action === 'close' && !stubborn.includes(w.exe) && !w.overlay) open = open.filter((x) => x !== w); return { ok: true, open: true }; },
  };
  const s = systemTools({
    desktop, saveFolder: 'X', patience: 500, countdown, openPath: async (p) => did.push(`view ${p}`), capture: async () => ['C:\\P\\shot.png'],
    start: async (exe) => { did.push(`start ${exe}`); if (exe === 'chrome') return false; open.unshift({ hwnd: 99, pid: 99, app: exe, exe, title: exe }); return true; },
    save: async () => { did.push('save'); return saved; }, off: async () => { did.push('OFF'); return true; },
  });
  const box = new Toolbox({ tools: s.tools, approve: async (r) => { asked.push(r); return allow; } });
  return { did, asked, status, add: (w) => open.push(w), call: async (n, a, said = '', signal) => (await box.call(n, JSON.stringify(a), { said, signal, onStatus: (t) => status.push(t) })).result };
}
const OFF = [{ shut_down: true }, 'close all and shut down'];

test('saves, then closes, then shuts down', async () => {
  const s = setup();
  const r = await s.call('close_everything', ...OFF);
  assert.equal(r.shutting_down, true); assert.deepEqual(r.saved, ['Essay.docx']);
  assert.deepEqual(s.did, ['save', 'close chrome', 'close winword', 'OFF']); assert.equal(s.asked.length, 1);
});
test('no means nothing happens', async () => {
  const s = setup({ allow: false });
  assert.equal((await s.call('close_everything', ...OFF)).done, false); assert.deepEqual(s.did, []);
});
test('a file that cannot be saved keeps everything open', async () => {
  for (const saved of [{ saved: [], failed: ['Taxes.xlsx'], untitled: false }, null]) {
    const s = setup({ saved });
    assert.equal((await s.call('close_everything', ...OFF)).done, false); assert.deepEqual(s.did, ['save']);
  }
});
test('an app that asks something stops the shutdown; gadgets do not', async () => {
  const s = setup({ stubborn: ['winword'] });
  assert.deepEqual((await s.call('close_everything', ...OFF)).still_open, ['winword']); assert.ok(!s.did.includes('OFF'));
  const g = setup({ open: ['gadget'] });
  assert.equal((await g.call('close_everything', ...OFF)).shutting_down, true);
});
test('no answer from Windows is not taken as "nothing is open"', async () => {
  const s = setup({ silent: true });
  assert.match((await s.call('close_everything', ...OFF)).error, /did not answer/); assert.deepEqual(s.did, []);
});
test('stopping, or opening something, during the countdown cancels it', async () => {
  const s = setup({ countdown: 3 }), stop = new AbortController();
  setTimeout(() => stop.abort(), 900);
  assert.equal((await s.call('close_everything', ...OFF, stop.signal)).stopped, true);
  assert.ok(!s.did.includes('OFF')); assert.match(s.status.at(-1), /Shutting down in/);
  const o = setup({ countdown: 1 }); setTimeout(() => o.add({ hwnd: 7, pid: 7, app: 'Notepad', exe: 'notepad' }), 600);
  assert.equal((await o.call('close_everything', ...OFF)).done, false); assert.ok(!o.did.includes('OFF'));
});
test('only the user\'s own words can start it', async () => {
  for (const said of ['', 'open the shut folder', 'close chrome', "don't shut down", 'close all windows']) {
    const s = setup(); assert.ok((await s.call('close_everything', { shut_down: true }, said)).error, said); assert.deepEqual([s.did, s.asked], [[], []]);
  }
  for (const said of ['shut down', 'Shut the computer down', 'turn off my PC', 'power off', 'save everything and shutdown']) {
    const s = setup(); assert.equal((await s.call('close_everything', { shut_down: true }, said)).shutting_down, true, said);
  }
  const s = setup(); assert.equal((await s.call('close_everything', { shut_down: false }, 'close everything')).done, true); assert.ok(!s.did.includes('OFF'));
});
test('opens apps, brings them forward, and says when one is missing', async () => {
  const s = setup();
  assert.deepEqual(await s.call('open_app', { app: 'notepad' }), { opened: 'Notepad' }); assert.deepEqual(s.did, ['start notepad', 'switch_to notepad']);
  assert.match((await s.call('open_app', { app: 'chrome' })).error, /installed/);
  assert.ok((await s.call('open_app', { app: 'cmd' })).error); assert.ok(!s.did.includes('start cmd'));
});
test('a screenshot opens only on request', async () => {
  const s = setup();
  assert.deepEqual((await s.call('take_screenshot', { open_after: false })).saved, ['shot.png']); assert.deepEqual(s.did, []);
  await s.call('take_screenshot', { open_after: true }); assert.deepEqual(s.did, ['view C:\\P\\shot.png']);
});
