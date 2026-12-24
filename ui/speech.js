// Plays voice clips in order and turns them into mouth shapes.
// Shape comes from the phonemes being spoken, opening from the actual loudness.
const Speech = (() => {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  const gain = ctx.createGain(); // after the analyser, so a quiet voice still moves her lips fully
  let volume = .4;
  gain.gain.value = volume;
  analyser.connect(gain).connect(ctx.destination);
  const wave = new Float32Array(analyser.fftSize);

  // [open, wide, round] per IPA symbol
  const VISEMES = {};
  const add = (chars, v) => { for (const c of chars) VISEMES[c] = v; };
  add('ɑaæʌAIW', [1, .3, 0]); add('ɐə', [.65, .1, 0]); add('ɛe', [.7, .8, 0]); add('iɪᵻ', [.4, 1, 0]);
  add('ɔɒOQY', [.85, 0, .7]); add('oʊuw', [.45, 0, 1]); add('ɜɚɝɹr', [.45, 0, .6]);
  add('mbp', [0, 0, .1]); add('fv', [.12, .3, 0]); add('szʃʒʧʤ', [.2, .6, .1]); add('θð', [.28, .3, 0]);
  add('tdnlɾjkgɡŋhT', [.35, .35, 0]);
  const VOWEL = /[ɑaæʌAIWɛeiɪᵻɔɒOQYoʊuɜɚɝɐə]/;

  function timeline(phonemes, samples, rate) {
    // Kokoro pads clips with silence; spread phonemes over the voiced part only.
    let a = 0, b = samples.length - 1;
    while (a < b && Math.abs(samples[a]) < .01) a++;
    while (b > a && Math.abs(samples[b]) < .01) b--;
    const items = [];
    let total = 0;
    for (const c of phonemes || '') {
      let len = 0, v = VISEMES[c];
      if (c === 'ː' && items.length) { items[items.length - 1].len += .8; total += .8; continue; }
      if (v) len = VOWEL.test(c) ? 1.5 : .9;
      else if (/[,.!?;:—…]/.test(c)) { v = [0, 0, 0]; len = 3; }
      else if (c === ' ') { v = null; len = .3; }
      if (len) { items.push({ v, len }); total += len; }
    }
    const start = a / rate, span = (b - a) / rate;
    let at = start;
    for (const i of items) { i.from = at; at += (i.len / total) * span; i.to = at; }
    return items;
  }

  let playing = [];   // scheduled clips
  let cursorTime = 0; // when the next clip starts
  let fallback = null;

  function play({ samples, rate, phonemes }) {
    if (ctx.state === 'suspended') ctx.resume();
    const data = samples instanceof Float32Array ? samples : Float32Array.from(samples);
    const buffer = ctx.createBuffer(1, data.length, rate);
    buffer.copyToChannel(data, 0);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(analyser);
    const start = Math.max(ctx.currentTime + .04, cursorTime);
    cursorTime = start + buffer.duration;
    const clip = { node, start, end: cursorTime, marks: timeline(phonemes, data, rate) };
    node.onended = () => { playing = playing.filter((c) => c !== clip); };
    playing.push(clip);
    node.start(start);
  }

  // Built-in Windows voice, used only if Kokoro can't load. It gives no audio
  // to analyse, so the mouth moves on word boundaries instead.
  function playFallback(text) {
    const u = new SpeechSynthesisUtterance(text);
    u.volume = volume;
    u.voice = speechSynthesis.getVoices().find((v) => /zira|aria|jenny|female/i.test(v.name)) || null;
    fallback ||= { active: 0, word: 0 };
    fallback.active++;
    u.onboundary = () => { fallback.word = performance.now(); };
    u.onend = u.onerror = () => { fallback.active = Math.max(0, fallback.active - 1); };
    speechSynthesis.speak(u);
  }

  function mouth() {
    if (fallback?.active) {
      const t = performance.now(), since = t - fallback.word;
      return { open: since < 450 ? .3 + .35 * Math.abs(Math.sin(t / 75)) : .1, wide: .4 + .3 * Math.sin(t / 130), round: 0 };
    }
    // Sound leaves the speakers slightly after currentTime.
    const now = ctx.currentTime - (ctx.outputLatency || 0) + .03;
    const clip = playing.find((c) => now >= c.start && now < c.end);
    if (!clip) return { open: 0, wide: 0, round: 0 };
    analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const s of wave) sum += s * s;
    const loud = Math.min(1, Math.sqrt(sum / wave.length) * 9);
    const mark = clip.marks.find((m) => now - clip.start >= m.from && now - clip.start < m.to);
    const [o, w, r] = mark?.v || [.4, .2, 0];
    return { open: o * (.25 + .75 * loud) * (loud > .04 ? 1 : 0), wide: w, round: r };
  }

  return {
    play, playFallback, mouth,
    setVolume(v) { volume = v; gain.gain.value = v; },
    get busy() { return playing.length > 0 || Boolean(fallback?.active); },
    stop() {
      for (const c of playing) { c.node.onended = null; c.node.stop(); }
      playing = []; cursorTime = 0;
      speechSynthesis.cancel();
      if (fallback) fallback.active = 0;
    },
  };
})();
