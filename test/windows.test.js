const test = require('node:test');
const assert = require('node:assert/strict');
const { windowTools } = require('../src/tools/windows');
const { Toolbox } = require('../src/tools');

function setup({ allow = true, stubborn = false } = {}) {
  const win = (hwnd, exe, title, more) => ({ hwnd, pid: hwnd * 10, app: exe, exe, title, minimized: false, overlay: false, tabs: 0, ...more });
  let open = [win(1, 'Taskmgr', 'Overlay', { overlay: true }), win(2, 'explorer', 'Programs', { tabs: 1 }), win(3, 'chrome', 'Bank - Google Chrome'), win(4, 'notepad', 'todo.txt', { minimized: true })];
  const did = [], asked = [];
  const desktop = {
    list: async () => open.map((w) => ({ ...w })),
    act: async (hwnd, pid, action) => {
      const there = open.some((w) => w.hwnd === hwnd && w.pid === pid);
      if (there && action !== 'check') { did.push(`${action} ${hwnd}`); if (action === 'close' && !stubborn) open = open.filter((w) => w.hwnd !== hwnd); }
      return { ok: there, open: there };
    },
  };
  const w = windowTools({ desktop, wait: 250 });
  const box = new Toolbox({ tools: w.tools, approve: async (r) => { asked.push(r.title); return allow; } });
  return { w, did, asked, set: (o) => { open = o; }, get: () => open, call: async (n, a = {}, said = '') => (await box.call(n, JSON.stringify(a), { said })).result };
}

test('the front window skips overlays, and "close" closes it', async () => {
  const s = setup(); await s.w.sync();
  assert.equal(s.w.state().front_window.title, 'Programs');
  assert.deepEqual(await s.call('control_window', { action: 'close', window: null }), { done: 'closed' });
  assert.deepEqual([s.did, s.asked], [['close 2'], []]);
});
test('acts on what was in front when the user spoke, even if that changes', async () => {
  const s = setup(); await s.w.sync();
  s.set([...s.get()].reverse());
  await s.call('control_window', { action: 'minimize', window: null });
  assert.deepEqual(s.did, ['minimize 2']);
});
test('browsers, and Explorer with several tabs, need a yes', async () => {
  const s = setup({ allow: false }); await s.w.sync();
  const { windows } = await s.call('list_windows');
  assert.equal((await s.call('control_window', { action: 'close', window: windows.find((x) => x.app === 'chrome').id })).closed, false);
  s.get()[1].tabs = 3; await s.w.sync();
  await s.call('control_window', { action: 'close', window: null });
  assert.equal(s.asked.length, 2); assert.equal(s.did.length, 0);
});
test('what the user said decides, not what the model picked', async () => {
  const closes = async (said, app) => { // true if it closed without asking
    const s = setup({ allow: false }); await s.w.sync();
    const { windows } = await s.call('list_windows');
    await s.call('control_window', { action: 'close', window: windows.find((x) => x.app === app).id }, said);
    assert.equal(s.did.length + s.asked.length, 1, said);
    return s.did.length === 1;
  };
  for (const said of ['Close', 'close this window please', 'Cleo, can you close it?', "close that and open my documents", 'Close the programs window', 'close explorer']) assert.ok(await closes(said, 'explorer'), said);
  for (const said of ['Close Photoshop', 'close photoshop please', 'close it', 'close everything']) assert.ok(!(await closes(said, 'notepad')), said);
  for (const said of ['Close Notepad', 'close note pad', 'close the todo file']) assert.ok(await closes(said, 'notepad'), said);
  assert.ok(!(await closes('Close Photoshop', 'explorer')));
});
test('does not minimise the front window in place of a missing app', async () => {
  const s = setup(); await s.w.sync();
  assert.match((await s.call('control_window', { action: 'minimize', window: null }, 'minimize Excel')).error, /not what the user named/);
  const { windows } = await s.call('list_windows');
  const id = (app) => windows.find((x) => x.app === app).id;
  assert.ok((await s.call('control_window', { action: 'minimize', window: id('chrome') }, 'minimize Excel')).error);
  assert.equal(s.did.length, 0);
  await s.call('control_window', { action: 'minimize', window: id('chrome') }, 'minimize my browser');
  await s.call('control_window', { action: 'switch_to', window: id('notepad') }, 'go to notepad');
  assert.equal(s.did.length, 2);
});
test('says so when a window stays open to ask about saving', async () => {
  const s = setup({ stubborn: true }); await s.w.sync();
  assert.match((await s.call('control_window', { action: 'close', window: null })).reason, /still open/);
});
test('unknown windows and an empty desktop are errors', async () => {
  const s = setup(); await s.w.sync();
  assert.match((await s.call('control_window', { action: 'close', window: 99 })).error, /No such window/);
  s.set([]); await s.w.sync();
  assert.equal(s.w.state().front_window, null);
  assert.match((await s.call('control_window', { action: 'close', window: null })).error, /No window/);
});
test('private titles are not passed on', async () => {
  const s = setup(); s.set([{ hwnd: 9, pid: 9, app: 'Microsoft Edge', exe: 'msedge', title: 'Secret - [InPrivate]', tabs: 0 }]); await s.w.sync();
  assert.equal(s.w.state().front_window.title, '(private)');
});
