const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { fileTools } = require('../src/tools/files');
const { Toolbox } = require('../src/tools');

function setup({ allow = true } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cleo-')));
  const root = path.join(base, 'drive'), secret = path.join(base, 'secret');
  const put = (p, days = 0) => {
    const f = path.join(root, p);
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'.repeat(2048));
    const t = new Date(Date.now() - days * 864e5); fs.utimesSync(f, t, t);
  };
  put('Programs/Playground/notes.txt'); put('Programs/Playground/run.bat'); put('Programs/Playground/tool.js');
  put('College/old report.pdf', 40); put('College/Semester 2/final report.pdf', 2); put('College/photo.jpg');
  put('Programs/node_modules/report/report.pdf'); put('.hidden/report.pdf');
  fs.mkdirSync(secret); fs.writeFileSync(path.join(secret, 'private.txt'), 'x');
  fs.symlinkSync(secret, path.join(root, 'link'), 'junction');
  const opened = [], asked = [], log = [];
  const files = fileTools({ places: { 'P drive': root }, nicknames: { 'P drive': ['my directory', 'personal directory'] }, openPath: async (p) => { opened.push(p); return ''; } });
  const box = new Toolbox({ tools: files.tools, approve: async (r) => { asked.push(r.detail); return allow; }, log: (e) => log.push(e) });
  const call = async (name, args = {}) => (await box.call(name, JSON.stringify(args))).result;
  const find = (a) => call('find', { name: null, kind: 'any', extension: null, inside: null, changed_within_days: null, sort: 'best_match', ...a });
  return { root, secret, files, box, call, find, opened, asked, log, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const run = (name, fn, opts) => test(name, async () => { const s = setup(opts); try { await fn(s); } finally { s.done(); } });

run('lists places, then folders, hiding hidden items', async ({ call, root }) => {
  assert.deepEqual((await call('list_folder', { path: null })).places, [{ name: 'P drive', path: root, also_called: ['my directory', 'personal directory'] }]);
  const r = await call('list_folder', { path: 'P drive' });
  assert.ok(r.items.includes('College\\') && !r.items.some((i) => i.startsWith('.')));
});
run('walks in, up and back like a browser', async ({ call, root, opened }) => {
  await call('open', { path: 'P drive' });
  await call('open', { path: 'programs' });
  await call('open', { path: 'play ground' });
  await call('open', { path: '..' });
  assert.equal(opened.at(-1), path.join(root, 'Programs'));
  assert.equal((await call('go_back')).opened, path.join(root, 'Programs', 'Playground'));
  assert.equal((await call('go_back')).opened, path.join(root, 'Programs'));
  assert.equal((await call('go_back')).opened, root);
  assert.match((await call('go_back')).error, /no earlier folder/);
});
run('knows the personal directory by its nicknames', async ({ call, root, opened }) => {
  for (const p of ['My directory', 'personal directory', 'my personal directory', 'the personal folder', 'personal drive', 'P drive', 'P:']) assert.ok((await call('open', { path: p })).opened === root || p === 'P:', p);
  assert.ok(opened.every((p) => p === root));
});
run('opening reports nothing to read out, but remembers the items', async ({ call, files, root }) => {
  assert.deepEqual(await call('open', { path: 'P drive' }), { opened: root });
  assert.match(files.state().last_shown_items[0], /^1\. .*College$/);
});
run('opens an item by its number on screen', async ({ call, root }) => {
  await call('list_folder', { path: 'P drive' });
  assert.equal((await call('open', { path: '2' })).opened, path.join(root, 'Programs'));
  assert.ok((await call('open', { path: '40' })).error);
});
run('uses the window already open and follows the user', async ({ root, secret }) => {
  const at = (...p) => path.join(root, ...p), opened = [];
  let win = null;
  const files = fileTools({ places: { 'P drive': root, College: at('Programs') }, openPath: async (p) => { opened.push(p); win = p; return ''; }, explorer: { where: async () => win, go: async (p) => (win ? ((win = p), true) : false) } });
  const box = new Toolbox({ tools: files.tools, approve: async () => true });
  const open = async (p, new_window = false) => { await files.sync(); return (await box.call('open', JSON.stringify({ path: p, new_window }))).result; };
  await open('P drive'); assert.deepEqual(opened, [root]); // no window yet, so it opens one
  await open('college'); assert.equal(win, at('College')); // the folder here beats the place of the same name
  await open('semester 2'); await open('..'); assert.equal(win, at('College'));
  win = at('Programs'); // the user clicked there
  await open('playground'); assert.equal(win, at('Programs', 'Playground'));
  await box.call('go_back', '{}'); assert.equal(win, at('Programs'));
  assert.equal(opened.length, 1);
  win = secret; await files.sync();
  assert.equal(files.state().current_folder, null);
  assert.ok(!JSON.stringify(files.state()).includes('secret'));
  await box.call('go_back', '{}'); assert.equal(win, at('Programs'));
  await open('P drive', true); assert.equal(opened.length, 2);
});
run('go_back does not open a window if she was only looking', async ({ call, opened }) => {
  await call('list_folder', { path: 'P drive' }); await call('list_folder', { path: 'College' });
  assert.ok((await call('go_back')).items.includes('College\\'));
  assert.equal(opened.length, 0);
});
run('cannot leave the allowed folders', async ({ call, root, secret, opened }) => {
  await call('list_folder', { path: 'P drive' });
  for (const p of ['..', '..\\secret', secret, 'C:\\Windows', 'C:', '\\\\server\\share', '\\\\?\\C:\\Windows', path.join(root, 'link'), path.join(root, 'link', 'private.txt'), path.join(root, 'College', 'photo.jpg:x.exe'), root + '-other']) {
    for (const tool of ['open', 'list_folder', 'get_info']) assert.ok((await call(tool, { path: p })).error, `${tool} ${p}`);
  }
  assert.equal(opened.length, 0);
});
run('find: names, misspellings, kinds, dates, newest', async ({ find, root }) => {
  const names = async (a) => (await find(a)).items.map((i) => path.relative(root, i.path));
  assert.deepEqual((await names({ name: 'playgruond', kind: 'folder' })), ['Programs\\Playground']);
  assert.deepEqual(await names({ name: 'report', extension: 'pdf', sort: 'newest' }), ['College\\Semester 2\\final report.pdf', 'College\\old report.pdf']);
  assert.deepEqual(await names({ extension: '.pdf', changed_within_days: 7 }), ['College\\Semester 2\\final report.pdf']);
  assert.deepEqual(await names({ kind: 'image' }), ['College\\photo.jpg']);
  assert.deepEqual(await names({ name: 'private' }), []);
});
run('get_info sizes files and folders', async ({ call, root }) => {
  assert.equal((await call('get_info', { path: path.join(root, 'College', 'photo.jpg') })).size, '2.0 KB');
  const f = await call('get_info', { path: path.join(root, 'College') });
  assert.equal(f.files, 3); assert.equal(f.size, '6.0 KB');
});
run('safe files open at once; anything runnable needs a yes', async ({ call, root, opened, asked }) => {
  const at = (n) => path.join(root, 'Programs', 'Playground', n);
  await call('open', { path: at('notes.txt') });
  assert.deepEqual([opened.length, asked.length], [1, 0]);
  await call('open', { path: at('run.bat') }); await call('open', { path: at('tool.js') });
  assert.deepEqual(asked, [at('run.bat'), at('tool.js')]);
  assert.equal(opened.length, 3);
});
run('a no is respected and logged', async ({ call, root, opened, log }) => {
  assert.equal((await call('open', { path: path.join(root, 'Programs', 'Playground', 'run.bat') })).opened, false);
  assert.equal(opened.length, 0);
  assert.ok(log.some((e) => e.approval === 'refused'));
}, { allow: false });
run('bad calls come back as errors, never crashes', async ({ box, call }) => {
  assert.match((await call('delete_everything')).error, /no tool/);
  assert.ok((await box.call('open', '{oops')).result.error);
});

test('whole drives: finds folders anywhere, the user\'s own first', async () => {
  const { Folders } = require('../src/tools/folders');
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cleo-'))), drive = path.join(base, 'd') + path.sep, own = path.join(drive, 'Me');
  for (const p of ['Me/Pictures/Screenshots', 'Windows/Screenshots', 'Games/Riot/Deep/Maps', 'Me/.config/tool', 'ProgramData/OnlyHere']) fs.mkdirSync(path.join(drive, p), { recursive: true });
  const folders = new Folders();
  try {
    for (const list of [null, folders]) { // by walking, and with the list
      const files = fileTools({ places: { Me: own, Pictures: path.join(own, 'Pictures') }, drives: async () => [drive], folders: list && { find: (n, i) => folders.find(n, i, [drive]) }, openPath: async () => '' });
      const box = new Toolbox({ tools: files.tools, approve: async () => true });
      const find = async (name, inside = null) => (await box.call('find', JSON.stringify({ name, kind: 'folder', extension: null, inside, changed_within_days: null, sort: 'best_match' }))).result;
      if (list) for (let i = 0; i < 50 && !(await folders.find('x', null, [drive]))?.ready; i++) await new Promise((r) => setTimeout(r, 50));
      const shots = await find('screenshots');
      assert.deepEqual(shots.items.map((i) => i.path), [path.join(own, 'Pictures', 'Screenshots')]); assert.equal(shots.also_in_system_folders, 1);
      assert.equal((await find('maps')).items[0].path, path.join(drive, 'Games', 'Riot', 'Deep', 'Maps'));
      assert.equal((await find('only here')).items[0].path, path.join(drive, 'ProgramData', 'OnlyHere'));
      assert.equal((await find('maps', own)).matches, 0);
      if (list) assert.equal((await find('tool')).items[0].path, path.join(own, '.config', 'tool'));
      fs.mkdirSync(path.join(drive, 'Games', 'Brand new'), { recursive: true });
      assert.equal((await find('brand new')).matches, 1); // made after the list was
      fs.rmSync(path.join(drive, 'Games', 'Brand new'), { recursive: true });
      assert.equal((await box.call('open', JSON.stringify({ path: 'Pictures\\Screenshots', new_window: false }))).result.opened, path.join(own, 'Pictures', 'Screenshots'));
    }
  } finally { folders.close(); fs.rmSync(base, { recursive: true, force: true }); }
});
