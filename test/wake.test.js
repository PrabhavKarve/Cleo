const test = require('node:test');
const assert = require('node:assert/strict');
const { WakeWord, NAME, JINX, VEXA } = require('../ui/wake');

test('recognises her name at the start only', () => {
  for (const t of ['Cleo.', 'Hey Cleo, open it', 'Hey, Clio!', 'Hey Cleove.', 'cleo close this', 'Okay Cleo', 'Hey Leo, stop']) assert.ok(NAME.test(t), t);
  for (const t of ['Clear the table', 'Leo went home', 'I told Cleo about it', 'Cleopatra was a queen', 'Close the door', 'Hey Siri', '']) assert.ok(!NAME.test(t), t);
});

test('Jinx and Vexa answer to their bare names, also as the recogniser mishears them', () => {
  for (const t of ['Jinx.', 'Hey Jinx.', 'Janks.', 'Jink so.', 'Jinks!', 'Hey, jinxer.', 'Jinx, open it']) assert.ok(JINX.test(t), t);
  for (const t of ['Thanks!', 'Jenkins called', 'Jinxed again', 'Junk mail', 'Hey Vexa', 'I told Jinx', '']) assert.ok(!JINX.test(t), t);
  for (const t of ['Vexa.', 'Hey, Vexo!', 'Vexu!', 'Veksa, stop', 'Vexa, open it']) assert.ok(VEXA.test(t), t);
  for (const t of ['Hey Alexa', 'Alexa, stop', 'Vexed', 'Texas', 'Hey Jinx', 'I told Vexa', '']) assert.ok(!VEXA.test(t), t);
});

// Plays a script of [seconds, loud?] and answers each check with the next text.
async function play(script, answers, character) {
  const log = [];
  const w = new WakeWord({ check: async () => { log.push('check'); return answers.shift() ?? ''; }, onWake: () => log.push('wake'), onCommand: (t) => log.push(`do: ${t}`), onGiveUp: () => log.push('gave up') });
  w.setCharacter(character);
  for (const [seconds, loud] of script) {
    for (let i = 0; i < (seconds * 16000) / 1024; i++) { w.feed(Float32Array.from({ length: 1024 }, (_, k) => (loud === 'noise' ? Math.random() * .4 - .2 : loud ? .2 * Math.sin(k * .06) : .0005))); await null; await null; await null; }
  }
  await new Promise((r) => setImmediate(r));
  return log;
}
test('Jinx responds to her own name and strips it from the final command', async () => {
  const speech = [[1, false], [1, true], [2, false]];
  assert.deepEqual(await play(speech, ['Hey Cleo, stop'], 'Jinx'), ['check']);
  assert.deepEqual(await play(speech, ['Hey Jinx, stop'], 'Cleo'), ['check']);
  assert.deepEqual(await play([[1, false], [5, true], [2, false]], ['Jinx, open', 'Hey Jinks, open it'], 'Jinx'), ['check', 'wake', 'check', 'do: open it']);
});

test('Vexa responds to her name and ignores the other characters', async () => {
  const speech = [[1, false], [1, true], [2, false]];
  for (const name of ['Hey Vexa', 'Veksa']) {
    assert.deepEqual(await play(speech, [name + ', stop'], 'Vexa'), ['check', 'wake', 'do: stop']);
  }
  for (const name of ['Hey Jinx', 'Hey Cleo', 'Hey Alexa']) {
    assert.deepEqual(await play(speech, [name + ', stop'], 'Vexa'), ['check']);
  }
});

test('silence is never checked', async () => assert.deepEqual(await play([[10, false]], []), []));
test('typing and fan noise are never checked', async () => assert.deepEqual(await play([[1, false], [.5, 'noise'], [1, false], [6, 'noise'], [2, false]], []), []));
test('name and request in one breath', async () => assert.deepEqual(await play([[1, false], [1.5, true], [2, false]], ['Hey Cleo, open my directory.']), ['check', 'wake', 'do: open my directory.']));
test('name, pause, then the request', async () => assert.deepEqual(await play([[1, false], [.6, true], [1, false], [1, true], [2, false]], ['Hey Cleo.', 'Hey Cleo, go back.']), ['check', 'wake', 'check', 'do: go back.']));
test('a long request is heard to the end', async () => assert.deepEqual(await play([[1, false], [5, true], [2, false]], ['Cleo, open the', 'Cleo, open the college folder.']), ['check', 'wake', 'check', 'do: open the college folder.']));
test('name alone gives up after a while', async () => assert.deepEqual(await play([[1, false], [.6, true], [8, false]], ['Cleo.']), ['check', 'wake', 'gave up']));
test('other talk is ignored, with one check per phrase', async () => assert.deepEqual(await play([[1, false], [12, true], [1, false], [.8, true], [2, false]], ['So yesterday I went', 'Cleo, stop.']), ['check', 'check', 'wake', 'do: stop.']));

test('a TV in the background does not keep her listening', async () => {
  let done = 0, now = 0;
  const w = new WakeWord({ check: async () => 'Cleo, open my directory', onWake() {}, onCommand: () => { done = now; }, onGiveUp() {} });
  const sound = (loud) => Float32Array.from({ length: 1024 }, (_, k) => 1.414 * loud * Math.sin(k * .06));
  for (let i = 0; i < 600 && !done; i++) {
    now = i * .064;
    const you = now > 4 && now < 7 && (now * 4) % 1 < .8 ? .25 : 0, tv = i % 14 < 3 ? .008 : .06; // uneven, like speech
    w.feed(sound(you + (now > 4 ? tv : 0)));
    for (let k = 0; k < 4; k++) await null;
  }
  assert.ok(done > 6 && done < 9, `stopped at ${done}`);
});
test('pressing the mic ends the request at once', async () => {
  const log = [];
  const w = new WakeWord({ check: async () => 'Cleo, stop', onWake: () => log.push('wake'), onCommand: (t) => log.push(t), onGiveUp() {} });
  for (let i = 0; i < 40 && !log.length; i++) { w.feed(Float32Array.from({ length: 1024 }, (_, k) => .2 * Math.sin(k * .06))); for (let k = 0; k < 4; k++) await null; }
  w.done();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(log, ['wake', 'stop']);
});
