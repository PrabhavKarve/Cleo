const test = require('node:test');
const assert = require('node:assert');
const { gestureTool } = require('../src/tools/gesture');

test('only Vexa jumps carry a generated quip and invalid text falls back', async () => {
  const played = [];
  let character = 'Vexa';
  const tool = gestureTool((...args) => { played.push(args); }, () => character);
  assert.deepEqual(tool.parameters.required, ['move', 'quip']);
  await tool.run({ move: 'jump', quip: '  Nice   try, gravity! ' });
  await tool.run({ move: 'jump', quip: '[surprised] Oops' });
  await tool.run({ move: 'toss_hair', quip: 'Not a jump' });
  character = 'Jinx';
  assert.deepEqual(tool.parameters.required, ['move']);
  await tool.run({ move: 'jump', quip: 'Wrong character' });
  assert.deepEqual(played, [['jump', 'Nice try, gravity!'], ['jump', ''], ['hair'], ['jump']]);
});

test('moves reach the character, and a note comes back when there is nothing to do', async () => {
  const played = [];
  const tool = gestureTool((name) => { played.push(name); return name === 'smaller' ? 'Already the smallest size.' : null; });
  assert.deepEqual(await tool.run({ move: 'take_off_glasses' }), { result: { done: 'take_off_glasses' } });
  assert.deepEqual(await tool.run({ move: 'get_smaller' }), { result: { note: 'Already the smallest size.' } });
  assert.deepEqual(played, ['glasses_off', 'smaller']);
  await assert.rejects(tool.run({ move: 'constructor' }));
});
