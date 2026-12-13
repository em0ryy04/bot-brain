import * as THREE from "./three.module.min.js";

const $ = (s) => document.querySelector(s);
const app = $("#app"), stage = $("#stage"), canvas = $("#gl");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SHAPES = ["brain", "planet", "galaxy", "blackhole"];
const SHAPE_R = { brain: 1.75, planet: 2.7, galaxy: 2.9, blackhole: 2.75 };
const ZMIN = 0.5, ZMAX = 2.8, FOV = 45;
const N = Math.min(screen.width, screen.height) < 700 ? 3800 : 6500;

const S = { data: null, json: "", shape: "brain", selected: -1, panel: "none", legendPref: null, cfg: { rotate: true, fly: true, bubbles: true, links: true }, zoom: 1, menu: false, immersive: false, fetchedAt: 0, fetchOk: true };
let NB = 0;

// ---------- data helpers ----------
const UPD = () => Date.parse(S.data.updatedISO);
const statusOf = (b) => (!b.events.length || !b.last ? "idle" : UPD() - Date.parse(b.last) <= 3 * 864e5 ? "active" : "quiet");
function statusLabel(b) {
  const s = statusOf(b);
  return s === "active" ? "Active in the last 3 days" : s === "quiet" ? "Quiet. Last activity " + b.events[0].t : "Idle. No readable activity of its own";
}
function relTime(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + " hr ago";
  const d = Math.floor(h / 24);
  return d + (d === 1 ? " day ago" : " days ago");
}
const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// ---------- shapes ----------
function mulberry32(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function genShape(kind, seed) {
  const rng = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rng() + 1e-9)) * Math.cos(6.2831853 * rng());
  const out = new Float32Array(N * 3);
  const dir = () => { let dx = gauss(), dy = gauss(), dz = gauss(); const l = Math.hypot(dx, dy, dz) || 1; return [dx / l, dy / l, dz / l]; };
  for (let i = 0; i < N; i++) {
    let x = 0, y = 0, z = 0;
    if (kind === "brain") {
      const r = rng();
      if (r < 0.88) {
        const [dx, dy, dz] = dir();
        const shell = rng() < 0.8 ? 1 : 0.55 + 0.45 * Math.cbrt(rng());
        const wr = 1 + 0.07 * Math.sin(dx * 9 + dy * 4) * Math.sin(dz * 8 - dx * 3) + 0.04 * Math.sin(dy * 14 + dz * 5);
        x = dx * 1.55 * shell * wr; y = dy * 1.05 * shell * wr; z = dz * 1.2 * shell * wr;
        if (y < -0.35) y = -0.35 + (y + 0.35) * 0.55;
        z += z >= 0 ? 0.06 : -0.06;
        if (y > 0) y -= 0.18 * Math.exp(-(z * z) / 0.012) * Math.min(1, y);
      } else if (r < 0.97) {
        const [dx, dy, dz] = dir();
        x = -1.0 + dx * 0.62; y = -0.78 + dy * 0.36; z = dz * 0.62; y += 0.02 * Math.sin(x * 40);
      } else {
        const a = rng() * 6.2831853, rr = 0.13 * Math.sqrt(rng()), h = rng();
        x = -0.4 - 0.12 * h + rr * Math.cos(a); y = -0.75 - h * 0.7; z = rr * Math.sin(a);
      }
    } else if (kind === "planet") {
      if (rng() < 0.7) {
        const [dx, dy, dz] = dir();
        const rr = 1.15 * (1 + 0.03 * Math.sin(dy * 18 + dx * 3) + 0.02 * Math.sin(dx * 11 + dz * 7));
        x = dx * rr; y = dy * rr; z = dz * rr;
      } else {
        const a = rng() * 6.2831853; let rr = 1.7 + rng() * 0.85; if (rr > 2.05 && rr < 2.15) rr += 0.15;
        const px = Math.cos(a) * rr, pz = Math.sin(a) * rr, py = gauss() * 0.015, c = Math.cos(0.45), s = Math.sin(0.45);
        x = px; y = py * c - pz * s; z = py * s + pz * c;
      }
    } else if (kind === "galaxy") {
      if (rng() < 0.16) { x = gauss() * 0.28; y = gauss() * 0.2; z = gauss() * 0.28; }
      else {
        const arm = Math.floor(rng() * 3), t = 0.08 + rng() * 0.92, rr = 2.7 * Math.pow(t, 0.85);
        const a = (arm * 6.2831853) / 3 + t * 3.8 + gauss() * (0.12 + 0.2 * t);
        x = Math.cos(a) * rr + gauss() * 0.05; z = Math.sin(a) * rr + gauss() * 0.05; y = gauss() * 0.1 * (1.1 - 0.6 * t);
      }
    } else {
      if (rng() < 0.07) { const up = rng() < 0.5 ? 1 : -1; y = up * (0.35 + rng() * 2.0); x = gauss() * 0.07 * (1 + Math.abs(y)); z = gauss() * 0.07 * (1 + Math.abs(y)); }
      else { const rr = 0.55 + 2.05 * Math.pow(rng(), 2), a = rng() * 6.2831853 + rr * 1.1; x = Math.cos(a) * rr; z = Math.sin(a) * rr; y = gauss() * 0.035 * rr; }
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}
function pickNodes(pts, n) {
  const hint = [0.4, 0.7, 0.7]; let first = 0, best = 1e9;
  for (let i = 0; i < N; i++) { const d = (pts[i * 3] - hint[0]) ** 2 + (pts[i * 3 + 1] - hint[1]) ** 2 + (pts[i * 3 + 2] - hint[2]) ** 2; if (d < best) { best = d; first = i; } }
  const chosen = [first], minD = new Float32Array(N).fill(1e9);
  while (chosen.length < n) {
    const c = chosen[chosen.length - 1]; let far = 0, fd = -1;
    for (let i = 0; i < N; i++) {
      const d = (pts[i * 3] - pts[c * 3]) ** 2 + (pts[i * 3 + 1] - pts[c * 3 + 1]) ** 2 + (pts[i * 3 + 2] - pts[c * 3 + 2]) ** 2;
      if (d < minD[i]) minD[i] = d; if (minD[i] > fd) { fd = minD[i]; far = i; }
    }
    chosen.push(far);
  }
  const out = new Float32Array(n * 3);
  chosen.forEach((idx, k) => { out[k * 3] = pts[idx * 3]; out[k * 3 + 1] = pts[idx * 3 + 1]; out[k * 3 + 2] = pts[idx * 3 + 2]; });
  return out;
}
const shapes = {};
for (const [k, s] of [["brain", 11], ["planet", 22], ["galaxy", 33], ["blackhole", 44]]) shapes[k] = genShape(k, s);
let nodeT = {}, nodeC = new Float32Array(0);

// ---------- three scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setClearColor(0x04050a, 1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
const world = new THREE.Group(); world.rotation.order = "XYZ"; scene.add(world);

const cur = new Float32Array(shapes.brain);
const seed = new Float32Array(N); { const r = mulberry32(99); for (let i = 0; i < N; i++) seed[i] = r(); }
const pGeo = new THREE.BufferGeometry();
const posAttr = new THREE.BufferAttribute(cur, 3); posAttr.setUsage(THREE.DynamicDrawUsage);
pGeo.setAttribute("position", posAttr);
pGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
const pMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  uniforms: { uGrow: { value: 1 }, uTime: { value: 0 }, uPx: { value: 1 }, uDist: { value: 5.4 } },
  vertexShader: "attribute float aSeed; uniform float uGrow,uTime,uPx,uDist; varying float vA;" +
    "void main(){ float gv=smoothstep(0.,1.,clamp(uGrow*1.5-aSeed*0.5,0.,1.)); vec3 p=position*gv; p+=0.012*sin(uTime*0.9+aSeed*40.);" +
    "vec4 mv=modelViewMatrix*vec4(p,1.); float d=-mv.z; float t=clamp((uDist+2.6-d)/5.2,0.,1.);" +
    "gl_PointSize=uPx*(1.1+1.5*t)*(uDist/d); vA=0.16+0.5*t; gl_Position=projectionMatrix*mv; }",
  fragmentShader: "varying float vA; void main(){ float r=length(gl_PointCoord-0.5)*2.; if(r>1.) discard; float a=vA*smoothstep(1.,0.2,r); gl_FragColor=vec4(0.84,0.88,0.97,a); }"
});
const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; world.add(points);

