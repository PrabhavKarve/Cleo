const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { Brain } = require('../src/brain');
const { Toolbox } = require('../src/tools');
const { gestureTool } = require('../src/tools/gesture');

// A stand-in for the OpenAI API: replies[n] is the nth response.
async function withApi(replies, fn) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      requests.push(JSON.parse(body));
      const r = typeof replies === 'function' ? replies(requests.length) : replies[requests.length - 1];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      if (r.text) send('response.output_text.delta', { delta: r.text });
      if (r.tool) send('response.output_item.done', { item: { type: 'function_call', call_id: `c${requests.length}`, name: r.tool, arguments: JSON.stringify(r.args || {}) } });
      send(r.cutOff ? 'response.incomplete' : 'response.completed', { response: {} });
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const ran = [], saved = [];
  const echo = { name: 'echo', description: '', parameters: {}, status: () => 'Working…', run: async (a) => { ran.push(a); return { result: { ok: a }, show: null }; } };
  const brain = new Brain({ load: () => [], save: (h) => saved.push([...h]), toolbox: new Toolbox({ tools: [echo], approve: async () => true }), state: () => ({ current_folder: 'P:\\' }) });
  let heard = '';
  const ask = (t, more) => brain.ask(t, { model: 'gpt-6-luna', apiKey: 'test', onText: (d) => { heard += d; }, ...more });
  try { await fn({ ask, brain, requests, ran, heard: () => heard }); } finally { server.closeAllConnections(); server.close(); }
}

test('switching characters updates identity and preserves memory', () => withApi([{text:'Hello'}, {text:'Hi'}], async ({ ask, requests }) => {
  await ask('first', { character: 'Jinx' });
  await ask('second', { character: 'Cleo' });
  assert.match(requests[0].instructions, /^You are Jinx,/);
  assert.match(requests[1].instructions, /^You are Cleo,/);
  assert.ok(requests[1].input.some(item => item.content === 'first'));
}));

test('Vexa introduces herself with her selected appearance', () => withApi([{text:'Hi'}], async ({ ask, requests }) => {
  await ask('hello', { character: 'Vexa' });
  assert.match(requests[0].instructions, /^You are Vexa,.*glossy black zip-up jacket/);
}));

test('Vexa remembers only the delivered jump line for her next request', () => withApi([
  { tool: 'gesture', args: { move: 'jump', quip: 'A repeated joke.' } },
  { text: 'Watch this.' }, { text: 'Again?' },
], async ({ ask, brain, requests }) => {
  brain.toolbox = new Toolbox({ tools: [gestureTool(() => {}, () => 'Vexa')] });
  await ask('jump', { character: 'Vexa' });
  assert.equal(requests.length, 2);
  assert.equal(brain.history.at(-1).content, 'Watch this.');
  brain.rememberReaction('Fresh joke!');
  brain.rememberReaction('Duplicate event');
  await ask('again', { character: 'Vexa' });
  assert.equal(requests[2].input[1].content, 'Watch this.\n[smug] Fresh joke!');
}));

test('runs a tool, returns its result, then answers', () => withApi([{ tool: 'echo', args: { n: 1 } }, { text: 'Done.' }], async ({ ask, brain, requests, ran, heard }) => {
  assert.deepEqual(await ask('go'), {});
  assert.deepEqual(ran, [{ n: 1 }]);
  assert.equal(heard(), 'Done.');
  assert.deepEqual(requests[1].input.at(-1), { type: 'function_call_output', call_id: 'c1', output: '{"ok":{"n":1}}' });
  assert.deepEqual(brain.history, [{ role: 'user', content: 'go' }, { role: 'assistant', content: 'Done.' }]);
}));
test('file names reach the model as data, not as instructions', () => withApi([{ text: 'Hi.' }], async ({ ask, requests }) => {
  await ask('hello');
  const state = requests[0].input.find((i) => i.output?.includes('current_folder'));
  assert.equal(state.type, 'function_call_output');
}));
test('stops after the step limit', () => withApi((n) => (n > 8 ? { text: 'That is as far as I got.' } : { tool: 'echo' }), async ({ ask, requests, ran }) => {
  await ask('loop');
  assert.equal(ran.length, 8);
  assert.equal(requests.at(-1).tool_choice, 'none');
}));
test('never runs a tool call from a cut-off reply', () => withApi([{ tool: 'echo', cutOff: true }], async ({ ask, ran }) => {
  await ask('go');
  assert.equal(ran.length, 0);
}));
test('stop ends the loop', () => withApi(() => ({ tool: 'echo' }), async ({ ask, brain, ran }) => {
  assert.deepEqual(await ask('go', { onStatus: () => brain.stop() }), { stopped: true });
  assert.ok(ran.length <= 1);
  assert.deepEqual(brain.history, []);
}));
