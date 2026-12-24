const $ = (id) => document.getElementById(id);
const TAG = new RegExp(`\\[(${Character.MOODS.join('|')})\\]\\s*`, 'gi');

let config = {};
let voiceState = 'loading'; // loading | ready | failed
let turn = 0;               // identifies the current exchange; older events are ignored
let raw = '';               // full reply so far
let spokenTo = 0;           // how much of raw has been sent to the voice
let clip = 0;
const pending = new Map();  // clip id -> { turn, text, mood } waiting for audio
let idleTimer;
let replying = false;
let shown = null;            // folder contents or search results to display
let approval = null;         // the question she is waiting on, if any

cleo.getArt().then((art) => Character.mount($('cleo'), art));
cleo.onGesture(event => {
  const request = turn;
  const { name, quip } = typeof event === 'string' ? { name: event } : event;
  Character.gesture(name, true, line => afterJump(request, line), quip);
});
Character.setMouthSource(Speech.mouth);
Character.setBusy(() => replying || Speech.busy || $('mic').classList.contains('on') || !$('settings').hidden || Boolean(approval));

// ---------- speech bubble ----------
function addLine(box, text) { // the span carries the highlight, so only text is covered
  const p = document.createElement('p'), span = document.createElement('span');
  span.textContent = text;
  p.append(span);
  box.append(p);
}
function show(text, waiting = false) {
  const box = $('text');
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
  box.replaceChildren();
  // Text nodes only: model output is never treated as HTML.
  text.split(/```/).forEach((part, i) => {
    if (i % 2) {
      const pre = document.createElement('pre');
      pre.textContent = part.replace(/^[\w+#-]*\n/, '').trimEnd();
      box.append(pre);
    } else {
      for (const line of part.split(/\n+/)) if (line.trim()) addLine(box, line.trim());
    }
  });
  if (shown) {
    const ol = document.createElement('ol');
    const add = (t, note) => { const li = document.createElement('li'); li.textContent = t; if (note) li.className = 'note'; ol.append(li); };
    add(shown.title, true);
    shown.items.forEach((t) => add(t));
    if (shown.more > 0) add(`…and ${shown.more} more`, true);
    box.append(ol);
  }
  if (waiting) {
    if (box.lastChild?.tagName !== 'P') addLine(box, '');
    box.lastChild.firstChild.classList.add('waiting');
  }
  $('bubble').hidden = false;
  if (stick) box.scrollTop = box.scrollHeight;
}
const visible = (s) => s.replace(TAG, '').replace(/\[[a-z]*$/i, '');

// ---------- speaking ----------
function say(chunk) {
  const tags = [...chunk.matchAll(TAG)];
  const mood = tags.length ? tags[0][1].toLowerCase() : null;
  const text = chunk.replace(TAG, '').replace(/https?:\/\/\S+/g, 'the link').replace(/[*_#`]/g, '').trim();
  if (!/[\p{L}\p{N}]/u.test(text)) { if (mood) Character.setMood(mood); return; }
  if (!config.speech) { if (mood) Character.setMood(mood); return; }
  if (voiceState === 'failed') { if (mood) Character.setMood(mood); Speech.playFallback(text); return; }
  const id = ++clip;
  pending.set(id, { turn, text, mood });
  cleo.speak(id, text);
}