function glowTex(rgb, core) {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (core) { gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.55, "rgba(" + rgb + ",1)"); gr.addColorStop(0.62, "rgba(" + rgb + ",.9)"); gr.addColorStop(0.7, "rgba(" + rgb + ",0)"); }
  else { gr.addColorStop(0, "rgba(" + rgb + ",.95)"); gr.addColorStop(0.16, "rgba(" + rgb + ",.5)"); gr.addColorStop(0.5, "rgba(" + rgb + ",.1)"); gr.addColorStop(1, "rgba(" + rgb + ",0)"); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let nodes = []; // {glow, core, base}
const nodeGroup = new THREE.Group(); world.add(nodeGroup);
const webGeo = new THREE.BufferGeometry(); const webMax = 40;
webGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(webMax * 6), 3));
const web = new THREE.LineSegments(webGeo, new THREE.LineBasicMaterial({ color: 0xaab9dc, transparent: true, opacity: 0.12, depthTest: false, depthWrite: false })); web.frustumCulled = false; world.add(web);
let linkGeo = null, linkLines = null, pulse = null, linkIdx = [];
function disposeNodes() {
  for (const n of nodes) { nodeGroup.remove(n.glow, n.core); n.glow.material.map.dispose(); n.glow.material.dispose(); n.core.material.map.dispose(); n.core.material.dispose(); }
  nodes = [];
  if (linkLines) { world.remove(linkLines, pulse); linkGeo.dispose(); linkLines.material.dispose(); pulse.geometry.dispose(); pulse.material.dispose(); linkLines = pulse = null; }
}

