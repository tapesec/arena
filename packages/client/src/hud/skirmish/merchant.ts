// The merchants of the shop, moved by the code from a few painted pieces (tripo-out/boutique/sources/atlas.py): the
// Nightrunner of the Dusk tosses a coin, the Golden of the Dawn holds a floating gem and blinks his third eye. One sheet of
// 960 x 768: the merchant at the top, below his face with the eyes closed, and his coin or gem. A shader leans, breathes and
// blinks the picture. Everything below is in pixels of the original picture, 1280 x 720.
import { merchantPicture } from "../../pictures";

const SECONDS = 4;
// Enough for such small moves, and half the work.
const FRAME_MS = 1000 / 30;
const STARS = 10;

const VERTEX = `attribute vec2 at; varying vec2 p; void main() { p = vec2(at.x * .5 + .5, .5 - at.y * .5) * vec2(1280., 720.); gl_Position = vec4(at, 0., 1.); }`;
const FRAGMENT = `precision highp float;
varying vec2 p;
uniform sampler2D sheet;
uniform float breath, dawn;
uniform vec4 headAt, handAt, restAt; // center, radii
uniform vec3 head;                   // angle, pivot
uniform vec2 hand, rest, feather;
uniform vec4 eyes[3]; uniform float lids[3];
uniform vec4 prop; uniform vec4 propBox; uniform float propTurn, propEdge; // center and size; box in the sheet
uniform vec4 stars[${STARS}];
uniform vec3 glow;                   // third eye: center, strength
float ease(float v) { v = clamp(v, 0., 1.); return v * v * (3. - 2. * v); }
float blob(vec4 b, float soft) { return ease((1. - length((p - b.xy) / b.zw)) / soft); }
vec4 pick(vec2 at) { return texture2D(sheet, at / vec2(960., 768.)); }
vec4 body(vec2 q) {
  vec4 c = q.x < 0. || q.y < 0. || q.x > 1280. || q.y > 718. ? vec4(0.) : pick(q * .75);
  for (int i = 0; i < 3; i++) {
    if (lids[i] <= 0.) continue;
    vec4 e = eyes[i];
    float m = ease((1. - length((q - e.xy) / e.zw)) / .35);
    if (lids[i] < 1.) m *= ease((e.y - e.w + 2. * e.w * lids[i] - q.y) / 6. + .5);
    if (m > 0.) c = mix(c, pick((q - vec2(600., 50.)) * .75 + vec2(16., 580.)), m);
  }
  return c;
}
vec4 thing(vec2 center, vec2 size) {
  float c = cos(propTurn), s = sin(propTurn);
  vec2 d = p - center;
  vec2 uv = vec2(c * d.x + s * d.y, c * d.y - s * d.x) / size + .5;
  return uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1. ? vec4(0.) : pick(propBox.xy + uv * propBox.zw);
}
void main() {
  vec2 move = vec2(0., -5. * breath * ease((640. - p.y) / 420.));
  vec2 arm = p - head.yz;
  move += blob(headAt, .55) * head.x * vec2(-arm.y, arm.x);
  move += blob(handAt, .7) * hand + blob(restAt, .8) * rest;
  move += dawn * ease((p.x - 880.) / 110.) * blob(vec4(930., 130., 130., 140.), .5) * feather;
  vec4 c = body(p - move);
  if (dawn > .5) {
    vec2 g = (p - prop.xy) / vec2(105., 90.);
    float halo = exp(-dot(g, g) * 1.6) * .36;
    c.rgb += vec3(1., .55, .12) * halo;
    c.a = max(c.a, halo);
  }
  if (propEdge > 0.) { vec4 under = thing(prop.xy + vec2(0., propEdge), prop.zw); under.rgb *= vec3(.55, .42, .3); c = c * (1. - under.a) + under; }
  vec4 top = thing(prop.xy, prop.zw);
  c = c * (1. - top.a) + top;
  vec2 e = (p - glow.xy) / vec2(46., 52.);
  c.rgb += vec3(1., .12, .2) * exp(-dot(e, e) * 1.6) * glow.z * c.a;
  for (int i = 0; i < ${STARS}; i++) {
    vec4 s = stars[i];
    if (s.w <= 0.) continue;
    vec2 d = abs(p - s.xy) / s.z;
    float m = min(1., exp(-d.x * 3. - d.y * d.y * 100.) + exp(-d.y * 3. - d.x * d.x * 100.) + exp(-dot(d, d) * 20.)) * s.w;
    c.rgb += vec3(1., .95, .75) * m;
    c.a = max(c.a, m);
  }
  gl_FragColor = clamp(c, 0., 1.);
}`;

