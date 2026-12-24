const test = require('node:test');
const assert = require('node:assert/strict');
const { WakeWord, NAME } = require('../ui/wake');

test('recognises her name at the start only', () => {
  for (const t of ['Cleo.', 'Hey Cleo, open it', 'Hey, Clio!', 'Hey Cleove.', 'cleo close this', 'Okay Cleo', 'Hey Leo, stop']) assert.ok(NAME.test(t), t);
  for (const t of ['Clear the table', 'Leo went home', 'I told Cleo about it', 'Cleopatra was a queen', 'Close the door', 'Hey Siri', '']) assert.ok(!NAME.test(t), t);
});

// Plays a script of [seconds, loud?] and answers each check with the next text.
async function play(script, answers) {
  const log = [];
  const w = new WakeWord({ check: async () => { log.push('check'); return answers.shift() ?? ''; }, onWake: () => log.push('wake'), onCommand: (t) => log.push(`do: ${t}`), onGiveUp: () => log.push('gave up') });
  for (const [seconds, loud] of script) {
    for (let i = 0; i < (seconds * 16000) / 1024; i++) { w.feed(Float32Array.from({ length: 1024 }, (_, k) => (loud === 'noise' ? Math.random() * .4 - .2 : loud ? .2 * Math.sin(k * .06) : .0005))); await null; await null; await null; }
  }
  await new Promise((r) => setImmediate(r));
  return log;
}
test('silence is never checked', async () => assert.deepEqual(await play([[10, false]], []), []));
test('typing and fan noise are never checked', async () => assert.deepEqual(await play([[1, false], [.5, 'noise'], [1, false], [6, 'noise'], [2, false]], []), []));
test('name and request in one breath', async () => assert.deepEqual(await play([[1, false], [1.5, true], [2, false]], ['Hey Cleo, open my directory.']), ['check', 'wake', 'do: open my directory.']));
test('name, pause, then the request', async () => assert.deepEqual(await play([[1, false], [.6, true], [1, false], [1, true], [2, false]], ['Hey Cleo.', 'Hey Cleo, go back.']), ['check', 'wake', 'check', 'do: go back.']));
test('a long request is heard to the end', async () => assert.deepEqual(await play([[1, false], [5, true], [2, false]], ['Cleo, open the', 'Cleo, open the college folder.']), ['check', 'wake', 'check', 'do: open the college folder.']));
test('name alone gives up after a while', async () => assert.deepEqual(await play([[1, false], [.6, true], [8, false]], ['Cleo.']), ['check', 'wake', 'gave up']));
test('other talk is ignored, with one check per phrase', async () => assert.deepEqual(await play([[1, false], [12, true], [1, false], [.8, true], [2, false]], ['So yesterday I went', 'Cleo, stop.']), ['check', 'check', 'wake', 'do: stop.']));
