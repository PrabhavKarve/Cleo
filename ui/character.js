// Cleo's rig: a painted portrait bent by a shader for breathing, hair, head turns,
// brows and gaze. The mouth and eyelids are repainted on top. Below the neck she is a
// strip of film: lifting a hand to take her glasses off.
// A raised hand is also drawn on its own, so it can pass in front of face and glasses.
// All coordinates are pixels in the portrait.
const Character = (() => {
  const W = 1024, H = 1060, PAD = 24;              // PAD leaves room for movement
  const FACE = { x: 395, y: 205, w: 250, h: 200 }; // the part repainted each frame
  const CUT = 400;                                 // the film strip covers everything below this
  const LIFT = 85;                                 // she stands this much taller, so folded arms are in view
  const MID = 519.5;                               // the face's line of symmetry
  let selected = 'Cleo', original;
  const heads = new Map();
  const currentHead = () => heads.get(selected);
  const profiles = {
    Jinx: { box: [239, 0, 570, 518], skin: '#ffb99e', palette: 1 },
    Vexa: { full: true, skin: '#efad90', palette: 2 },
  };
  const GLASS = { x: 390, y: 222, w: 260, h: 90 }; // where her glasses sit

  const PIN = { x: 633, y: 251 };                 // the hinge she holds them by
  const REACH = { x: 560, y: 130, w: 464, h: 930 }; // the area a raised hand can cover

  const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }';
  const FRAG = `precision highp float;
uniform sampler2D art, from, to, hairA, hairB, glass, hand, popped; uniform float undone, worn, loose, raised; uniform vec3 hang; uniform vec2 view, gaze, turn, swing; uniform vec3 brow; uniform vec2 body; uniform float t, unit, roll, blend;
uniform float cloth, stretch, artH, palette;
uniform float zipTravel;
uniform vec2 reaction; // eyes widening, forearm visibility
const vec4 FACE = vec4(${FACE.x}., ${FACE.y}., ${FACE.x + FACE.w}., ${FACE.y + FACE.h}.);
const vec2 SIZE = vec2(${W}., ${H}.);
vec2 plain; // where a point sits in the artwork
vec2 rigid; // where a point sits on the head before the face itself moves
float blob(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return exp(-dot(d, d)); }
vec2 source(vec2 p){
  p.y = SIZE.y - (SIZE.y - p.y) / stretch; // crouching and springing up, wider as she gets shorter
  p.x = ${MID} + (p.x - ${MID}) * sqrt(stretch);
  // Idle sway and breathing: shoulders and chest rise, the waist barely moves.
  p.x -= sin(t * .8) * 4. * (1. - p.y / 1000.);
  p.y += sin(t * 1.7) * 3.2 * (1. - .8 * smoothstep(560., 900., p.y));
  // She leans from the waist, and her shoulders lift or drop with the sleeves following.
  p.x -= body.x * (1. - smoothstep(420., 1000., p.y));
  p.y += body.y * (blob(p, vec2(262., 585.), vec2(105., 125.)) + blob(p, vec2(778., 585.), vec2(105., 125.)) + .5 * (blob(p, vec2(215., 780.), vec2(80., 120.)) + blob(p, vec2(825., 780.), vec2(80., 120.))));
  // Hair: slow waves run down it, and it swings after her head and body move.
  // The map is stronger towards the tips and zero on skin and clothes.
  vec2 m = p / vec2(SIZE.x, SIZE.y);
  float w = mix(texture2D(hairA, m).a, texture2D(hairB, m).a, blend);
  if (palette > 1.5) w = .32 * smoothstep(90., 176., abs(p.x - 520.)) * smoothstep(145.,410.,p.y) * (1. - smoothstep(410.,510.,p.y));
  float side = sign(p.x - ${MID});
  float gust = .65 + .35 * sin(t * .37) * sin(t * .23 + 1.);
  vec2 wave = vec2(sin(t * 1.25 - p.y * .011 + p.x * .004) * 11. + sin(t * 2.3 - p.y * .021 + side) * 4.5, sin(t * 1.6 + p.x * .012) * 3.5);
  p -= (wave * gust + vec2(swing.x, swing.y) + vec2(side * abs(swing.y) * .35, 0.)) * w;
  // Folded forearms and sleeves bob after a landing.
  p.y -= swing.y * .3 * (blob(p, vec2(225., 900.), vec2(110., 90.)) + blob(p, vec2(820., 900.), vec2(110., 90.)));
  // She wears her collar wide open: both wings lean outwards, their tips the furthest.
  float wing = blob(p, vec2(402., 468.), vec2(80., 58.)) - blob(p, vec2(637., 468.), vec2(80., 58.));
  if (palette < 1.5) p += vec2(wing * (34. + 24. * smoothstep(430., 510., p.y)), -abs(wing) * 13.);
  // The other characters retain their small landing jolt.
  float near = blob(p, vec2(525., 815.), vec2(90., 60.));
  p.x -= (p.x - 525.) * .02 * cloth * near;
  // The head turns around the neck and fades out into the collar.
  float h = 1. - smoothstep(390., 530., p.y);
  vec2 pivot = vec2(${MID}, 440.), d = p - pivot;
  float a = -roll * h, c = cos(a), s = sin(a);
  p = pivot + mat2(c, s, -s, c) * d - turn * vec2(7., 5.) * h;
  rigid = p - turn * vec2(7., 5.) * .85;
  // The face shifts further than the hair around it, which reads as depth.
  p -= turn * vec2(7., 5.) * blob(p, vec2(${MID}, 300.), vec2(95., 105.));
  float bl = blob(p, vec2(470., 232.), vec2(36., 13.)), br = blob(p, vec2(569., 232.), vec2(36., 13.));
  p.y += brow.x * (bl + br) + brow.y * (bl * (p.x - 470.) - br * (p.x - 569.)) * .09 + brow.z * br; // z lifts one brow on its own
  if (reaction.x > 0.) {
    float eyes = blob(vec2(abs(p.x-520.),p.y),vec2(57.,260.),vec2(41.,29.));
    p.y -= reaction.x * eyes * (p.y - 262.) * .44;
  }
  p -= gaze * (blob(p, vec2(455., 262.), vec2(19., 14.)) + blob(p, vec2(584., 262.), vec2(19., 14.)));
  return p;
}
// Shade the shared animation frames in the selected palette, including her raised sleeve.
vec4 costume(vec4 color, vec2 q, bool foreground) {
  if (palette < .5 || color.a < .01) return color;
  vec3 rgb = color.rgb / color.a;
  float light = rgb.g;
  float dx = abs(q.x - 520.);
  float torso = (1. - smoothstep(102., 126., dx)) * (1. - smoothstep(775., 805., q.y));
  float hands = smoothstep(757., 795., q.y) * (1. - smoothstep(958., 987., q.y))
              * (1. - smoothstep(195., 224., dx));
  float palm = smoothstep(652., 690., q.x) * (1. - smoothstep(809., 821., q.x))
             * smoothstep(742., 760., q.y) * (1. - smoothstep(842., 858., q.y));
  float skinTone = foreground ? 1. : max(torso, max(hands, palm));
  float hair = (1. - skinTone) * smoothstep(.032, .070, rgb.r - rgb.b);
  hair = max(hair, smoothstep(302., 333., dx) * (1. - hands));
  vec3 black = vec3(.14,.16,.23) * pow(light, 3.) + .012;
  vec3 clothColor = vec3(.34,.11,.42) * pow(light, 3.) + vec3(.41,.32,.47) * pow(light, 18.);
  float fabric = smoothstep(.30,.55,light) * (1. - smoothstep(.029, .062, rgb.r - rgb.b));
  fabric *= 1. - torso * smoothstep(.005, .034, rgb.r - rgb.b);
  vec3 tint = mix(rgb * vec3(1.,.84,.81), clothColor, fabric);
  return vec4(mix(tint, black, hair) * color.a, color.a);
}
// Separate the moving metal tab and the two rows of teeth from the portrait.
// Sample the original pixels everywhere outside the narrow opening.
vec4 vexaJacket(vec2 p) {
  vec2 size = vec2(SIZE.x, artH);
  vec4 base = texture2D(art,p/size);
  float x = p.x - 503., d = abs(x), y = p.y;
  float tip = 817. + zipTravel;
  if (zipTravel <= 0. || d > 148. || y < 700. || y > tip+48.) return base;
  float tabY = y - zipTravel;
  if (tabY >= 817.) {
    float mask = (1.-smoothstep(11.,16.,d)) * (1.-smoothstep(858.,865.,tabY));
    return mix(base,texture2D(art,vec2(p.x,tabY)/size),mask);
  }
  // The teeth separate from the slider up to the fixed point on each
  // lapel. Translate each edge sideways, leaving the body in place.
  float slope = x < 0. ? .79 : .55;
  float oldY = min(y,817.);
  float h = 817.-oldY;
  float oldRow = 5. + slope*h - (x < 0. ? 5. : 0.)*smoothstep(70.,117.,h);
  float progress = (y-700.)/(tip-700.);
  float sep = slope * zipTravel * progress*progress*(2.-progress);
  // Flare the two sides only near full travel. Both ends stay pinned
  // so the teeth meet the pull and the upper lapels stay in place.
  float flare = smoothstep(0.,.44,progress) * (1.-smoothstep(.44,1.,progress));
  sep += 46. * flare * smoothstep(22., 118., zipTravel);
  float row = oldRow + sep - slope*max(0.,y-817.);
  float dist = d-row;
  if (dist > 22.) return base;
  float weight = smoothstep(0.,2.,sep);
  vec2 edge = vec2(503. + sign(x)*(oldRow + dist), oldY);
  vec4 tape = texture2D(art,edge/size);
  if (y > 817.) {
    // Continue the new rows using the pitch and finish of the closed track.
    float tooth = 1.-smoothstep(1.,2.8,abs(dist));
    vec3 metal = vec3(.56,.56,.58)+.33*cos(1.58*(y + d*.45)+sign(x));
    tape = vec4(mix(vec3(.046,.052,.068),metal,tooth),1.);
  }
  float side = smoothstep(-8.,-3.,dist)*(1.-smoothstep(9.,22.,dist));
  vec4 fabric = mix(base,tape,side);
  // Shade only the sliver previously covered by the teeth.
  float under = max(smoothstep(779.,805.,y),smoothstep(-11.,-3.,d-oldRow));
  vec3 shade = mix(vec3(.98,.71,.575),vec3(.86,.51,.39),smoothstep(735.,790.,y));
  shade = mix(shade,vec3(.96,.7,.56),smoothstep(790.,865.,y));
  shade += vec3(.07,.11,.09)*exp(-d*.055)*smoothstep(757.,792.,y);
  shade *= 1.-.13*exp(-abs(dist)*.23);
  // Continue the ink contours only up to the moving edge of the fabric.
  float arc = y-780.;
  float line = abs(abs(x+1.) - (13.5 + .62*arc + .006*arc*arc));
  float ink = (1.-smoothstep(1.4,2.9,line))*smoothstep(773.,780.,y);
  shade = mix(shade,vec3(.16,.075,.05),ink);
  vec4 behind = mix(base,vec4(shade,1.),under);
  return mix(base,mix(behind,fabric,smoothstep(-6.,-2.,dist)),weight);
}
vec4 skin(vec2 p){
  vec2 q = plain = source(p);
  if (q.x < 0. || q.y < 0. || q.x > SIZE.x || q.y > artH) return vec4(0.);
  vec2 at = q / vec2(SIZE.x, artH);
  // The live face is only painted into the main picture.
  if (palette > .5 && q.y < ${CUT}.) return texture2D(art, at);
  if (palette < .5 && q.x > FACE.x && q.y > FACE.y && q.x < FACE.z && q.y < FACE.w) return texture2D(art, at);
  if (palette > 1.5) {
    vec4 jacket = vexaJacket(q);
    // Hide the resting forearm below the elbow as the articulated one rises.
    float sleeve = smoothstep(729.,737.,q.x)*smoothstep(941.,982.,q.y);
    return jacket * (1. - reaction.y * sleeve);
  }
  vec2 low = vec2(q.x / SIZE.x, (q.y - ${CUT}.) / (artH - ${CUT}.));
  vec4 arms = mix(texture2D(from, low), texture2D(to, low), blend);
  // The open button is laid over whichever drawing is showing.
  vec2 b = smoothstep(vec2(468., 742.), vec2(480., 754.), q) * (1. - smoothstep(vec2(582., 827.), vec2(594., 835.), q));
  arms = mix(arms, texture2D(popped, low), b.x * b.y * undone);
  if (palette > .5) {
    vec4 head = texture2D(art, at);
    vec4 outfit = costume(arms, q, false);
    // Ease the loose strands into the silhouette below the portrait.
    if (q.y < 485.) {
      float edge = abs(q.x - 513.) - 219.;
      outfit *= 1. - smoothstep(0., 6., edge - (q.y - 400.) * 1.2);
    }
    if (q.y < 432. && abs(q.x - 520.) < 61.) {
      outfit = mix(vec4(.80,.51,.41,1.), outfit, smoothstep(410.,432.,q.y));
    }
    return head + outfit * (1. - head.a);
  }
  return mix(texture2D(art, at), arms, smoothstep(${CUT + 2}., ${CUT + 20}., q.y));
}
vec4 look(vec2 p){
  vec4 c = skin(p);
  if (reaction.y > 0.) {
    vec2 uv = (plain - vec2(420.,720.)) / vec2(560.,440.);
    if (uv.x>0. && uv.x<1. && uv.y>0. && uv.y<1.) {
      vec4 arm = texture2D(hand,uv)*reaction.y;
      c = arm + c*(1.-arm.a);
    }
  }
  // Glasses: fixed to her head, or hanging from her fingers by the hinge.
  vec2 pin = vec2(${PIN.x}., ${PIN.y}.), d = mix(rigid, plain, loose) - pin - hang.xy;
  float cs = cos(hang.z), sn = sin(hang.z);
  vec2 g = (pin + vec2(cs * d.x + sn * d.y, cs * d.y - sn * d.x) - vec2(${GLASS.x}., ${GLASS.y}.)) / vec2(${GLASS.w}., ${GLASS.h}.);
  if (g.x > 0. && g.y > 0. && g.x < 1. && g.y < 1.) { vec4 lens = texture2D(glass, g) * worn; c = lens + c * (1. - lens.a); }
  vec2 f = (plain - vec2(${REACH.x}., ${REACH.y}.)) / vec2(${REACH.w}., ${REACH.h}.);
  if (raised > 0. && f.x > 0. && f.y > 0. && f.x < 1. && f.y < 1.) {
    vec4 fingers = costume(texture2D(hand, f), vec2(520., 850.), true);
    fingers *= raised; c = fingers + c * (1. - fingers.a);
  }
  return c;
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

  // How lively she is when left alone: seconds between moves (from, to), the share of
  // them that are jumps, how often a jump turns into several, and how many at most.
  const ENERGY = { calm: [40, 70, .3, 0, 1], normal: [10, 16, .7, .4, 2], lively: [6, 10, .75, .6, 3] };

  // Clips are lists of [film frame, seconds, bold]. Bold steps are big, so they blend
  // into the next drawing; all other frames are shown whole, never see-through.
  const run = (a, b, s) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => [a + Math.sign(b - a) * i, s]);
  const POPPED = 1, LOOSE = 30; // the drawing with her button open, and her arms loosening
  // Glasses off: the hand rises (31 to 42), takes them, lowers them out of sight (43)
  // and returns. Putting them on is the same clip backwards.
  const LOW = 31, FACED = 42, AWAY = 43, FRAMES = 44;
  const OFF = [[LOOSE, .09, 1], ...run(LOW, 34, .04), ...run(35, 41, .04), [FACED, .5], ...run(41, 36, .045), [35, .4], ...run(34, 32, .045), [LOW, .06, 1], [AWAY, .55, 1], [LOW, .09, 1], [LOOSE, .09, 1]];
  const ON = [...OFF].reverse();
  // Where her fingertips are in frames 31 to 43.
  const TIPS = [[754, 699], [748, 636], [741, 573], [734, 505], [727, 436], [722, 425], [710, 396], [692, 357], [671, 318], [650, 285], [635, 262], [629, 253], [870, 1190]];

  let canvas, art, gl, u, face, fx, eyes;
  let film = [], reel = [], textures = {}; // film: { image, alpha, hair }, reel: { art, hair }
  let clip = null, at = 0, since = 0, glance = 0, quirk = 0, grin = 0; // clip playing, step in it, seconds on that step; looking down, one brow up, smirking at you
  const body = { x: 0, y: 0, vx: 0, vy: 0 }; let popNext = false; // her lean and shoulders, as springs; her shirt jolts when she lands
  let undone = false, kept = false, popAt = -9, noticed = false; // button open, closed on request (then it stays so), last jolt, whether she looks down at it
  let hands = [], fingers = []; // raised-hand pictures and their textures
  const now = () => clip ? clip[at][0] : 0;
  let energy = ENERGY.normal, hops = 0, jumpAt = -9, tossAt = -9, nextIdle = 14, busy = () => false;
  const swing = { x: 0, y: 0, vx: 0, vy: 0 }; let wanted = null, wearing = true, lastHx = 0, lastHop = 0, clock = 0;
  const cur = { ...MOODS.neutral, hx: 0, hy: 0, open: 0, wide: 0, round: 0, drawn: 0 };
  let mood = 'neutral', cursor = { x: 0, y: 0 }, last = 0, lastSound = -9;
  let nextBlink = 2, blinkAt = -1;
  let mouthSource = () => ({ open: 0, wide: 0, round: 0 });

  const layer = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const zipArm = layer(560, 440);
  const smooth = (a,b,t) => {
    const k = Math.max(0, Math.min(1, (t-a)/(b-a)));
    return k*k*(3-2*k);
  };

  // All times are relative to the final landing. The pull stays put until
  // the fingers have closed on it and the arm lets go only after it stops.
  const ZIP_TRAVEL = 118; // portrait pixels, shared by the tab and the grip
  const ZIP_DONE = 2.56;
  // Offline previews and missing or repeated model lines use a rotating backup.
  const backups = [
    "Gravity, you sneaky bastard.",
    "My zipper just tried to launch a solo career.",
    "You saw nothing. Especially if anyone asks.",
    "Damn. That was one hell of a systems check.",
    "I'm billing you for the emergency tailoring.",
    "Next time, I'm jumping in a damn spacesuit.",
    "Hell of a way to test the dress code.",
    "Somebody put that zipper on probation.",
  ];
  const recent = [];
  let backup = Math.floor(Math.random() * backups.length);
  function reactionLine(quip) {
    const key = line => line.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    for (let i = 0; i < backups.length && (!quip || recent.includes(key(quip))); i++)
      quip = backups[backup++ % backups.length];
    recent.push(key(quip));
    if (recent.length > 6) recent.shift();
    return quip;
  }
  function zipPose(t) {
    const open = smooth(0,.5,t) * (1-smooth(1.28,1.92,t));
    const reach = smooth(.67,1.17,t) * (1-smooth(2.06,ZIP_DONE,t));
    return {
      travel: ZIP_TRAVEL * open, reach,
      shock: smooth(.16,.34,t) * (1-smooth(.8,1.28,t)),
      look: smooth(.46,.74,t) * (1-smooth(1.88,2.24,t)),
      grip: smooth(1.1,1.24,t) * (1-smooth(1.95,2.1,t)),
      arm: smooth(0,.19,reach)
    };
  }

  function drawZipArm({ travel, reach, grip }) {
    const g = zipArm.getContext('2d');
    g.clearRect(0,0,560,440);
    g.save();
    // Rotate about the elbow. At full reach the thumb and index finger
    // are at (503, 840 + travel), the centre of the tab in vexaJacket.
    const dy = 966 - (840 + travel);
    const angle = -1.72 + (1.72 + Math.atan2(dy,282))*reach;
    const length = Math.hypot(282,dy);
    g.translate(785-420,966-720);
    g.rotate(angle);
    g.translate(-length,0);
    g.lineJoin = g.lineCap = 'round';
    function shape(path, fill, stroke='#341e20', width=2.2) {
      const p = new Path2D(path);
      g.fillStyle = fill; g.fill(p);
      if (stroke) { g.strokeStyle=stroke; g.lineWidth=width; g.stroke(p); }
    }
    function gradient(y, h, stops) {
      const grad = g.createLinearGradient(0,y,0,y+h);
      stops.forEach(([at,c]) => grad.addColorStop(at,c));
      return grad;
    }
    g.shadowColor='rgba(0,0,0,.36)'; g.shadowBlur=10; g.shadowOffsetY=8;
    const skin = gradient(-35,78,[[0,'#ffe0c3'],[.47,'#efad90'],[1,'#b86550']]);
    shape('M133 -28 L82 -24 Q59 -38 31 -28 L7 -17 Q-6 -7 1 3 L18 23 Q33 45 67 31 L130 37 Z',skin);
    g.save();
    g.translate(99,0);
    g.scale((length-99)/185,1);
    const leather=gradient(-56,118,[[0,'#161923'],[.12,'#586675'],[.26,'#161d26'],[.52,'#353e49'],[.76,'#0b0f16'],[1,'#030509']]);
    shape('M-7 -36 Q8 -45 22 -39 Q48 -52 99 -50 L139 -57 Q186 -69 221 -42 Q247 -14 235 22 Q228 57 193 62 Q149 67 102 54 L27 47 Q3 52 -9 41 Q-20 3 -7 -36Z',leather,'#05070c',3);
    g.shadowColor='transparent';
    shape('M27 -33 Q74 -51 128 -39 Q81 -38 49 -25 L30 -21Z','#97aabb80',null);
    shape('M133 -46 Q182 -24 197 -34 Q174 -16 143 -22 L173 -26Z','#02050c',null);
    shape('M-8 -37 Q-19 -7 -9 41 L14 45 Q4 7 14 -39Z',leather,'#080b10');
    shape('M23 18 Q92 29 177 26 L188 29 Q114 36 25 22Z','#030509',null);
    g.restore();
    g.shadowColor='transparent';
    // Curled fingers, then the index finger and thumb over the metal tab.
    for (let i=0; i<3; i++) {
      g.save(); g.translate(13+5*i,3+11*i); g.rotate(-.12);
      shape('M38 -8 L4 -8 Q-8 -7 -5 2 Q-3 8 9 8 L29 9 Q41 8 43 3',gradient(-8,17,[[0,'#ffd1af'],[1,'#d9886d']]));
      g.restore();
    }
    g.save(); g.rotate(.32*(1-grip));
    shape('M63 -22 Q43 -38 20 -29 L-4 -17 Q-12 -10 -6 -3 Q-2 0 6 -4 L26 -13 L50 -9',skin);
    g.restore();
    g.save(); g.translate(0,11*(1-grip));
    shape('M64 14 Q47 0 23 3 L5 0 Q-5 -1 -5 7 Q-4 14 14 17 L36 21 Q48 24 58 20',skin);
    shape('M1 4 Q5 2 12 5 L11 11 Q1 11 1 4','#ffdace','#b77869',1);
    g.restore(); g.restore();
  }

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
    const texture = (upload) => {
      const id = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, id);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      upload();
      return id;
    };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const load = (source) => texture(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source));
    reel = film.map((f) => ({ art: load(f.image), hair: load(f.hair) }));
    textures.art = load(art);
    textures.zipArm = load(zipArm);
    textures.glass = load(drawGlasses(true)); textures.held = load(drawGlasses(false));
    fingers = hands.map(load);
    ['art', 'from', 'to', 'hairA', 'hairB', 'glass', 'hand', 'popped'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(program, n), i));
    u = Object.fromEntries(['view', 't', 'unit', 'roll', 'turn', 'gaze', 'brow', 'swing', 'body', 'blend', 'cloth', 'zipTravel', 'reaction', 'stretch', 'artH', 'palette', 'undone', 'worn', 'loose', 'raised', 'hang'].map((n) => [n, gl.getUniformLocation(program, n)]));
  }

  // Slim dark frames. A layer of their own, so she can blink behind them.
  function drawGlasses(onFace) {
    const k = 2, c = layer(GLASS.w * k, GLASS.h * k), g = c.getContext('2d');
    g.scale(k, k); g.translate(MID - GLASS.x, -GLASS.y);
    g.lineCap = g.lineJoin = 'round';
    const lens = new Path2D('M19 243 C19 238 23 236.5 30 236 L96 234 C108 233.5 114 236 113 244 L109 274 C107 287 98 293 82 293.5 L52 293.5 C34 293.5 26 287 23 272 Z');
    const top = new Path2D('M19.5 246 C19 238 23 236.5 30 236 L96 234 C108 233.5 114 236 112.6 247');
    for (const s of [-1, 1]) {
      g.save(); g.scale(s, 1);
      g.save(); g.translate(0, 3); g.strokeStyle = 'rgba(150,80,50,.2)'; g.lineWidth = 3.5; g.stroke(lens); g.restore(); // shadow on her skin
      g.fillStyle = 'rgba(150,205,255,.07)'; g.fill(lens);
      g.strokeStyle = '#1c181d'; g.lineWidth = 2.6; g.stroke(lens);
      g.lineWidth = 5; g.stroke(top); // heavier along the brow
      g.beginPath(); g.moveTo(112, 242); g.lineTo(121, 241); g.lineWidth = 5; g.stroke(); // hinge, then hidden by her hair
      g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(36, 235); g.lineTo(92, 233.4); g.stroke();
      g.restore();
      g.save(); g.scale(s, 1); g.clip(lens); g.scale(s, 1); // glare leans the same way on both sides
      g.fillStyle = 'rgba(255,255,255,.15)';
      const x = s * 66 + 22;
      g.beginPath(); g.moveTo(x, 230); g.lineTo(x + 17, 230); g.lineTo(x - 17, 298); g.lineTo(x - 34, 298); g.fill();
      g.beginPath(); g.moveTo(x + 23, 230); g.lineTo(x + 28, 230); g.lineTo(x - 6, 298); g.lineTo(x - 11, 298); g.fill();
      g.restore();
    }
    g.strokeStyle = '#1c181d'; g.lineWidth = 3.4; // bridge
    g.beginPath(); g.moveTo(-20, 252); g.quadraticCurveTo(0, 243, 20, 252); g.stroke();
    if (!onFace) return c;
    // The loose strand across her face falls in front of them.
    g.globalCompositeOperation = 'destination-out'; g.translate(-MID, 0); g.lineWidth = 6.5; g.strokeStyle = 'rgba(0,0,0,.9)';
    g.beginPath(); g.moveTo(480, 222); g.lineTo(469, 255); g.lineTo(459.5, 277); g.lineTo(447, 300); g.stroke();
    return c;
  }

  // Build the hair motion mask and hit map once per pose.
  function study(image) {
    const flat = layer(W, H).getContext('2d', { willReadFrequently: true });
    flat.drawImage(art, 0, 0);
    flat.clearRect(0, CUT, W, H); flat.drawImage(image, 0, CUT, W, art.height - CUT);
    const px = flat.getImageData(0, 0, W, H).data, S = 4, w = W / S, h = H / S;
    const alpha = new Uint8Array(w * h);
    const small = layer(w, h), g = small.getContext('2d'), out = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * S * W + x * S) * 4, r = px[i], gr = px[i + 1], b = px[i + 2];
      alpha[y * w + x] = px[i + 3];
      const X = x * S, Y = y * S, outer = X < 330 || X > 715;
      const blond = px[i + 3] > 30 && r < 240 && r - b > .1 * r && r - gr < .17 * r && r > (outer ? 20 : 95);
      const face = ((X - MID) / 135) ** 2 + ((Y - 290) / 150) ** 2 < 1, neck = Math.abs(X - MID) < 90 && Y > 380;
      const free = Math.min(1, Math.max(0, (Y - 170) / 620)) * (outer ? 1 : .38);
      out.data[(y * w + x) * 4 + 3] = (blond || px[i + 3] < 30) && !face && !neck ? 255 * free ** 1.2 : 0;
    }
    g.putImageData(out, 0, 0);
    const hair = layer(w, h), soft = hair.getContext('2d');
    soft.filter = 'blur(4px)';
    soft.drawImage(small, 0, 0);
    return { image, alpha, hair };
  }

  // ---------- gestures ----------
  let releasePending = false, releaseAt = -Infinity;
  let onZipDone = null;
  function finishZip(t) {
    if (releaseAt === -Infinity || t - releaseAt < ZIP_DONE) return;
    releaseAt = -Infinity;
    const done = onZipDone;
    onZipDone = null;
    done?.();
  }
  function gesture(name, requested = true, done = null, quip = '') {
    if (name === 'jump') {
      if (clock - jumpAt > 1.2) {
        jumpAt = clock; popNext = true;
        releasePending = requested && !!currentHead()?.full;
        onZipDone = releasePending && done ? () => done(reactionLine(quip)) : null;
        releaseAt = -Infinity;
        hops = Math.random() < energy[3] ? 1 + Math.floor(Math.random() * (energy[4] - 1)) : 0;
      }
    }
    else if (name === 'hair') tossAt = clock;
    else if (name === 'button' && !currentHead()?.full) { undone = false; kept = true; }
    else return;
    nextIdle = clock + energy[0] + Math.random() * (energy[1] - energy[0]);
  }

  function jolt() {
    if (releasePending) {
      releasePending = false;
      releaseAt = clock;
    }
    if (clip || film.length !== FRAMES) return;
    if (currentHead()?.full) return;
    if (kept) return;
    noticed = !undone; undone = true; popAt = clock;
  }

  function play(steps) { clip = steps; at = 0; since = 0; }

  function moveArms(dt) {
    if (currentHead()?.full) {
      if (wanted !== null) wearing = wanted;
      return;
    }
    if (!clip && wanted !== null && wanted !== wearing) {
      if (film.length === FRAMES) play(wanted ? ON : OFF); else wearing = wanted;
    }
    if (!clip) return;
    since += dt;
    while (clip && since >= clip[at][1]) {
      since -= clip[at][1];
      if (++at < clip.length) continue;
      wearing = clip === ON;
      clip = null; at = 0;
    }
  }

  // Where the glasses are: on her face, in her fingers, or out of sight.
  function holdGlasses() {
    const f = now(), swap = clip === OFF || clip === ON, taken = at > clip?.findIndex((s) => s[0] === FACED);
    if (!swap || (clip === OFF ? !taken : at >= clip.findIndex((s) => s[0] === FACED))) return { worn: swap || wearing ? 1 : 0, loose: 0, hang: [0, Math.max(-4, Math.min(4, swing.y * .14)), 0] }; // they hop on her nose
    const away = clip.findIndex((s) => s[0] === AWAY);
    if (clip === OFF ? at > away : at < away) return { worn: 0, loose: 1, hang: [0, 0, 0] };
    let [x, y] = TIPS[f - LOW];
    if (f === AWAY) { // the last stretch down, or the first one up
      const k = clip === OFF ? Math.min(1, since / .2) : Math.min(1, (clip[at][1] - since) / .2);
      [x, y] = TIPS[0].map((v, i) => v + (TIPS[AWAY - LOW][i] - v) * k);
    }
    const lean = f === AWAY ? -1.25 : f < 35 ? -1.25 + .075 * (f - LOW) : -.95 * (FACED - f) / 7;
    return { worn: 1, loose: 1, hang: [x - PIN.x, y - PIN.y, lean] };
  }

  // Height above the ground and body stretch over one jump.
  function hop(s) {
    if (s < 0 || s > 1.9) return { y: 0, stretch: 1 };
    if (s < .2) return { y: 0, stretch: 1 - .045 * Math.sin((s / .2) * Math.PI / 2) };
    if (s < .66) { const k = (s - .2) / .46; return { y: 88 * 4 * k * (1 - k), stretch: 1 + .03 * Math.cos(k * Math.PI) ** 2 - .045 * Math.max(0, 1 - k * 9) }; }
    const k = s - .66; // she lands softly and springs back a few times
    return { y: 0, stretch: 1 - .075 * Math.exp(-k * 3.6) * Math.sin(k * 15) * Math.min(1, (1.9 - s) * 4) };
  }

  // Fit the complete reference to the eye and mouth anchors without changing
  // its aspect ratio. Key only the white backdrop connected to the perimeter.
  function fullPortrait(image, profile) {
    const scale = .75, width = image.width * scale;
    const portrait = layer(W, Math.ceil(image.height * scale));
    const g = portrait.getContext('2d');
    g.drawImage(image, MID - width / 2, 0, width, image.height * scale);
    const pixels = g.getImageData(0, 0, W, portrait.height), alpha = pixels.data;
    const count = W * portrait.height, queue = new Uint32Array(count);
    let read = 0, end = 0;
    function visit(n) {
      const i = 4 * n;
      if (!alpha[i+3] || Math.min(alpha[i], alpha[i+1], alpha[i+2]) < 206) return;
      alpha[i+3] = 0;
      queue[end++] = n;
    }
    for (let x = 0; x < W; x++) { visit(x); visit(count - W + x); }
    // Narrow gaps between the loose hair and the collar are enclosed by ink.
    for (let y = 343; y < 498; y++) {
      for (let x = 299; x < 402; x++) {
        visit(y * W + x); visit(y * W + 1038 - x);
      }
    }
    while (read < end) {
      const n = queue[read++];
      visit(n - W); visit(n + W); visit(n - 1); visit(n + 1);
    }
    // Soften the antialiased white fringe on the outside contour.
    for (let n = 0; n < end; n++) {
      for (const k of [queue[n]-1, queue[n]+1, queue[n]-W, queue[n]+W]) {
        const i = k*4;
        if (alpha[i+3]) alpha[i+3] = Math.min(alpha[i+3], 255 - Math.min(alpha[i],alpha[i+1],alpha[i+2]));
      }
    }
    g.putImageData(pixels, 0, 0);
    return { ...profile, portrait, alpha };
  }

  // Map the portrait's pupils and lips onto the shared face coordinates.
  // Below CUT only the two locks of hair and chin overlay the moving body.
  function makePortrait(head, profile) {
    if (profile.full) return fullPortrait(head, profile);
    const portrait = layer(W, original.height);
    const g = portrait.getContext('2d');
    g.fillStyle = '#0b0c14';
    g.fill(new Path2D('M291 401 Q334 330 350 235 L682 235 Q696 335 735 401 Z'));
    g.fillStyle = '#ca8169';
    g.fillRect(458, 352, 121, CUT - 350);
    g.drawImage(head, ...profile.box);
    return { ...profile, portrait, alpha: g.getImageData(0, 0, W, CUT).data };
  }

  function setCharacter(name) {
    if (name !== selected) {
      if (currentHead()?.full || profiles[name]?.full) { clip = null; at = 0; since = 0; }
      popNext = false;
      releasePending = false;
      releaseAt = -Infinity;
      onZipDone = null;
      noticed = false; popAt = -9;
    }
    selected = name;
    if (!gl) return;
    const next = currentHead()?.portrait ?? original;
    if (next === art) return;
    art = next;
    eyes = cutEyes();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures.art);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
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
        skin: make((g) => { g.fillStyle = currentHead()?.skin ?? '#fce3cd'; g.fillRect(0, 0, w, h); }),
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
    const skin = currentHead()?.skin ?? '#fde8d3';
    g.addColorStop(0, skin); g.addColorStop(1, skin + '00');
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
    const dt = Math.min(.1, (ms - last) / 1000), t = clock = ms / 1000;
    last = ms;
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    // When it pops she looks down at it, then up at you with a smirk.
    const e = t - popAt, smirk = noticed && e > 1.5 && e < 3.2;

    if (t > nextIdle) {
      if (busy()) nextIdle = t + 6;
      else { const x = Math.random(); gesture(x < energy[2] ? 'jump' : 'hair', false); }
    }
    moveArms(dt);
    if (hops && t - jumpAt > .72) { hops--; jumpAt = t - .2; }
    if (popNext && !hops && t - jumpAt > .68) { popNext = false; jolt(); }
    finishZip(t);
    const elapsed = t - releaseAt, pose = zipPose(elapsed);
    // This expression is local to the action. setMood('surprised') would
    // trigger a second jump and overwrite her conversational mood.
    const m = pose.shock > .12 ? MOODS.surprised : MOODS[smirk && mood === 'neutral' ? 'smug' : mood];
    for (const k of Object.keys(m)) if (k !== 'own') cur[k] += (m[k] - cur[k]) * ease(7+pose.shock*15);
    canvas.classList.toggle('full-portrait', !!currentHead()?.full);
    const box = canvas.getBoundingClientRect(), css = box.width / (W + PAD * 2);
    let gx = Math.tanh((cursor.x - box.left - (MID + PAD) * css) / 420), gy = Math.tanh((cursor.y - box.top - 290 * css) / 360);
    if (cur.look > .1) { gx += (.7 - gx) * cur.look; gy += (-.8 - gy) * cur.look; }
    if (cur.look < -.1) { gx += (-.7 - gx) * -cur.look; gy += (.6 - gy) * -cur.look; }
    const shown = now();
    glance += ((noticed && e > .15 && e < 1.5 ? 1 : pose.look) - glance) * ease(9);
    quirk += ((noticed && e > .3 && e < 3.2 ? 1 : 0) - quirk) * ease(9);
    grin += ((smirk ? 1 : 0) - grin) * ease(8);
    gx *= (1 - glance) * (1 - grin); gy *= 1 - grin; gy += (1.25 - gy) * glance;
    const mouth = mouthSource();
    if (mouth.open > .02) lastSound = t;
    const talking = t - lastSound < .45;
    cur.hx += (gx + Math.sin(t * .7) * .12 - cur.hx) * ease(4);
    cur.hy += (gy + Math.sin(t * .9) * .1 + mouth.open * .3 - cur.hy) * ease(4);
    cur.open += (Math.max(mouth.open, talking ? 0 : cur.rest, pose.shock*.76) - cur.open) * ease(32);
    cur.wide += (mouth.wide - cur.wide) * ease(20);
    cur.round += (Math.max(mouth.round, pose.shock) - cur.round) * ease(20);
    cur.drawn += ((talking || m.own ? 1 : 0) - cur.drawn) * ease(22);

    // Hair is a loose spring pulled by the head, the jump and a toss.
    const jump = hop(t - jumpAt), toss = (t - tossAt) / .7;
    const tossing = toss >= 0 && toss < 1 ? Math.sin(toss * Math.PI * 2) : 0;
    const pullX = -(cur.hx - lastHx) / dt * 9 - tossing * 40 - body.vx * .35, pullY = Math.max(-60, Math.min(60, (jump.y - lastHop) / dt * .11));
    lastHx = cur.hx; lastHop = jump.y;
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      swing.vx += ((pullX - swing.x) * 46 - swing.vx * 4.2) * h; swing.x += swing.vx * h;
      swing.vy += ((pullY - swing.y) * 70 - swing.vy * 6) * h; swing.y += swing.vy * h;
    }
    canvas.style.translate = `0 ${-((jump.y + (film.length > 1 ? LIFT : 0)) * css).toFixed(2)}px`;

    if (t > nextBlink && pose.shock < .05) { blinkAt = t; nextBlink = t + (Math.random() < .15 ? .3 : 2 + Math.random() * 4); }
    const b = (t - blinkAt) / .19, blink = b >= 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
    paintFace(Math.max(blink, cur.lids));

    const px = Math.round(box.width * devicePixelRatio), py = Math.round(box.height * devicePixelRatio);
    if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
    gl.viewport(0, 0, px, py);
    const use = (unit, id) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, id); };
    const [, secs, bold] = clip?.[at] || [], a = reel[shown], z = reel[clip?.[at + 1]?.[0] ?? 0];
    const blend = bold ? Math.max(0, 1 - (secs - since) / .035) : 0;
    use(1, a.art); use(2, z.art); use(3, a.hair); use(4, z.hair); const spec = holdGlasses();
    use(5, spec.loose ? textures.held : textures.glass); use(6, fingers[shown - LOW] || textures.held); use(7, (reel[POPPED] || a).art); use(0, textures.art);
    if (pose.arm > 0) {
      drawZipArm(pose);
      use(6, textures.zipArm);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, zipArm);
      use(0, textures.art);
    }
    gl.uniform2f(u.reaction, pose.shock, pose.arm);
    gl.uniform1f(u.worn, spec.worn); gl.uniform1f(u.loose, spec.loose); gl.uniform3f(u.hang, ...spec.hang);
    gl.uniform1f(u.raised, fingers[shown - LOW] ? 1 - blend : 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, FACE.x, FACE.y, gl.RGBA, gl.UNSIGNED_BYTE, face);
    gl.uniform2f(u.view, px, py);
    gl.uniform1f(u.unit, (W + PAD * 2) / px);
    gl.uniform1f(u.t, t);
    gl.uniform1f(u.blend, blend);
    const pop = e < 1.5 ? Math.exp(-e * 6) * Math.cos(e * 24) : 0; // the cloth gives as the button pops
    gl.uniform1f(u.cloth, noticed ? pop * 6 : 0);
    gl.uniform1f(u.undone, undone ? 1 : 0);
    // The rest of her reacts too: a startled shrug, then a lean to look.
    const startled = e < .3 ? (noticed ? 1 : .5) : pose.shock;
    const leanTo = startled * -12 + glance * 9 - grin * 7, liftTo = startled * 20;
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      body.vx += ((leanTo - body.x) * 110 - body.vx * 11) * h; body.x += body.vx * h;
      body.vy += ((liftTo - body.y) * 190 - body.vy * 12) * h; body.y += body.vy * h;
    }
    // Use the jump's vertical translation alone for the full portrait.
    const full = currentHead()?.full;
    gl.uniform2f(u.body, full ? 0 : body.x, full ? 0 : body.y);
    gl.uniform1f(u.stretch, full ? 1 : jump.stretch);
    gl.uniform1f(u.artH, art.height);
    gl.uniform1f(u.zipTravel, pose.travel);
    gl.uniform1f(u.palette, currentHead()?.palette ?? 0);
    gl.uniform2f(u.swing, Math.max(-34, Math.min(34, swing.x)), Math.max(-34, Math.min(34, swing.y)));
    gl.uniform1f(u.roll, tossing * .05 + cur.hx * .02 + cur.roll + (glance - grin) * .03 + Math.sin(t * .6) * .006);
    gl.uniform2f(u.turn, cur.hx, cur.hy);
    gl.uniform2f(u.gaze, gx * 5, gy * 3);
    gl.uniform3f(u.brow, cur.raise, cur.tilt, quirk * 8);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    MOODS: Object.keys(MOODS),
    setCharacter,
    async mount(el, { base, poses, raised, portraits = {} }) {
      canvas = el;
      const open = (bytes) => createImageBitmap(new Blob([bytes]));
      original = art = await open(base);
      const strips = poses ? await Promise.all(poses.map(open)) : [await createImageBitmap(art, 0, CUT, W, art.height - CUT)];
      film = strips.map(study);
      hands = poses ? await Promise.all(raised.map(open)) : [];
      for (const [name, bytes] of Object.entries(portraits)) {
        heads.set(name, makePortrait(await open(bytes), profiles[name]));
      }
      art = currentHead()?.portrait ?? original;
      face = layer(FACE.w, FACE.h); fx = face.getContext('2d');
      eyes = cutEyes();
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
      canvas.addEventListener('webglcontextrestored', startGl);
      startGl();
      requestAnimationFrame(frame);
    },
    // True where she is actually painted, so clicks beside her pass through.
    hit(x, y) {
      const alpha = film[now()]?.alpha;
      if (!alpha) return false;
      const box = canvas.getBoundingClientRect(), k = (W + PAD * 2) / box.width;
      const ax = Math.round((x - box.left) * k - PAD), ay = Math.round((y - box.top) * k - PAD);
      if (currentHead() && (currentHead().full || ay < CUT)) return ax >= 0 && ax < W && ay >= 0 && currentHead().alpha[(ay * W + ax) * 4 + 3] > 120;
      return ax >= 0 && ay >= 0 && ax < W && ay < H && alpha[(ay >> 2) * (W / 4) + (ax >> 2)] > 120;
    },
    setMood(name) {
      if (!MOODS[name]) return;
      if (name !== mood && name === 'surprised') gesture('jump', false);
      mood = name;
    },
    gesture,
    setGlasses(on) { if (wanted === null) wearing = on; wanted = on; }, // she takes them off or puts them on by hand
    setEnergy(name) { const e = ENERGY[name] || ENERGY.normal; if (e !== energy) { energy = e; nextIdle = Math.min(nextIdle, clock + e[1]); } },
    setBusy(fn) { busy = fn; }, // no idle gestures while she is needed
    lookAt(p) { cursor = p; },
    setMouthSource(fn) { mouthSource = fn; },
  };
})();