const bump = (t: number, from: number, to: number) => (t <= from || t >= to ? 0 : Math.sin((Math.PI * (t - from)) / (to - from)));
// How closed an eye is around `at`.
const lid = (t: number, at: number, hold = 0.1, move = 0.11) => Math.max(0, 1 - Math.max(0, Math.abs(t - at) - hold / 2) / move);
const wave = (t: number, k = 1, shift = 0) => Math.sin(2 * Math.PI * ((k * t) / SECONDS + shift));
const radians = (degrees: number) => (degrees * Math.PI) / 180;

interface Look {
  eyes: number[];
  head: number[];
  pivot: [number, number];
  hand: number[];
  rest: number[];
  // Of the coin or the gem in the sheet.
  box: number[];
}
const LOOKS: [Look, Look] = [
  { eyes: [661, 156, 30, 22, 746, 175, 34, 22, 716, 103, 30, 38], head: [745, 150, 190, 200], pivot: [730, 300], hand: [190, 360, 200, 160], rest: [975, 650, 150, 90], box: [400, 560, 192, 142] },
  { eyes: [655, 150, 26, 20, 716, 166, 34, 22, 0, 0, 1, 1], head: [740, 190, 150, 190], pivot: [760, 300], hand: [215, 400, 190, 150], rest: [840, 600, 190, 110], box: [400, 560, 192, 189] },
];

interface Pose {
  breath: number;
  head: number;
  hand: [number, number];
  rest: [number, number];
  feather: [number, number];
  lids: [number, number, number];
  prop: [number, number, number, number];
  turn: number;
  edge: number;
  stars: [number, number, number, number][];
  glow: [number, number, number];
}

function duskPose(t: number): Pose {
  const breath = 0.5 - 0.5 * Math.cos((4 * Math.PI * t) / SECONDS);
  let hand = 0;
  let flying: { height: number; share: number; turns: number } | null = null;
  for (const [from, to, height, turns] of [[0.35, 1.15, 190, 3], [2, 3.1, 285, 4]]) {
    hand += -13 * bump(t, from - 0.1, from + 0.22) + 9 * bump(t, from - 0.33, from - 0.02) + 11 * bump(t, to - 0.03, to + 0.25);
    if (t < from || t > to) continue;
    const share = (t - from) / (to - from);
    flying = { height: 4 * share * (1 - share) * height, share, turns };
  }
  const y = flying ? 384 - flying.height : 384 - 3 * breath + hand;
  const flat = flying ? Math.max(0.14, Math.abs(Math.cos(flying.share * flying.turns * 2 * Math.PI + 1.32))) : 0.24;
  const blink = Math.max(lid(t, 1.55), lid(t, 3.55));
  const glints = [[746, 615, 0.3], [655, 612, 1.3], [860, 527, 2.2], [1012, 690, 2.9], [522, 688, 3.4], [640, 655, 1.9]];
  return {
    breath,
    head: radians(2.6 * ((flying?.height ?? 0) / 285) + 0.7 * wave(t)),
    hand: [0, hand],
    rest: [5 * wave(t, 2), 2.5 * wave(t, 4)],
    feather: [0, 0],
    lids: [blink, blink, 0],
    prop: [238, y - 2, 78, 78 * flat],
    turn: -0.06,
    edge: 5 * (1 - flat) + 3,
    stars: [
      [256, y - 20, 46, flying && flat > 0.93 ? 0.9 : 0],
      ...glints.map(([x, gy, at]): [number, number, number, number] => [x, gy, 44, 0.95 * bump(t, at, at + 0.5)]),
      [582, 176 - 4 * breath, 40, 0.5 + 0.4 * wave(t, 2)],
      [860, 262 - 3 * breath, 34, 0.4 + 0.4 * wave(t, 2, 0.5)],
    ],
    glow: [0, 0, 0],
  };
}

