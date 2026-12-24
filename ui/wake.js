// Listens for the selected character's name, optionally after a greeting. Sound is only checked on this PC, and only
// what follows her name is ever used. WakeWord does the deciding, Wake the microphone.
const NAME = /^\W*(?:(?:hey|hi|hello|ok|okay|yo)\W+(?:leo|cl[ei]o\w{0,2}|kl[ei]o)|cl[ei]o\w{0,2}|kl[ei]o)\b[\s,.!?:;…-]*/i;

// The odd spellings are what the speech recogniser really makes of these names.
const JINX = /^\W*(?:(?:hey|hi|hello|ok|okay|yo)\W+)?(?:j[aeiy]n(?:x|ks|cks)(?:er)?|jink so)\b[\s,.!?:;…-]*/i;

const VEXA = /^\W*(?:(?:hey|hi|hello|ok|okay|yo)\W+)?ve(?:x|ks|cks|cs)(?:a|o|u|ah|er|uh)\b[\s,.!?:;…-]*/i;

// Does this sound repeat like a voice does (80-400 Hz)? Typing, fans and bumps
// don't, and skipping them saves most of the work.
function hasPitch(x, rate) {
  let mean = 0;
  for (const v of x) mean += v / x.length;
  let best = 0;
  for (let lag = Math.floor(rate / 400); lag <= rate / 80; lag += 2) {
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i + lag < x.length; i += 2) { const a = x[i] - mean, b = x[i + lag] - mean; xy += a * b; xx += a * a; yy += b * b; }
    best = Math.max(best, xy / (Math.sqrt(xx * yy) || 1));
  }
  return best > .6;
}

class WakeWord {
  // check(samples) -> text. onWake() when named, then onCommand(text) or onGiveUp().
  constructor({ check, onWake, onCommand, onGiveUp, rate = 16000 }) {
    Object.assign(this, { check, onWake, onCommand, onGiveUp, rate });
    this.pattern = NAME;
    this.floor = .01;
    this.reset();
  }

  // The user pressed the mic button: that was all.
  done() { if (this.state === 'command') this.finish(true); }

  setCharacter(character) {
    const pattern = character === 'Vexa' ? VEXA : character === 'Jinx' ? JINX : NAME;
    if (this.pattern !== pattern) { this.pattern = pattern; this.reset(); }
  }

  reset() {
    this.run = (this.run || 0) + 1; // answers to older checks are ignored
    this.state = 'idle';            // idle | maybe | skip | command | finishing
    this.frames = [];
    this.quiet = 0;
    this.loud = 0;                  // how loud the speaker is
    this.checking = false;
  }

  seconds(frames = this.frames) { return frames.reduce((n, f) => n + f.samples.length, 0) / this.rate; }
  voiced(frames) { return frames.filter((f) => f.voice).length; }
  join(frames) {
    const out = new Float32Array(frames.reduce((n, f) => n + f.samples.length, 0));
    let at = 0;
    for (const f of frames) { out.set(f.samples, at); at += f.samples.length; }
    return out;
  }

  feed(samples) {
    const level = Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length);
    this.floor += (level - this.floor) * (level < this.floor ? .3 : .004); // the room's background noise
    this.loud = level > this.loud ? this.loud + (level - this.loud) * .3 : this.loud * .981; // fades fast: Windows makes the first word much louder than the rest
    // Once she is named, only sound near the speaker's own loudness counts, so a TV
    // or people further away don't keep her listening.
    const voice = level > Math.max(.008, this.floor * 2.5, this.state === 'command' ? this.loud * .3 : 0);
    this.quiet = voice ? 0 : this.quiet + samples.length / this.rate;
    if (this.state === 'finishing') return level;
    if (this.state === 'skip') { if (this.quiet >= .35) this.reset(); return level; }
    this.frames.push({ samples, voice });