// Send each finished sentence to the voice while the rest is still arriving.
function speakReady(final) {
  for (;;) {
    const rest = raw.slice(spokenTo);
    const fence = rest.indexOf('```');
    if (fence === 0) {
      const close = rest.indexOf('```', 3);
      if (close < 0) { if (final) spokenTo = raw.length; return; }
      spokenTo += close + 3;
      continue;
    }
    const prose = fence > 0 ? rest.slice(0, fence) : rest;
    const end = prose.match(/[.!?…]+["'”’)]*\s+|\n+/);
    // Very short openers ("Hm.") sound better joined to the next sentence.
    let cut = end ? end.index + end[0].length : -1;
    if (cut > 0 && visible(prose.slice(0, cut)).trim().length < 12) {
      const more = prose.slice(cut).match(/[.!?…]+["'”’)]*\s+|\n+/);
      cut = more ? cut + more.index + more[0].length : -1;
    }
    // Start on the first clause of a reply, so she begins talking sooner.
    if (!spokenTo) {
      const clause = [...prose.matchAll(/[,;:—]\s+/g)].map((m) => m.index + m[0].length).find((at) => visible(prose.slice(0, at)).length >= 18);
      if (clause && (cut < 0 || clause < cut)) cut = clause;
    }
    if (cut < 0 && (final || fence > 0)) cut = prose.length;
    if (cut <= 0) return;
    say(prose.slice(0, cut));
    spokenTo += cut;
  }
}

let reactionTimer;
function afterJump(request, line, until = performance.now() + 6000) {
  // Let the reply finish, but discard a stale reaction if the user moves on.
  clearTimeout(reactionTimer);
  if (request !== turn || config.character !== 'Vexa' || approval || hearing ||
      Mic.active || !$('settings').hidden || $('query').value.trim() ||
      $('mic').classList.contains('on') || performance.now() > until) return;
  if (replying || pending.size || Speech.busy) {
    reactionTimer = setTimeout(() => afterJump(request, line, until), 120);
    return;
  }
  speakLine('[smug] ' + line);
  cleo.rememberReaction(line);
}

function silence() {
  clearTimeout(reactionTimer);
  stopListening();
  cleo.stop(); cleo.hush(); Speech.stop();
  pending.clear();
  replying = false;
  closeApproval();
  clearTimeout(idleTimer);
}

// Once she's finished, relax the face and later tidy the bubble away.
function settle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (replying || pending.size || Speech.busy) return settle();
    Character.setMood('neutral');
    idleTimer = setTimeout(() => {
      if ($('text').querySelector(':hover') || String(getSelection())) return settle();
      $('bubble').hidden = true;
      if (!$('query').value) textBox(false);
    }, 25000);
  }, 1500);
}

function speakLine(line) { // a line from the app itself, not the model
  silence();
  turn++;
  raw = line; spokenTo = 0; shown = null;
  show(visible(raw));
  speakReady(true);
  settle();
}

// ---------- events ----------
cleo.onReply((m) => {
  if (m.id !== turn) return;
  if (m.type === 'delta') {
    raw += m.delta;
    if (visible(raw).trim()) show(visible(raw), true);
    speakReady(false);
    return;
  }
  if (m.type === 'status') { if (!visible(raw).trim()) show(m.text, true); return; }
  if (m.type === 'list') { shown = m.list; if (visible(raw).trim()) show(visible(raw), true); return; }
  replying = false;
  if (m.stopped) return;
  if (m.error) { speakLine(`[sad] ${m.error}`); if (m.needsKey) openSettings(); return; }
  show(visible(raw) || '…');
  speakReady(true);
  settle();
});

cleo.onVoice((m) => {
  if (m.type === 'loading') { voiceState = 'loading'; if (!hearing) hint(`Downloading voice… ${m.percent}%`); return; }
  if (m.type === 'ready') { voiceState = 'ready'; if (!hearing) hint(); return; }
  if (m.type === 'failed') {
    voiceState = 'failed'; if (!hearing) hint();
    for (const p of pending.values()) Speech.playFallback(p.text);
    pending.clear();
    return;
  }
  const p = pending.get(m.id);
  if (!p || p.turn !== turn) return;
  if (m.type === 'audio') {
    if (p.mood) { Character.setMood(p.mood); p.mood = null; }
    Speech.play(m);
  } else {
    if (m.type === 'error') Speech.playFallback(p.text);
    pending.delete(m.id);
  }
});

// ---------- asking permission ----------
cleo.onApproval((m) => {
  if (!replying) { cleo.answerApproval(m.id, false); return; }
  approval = m;
  $('approvalTitle').textContent = m.title;
  $('approvalDetail').textContent = m.detail;
  $('allow').textContent = `Yes, ${m.verb || 'open'} it`;
  $('settings').hidden = true; textBox(false);
  $('approval').hidden = false;
  $('deny').focus();
  show(m.say, false);
  say(m.say);
});
function closeApproval() { approval = null; $('approval').hidden = true; }
function answerApproval(ok) {
  if (!approval) return;
  cleo.answerApproval(approval.id, ok);
  closeApproval();
  hushOnly();
  show(visible(raw), true);
}
function hushOnly() { stopListening(); cleo.hush(); Speech.stop(); pending.clear(); }
// Only a clear yes counts; anything else is asked again.
function answerInWords(text) {
  const t = text.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\b(cleo|clio|jinx|jinks|janks|vexa|vexo|vexu|veksa|please|thanks|thank you)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const doIt = `${approval.verb || 'open'} it`; // "open it" must not approve closing
  if (t === doIt || t === `yes ${doIt}` || /^(yes|yeah|yep|yup|sure|go ahead|do it|yes (yes|sure|go ahead|do it))$/.test(t)) answerApproval(true);
  else if (/^(no|nope|nah|don't|do not|cancel|stop|never mind)\b/.test(t)) answerApproval(false);
  else { hushOnly(); const line = 'I need a clear yes or no for that one.'; show(line); say(line); }
}
$('allow').addEventListener('click', () => answerApproval(true));
$('deny').addEventListener('click', () => answerApproval(false));

// ---------- listening ----------
let hearing = 0; // id of the current recording; 0 when idle
let heardId = 0;
let earsTimer; // so a lost recording can't leave her waiting for good
function hint(text = '') { $('status').textContent = text; }
function stopListening() {
  clearTimeout(earsTimer);
  hearing = 0;
  Mic.cancel();
  $('mic').classList.remove('on');
  hint();
}
async function listen() {
  if (Mic.active) { Mic.done(); return; } // second press: I'm finished talking
  if (Wake.active) { Wake.done(); return; }
  if (approval) hushOnly(); // answering her question, so keep it open
  else { // keep her last words on screen while the user answers
    silence(); turn++; Character.setMood('neutral');
    if (visible(raw).trim()) show(visible(raw)); else $('bubble').hidden = true;
  }
  $('settings').hidden = true;
  const id = hearing = ++heardId;
  $('mic').classList.add('on');
  hint('Listening…');
  try {
    const samples = await Mic.listen((level) => $('mic').style.setProperty('--level', level));
    if (hearing !== id) return;
    $('mic').classList.remove('on');
    if (!samples) { stopListening(); if (!approval) settle(); return; }
    hint('Got it…');
    Character.setMood('thinking');
    cleo.transcribe(id, samples);
    earsTimer = setTimeout(() => { if (hearing === id) speakLine("[sad] My ears glitched. Say that again, or type it?"); }, 30000);
  } catch (err) {
    if (hearing !== id) return;
    console.error(err);
    speakLine(err.name === 'NotAllowedError' ? "[sad] Windows won't let me use the microphone. Allow it for desktop apps in your privacy settings."
      : err.name === 'NotFoundError' ? "[sad] I can't find a microphone. Is one plugged in?"
      : "[sad] I couldn't open your microphone. Is another app using it?");
  }
}
cleo.onHearing((m) => {
  if (m.type === 'error' && m.id === undefined) Wake.failed();
  if (Wake.heard(m)) return;
  if (!hearing) return;
  if (m.type === 'loading') { clearTimeout(earsTimer); if (!Mic.active) hint(`Downloading ears… ${m.percent}%`); return; }
  if (m.id !== undefined && m.id !== hearing) return;
  if (m.type === 'error') speakLine("[sad] My ears glitched. Say that again, or type it?");
  else if (m.text) ask(m.text, true);
  else if (approval) answerInWords('');
  else speakLine("[thinking] I didn't catch that. One more time?");
});
$('mic').addEventListener('click', listen);

// ---------- "Hey Cleo" ----------
function useWake(on) { $('mic').classList.toggle('wake', on); Wake.enable(on, config.character); }
Wake.setup({
  transcribe: (id, samples, warm) => cleo.transcribe(id, samples, warm),
  blocked: () => Mic.active || hearing > 0 || Speech.busy || pending.size > 0,
  onLevel: (level) => $('mic').style.setProperty('--level', level),
  onWake() {
    cleo.appear();
    if (approval) hushOnly();
    else { silence(); turn++; Character.setMood('neutral'); if (visible(raw).trim()) show(visible(raw)); else $('bubble').hidden = true; }
    $('settings').hidden = true;
    $('mic').classList.add('on');
    hint('Listening…');
  },
  onCommand(text) {
    stopListening();
    if (!approval && /^\W*(stop|cancel|never ?mind|be quiet|shut up)\W*$/i.test(text)) dismiss();
    else ask(text, true);
  },
  onGiveUp() { stopListening(); if (!approval) settle(); },
});
$('query').addEventListener('input', () => { if (hearing || $('mic').classList.contains('on')) { Wake.reset(); stopListening(); if (!approval) settle(); } }); // typing wins
cleo.onListen(listen);

// ---------- text box, only when wanted ----------
function textBox(open) {
  $('ask').classList.toggle('open', open);
  $('type').setAttribute('aria-expanded', open);
  if (open) { $('settings').hidden = true; $('query').focus(); } else { $('query').value = ''; $('query').blur(); }
}
$('type').addEventListener('click', () => textBox(!$('ask').classList.contains('open')));
// Typing while she has focus opens the box by itself; the key lands in it.
addEventListener('keydown', (e) => {
  if (/^[\p{L}\p{N}]$/u.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && !e.target.closest('input, select')) textBox(true);
});

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if (Mic.active) { Mic.done(); return; }
  const text = $('query').value.trim();
  if (text) ask(text);
});
function ask(text, spoken = false) {
  if (approval) { textBox(false); answerInWords(text); return; }
  $('query').value = '';
  $('settings').hidden = true;
  silence();
  raw = ''; spokenTo = 0; replying = true; shown = null;
  Character.setMood('thinking');
  show(spoken ? `You: ${text}` : '', true); // show what she heard until she answers
  cleo.ask(++turn, text);
}

$('stop').addEventListener('click', () => dismiss());
function dismiss() { Wake.reset(); silence(); turn++; Character.setMood('neutral'); $('bubble').hidden = true; }
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('settings').hidden) $('settings').hidden = true;
  else if (replying || pending.size || Speech.busy || hearing) dismiss();
  else if ($('ask').classList.contains('open')) textBox(false);
  else dismiss();
});