function dawnPose(t: number): Pose {
  const breath = 0.5 - 0.5 * Math.cos((4 * Math.PI * t) / SECONDS);
  const turn = radians(1.7 * wave(t));
  const blink = Math.max(lid(t, 1.1), lid(t, 1.42));
  const third = lid(t, 2.9, 0.22, 0.16);
  const [gx, gy] = [222, 205 + 13 * wave(t, 1, 0.1) - 4 * wave(t, 2)];
  const [ex, ey] = [716 - turn * (103 - 300), 103 + turn * (716 - 730) - 5 * breath];
  const glints = [[905, 618, 0.2], [963, 615, 0.6], [1021, 620, 1], [1068, 640, 1.4], [132, 374, 2], [192, 398, 2.4], [790, 440, 3.3]];
  return {
    breath,
    head: turn,
    hand: [0, 6 * wave(t, 1, 0.1)],
    rest: [0, -3 * Math.max(0, wave(t, 2))],
    feather: [5 * wave(t, 2, 0.1), 2 * wave(t, 2, 0.3)],
    lids: [blink, blink, third],
    prop: [gx, gy, 150 * (1 - 0.1 * Math.abs(wave(t))), 111],
    turn: 0.1 * wave(t, 1, 0.25),
    edge: 0,
    stars: [
      [gx - 38, gy - 38, 62, Math.max(0, wave(t, 1, 0.05))],
      [gx + 44, gy - 30, 44, Math.max(0, wave(t, 1, 0.55))],
      [ex - 5, ey - 14, 40, third < 0.1 ? 0.8 * bump(t, 3.15, 3.7) : 0],
      ...glints.map(([x, y, at]): [number, number, number, number] => [x, y, 42, 0.95 * bump(t, at, at + 0.5)]),
    ],
    glow: [ex, ey, Math.max(0, 0.3 + 0.3 * wave(t, 2, 0.2)) * (1 - third)],
  };
}

// Draws the merchant of this camp in `holder` until the returned function is called. still: a picture that does not move.
// Without WebGL, the painted picture alone.
export function showMerchant(holder: HTMLElement, camp: number, still: boolean): () => void {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  const url = merchantPicture(camp);
  const paint = () => {
    holder.style.backgroundImage = `url("${url}")`;
  };
  const program = gl && build(gl);
  if (!gl || !program) {
    paint();
    return () => {
      holder.style.backgroundImage = "";
    };
  }
  let frame = 0;
  let gone = false;
  const image = new Image();
  // (Published, the pictures come from another address.)
  image.crossOrigin = "anonymous";
  image.onerror = () => !gone && paint();
  image.onload = () => {
    if (gone) return;
    try {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    } catch {
      return paint();
    }
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.min(1280, Math.round(holder.clientWidth * scale));
    canvas.height = Math.round((canvas.width * 9) / 16);
    gl.viewport(0, 0, canvas.width, canvas.height);
    holder.appendChild(canvas);
    const look = LOOKS[camp === 1 ? 1 : 0];
    const at = (name: string) => gl.getUniformLocation(program, name);
    gl.uniform1f(at("dawn"), camp === 1 ? 0 : 1);
    gl.uniform4fv(at("headAt"), look.head);
    gl.uniform4fv(at("handAt"), look.hand);
    gl.uniform4fv(at("restAt"), look.rest);
    gl.uniform4fv(at("eyes"), look.eyes);
    gl.uniform4fv(at("propBox"), look.box);
    const moving = Object.fromEntries(["breath", "head", "hand", "rest", "feather", "lids", "prop", "propTurn", "propEdge", "stars", "glow"].map((name) => [name, at(name)]));
    const draw = (t: number) => {
      const pose = camp === 1 ? duskPose(t) : dawnPose(t);
      gl.uniform1f(moving.breath, pose.breath);
      gl.uniform3f(moving.head, pose.head, ...look.pivot);
      gl.uniform2fv(moving.hand, pose.hand);
      gl.uniform2fv(moving.rest, pose.rest);
      gl.uniform2fv(moving.feather, pose.feather);
      gl.uniform1fv(moving.lids, pose.lids);
      gl.uniform4fv(moving.prop, pose.prop);
      gl.uniform1f(moving.propTurn, pose.turn);
      gl.uniform1f(moving.propEdge, pose.edge);
      gl.uniform4fv(moving.stars, pose.stars.flat());
      gl.uniform3fv(moving.glow, pose.glow);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    if (still) return draw(0);
    const start = performance.now();
    let last = -Infinity;
    const next = (now: number) => {
      frame = requestAnimationFrame(next);
      if (now - last < FRAME_MS - 2) return;
      last = now;
      draw(((now - start) / 1000 + SECONDS) % SECONDS);
    };
    frame = requestAnimationFrame(next);
  };
  image.src = url;
  return () => {
    gone = true;
    cancelAnimationFrame(frame);
    canvas.remove();
    holder.style.backgroundImage = "";
    // A page may only have a few of these.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}

function build(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Merchant: no shader", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  return program;
}