// ---------- DOM refs ----------
const labelsEl = $("#labels"), bubblesEl = $("#bubbles"), linesEl = $("#lines"), ringEl = $("#ring"), tipEl = $("#tip"), legendEl = $("#legend"), panelEl = $("#panel"), menuEl = $("#menu"), toastEl = $("#toast");
let labels = [];

function applyData(d) {
  const json = JSON.stringify(d);
  if (json === S.json) return;
  const firstLoad = !S.data;
  S.json = json; S.data = d;
  const prevSel = S.selected >= 0 && S.selected < NB ? d.bots.findIndex((b) => b.key === (window.__prevKeys || [])[S.selected]) : -1;
  NB = d.bots.length;
  disposeNodes(); labelsEl.innerHTML = ""; labels = [];
  for (const k of SHAPES) nodeT[k] = pickNodes(shapes[k], NB);
  if (nodeC.length !== NB * 3) nodeC = new Float32Array(nodeT[S.shape]);
  const maxCount = Math.max(1, ...d.bots.map((b) => b.events.length));
  d.bots.forEach((b, i) => {
    const rgb = hexRGB(b.color).join(","); const st = statusOf(b);
    const lvl = 0.7 + 0.6 * (b.events.length / maxCount);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(rgb, false), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(st === "idle" ? "154,163,184" : rgb, true), transparent: true, depthWrite: false, depthTest: false }));
    glow.renderOrder = 2; core.renderOrder = 3; nodeGroup.add(glow, core);
    nodes.push({ glow, core, r: (st === "idle" ? 0.05 : 0.07 * lvl), op: st === "active" ? 1 : st === "quiet" ? 0.62 : 0.38 });
    const el = document.createElement("div"); el.className = "lab"; el.textContent = b.name; labelsEl.appendChild(el); labels.push(el);
  });
  linkIdx = d.links.map((l) => [d.bots.findIndex((b) => b.key === l[0]), d.bots.findIndex((b) => b.key === l[1])]).filter((p) => p[0] >= 0 && p[1] >= 0);
  linkGeo = new THREE.BufferGeometry();
  linkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(linkIdx.length * 6), 3));
  linkGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(linkIdx.length * 6), 3));
  linkLines = new THREE.LineSegments(linkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthTest: false, depthWrite: false })); linkLines.frustumCulled = false; world.add(linkLines);
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(linkIdx.length * 3), 3));
  pulse = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false })); pulse.frustumCulled = false; world.add(pulse);
  evPtr = d.bots.map(() => 0);
  for (const b of bubbles) b.el.remove(); bubbles = [];
  window.__prevKeys = d.bots.map((b) => b.key);
  if (S.selected >= NB) S.selected = -1;
  if (S.selected < 0 && S.panel === "node") S.panel = "none";
  renderLegend(); renderPanel(); renderHeader();
  if (firstLoad) growStart = performance.now();
}

// ---------- layout ----------
let W = 0, H = 0, pad = { l: 0, r: 0, b: 0 }, flags = { sheet: false, phone: false, compact: false, mid: false };
const legendOpen = () => (S.legendPref === null ? !flags.phone : S.legendPref);
const panelOpen = () => S.panel === "levels" || S.panel === "settings" || (S.panel === "node" && S.selected >= 0);
function relayout() {
  const w = stage.clientWidth, h = stage.clientHeight;
  flags.sheet = w < 640 && h >= w * 0.85;
  flags.phone = w < 640 || h < 520;
  flags.compact = w < 720 || h < 420;
  flags.mid = w < 900;
  app.classList.toggle("sheet", flags.sheet); app.classList.toggle("phone", flags.phone); app.classList.toggle("compact", flags.compact); app.classList.toggle("mid", flags.mid);
  const lw = flags.phone ? 204 : 232, dw = flags.mid ? 280 : 316;
  pad = { l: 0, r: 0, b: 0 };
  if (legendOpen() && !flags.sheet) pad.l = lw + 16;
  if (panelOpen()) { if (flags.sheet) pad.b = Math.round(h * 0.34); else pad.r = dw + 16; }
  legendEl.classList.toggle("open", legendOpen());
  panelEl.classList.toggle("open", panelOpen());
  $("#b-legend").classList.toggle("on", legendOpen());
  if (w !== W || h !== H) {
    W = w; H = h;
    if (W > 1 && H > 1) { renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); }
  }
  maxBub = flags.phone ? 2 : W < 1000 ? 3 : 5;
}