    if (this.state === 'idle') {
      if (this.voiced(this.frames.slice(-3)) >= 2) this.state = 'maybe';
      else while (this.seconds() > .5) this.frames.shift(); // keep a moment, so her name isn't clipped
    } else if (this.state === 'maybe') {
      const paused = this.quiet >= .35;
      if (!this.checking && paused && this.voiced(this.frames) < 3) this.reset(); // a click or a bump
      else if (!this.checking && (paused || this.seconds() >= 2.2)) this.look(paused);
      else if (this.seconds() > 20) this.reset();
    } else if (this.state === 'command') {
      const more = this.voiced(this.frames.slice(this.known)) >= 2;
      this.waited += samples.length / this.rate;
      if (((more || this.rest) && this.quiet >= .8) || this.seconds() > 20) this.finish(more);
      else if (!more && !this.rest && this.waited > 6) { this.reset(); this.onGiveUp(); }
    }
    return level;
  }

  // One check per phrase: was that her name?
  async look(paused) {
    if (this.frames.filter((f) => f.voice && hasPitch(f.samples, this.rate)).length < 3) { this.reset(); return; }
    const run = this.run, upTo = this.frames.length;
    this.checking = true;
    const text = await this.check(this.join(this.frames)).catch(() => '');
    if (run !== this.run) return;
    this.checking = false;
    const name = text.match(this.pattern);
    if (name) {
      this.state = 'command';
      this.rest = text.slice(name[0].length).trim();
      this.known = upTo;
      this.waited = 0;
      this.onWake();
      return;
    }
    const later = this.frames.slice(Math.max(0, upTo - 4)), quiet = this.quiet;
    this.reset();
    this.quiet = quiet;
    if (!paused) { if (quiet < .35) this.state = 'skip'; } // mid-sentence: wait for a pause
    else if (this.voiced(later) >= 2) { this.frames = later; this.state = 'maybe'; } // someone went on talking
  }

  async finish(more) {
    let text = this.rest;
    if (more) { // there was more after the part already understood
      const run = this.run;
      this.state = 'finishing';
      text = await this.check(this.join(this.frames), true).catch(() => '');
      if (run !== this.run) return;
      text = text.replace(this.pattern, '').trim();
    }
    this.reset();
    if (/[\p{L}\p{N}]/u.test(text)) this.onCommand(text); else this.onGiveUp();
  }
}

const Wake = (() => {
  let word, wanted = false, stream, ctx, retry, blockedUntil = 0, options;
  let id = 0;
  const waiting = new Map();

  function check(samples, last) { // answered through heard()
    return new Promise((resolve, reject) => {
      const key = `wake${++id}`;
      const timer = setTimeout(() => { waiting.delete(key); reject(new Error('timeout')); }, 15000);
      waiting.set(key, (m) => { clearTimeout(timer); waiting.delete(key); if (m.type === 'error') reject(new Error('failed')); else resolve(m.text); });
      options.transcribe(key, samples, Boolean(last));
    });
  }

  async function start() {
    clearTimeout(retry);
    if (stream || !wanted) return;
    try {
      const mine = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (!wanted || stream) { mine.getTracks().forEach((t) => t.stop()); return; }
      stream = mine;
      stream.getTracks()[0].onended = () => { stop(); retry = setTimeout(start, 3000); }; // unplugged
      ctx = new AudioContext({ sampleRate: 16000 });
      const node = ctx.createScriptProcessor(1024, 1, 1);
      node.onaudioprocess = (e) => {
        // She must not wake herself, and the mic button has its own recording.
        if (options.blocked()) { blockedUntil = performance.now() + 400; if (word.state !== 'idle') drop(); return; }
        if (performance.now() < blockedUntil) return;
        const level = word.feed(new Float32Array(e.inputBuffer.getChannelData(0)));
        if (word.state === 'command') options.onLevel(Math.min(1, level * 10));
      };
      ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination);
    } catch (err) {
      console.warn('Wake word is off:', err.message);
      stop();
      retry = setTimeout(start, 30000); // no microphone yet, or not allowed
    }
  }
  // Stop in the middle of anything, and say so if she looked like she was listening.
  function drop() {
    const was = word?.state;
    word?.reset();
    if (was === 'command' || was === 'finishing') options.onGiveUp();
  }
  function stop() {
    clearTimeout(retry);
    drop();
    stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    ctx?.close();
    stream = ctx = null;
  }

  return {
    setup(o) { options = o; word = new WakeWord({ check, onWake: o.onWake, onCommand: o.onCommand, onGiveUp: o.onGiveUp }); },
    enable(on, character) { word.setCharacter(character); wanted = on; if (on) start(); else stop(); },
    reset() { word?.reset(); },
    done() { word?.done(); },
    get active() { return word?.state === 'command'; },
    heard(m) { const done = waiting.get(m.id); if (done) done(m); return Boolean(done) || String(m.id).startsWith('wake'); },
    failed() { for (const done of [...waiting.values()]) done({ type: 'error' }); },
    get on() { return Boolean(stream); },
  };
})();

if (typeof module !== 'undefined') module.exports = { WakeWord, NAME, JINX, VEXA, hasPitch };