cleo.onOpenSettings(openSettings);
cleo.onCleared(() => speakLine('[neutral] Memory wiped. Fresh tape, side A.'));

// ---------- click-through, gaze, dragging ----------
let dragging = false;
cleo.onCursor((p) => {
  Character.lookAt(p);
  $('stop').hidden = !(replying || pending.size || Speech.busy);
  if (dragging) return;
  const el = p.x >= 0 && p.y >= 0 && p.x < innerWidth && p.y < innerHeight ? document.elementFromPoint(p.x, p.y) : null;
  cleo.hit(el === $('cleo') ? Character.hit(p.x, p.y) : Boolean(el && el !== document.documentElement && el !== document.body));
});
let downAt = null;
$('cleo').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  $('cleo').setPointerCapture(e.pointerId);
  downAt = { x: e.screenX, y: e.screenY };
});
$('cleo').addEventListener('pointermove', (e) => {
  if (!downAt || dragging || Math.hypot(e.screenX - downAt.x, e.screenY - downAt.y) < 5) return;
  dragging = true; cleo.drag(true);
});
$('cleo').addEventListener('lostpointercapture', () => {
  if (dragging) cleo.drag(false);
  dragging = false; downAt = null;
});

// ---------- settings ----------
function applySettings(s) {
  config = s;
  Character.setCharacter(s.character);
  $('cleo').setAttribute('aria-label', s.character);
  document.querySelector('#settings h1').textContent = `${s.character.toUpperCase()}//SETTINGS`;
  $('restart').textContent = `Restart ${s.character}`;
  $('quit').textContent = `Stop ${s.character}`;
  $('icons').setAttribute('aria-label', s.character + "'s controls");
  $('query').placeholder = `Ask ${s.character}…`;
  $('query').setAttribute('aria-label', 'Ask ' + s.character);
  Speech.setVolume(s.volume);
  useWake(s.wake);
  Character.setGlasses(s.glasses);
  Character.setEnergy(s.energy);
  for (const k of ['width', 'height', 'top']) document.documentElement.style.setProperty(`--${k}`, `${s.layout[k]}px`);
}
cleo.onSettings(applySettings);
function showWakeLabel() {
  $('wakeLabel').textContent = `Listen for “Hey ${$('character').value}”`;
}
$('character').addEventListener('change', () => {
  showWakeLabel();
  $('glasses').checked = $('character').value === 'Vexa' ? config.vexaGlasses : config.sharedGlasses;
});
async function openSettings() {
  textBox(false);
  config = await cleo.getSettings();
  const fill = (id, options, value) => $(id).replaceChildren(...Object.entries(options).map(([v, label]) => new Option(label, v, false, v === value)));
  $('character').replaceChildren(...config.characters.map(name => new Option(name, name, false, name === config.character)));
  showWakeLabel();
  fill('model', config.models, config.model);
  fill('voice', config.voices, config.voice);
  fill('size', config.sizes, config.size);
  fill('energy', config.energies, config.energy);
  $('volume').value = Math.round(config.volume * 100);
  $('speech').checked = config.speech;
  $('wake').checked = config.wake;
  $('glasses').checked = config.glasses;
  $('key').value = '';
  $('key').placeholder = config.hasKey ? 'Found. Leave blank to keep it' : 'sk-…';
  $('settingsError').textContent = '';
  $('settings').hidden = false;
  if (!config.hasKey) $('key').focus();
}
$('gear').addEventListener('click', () => ($('settings').hidden ? openSettings() : ($('settings').hidden = true)));
$('cancel').addEventListener('click', () => { $('settings').hidden = true; });
$('restart').addEventListener('click', () => cleo.restart());
$('quit').addEventListener('click', () => cleo.quit());
$('settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    config = await cleo.setSettings({ character: $('character').value, key: $('key').value, model: $('model').value, voice: $('voice').value, size: $('size').value, energy: $('energy').value, speech: $('speech').checked, volume: $('volume').value / 100, wake: $('wake').checked, glasses: $('glasses').checked });
    applySettings(config);
    $('key').value = '';
    $('settings').hidden = true;
    speakLine('[happy] Got it. Signal is looking good.');
  } catch (err) { $('settingsError').textContent = err.message.replace(/^.*Error: /, ''); }
});

cleo.getSettings().then((s) => {
  applySettings(s);
  speakLine(s.hasKey ? "[smug] Hey, you. I'm online. What are we getting into tonight?"
    : `[happy] Hey, I'm ${s.character}. I've got the looks and the voice. Now add your API key in my settings, and I'll have the brain to match.`);
});
