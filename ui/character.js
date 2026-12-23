// Cleo's rig: one painted portrait (cleo.png) bent by a shader for breathing,
// hair, head turns, brows and gaze. The mouth and eyelids are repainted on top.
// All coordinates are pixels in cleo.png.
const Character = (() => {
  const W = 1024, H = 940, PAD = 24;               // PAD leaves room for movement
  const FACE = { x: 395, y: 205, w: 250, h: 200 }; // the part repainted each frame
  const MID = 519.5;                               // the face's line of symmetry
  const SKIN = '#fde8d3';

  const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
  const FRAG = `precision highp float;
uniform sampler2D art; uniform vec2 view, gaze, brow, turn; uniform float t, unit, roll;
const vec2 SIZE = vec2(${W}., ${H}.);
float blob(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return exp(-dot(d, d)); }
vec2 source(vec2 p){
  // Idle sway and breathing: shoulders and chest rise, the waist barely moves.
  p.x -= sin(t * .8) * 4. * (1. - p.y / 1000.);
  p.y += sin(t * 1.7) * 3.2 * (1. - .8 * smoothstep(560., 900., p.y));
  // Loose hair outside the sleeves drifts, more towards the tips.
  float tips = smoothstep(330., 800., p.y);
  float l = (1. - smoothstep(50., 185., p.x)) * tips, r = smoothstep(845., 970., p.x) * tips;
  p.x -= (sin(t * 1.3 + p.y * .008) * 9. - turn.x * 6.) * (l + r);
  p.y -= sin(t * 1.6 + p.x * .01) * 4. * (l + r);
  // The head turns around the neck and fades out into the collar.
  float h = 1. - smoothstep(390., 530., p.y);
  vec2 pivot = vec2(${MID}, 440.), d = p - pivot;
  float a = -roll * h, c = cos(a), s = sin(a);
  p = pivot + mat2(c, s, -s, c) * d - turn * vec2(7., 5.) * h;
  // The face shifts further than the hair around it, which reads as depth.
  p -= turn * vec2(7., 5.) * blob(p, vec2(${MID}, 300.), vec2(95., 105.));
  float bl = blob(p, vec2(470., 232.), vec2(36., 13.)), br = blob(p, vec2(569., 232.), vec2(36., 13.));
  p.y += brow.x * (bl + br) + brow.y * (bl * (p.x - 470.) - br * (p.x - 569.)) * .09;
  p -= gaze * (blob(p, vec2(455., 262.), vec2(19., 14.)) + blob(p, vec2(584., 262.), vec2(19., 14.)));
  return p;
}
vec4 look(vec2 p){
  vec2 q = source(p);
  if (q.x < 0. || q.y < 0. || q.x > SIZE.x || q.y > SIZE.y) return vec4(0.);
  return texture2D(art, q / SIZE);
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, view.y - gl_FragCoord.y) * unit - ${PAD}.;
  vec4 sum = vec4(0.); // nine samples keep fine hair smooth when shrunk
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += look(p + vec2(float(i), float(j)) * unit / 3.);
  gl_FragColor = sum / 9.;
}`;

  // own: 1 paints a mood mouth when silent; 0 keeps the smile from the artwork.
  const MOODS = {
    neutral:   { raise: 0,  tilt: 0,  lids: 0,   smile: .7, rest: 0,   blush: 0,  roll: 0,    own: 0, look: 0 },
    happy:     { raise: 4,  tilt: .6, lids: .1,  smile: 1.5, rest: .16, blush: .6, roll: -.015, own: 1, look: 0 },
    smug:      { raise: 1,  tilt: -.6, lids: .26, smile: 1.4, rest: 0,  blush: .2, roll: .03,  own: 1, look: 0 },
    thinking:  { raise: 5,  tilt: .3, lids: .08, smile: 0,  rest: 0,   blush: 0,  roll: .025, own: 1, look: 1 },
    surprised: { raise: 10, tilt: .8, lids: 0,   smile: 0,  rest: .5,  blush: .2, roll: 0,    own: 1, look: 0 },
    sad:       { raise: 5,  tilt: 2.4, lids: .22, smile: -.9, rest: 0, blush: 0,  roll: -.025, own: 1, look: 0 },
    shy:       { raise: 5,  tilt: 1.8, lids: .18, smile: .8, rest: 0,  blush: 1,  roll: -.03, own: 1, look: -1 },
  };

  let canvas, art, alpha, gl, u, face, fx, eyes;
  const cur = { ...MOODS.neutral, hx: 0, hy: 0, open: 0, wide: 0, round: 0, drawn: 0 };
  let mood = 'neutral', cursor = { x: 0, y: 0 }, last = 0, lastSound = -9;
  let nextBlink = 2, blinkAt = -1;
  let mouthSource = () => ({ open: 0, wide: 0, round: 0 });

  const layer = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  function startGl() {
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program); gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    u = Object.fromEntries(['view', 't', 'unit', 'roll', 'turn', 'gaze', 'brow'].map((n) => [n, gl.getUniformLocation(program, n)]));
  }

  // Cut out each eye with soft edges, plus a skin patch of the same shape.
  function cutEyes() {
    const w = 110, h = 64, low = 273;
    return [{ x: 449, lash: 'M407 256 L418 264 Q452 284 488 270' }, { x: 590, lash: 'M632 256 L621 264 Q587 284 551 270' }].map((e) => {
      const y = 259;
      const make = (paint) => {
        const c = layer(w, h), g = c.getContext('2d');
        g.translate(w / 2, h / 2); g.scale(48, 24);
        const fade = g.createRadialGradient(0, 0, .74, 0, 0, 1);
        fade.addColorStop(0, '#000'); fade.addColorStop(1, 'transparent');
        g.fillStyle = fade; g.fillRect(-2, -2, 4, 4);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-in';
        paint(g);
        return c;
      };
      return {
        left: e.x - w / 2, top: y - h / 2, w, h, low, lash: new Path2D(e.lash),
        eye: make((g) => g.drawImage(art, e.x - w / 2, y - h / 2, w, h, 0, 0, w, h)),
        skin: make((g) => { g.fillStyle = '#fce3cd'; g.fillRect(0, 0, w, h); }),
      };
    });
  }

  function paintMouth() {
    const { open, wide, round, smile } = cur;
    fx.save();
    fx.globalAlpha = cur.drawn;
    fx.save(); // cover the painted mouth with skin
    fx.translate(MID, 357); fx.scale(47, 25);
    const g = fx.createRadialGradient(0, 0, .8, 0, 0, 1);
    g.addColorStop(0, SKIN); g.addColorStop(1, 'rgba(253,232,211,0)');
    fx.fillStyle = g; fx.fillRect(-1, -1, 2, 2);
    fx.restore();

    fx.translate(MID, 354);
    fx.lineCap = fx.lineJoin = 'round';
    const w = 25 + wide * 6 - round * 11 + Math.max(0, smile) * 4;
    const lift = smile * 5 * (1 - open * .5), gap = open * 27, up = open * 4;
    const curve = (p) => { p.moveTo(-w, -lift); p.bezierCurveTo(-w * .5, 2 - up, -w * .2, 1 - up, 0, 2 - up); p.bezierCurveTo(w * .2, 1 - up, w * .5, 2 - up, w, -lift); };
    // Lips first, then the opening over them.
    fx.fillStyle = '#f9c3a4';
    fx.beginPath(); fx.moveTo(-w * .72, -lift * .5);
    fx.quadraticCurveTo(-w * .3, -4 - up, 0, -2.5 - up); fx.quadraticCurveTo(w * .3, -4 - up, w * .72, -lift * .5);
    fx.bezierCurveTo(w * .62, gap + 14, -w * .62, gap + 14, -w * .72, -lift * .5); fx.fill();
    fx.fillStyle = 'rgba(255,244,232,.8)';
    fx.beginPath(); fx.ellipse(-4, gap * .78 + 6.5, 6, 1.3, 0, 0, 7); fx.fill();
    if (open > .05) {
      const hole = new Path2D();
      curve(hole);
      hole.bezierCurveTo(w * .78, gap * 1.28, -w * .78, gap * 1.28, -w, -lift);
      fx.save(); fx.clip(hole);
      fx.fillStyle = '#8c2a1c'; fx.fillRect(-60, -30, 120, 90);
      fx.fillStyle = '#ee8f7a'; fx.beginPath(); fx.ellipse(0, gap * 1.02, w * .66, Math.max(2, gap * .42), 0, 0, 7); fx.fill();
      fx.fillStyle = '#fffaf4'; fx.fillRect(-60, -30, 120, 32 - up + Math.min(6, open * 12) * (1 - round * .8));
      fx.restore();
      fx.strokeStyle = 'rgba(140,52,32,.7)'; fx.lineWidth = 1.6; fx.stroke(hole);
    }
    const line = new Path2D();
    curve(line);
    fx.strokeStyle = '#8a3a22'; fx.lineWidth = 2.6; fx.stroke(line);
    fx.fillStyle = '#4a1a10'; // the artwork darkens the corners
    for (const s of [-1, 1]) { fx.beginPath(); fx.ellipse(s * (w - 1), -lift, 3, 1.8, s * -.3, 0, 7); fx.fill(); }
    fx.restore();
  }

  function paintFace(shut) {
    fx.setTransform(1, 0, 0, 1, 0, 0);
    fx.clearRect(0, 0, FACE.w, FACE.h);
    fx.translate(-FACE.x, -FACE.y);
    fx.drawImage(art, 0, 0);
    if (cur.blush > .02) {
      for (const x of [463, 576]) {
        fx.save(); fx.translate(x, 306); fx.scale(27, 15);
        const g = fx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(255,95,85,${.42 * cur.blush})`); g.addColorStop(1, 'rgba(255,95,85,0)');
        fx.fillStyle = g; fx.fillRect(-1, -1, 2, 2); fx.restore();
      }
    }
    if (shut > .02) {
      const k = Math.max(.14, 1 - shut), closed = Math.min(1, Math.max(0, (shut - .55) / .25));
      for (const e of eyes) { // squash the eye onto its lower lid, then swap in a lash line
        fx.drawImage(e.skin, e.left, e.top);
        fx.globalAlpha = 1 - closed;
        fx.drawImage(e.eye, e.left, e.low - (e.low - e.top) * k, e.w, e.h * k);
        fx.globalAlpha = closed;
        fx.strokeStyle = '#2b130d'; fx.lineWidth = 5; fx.lineCap = fx.lineJoin = 'round';
        fx.stroke(e.lash);
        fx.globalAlpha = 1;
      }
    }
    if (cur.drawn > .01) paintMouth();
  }

  function frame(ms) {
    requestAnimationFrame(frame);
    if (ms - last < 30 || gl.isContextLost()) return; // ~30 fps is plenty and easy on the battery
    const dt = Math.min(.1, (ms - last) / 1000), t = ms / 1000;
    last = ms;
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    const m = MOODS[mood];
    for (const k of Object.keys(m)) if (k !== 'own') cur[k] += (m[k] - cur[k]) * ease(7);

    const box = canvas.getBoundingClientRect(), css = box.width / (W + PAD * 2);
    let gx = Math.tanh((cursor.x - box.left - (MID + PAD) * css) / 420), gy = Math.tanh((cursor.y - box.top - 290 * css) / 360);
    if (cur.look > .1) { gx += (.7 - gx) * cur.look; gy += (-.8 - gy) * cur.look; }
    if (cur.look < -.1) { gx += (-.7 - gx) * -cur.look; gy += (.6 - gy) * -cur.look; }
    const mouth = mouthSource();
    if (mouth.open > .02) lastSound = t;
    const talking = t - lastSound < .45;
    cur.hx += (gx + Math.sin(t * .7) * .12 - cur.hx) * ease(4);
    cur.hy += (gy + Math.sin(t * .9) * .1 + mouth.open * .3 - cur.hy) * ease(4);
    cur.open += (Math.max(mouth.open, talking ? 0 : cur.rest) - cur.open) * ease(32);
    for (const k of ['wide', 'round']) cur[k] += (mouth[k] - cur[k]) * ease(20);
    cur.drawn += ((talking || m.own ? 1 : 0) - cur.drawn) * ease(22);

    if (t > nextBlink) { blinkAt = t; nextBlink = t + (Math.random() < .15 ? .3 : 2 + Math.random() * 4); }
    const b = (t - blinkAt) / .19, blink = b >= 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
    paintFace(Math.max(blink, cur.lids));

    const px = Math.round(box.width * devicePixelRatio), py = Math.round(box.height * devicePixelRatio);
    if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
    gl.viewport(0, 0, px, py);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, FACE.x, FACE.y, gl.RGBA, gl.UNSIGNED_BYTE, face);
    gl.uniform2f(u.view, px, py);
    gl.uniform1f(u.unit, (W + PAD * 2) / px);
    gl.uniform1f(u.t, t);
    gl.uniform1f(u.roll, cur.hx * .02 + cur.roll + Math.sin(t * .6) * .006);
    gl.uniform2f(u.turn, cur.hx, cur.hy);
    gl.uniform2f(u.gaze, gx * 5, gy * 3);
    gl.uniform2f(u.brow, cur.raise, cur.tilt);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    MOODS: Object.keys(MOODS),
    async mount(el, bytes) {
      canvas = el;
      art = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const flat = layer(W, H).getContext('2d', { willReadFrequently: true });
      flat.drawImage(art, 0, 0);
      alpha = flat.getImageData(0, 0, W, H).data;
      face = layer(FACE.w, FACE.h); fx = face.getContext('2d');
      eyes = cutEyes();
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
      canvas.addEventListener('webglcontextrestored', startGl);
      startGl();
      requestAnimationFrame(frame);
    },
    // True where she is actually painted, so clicks beside her pass through.
    hit(x, y) {
      if (!alpha) return false;
      const box = canvas.getBoundingClientRect(), k = (W + PAD * 2) / box.width;
      const ax = Math.round((x - box.left) * k - PAD), ay = Math.round((y - box.top) * k - PAD);
      return ax >= 0 && ay >= 0 && ax < W && ay < H && alpha[(ay * W + ax) * 4 + 3] > 120;
    },
    setMood(name) { if (MOODS[name]) mood = name; },
    lookAt(p) { cursor = p; },
    setMouthSource(fn) { mouthSource = fn; },
  };
})();
