const test = require('node:test');
const assert = require('node:assert');
const { gestureTool } = require('../src/tools/gesture');

test('moves reach the character, and a note comes back when there is nothing to do', async () => {
  const played = [];
  const tool = gestureTool((name) => { played.push(name); return name === 'smaller' ? 'Already the smallest size.' : null; });
  assert.deepEqual(await tool.run({ move: 'take_off_glasses' }), { result: { done: 'take_off_glasses' } });
  assert.deepEqual(await tool.run({ move: 'get_smaller' }), { result: { note: 'Already the smallest size.' } });
  assert.deepEqual(played, ['glasses_off', 'smaller']);
  await assert.rejects(tool.run({ move: 'constructor' }));
});