// ---------- UI rendering ----------
function renderHeader() {
  if (!S.data) return;
  const live = S.fetchOk && Date.now() - S.fetchedAt < 180000;
  $("#dot").classList.toggle("off", !live); $("#livetxt").classList.toggle("off", !live); $("#livetxt").textContent = live ? "Live" : "Reconnecting";
  $("#upd").textContent = "updated " + relTime(Date.now() - UPD()) + " · " + S.data.updated;
}
function renderLegend() {
  if (!S.data) return;
  legendEl.innerHTML = '<div class="ph"><div class="t">Bots · ' + NB + '</div><button class="btn" data-act="legend">Close</button></div><div style="padding:4px 0 8px">' +
    S.data.bots.map((b, i) => '<div class="lrow' + (S.selected === i ? " sel" : "") + '" data-i="' + i + '"><span class="d" style="background:' + (statusOf(b) === "idle" ? "#7d879c" : b.color) + ";box-shadow:0 0 8px " + b.color + '"></span><span class="m"><div class="nm">' + esc(b.name) + '</div><div class="k">' + (statusOf(b) === "idle" ? "idle" : b.kind === "room" ? "room" : "agent") + '</div></span><span class="c">' + b.events.length + "</span></div>").join("") + "</div>";
}
function renderPanel() {
  if (!S.data) return;
  const d = S.data; let html = "";
  const head = (t, act) => '<div class="ph"><div class="t">' + esc(t) + '</div><button class="btn" data-act="' + act + '">Close</button></div>';
  if (S.panel === "node" && S.selected >= 0) {
    const b = d.bots[S.selected];
    const linked = d.links.filter((l) => l[0] === b.key || l[1] === b.key);
    html = head(b.name, "closepanel") + '<div class="pb"><div style="display:flex;align-items:center;gap:8px"><span style="width:11px;height:11px;border-radius:11px;background:' + b.color + ";box-shadow:0 0 10px " + b.color + '"></span><span style="font-size:12px">' + esc(statusLabel(b)) + '</span></div>' +
      '<div class="dim" style="font-size:12px;margin-top:8px;line-height:1.45">' + esc(b.role) + '</div><div class="dim" style="font-size:11px;margin-top:4px">' + b.events.length + " recent actions found · id " + esc(b.id) + "…</div>" +
      (linked.length ? '<div class="cap">Linked with</div>' + linked.map((l) => { const o = l[0] === b.key ? l[1] : l[0]; const oi = d.bots.findIndex((x) => x.key === o); return oi < 0 ? "" : '<div class="lk" data-i="' + oi + '"><b style="color:' + d.bots[oi].color + '">' + esc(d.bots[oi].name) + '</b><span class="dim"> · ' + esc(l[2]) + "</span></div>"; }).join("") : "") +
      '<div class="cap">Activity log</div>' + (b.events.length ? b.events.map((e) => '<div class="ev"><div class="w">' + esc(e.t) + '</div><div class="s">' + esc(e.s) + "</div></div>").join("") : '<div class="dim" style="font-size:12px">Idle: nothing readable for this node.</div>') + "</div>";
  } else if (S.panel === "levels") {
    const mx = Math.max(1, ...d.bots.map((b) => b.events.length));
    html = head("Levels", "closepanel") + '<div class="pb"><div class="dim" style="font-size:11px;margin-bottom:8px">Level = recent actions found in each bot\'s transcript.</div>' +
      d.bots.map((b, i) => [b, i]).sort((a, c) => c[0].events.length - a[0].events.length).map(([b, i]) => '<div class="lvl" data-i="' + i + '"><div style="display:flex;font-size:12px"><span style="flex:1">' + esc(b.name) + '</span><span class="dim">' + b.events.length + '</span></div><div class="bar"><i style="width:' + (b.events.length / mx) * 100 + "%;background:" + b.color + '"></i></div></div>').join("") + "</div>";
  } else if (S.panel === "settings") {
    html = head("Settings", "closepanel") + '<div class="pb">' + [["rotate", "Auto-rotate"], ["fly", "Fly in and out"], ["bubbles", "Thought bubbles"], ["links", "Show links"]].map((r) => '<div class="tgl" data-cfg="' + r[0] + '"><span class="l">' + r[1] + '</span><span class="sw' + (S.cfg[r[0]] ? " on" : "") + '"></span></div>').join("") + '</div><div class="tgl" data-act="lock"><span class="l">Lock (forget passphrase on this device)</span></div></div>';
  }
  panelEl.innerHTML = html;
}
function renderMenu() {
  menuEl.classList.toggle("open", S.menu && flags.compact);
  menuEl.innerHTML = '<div style="position:absolute;inset:0" data-act="menu"></div><div class="card">' + [["grow", "Watch it grow"], ["levels", "Levels"], ["settings", "Settings"], ["bars", "Hide bars"], ["lock", "Lock"]].map((r) => '<div class="it" data-act="' + r[0] + '">' + r[1] + "</div>").join("") + "</div>";
}
function toast(msg) { toastEl.textContent = msg; toastEl.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(() => (toastEl.style.display = "none"), 4200); }

let growStart = -1;
function select(i) {
  S.selected = i; S.panel = i >= 0 ? "node" : "none"; S.menu = false;
  if (i >= 0 && flags.phone) S.legendPref = false;
  renderLegend(); renderPanel(); renderMenu(); relayout();
}
function openPanel(p) { S.panel = S.panel === p ? "none" : p; S.menu = false; if (flags.phone) S.legendPref = false; renderPanel(); renderMenu(); relayout(); }
function toggleLegend() { const next = !legendOpen(); S.legendPref = next; S.menu = false; if (next && flags.phone) { S.panel = "none"; renderPanel(); } renderMenu(); relayout(); }
function fsSupported() { return !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen); }
function toggleFs() {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
  const el = d.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen;
  if (f) Promise.resolve(f.call(el)).catch(() => toast("Full screen was blocked here. Use Add to Home Screen for a full-screen app."));
  else { S.immersive = true; app.classList.add("immersive"); relayout(); toast("On iPhone: Share, then Add to Home Screen, for a true full-screen app. Bars hidden for now."); }
}
const standalone = matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || navigator.standalone === true;
if (standalone) $("#b-fs").style.display = "none";

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act],[data-i],[data-shape],[data-cfg]");
  if (!t) return;
  if (t.dataset.act) {
    const a = t.dataset.act;
    if (a === "legend") toggleLegend();
    else if (a === "grow") { growStart = performance.now(); S.menu = false; renderMenu(); relayout(); }
    else if (a === "levels") openPanel("levels");
    else if (a === "settings") openPanel("settings");
    else if (a === "closepanel") select(-1);
    else if (a === "menu") { S.menu = !S.menu; renderMenu(); }
    else if (a === "zoomin") S.zoom = clamp(S.zoom * 1.25, ZMIN, ZMAX);
    else if (a === "zoomout") S.zoom = clamp(S.zoom / 1.25, ZMIN, ZMAX);
    else if (a === "fs") toggleFs();
    else if (a === "lock") { if (window.__brainLock) window.__brainLock(); }
    else if (a === "bars") { S.immersive = !S.immersive; S.menu = false; app.classList.toggle("immersive", S.immersive); renderMenu(); setTimeout(relayout, 30); }
  } else if (t.dataset.shape) {
    S.shape = t.dataset.shape; document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.shape === S.shape));
  } else if (t.dataset.cfg) {
    S.cfg[t.dataset.cfg] = !S.cfg[t.dataset.cfg]; renderPanel();
  } else if (t.dataset.i !== undefined && !t.classList.contains("bub")) {
    select(parseInt(t.dataset.i, 10));
  }
});
document.addEventListener("fullscreenchange", () => { setTimeout(relayout, 60); setTimeout(relayout, 300); });
window.addEventListener("resize", () => relayout());
window.addEventListener("orientationchange", () => { setTimeout(relayout, 100); setTimeout(relayout, 400); });
if (window.ResizeObserver) new ResizeObserver(() => relayout()).observe(stage);

// ---------- input (the whole page is the 3D view, so it owns every gesture) ----------
let yaw = 0.5, pitch = 0.18, vyaw = 0, lastInteract = -1e9;
const pointers = new Map();
let activeId = -1, dragging = false, moved = 0, sx0 = 0, sy0 = 0, lx = 0, ly = 0, downType = "mouse", pinching = false, pinchD0 = 1, pinchZ0 = 1, hover = -1;
const sxA = [], syA = [], srA = [];
function nearest(px, py, touch) {
  let bi = -1, bd = 1e9;
  for (let i = 0; i < NB; i++) {
    if (srA[i] === undefined || srA[i] < 0.3) continue;
    const d = Math.hypot(sxA[i] - px, syA[i] - py), lim = Math.max(touch ? 36 : 28, srA[i] * 2.4 + 10);
    if (d <= lim && d < bd) { bd = d; bi = i; }
  }
  return bi;
}
const rectOf = () => canvas.getBoundingClientRect();
canvas.addEventListener("pointerdown", (e) => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); lastInteract = performance.now();
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  if (pointers.size === 2) { const p = [...pointers.values()]; pinching = true; pinchD0 = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1; pinchZ0 = S.zoom; dragging = false; return; }
  if (pointers.size > 2) return;
  activeId = e.pointerId; dragging = true; moved = 0; sx0 = lx = e.clientX; sy0 = ly = e.clientY; downType = e.pointerType || "mouse"; vyaw = 0;
});
canvas.addEventListener("pointermove", (e) => {
  lastInteract = performance.now();
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinching && pointers.size >= 2) { const p = [...pointers.values()]; S.zoom = clamp(pinchZ0 * (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / pinchD0), ZMIN, ZMAX); return; }
  const r = rectOf();
  if (dragging && e.pointerId === activeId) {
    moved = Math.max(moved, Math.hypot(e.clientX - sx0, e.clientY - sy0));
    if (moved > (downType === "touch" ? 12 : 6)) {
      const dx = e.clientX - lx, dy = e.clientY - ly;
      yaw += dx * 0.006; vyaw = dx * 0.006; pitch = clamp(pitch + dy * 0.005, -1.3, 1.3);
    }
    lx = e.clientX; ly = e.clientY; hover = -1; setHover();
  } else if (e.pointerType !== "touch") { hover = nearest(e.clientX - r.left, e.clientY - r.top, false); canvas.style.cursor = hover >= 0 ? "pointer" : "grab"; }
});
function endPointer(e, cancel) {
  pointers.delete(e.pointerId);
  if (pinching) { if (pointers.size < 2) pinching = false; return; }
  if (!dragging || e.pointerId !== activeId) return;
  dragging = false;
  if (!cancel && moved <= (downType === "touch" ? 12 : 6)) {
    const r = rectOf(); const hit = nearest(e.clientX - r.left, e.clientY - r.top, downType === "touch"); select(hit);
  }
}
canvas.addEventListener("pointerup", (e) => endPointer(e, false));
canvas.addEventListener("pointercancel", (e) => endPointer(e, true));
canvas.addEventListener("pointerleave", () => { hover = -1; setHover(); });
canvas.addEventListener("wheel", (e) => { e.preventDefault(); S.zoom = clamp(S.zoom * Math.exp(-e.deltaY * 0.002), ZMIN, ZMAX); lastInteract = performance.now(); }, { passive: false });
function setHover() { if (hover < 0 || !S.data) tipEl.style.display = "none"; }

// ---------- bubbles ----------
let bubbles = [], evPtr = [], maxBub = 3, nextSpawn = 1500;
function spawnBubble(i, now) {
  const b = S.data.bots[i]; const ev = b.events[evPtr[i] % b.events.length];
  const el = document.createElement("div"); el.className = "bub"; el.style.setProperty("--c", b.color); el.dataset.i = i;
  el.innerHTML = '<div class="n">' + esc(b.name) + '</div><div class="b">' + esc(ev.b) + '</div><div class="t">' + esc(ev.t) + "</div>";
  bubblesEl.appendChild(el);
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line"); line.setAttribute("stroke", b.color); line.setAttribute("stroke-opacity", "0.7"); linesEl.appendChild(line);
  bubbles.push({ i, el, line, born: now, life: 5600, w: el.offsetWidth, h: el.offsetHeight });
}
bubblesEl.addEventListener("click", () => {});
bubblesEl.style.pointerEvents = "none";
document.addEventListener("click", (e) => { const t = e.target.closest(".bub"); if (t) select(parseInt(t.dataset.i, 10)); });

// ---------- frame loop ----------
const v3 = new THREE.Vector3();
let distS = 5.4, offXs = 0, offYs = 0, last = performance.now(), t0 = last, gAmt = 1;
const ease = (v) => v * v * (3 - 2 * v);
function frame(now) {
  requestAnimationFrame(frame);
  if (!S.data) return;
  if (stage.clientWidth !== W || stage.clientHeight !== H) relayout();
  if (W < 2 || H < 2) return;
  const dt = Math.min(50, now - last) / 16.67; last = now;
  const tt = (now - t0) / 1000;
  let g = 1; if (growStart >= 0) { g = Math.min(1, (now - growStart) / 7000); if (g >= 1) growStart = -1; }
  gAmt = g;
  const tgt = shapes[S.shape], ntg = nodeT[S.shape];
  for (let i = 0; i < N; i++) { const k = (0.02 + seed[i] * 0.035) * dt; const j = i * 3; cur[j] += (tgt[j] - cur[j]) * k; cur[j + 1] += (tgt[j + 1] - cur[j + 1]) * k; cur[j + 2] += (tgt[j + 2] - cur[j + 2]) * k; }
  posAttr.needsUpdate = true;
  for (let i = 0; i < NB * 3; i++) nodeC[i] += (ntg[i] - nodeC[i]) * 0.045 * dt;
  const paused = hover >= 0 || now - lastInteract < 4000;
  if (!dragging) { yaw += vyaw * dt; vyaw *= 0.94; if (S.cfg.rotate && !paused) yaw += (S.selected >= 0 ? 0.0008 : 0.0026) * dt; }
  world.rotation.set(pitch, yaw, 0);
  // fit scene to the free area
  const aw = Math.max(120, W - pad.l - pad.r), ah = Math.max(120, H - pad.b);
  const kpx = H / (2 * Math.tan((FOV * Math.PI) / 360));
  let dist = (SHAPE_R[S.shape] * kpx) / (0.47 * Math.min(aw, ah)) / S.zoom;
  if (S.cfg.fly) dist *= 1 + (flags.phone ? 0.05 : 0.1) * Math.sin(tt * 0.18);
  if (g < 1) dist *= 1 + (1 - ease(g)) * 0.6;
  distS += (dist - distS) * Math.min(1, 0.1 * dt);
  const tox = (pad.l - pad.r) / 2, toy = pad.b / 2;
  offXs += (tox - offXs) * Math.min(1, 0.12 * dt); offYs += (toy - offYs) * Math.min(1, 0.12 * dt);
  camera.position.set(0, 0, distS); camera.lookAt(0, 0, 0);
  camera.setViewOffset(W, H, -offXs, offYs, W, H);
  pMat.uniforms.uGrow.value = g; pMat.uniforms.uTime.value = tt; pMat.uniforms.uDist.value = distS;
  pMat.uniforms.uPx.value = Math.min(2, window.devicePixelRatio || 1) * clamp(Math.min(W, H) / 650, 0.85, 1.5);
  world.updateMatrixWorld(); camera.updateMatrixWorld();
  // nodes
  const d = S.data, mx = Math.max(1, ...d.bots.map((b) => b.events.length));
  const wp = [];
  for (let i = 0; i < NB; i++) {
    const nv = g >= 1 ? 1 : ease(clamp((g - 0.2 - (i / NB) * 0.55) / 0.2, 0, 1));
    const x = nodeC[i * 3] * nv, y = nodeC[i * 3 + 1] * nv, z = nodeC[i * 3 + 2] * nv;
    const n = nodes[i], st = statusOf(d.bots[i]);
    const pulseK = st === "active" ? 1 + 0.12 * Math.sin(tt * 2.2 + i) : 1;
    const rw = n.r * nv * pulseK;
    n.glow.position.set(x, y, z); n.core.position.set(x, y, z);
    n.glow.scale.setScalar(rw * 7); n.core.scale.setScalar(rw * 2.1);
    v3.set(x, y, z).applyMatrix4(world.matrixWorld); wp.push(v3.clone());
    const depth = distS - v3.z; const near = clamp(0.55 - (v3.z) * 0.2, 0.35, 1);
    n.glow.material.opacity = n.op * near; n.core.material.opacity = Math.min(1, n.op * near + 0.15);
    v3.project(camera);
    sxA[i] = (v3.x * 0.5 + 0.5) * W; syA[i] = (-v3.y * 0.5 + 0.5) * H; srA[i] = (rw * 1.05 * kpx) / depth * (nv > 0.05 ? 1 : 0);
    const L = labels[i], sel = S.selected === i, hv = hover === i;
    L.style.transform = "translate(" + sxA[i].toFixed(1) + "px," + (syA[i] + srA[i] + 6).toFixed(1) + "px) translateX(-50%)";
    L.style.opacity = nv < 0.05 ? 0 : sel || hv ? 1 : near; L.classList.toggle("sel", sel || hv);
  }
  // lines
  const wpos = web.geometry.attributes.position.array; let wi = 0;
  if (S.cfg.links) {
    for (let i = 0; i < NB; i++) {
      const ds = []; for (let j = 0; j < NB; j++) if (j !== i) ds.push([j, (nodeC[i * 3] - nodeC[j * 3]) ** 2 + (nodeC[i * 3 + 1] - nodeC[j * 3 + 1]) ** 2 + (nodeC[i * 3 + 2] - nodeC[j * 3 + 2]) ** 2]);
      ds.sort((a, b) => a[1] - b[1]);
      for (let q = 0; q < 2; q++) { if (ds[q][0] < i && q === 0) continue; if (wi + 6 > wpos.length) break; const a = nodes[i].glow.position, b = nodes[ds[q][0]].glow.position; wpos[wi++] = a.x; wpos[wi++] = a.y; wpos[wi++] = a.z; wpos[wi++] = b.x; wpos[wi++] = b.y; wpos[wi++] = b.z; }
    }
  }
  web.geometry.setDrawRange(0, wi / 3); web.geometry.attributes.position.needsUpdate = true; web.visible = S.cfg.links;
  const lp = linkGeo.attributes.position.array, lc = linkGeo.attributes.color.array, pp = pulse.geometry.attributes.position.array;
  linkIdx.forEach((pr, li) => {
    const a = nodes[pr[0]].glow.position, b = nodes[pr[1]].glow.position, hot = S.selected === pr[0] || S.selected === pr[1];
    const k = li * 6, ca = hexRGB(d.bots[pr[0]].color), cb = hexRGB(d.bots[pr[1]].color), f = hot ? 1 : 0.38;
    lp[k] = a.x; lp[k + 1] = a.y; lp[k + 2] = a.z; lp[k + 3] = b.x; lp[k + 4] = b.y; lp[k + 5] = b.z;
    lc[k] = (ca[0] / 255) * f; lc[k + 1] = (ca[1] / 255) * f; lc[k + 2] = (ca[2] / 255) * f; lc[k + 3] = (cb[0] / 255) * f; lc[k + 4] = (cb[1] / 255) * f; lc[k + 5] = (cb[2] / 255) * f;
    const p = (tt * 0.25 + li * 0.17) % 1; pp[li * 3] = a.x + (b.x - a.x) * p; pp[li * 3 + 1] = a.y + (b.y - a.y) * p; pp[li * 3 + 2] = a.z + (b.z - a.z) * p;
  });
  linkGeo.attributes.position.needsUpdate = true; linkGeo.attributes.color.needsUpdate = true; pulse.geometry.attributes.position.needsUpdate = true;
  linkLines.visible = pulse.visible = S.cfg.links;
  renderer.render(scene, camera);
  // ring + tooltip
  const ri = S.selected >= 0 ? S.selected : hover;
  if (ri >= 0 && ri < NB && srA[ri] > 0.3) {
    const rr = Math.max(18, srA[ri] + 9);
    ringEl.style.display = "block"; ringEl.style.width = ringEl.style.height = rr * 2 + "px"; ringEl.style.margin = -rr + "px 0 0 " + -rr + "px";
    ringEl.style.transform = "translate(" + sxA[ri].toFixed(1) + "px," + syA[ri].toFixed(1) + "px)"; ringEl.style.borderColor = S.selected === ri ? "rgba(255,255,255,.95)" : d.bots[ri].color;
  } else ringEl.style.display = "none";
  if (hover >= 0 && hover < NB && !dragging) {
    const b = d.bots[hover]; const txt = b.name + "  ·  " + (b.events.length ? b.events[0].b : "idle");
    if (tipEl.dataset.k !== txt) { tipEl.textContent = txt; tipEl.dataset.k = txt; tipEl.style.borderColor = b.color; }
    tipEl.style.display = "block";
    const tw = tipEl.offsetWidth;
    tipEl.style.transform = "translate(" + clamp(sxA[hover] + 18, pad.l + 6, W - pad.r - tw - 6).toFixed(1) + "px," + Math.max(6, syA[hover] - 44).toFixed(1) + "px)";
  } else tipEl.style.display = "none";
  // bubbles
  const minX = pad.l + 6, maxX = W - pad.r - 6, minY = 6, maxY = H - pad.b - 6;
  if (S.cfg.bubbles && g >= 0.9 && now - t0 > nextSpawn) {
    nextSpawn = now - t0 + 1700 + Math.random() * 1500;
    bubbles = bubbles.filter((bb) => { if (now - bb.born >= bb.life) { bb.el.remove(); bb.line.remove(); evPtr[bb.i]++; return false; } return true; });
    if (bubbles.length < maxBub) {
      const pool = [];
      for (let i = 0; i < NB; i++) {
        const st = statusOf(d.bots[i]);
        if (!d.bots[i].events.length || bubbles.some((bb) => bb.i === i)) continue;
        if (sxA[i] < minX || sxA[i] > maxX || syA[i] < minY || syA[i] > maxY) continue;
        for (let q = 0; q < (st === "active" ? 4 : 1); q++) pool.push(i);
      }
      if (pool.length) spawnBubble(pool[Math.floor(Math.random() * pool.length)], now);
    }
  }
  const placed = [];
  bubbles = bubbles.filter((bb) => {
    const age = now - bb.born;
    if (age > bb.life) { bb.el.remove(); bb.line.remove(); evPtr[bb.i]++; return false; }
    const a = Math.min(1, age / 450, (bb.life - age) / 900);
    const bw = Math.min(bb.w, maxX - minX), bh = bb.h, dirx = sxA[bb.i] > pad.l + (W - pad.l - pad.r) / 2 ? 1 : -1;
    let bx = dirx > 0 ? sxA[bb.i] + 30 : sxA[bb.i] - 30 - bw, by = syA[bb.i] - 36 - bh / 2;
    const cl = () => { bx = clamp(bx, minX, Math.max(minX, maxX - bw)); by = clamp(by, minY, Math.max(minY, maxY - bh)); };
    cl();
    for (let it = 0; it < 8; it++) {
      const hit = placed.find((p) => bx < p.x + p.w + 6 && bx + bw + 6 > p.x && by < p.y + p.h + 6 && by + bh + 6 > p.y);
      if (!hit) break; const down = hit.y + hit.h + 8; by = down + bh <= maxY ? down : hit.y - bh - 8; cl();
    }
    placed.push({ x: bx, y: by, w: bw, h: bh });
    bb.el.style.transform = "translate(" + bx.toFixed(1) + "px," + by.toFixed(1) + "px)"; bb.el.style.opacity = a;
    const ax = clamp(sxA[bb.i], bx, bx + bw), ay = clamp(syA[bb.i], by, by + bh);
    bb.line.setAttribute("x1", sxA[bb.i].toFixed(1)); bb.line.setAttribute("y1", syA[bb.i].toFixed(1)); bb.line.setAttribute("x2", ax.toFixed(1)); bb.line.setAttribute("y2", ay.toFixed(1)); bb.line.setAttribute("stroke-opacity", (0.7 * a).toFixed(2));
    return true;
  });
  if (!S.cfg.bubbles && bubbles.length) { for (const bb of bubbles) { bb.el.remove(); bb.line.remove(); } bubbles = []; }
}
bubblesEl.style.pointerEvents = "none";

// ---------- data loading (no-cache on load and every 60s) ----------
async function load() {
  try {
    const d = await window.__brainGetData();
    if (!d || !Array.isArray(d.bots) || !d.bots.length || !d.updatedISO) throw new Error("bad data");
    S.fetchOk = true; S.fetchedAt = Date.now();
    applyData(d);
  } catch (e) { S.fetchOk = false; if (!S.data) { $("#upd").textContent = "Could not load data. Retrying…"; } }
  renderHeader();
}
setInterval(load, 60000);
setInterval(renderHeader, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
renderMenu();
relayout();
load();
requestAnimationFrame(frame);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
