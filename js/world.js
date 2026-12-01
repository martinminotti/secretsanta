import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Tweener, Particles, Confetti, ease } from "./fx.js";
import { createGift, disposeObject, makeBlob, makeLabel, makeNameSprite, paletteFor, PALETTES } from "./gifts.js";
import { sfx } from "./audio.js";

const TAU = Math.PI * 2;
const FW = ["#ff5a5a", "#ffd166", "#6ee7a1", "#7cc4ff", "#ff8ae2", "#ffffff"];
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mulberry = (a) => () => {
  a |= 0; a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const shuffled = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};

export function terrainY(x, z) {
  const k = smooth(8, 24, Math.hypot(x, z));
  return (Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.4 + Math.sin(x * 0.27 + z * 0.19) * 0.35 + Math.sin(z * 0.05 + 1) * 1.6) * k;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/* tiers dell'albero principale */
const TIERS = [
  { r: 3.2, h: 2.7, y: 0.75 },
  { r: 2.7, h: 2.5, y: 2.05 },
  { r: 2.2, h: 2.3, y: 3.35 },
  { r: 1.7, h: 2.1, y: 4.55 },
  { r: 1.25, h: 1.9, y: 5.65 },
  { r: 0.8, h: 1.6, y: 6.65 },
];
const treeR = (y) => {
  let r = 0;
  for (const t of TIERS) if (y >= t.y && y <= t.y + t.h) r = Math.max(r, t.r * (1 - (y - t.y) / t.h));
  return r;
};

function coneGeo(r, h, seg, deep, tip, snowAmt = 0.8) {
  const g = new THREE.ConeGeometry(r, h, seg, 3, false);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const cd = new THREE.Color(deep), ct = new THREE.Color(tip), sn = new THREE.Color("#c9d8f0");
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / h;
    c.copy(cd).lerp(ct, y * 0.7);
    c.lerp(sn, Math.pow(Math.max(0, (0.3 - y) / 0.3), 1.4) * snowAmt);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return g;
}

export class World {
  constructor(canvas, { reduced = false } = {}) {
    this.canvas = canvas;
    this.reduced = reduced;
    this.mobile = matchMedia("(pointer:coarse)").matches || innerWidth < 700;
    this.tw = new Tweener();
    this.t = 0;
    this.mode = "organize";
    this.drawing = false;
    this.gifts = new Map();
    this.order = [];
    this.ringSpin = 0;
    this.spinIdle = reduced ? 0 : 0.04;
    this.spinSpeed = this.spinIdle;
    this.treeBoost = 0;
    this.bloomBase = 0.5;
    this.pointer = { x: 0, y: 0, px: 0, py: 0 };
    this.frame = { x: 0, y: 0, cx: 0, cy: 0 };
    this.rig = { az: 2.2, radius: 34, height: 16, ty: 3, tz: 0, aw: 1, rf: 1, driftSpeed: 0.045, shake: 0 };
    this.ringFit = 1;
    this._rf = 1;
    this.uTime = { value: 0 };
    this.uScale = { value: 800 };
    this.reveal = null;
    this.starPos = new THREE.Vector3(0, 8.45, 0);
    this.seen = new Set();
    this.maxDt = 0.05;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, this.mobile ? 1.75 : 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x112449, 0.0155);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 500);

    this._buildLights();
    this._buildSky();
    this._buildAurora();
    this._buildGround();
    this._buildForest();
    this._buildTree();
    this._buildDecor();
    this._buildSnow();
    this._buildFireflies();

    this.ringGroup = new THREE.Group();
    this.scene.add(this.ringGroup);

    this.particles = new Particles(this.mobile ? 4500 : 8000);
    this.particles.uniforms.uScale = this.uScale;
    this.scene.add(this.particles.points);
    this.confetti = new Confetti(this.mobile ? 320 : 520);
    this.scene.add(this.confetti.mesh);

    this.shock = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.7), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.shock.position.y = 0.15;
    this.shock.visible = false;
    this.scene.add(this.shock);

    // post-processing: bloom per luci, stelle, aurora
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.mobile ? 0 : 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.bloomBase, 0.62, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this._bind();
    this.resize();
  }

  /* ================= costruzione ================= */
  _buildLights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x3c5c9c, 0x121a30, 0.38));
    const moon = new THREE.DirectionalLight(0x9bb8ff, 0.75);
    moon.position.set(-30, 40, -35);
    s.add(moon);
    this.treeLights = [0, 1, 2].map((i) => {
      const l = new THREE.PointLight(0xffa968, 16, 18, 1.7);
      const a = (i / 3) * TAU + 0.6;
      l.position.set(Math.sin(a) * 5.4, 3.4, Math.cos(a) * 5.4);
      s.add(l);
      return l;
    });
    this.starLight = new THREE.PointLight(0xffd27a, 20, 18, 1.9);
    this.starLight.position.set(0, 8.9, 0);
    s.add(this.starLight);
    this.fillLight = new THREE.PointLight(0xff6a4a, 10, 16, 1.9);
    this.fillLight.position.set(2.5, 1.2, 5);
    s.add(this.fillLight);
    const pm = new THREE.PMREMGenerator(this.renderer);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.16;
    pm.dispose();
  }

  _buildSky() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTime: this.uTime,
        uTop: { value: new THREE.Color("#02051a") },
        uMid: { value: new THREE.Color("#0b1c44") },
        uHor: { value: new THREE.Color("#1f3d73") },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform float uTime; uniform vec3 uTop,uMid,uHor;
        float h31(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          float y = clamp(vDir.y, 0.0, 1.0);
          vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.28, y));
          c = mix(c, uTop, smoothstep(0.22, 0.95, y));
          vec3 p = vDir * 62.0; vec3 ip = floor(p); vec3 fp = fract(p) - 0.5;
          float h = h31(ip);
          if (h > 0.988) {
            vec3 off = (vec3(h31(ip+1.7), h31(ip+5.3), h31(ip+9.1)) - 0.5) * 0.6;
            float d = length(fp - off);
            float tw = 0.55 + 0.45 * sin(uTime * (1.0 + h * 3.0) + h * 80.0);
            float s = smoothstep(0.13, 0.0, d) * tw * smoothstep(0.02, 0.3, vDir.y + 0.02);
            c += vec3(0.85, 0.92, 1.0) * s * 1.7;
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), mat);
    this.scene.add(this.sky);

    // luna
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const x = cv.getContext("2d");
    x.fillStyle = "#fff4d6";
    x.fillRect(0, 0, 256, 256);
    const rnd = mulberry(7);
    for (let i = 0; i < 26; i++) {
      x.fillStyle = `rgba(150,140,120,${0.07 + rnd() * 0.12})`;
      x.beginPath();
      x.arc(rnd() * 256, rnd() * 256, 8 + rnd() * 28, 0, TAU);
      x.fill();
    }
    const moonMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), fog: false, color: new THREE.Color(1.5, 1.45, 1.3), toneMapped: false });
    const moon = new THREE.Mesh(new THREE.CircleGeometry(7, 48), moonMat);
    moon.position.set(-95, 85, -150);
    moon.lookAt(0, 0, 0);
    this.scene.add(moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.55, 0.7, 1.1), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    halo.position.copy(moon.position);
    halo.scale.setScalar(95);
    this.scene.add(halo);
  }

  _buildAurora() {
    const layer = (z, y, hueShift, speed, scale) => {
      const geo = new THREE.PlaneGeometry(220, 46, 90, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        p.setZ(i, x * x * 0.0042 + Math.sin(x * 0.05 + hueShift) * 5);
      }
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        uniforms: { uTime: this.uTime, uShift: { value: hueShift }, uSpeed: { value: speed } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `
          varying vec2 vUv; uniform float uTime, uShift, uSpeed;
          float n(float x){ return sin(x) + sin(x*2.3+1.7)*0.5 + sin(x*4.1+0.3)*0.25; }
          void main(){
            float t = uTime * uSpeed;
            float cur = n(vUv.x*11.0 + t + uShift)*0.5 + 0.5;
            float rays = pow(abs(sin(vUv.x*130.0 + n(vUv.x*7.0 + t*0.8)*4.0)), 2.5);
            float h = vUv.y;
            float a = smoothstep(0.0, 0.2, h) * (1.0 - smoothstep(0.35, 1.0, h));
            a *= (0.25 + 0.75*cur) * (0.4 + 0.6*rays);
            a *= smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
            vec3 col = mix(vec3(0.1, 1.0, 0.55), vec3(0.5, 0.25, 1.0), smoothstep(0.2, 0.95, h + cur*0.25 + uShift*0.05));
            gl_FragColor = vec4(col, a * 0.5);
          }`,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, y, z);
      m.scale.setScalar(scale);
      this.scene.add(m);
    };
    layer(-92, 30, 0, 0.35, 1);
    layer(-120, 38, 3.1, 0.25, 1.15);
  }

  _buildGround() {
    const geo = new THREE.PlaneGeometry(260, 260, 170, 170).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, terrainY(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    this.ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x7d92bc, roughness: 0.93, metalness: 0 }));
    this.scene.add(this.ground);
    const b = makeBlob(5.2, 0.6);
    this.scene.add(b);
  }

  _buildForest() {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.2, 0.28, 1.2, 6).translate(0, 0.6, 0);
    const tc = new THREE.Color("#3a2618");
    const tcols = new Float32Array(trunk.attributes.position.count * 3);
    for (let i = 0; i < tcols.length; i += 3) { tcols[i] = tc.r; tcols[i + 1] = tc.g; tcols[i + 2] = tc.b; }
    trunk.setAttribute("color", new THREE.BufferAttribute(tcols, 3));
    parts.push(trunk);
    [[1.9, 2.1, 0.9], [1.5, 1.9, 2.0], [1.1, 1.7, 3.1], [0.7, 1.4, 4.1]].forEach(([r, h, y]) => {
      parts.push(coneGeo(r, h, 7, "#0a3a2a", "#157050", 0.55).translate(0, y, 0));
    });
    const geo = mergeGeometries(parts);
    const count = this.mobile ? 120 : 220;
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), count);
    const rnd = mulberry(11);
    const d = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU;
      const rad = 30 + Math.pow(rnd(), 0.75) * 55;
      const x = Math.sin(a) * rad, z = Math.cos(a) * rad;
      d.position.set(x, terrainY(x, z) - 0.1, z);
      d.rotation.set((rnd() - 0.5) * 0.08, rnd() * TAU, (rnd() - 0.5) * 0.08);
      d.scale.setScalar(1.3 + rnd() * 1.9);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    this.scene.add(inst);
  }

  _buildTree() {
    const g = (this.tree = new THREE.Group());
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 1.4, 10), new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 0.9 }));
    trunk.position.y = 0.5;
    g.add(trunk);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: true });
    TIERS.forEach((t) => g.add(new THREE.Mesh(coneGeo(t.r, t.h, 18, "#07442a", "#12713f", 0.28).translate(0, t.y, 0), mat)));

    // stella
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 + Math.PI / 2, rad = i % 2 ? 0.27 : 0.64;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      i ? sh.lineTo(x, y) : sh.moveTo(x, y);
    }
    sh.closePath();
    const sg = new THREE.ExtrudeGeometry(sh, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 2 });
    sg.center();
    this.starMat = new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xffb02e, emissiveIntensity: 2.6, metalness: 0.5, roughness: 0.3 });
    this.star = new THREE.Mesh(sg, this.starMat);
    this.star.position.copy(this.starPos);
    g.add(this.star);
    this.starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.8, 0.55, 0.22), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    this.starGlow.position.copy(this.starPos);
    this.starGlow.scale.setScalar(6);
    g.add(this.starGlow);

    // luci
    const rnd = mulberry(5);
    const pts = [], cols = [], ph = [], sz = [];
    const palette = ["#ffd27a", "#ff5a4a", "#fff3d6", "#7fc4ff", "#ffb347", "#ff8ae2"].map((c) => new THREE.Color(c));
    const addBulb = (x, y, z, big = 1) => {
      pts.push(x, y, z);
      const c = palette[Math.floor(rnd() * palette.length)];
      cols.push(c.r, c.g, c.b);
      ph.push(rnd());
      sz.push((0.1 + rnd() * 0.07) * big);
    };
    const N = this.mobile ? 190 : 300;
    for (let i = 0; i < N; i++) {
      const t = i / N;
      const y = 0.9 + t * 7.0, a = t * TAU * 11;
      const r = treeR(y) + 0.1;
      addBulb(Math.sin(a) * r, y, Math.cos(a) * r);
    }
    for (let i = 0; i < 130; i++) {
      const tier = TIERS[Math.floor(rnd() * TIERS.length)];
      const f = 0.03 + rnd() * 0.5, a = rnd() * TAU, r = tier.r * (1 - f) + 0.08;
      addBulb(Math.sin(a) * r, tier.y + f * tier.h, Math.cos(a) * r, 1.15);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    bg.setAttribute("aColor", new THREE.Float32BufferAttribute(cols, 3));
    bg.setAttribute("aPhase", new THREE.Float32BufferAttribute(ph, 1));
    bg.setAttribute("aSize", new THREE.Float32BufferAttribute(sz, 1));
    this.bulbU = { uTime: this.uTime, uScale: this.uScale, uBoost: { value: 0 } };
    const bulbs = new THREE.Points(bg, new THREE.ShaderMaterial({
      uniforms: this.bulbU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aColor; attribute float aPhase; attribute float aSize;
        uniform float uTime, uScale, uBoost; varying vec3 vC;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          float tw = 0.55 + 0.45 * sin(uTime * (1.4 + aPhase*2.2) + aPhase*50.0);
          gl_PointSize = clamp(aSize * uScale / -mv.z * (0.7 + 0.7*tw) * (0.2 + 0.8*min(uBoost,1.6)), 0.0, 70.0);
          gl_Position = projectionMatrix * mv;
          vC = aColor * (0.55 + 0.95*tw) * uBoost;
        }`,
      fragmentShader: `
        varying vec3 vC;
        void main(){
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(clamp(1.0 - r, 0.0, 1.0), 1.6);
          float core = pow(clamp(1.0 - r*2.2, 0.0, 1.0), 2.0);
          gl_FragColor = vec4(vC * (a*0.9 + core*1.6), a + core);
        }`,
    }));
    g.add(bulbs);

    // palline
    const orn = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.16 }), 58);
    const oc = ["#d62b2b", "#e6b93f", "#9ec5ff", "#d62b2b", "#f2f2f2"].map((c) => new THREE.Color(c));
    const dm = new THREE.Object3D();
    for (let i = 0; i < 58; i++) {
      const tier = TIERS[Math.floor(rnd() * TIERS.length)];
      const f = 0.02 + rnd() * 0.42, a = rnd() * TAU, r = tier.r * (1 - f) + 0.14;
      dm.position.set(Math.sin(a) * r, tier.y + f * tier.h - 0.05, Math.cos(a) * r);
      dm.scale.setScalar(0.8 + rnd() * 0.5);
      dm.updateMatrix();
      orn.setMatrixAt(i, dm.matrix);
      orn.setColorAt(i, oc[i % oc.length]);
    }
    g.add(orn);
    this.scene.add(g);
  }

  _buildDecor() {
    const rnd = mulberry(21);
    for (let i = 0; i < 8; i++) {
      const s = 0.55 + rnd() * 0.5;
      const gift = createGift({ size: s, pal: PALETTES[(i * 3) % PALETTES.length] });
      const a = (i / 8) * TAU + rnd() * 0.5, r = 2.9 + rnd() * 1.3;
      gift.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
      gift.rotation.y = rnd() * TAU;
      this.scene.add(gift);
      const b = makeBlob(s * 0.95, 0.5);
      b.position.x = gift.position.x;
      b.position.z = gift.position.z;
      this.scene.add(b);
    }
  }

  _buildSnow() {
    const N = this.mobile ? 2600 : 6500;
    const rnd = mulberry(3);
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 90;
      pos[i * 3 + 1] = rnd() * 32;
      pos[i * 3 + 2] = (rnd() - 0.5) * 90;
      seed[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uScale: this.uScale }, transparent: true, depthWrite: false,
      vertexShader: `
        attribute float aSeed; uniform float uTime, uScale; varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uTime * (0.7 + aSeed*1.3), 32.0);
          p.x += sin(uTime*0.4 + aSeed*20.0)*0.9 + uTime*0.4;
          p.x = mod(p.x + 45.0, 90.0) - 45.0;
          p.z += cos(uTime*0.3 + aSeed*17.0)*0.7;
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((0.07 + aSeed*0.13) * uScale / -mv.z, 1.0, 22.0);
          vA = smoothstep(75.0, 8.0, -mv.z) * (0.45 + 0.55*aSeed);
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a * vA);
        }`,
    });
    this.snow = new THREE.Points(g, m);
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  _buildFireflies() {
    const N = 90;
    const rnd = mulberry(9);
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = rnd() * TAU, r = 3 + rnd() * 10;
      pos[i * 3] = Math.sin(a) * r; pos[i * 3 + 1] = 0.6 + rnd() * 6; pos[i * 3 + 2] = Math.cos(a) * r;
      seed[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uScale: this.uScale }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aSeed; uniform float uTime, uScale; varying float vA;
        void main(){
          vec3 p = position; float a = uTime*(0.08+aSeed*0.12) + aSeed*40.0;
          p.x += sin(a*3.1)*1.4; p.z += cos(a*2.3)*1.4; p.y += sin(a*4.7+aSeed*9.0)*0.7;
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(0.2 * uScale / -mv.z, 1.0, 40.0);
          vA = 0.2 + 0.8*pow(0.5+0.5*sin(uTime*(1.0+aSeed*2.0)+aSeed*30.0), 2.0);
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(clamp(1.0 - r, 0.0, 1.0), 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.35) * 1.3 * a * vA, a * vA);
        }`,
    });
    this.fireflies = new THREE.Points(g, m);
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);
  }

  /* ================= eventi ================= */
  _bind() {
    this._ray = new THREE.Raycaster();
    const c = this.canvas;
    this._down = null;
    addEventListener("pointermove", (e) => {
      this.pointer.x = (e.clientX / innerWidth) * 2 - 1;
      this.pointer.y = (e.clientY / innerHeight) * 2 - 1;
      if (e.target === c && e.pointerType === "mouse") this._hover(e);
    });
    c.addEventListener("pointerdown", (e) => (this._down = { x: e.clientX, y: e.clientY }));
    c.addEventListener("pointerup", (e) => {
      if (!this._down || Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y) > 8) return;
      const g = this._pickAt(e);
      if (!g) return;
      if (this.mode === "pick" && g.userData.name) this.onPick?.(g.userData.name);
      else if (this.mode === "reveal") this.onGiftClick?.();
    });
    addEventListener("resize", () => this.resize());
  }

  _pickables() {
    if (this.mode === "pick") return [...this.gifts.values()];
    if (this.mode === "reveal" && this.reveal && this.reveal.landed && !this.reveal.opened) return [this.reveal.gift];
    return [];
  }

  _pickAt(e) {
    const list = this._pickables();
    if (!list.length) return null;
    const r = this.canvas.getBoundingClientRect();
    this._ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this._ray.intersectObjects(list, true)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && !o.userData.isGift) o = o.parent;
    return o;
  }

  _hover(e) {
    const g = this._pickAt(e);
    this.gifts.forEach((x) => (x.userData.hovT = 0));
    if (g && g.userData.name) {
      if (this._hov !== g) sfx.tick();
      g.userData.hovT = 1;
    }
    this._hov = g || null;
    this.canvas.style.cursor = g ? "pointer" : "";
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? 58 : 48;
    this.aspectScale = aspect < 1 ? Math.min(1.8, (1 / aspect) * 0.7 + 0.12) : 1;
    this.camera.updateProjectionMatrix();
    this._frameApply();
    const bh = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    this.uScale.value = bh / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  setFrame(x, y) {
    this.frame.x = x;
    this.frame.y = y;
  }

  /* ================= camera ================= */
  goto(name, dur = 1.6) {
    const P = {
      organize: { radius: 15, height: 6.4, ty: 2.7, tz: 0, aw: 1, rf: 1, driftSpeed: 0.045 },
      pick: { radius: 14.5, height: 6.0, ty: 2.6, tz: 0, aw: 1, rf: 1, driftSpeed: 0.03 },
      draw: { radius: 21, height: 9.5, ty: 4.2, tz: 0, aw: 1, rf: 1, driftSpeed: 0.3 },
      reveal: { radius: 14.5, height: 3.3, ty: 3.0, tz: 2.8, aw: 0.35, rf: 0, driftSpeed: 0 },
    }[name];
    if (!P) return Promise.resolve();
    const a = ((this.rig.az % TAU) + TAU) % TAU;
    this.rig.az = a > Math.PI ? a - TAU : a;
    const props = { ...P };
    if (name === "reveal") props.az = 0;
    return this.tw.animate(this.rig, props, { duration: this.reduced ? 0.3 : dur, ease: ease.inOutCubic });
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === "organize" || mode === "pick") {
      this._cleanReveal();
      this._showRing();
      this.goto(mode);
    } else if (mode === "reveal") {
      this.goto("reveal", 1.8);
    }
  }

  async playIntro() {
    this.treeBoost = 0;
    if (this.reduced) {
      this.rig.radius = 15; this.rig.height = 6.4; this.rig.ty = 2.7;
      this.treeBoost = 1;
      return;
    }
    this.goto("organize", 4.2);
    await this.tw.wait(1.5);
    sfx.sparkle();
    const s = this.starPos;
    this.particles.burst(s.x, s.y, s.z, "#ffe2a0", 70, 5, 0.3, 1.8, 1.2);
    await this.tw.animate(this, { treeBoost: 1 }, { duration: 2.2, ease: ease.outCubic });
  }

  /* ================= regali ad anello ================= */
  setNames(names) {
    this.order = names.slice();
    for (const [n, g] of [...this.gifts]) if (!names.includes(n)) this._removeGift(n, g);
    names.forEach((n) => { if (!this.gifts.has(n)) this._addGift(n); });
    this._layout();
  }

  setSeen(set) {
    this.seen = set;
    this.gifts.forEach((g, n) => g.userData.label.userData.set(n, set.has(n)));
  }

  refreshLabels() {
    this.gifts.forEach((g, n) => g.userData.label.userData.set(n, this.seen.has(n)));
  }

  _addGift(name) {
    const g = createGift({ size: 1.15, pal: paletteFor(name) });
    Object.assign(g.userData, { isGift: true, name, ang: 0, R: 5.2, lift: 14, hov: 0, hovT: 0, bobPh: Math.random() * TAU, sc: 1, placed: false });
    const label = makeLabel(name);
    label.position.y = 2.15;
    g.add(label);
    g.userData.label = label;
    const blob = makeBlob(1.2, 0);
    g.userData.blob = blob;
    this.ringGroup.add(g, blob);
    this.gifts.set(name, g);
    this.tw.animate(g.userData, { lift: 0 }, { duration: 1.25, ease: ease.outBounce });
  }

  _removeGift(name, g) {
    this.gifts.delete(name);
    this.tw.animate(g.userData, { sc: 0 }, { duration: 0.4, ease: ease.inBack }).then(() => {
      this.ringGroup.remove(g, g.userData.blob);
      disposeObject(g);
      disposeObject(g.userData.blob);
    });
  }

  _ringR(n) { return Math.min(9.6, Math.max(5.3, 4.2 + n * 0.5)); }

  _layout() {
    const n = this.order.length;
    const R = this._ringR(n);
    this.ringFit = Math.min(1.65, Math.max(1, R / 6));
    this.order.forEach((name, i) => {
      const u = this.gifts.get(name).userData;
      const slot = (i / n) * TAU;
      if (!u.placed) { u.placed = true; u.ang = slot; u.R = R; }
      else this.tw.animate(u, { ang: slot, R }, { duration: 0.8, ease: ease.inOutCubic });
    });
  }

  _showRing() {
    if (this._ringHidden) {
      this._ringHidden = false;
      this.ringGroup.visible = true;
      this.gifts.forEach((g) => this.tw.animate(g.userData, { sc: 1 }, { duration: 0.6, ease: ease.outBack }));
    }
  }

  _hideRing() {
    if (this._ringHidden) return;
    this._ringHidden = true;
    const ps = [];
    this.gifts.forEach((g) => ps.push(this.tw.animate(g.userData, { sc: 0 }, { duration: 0.5, ease: ease.inCubic })));
    Promise.all(ps).then(() => { if (this._ringHidden) this.ringGroup.visible = false; });
  }

  /* ================= estrazione ================= */
  async playDraw(caption = () => {}) {
    const list = [...this.gifts.values()];
    if (this.drawing || !list.length) return;
    this.drawing = true;
    this.mode = "drawing";
    const D = this.reduced ? 0.35 : 1, tw = this.tw, n = list.length;
    caption("Sto mescolando i regali…");
    sfx.drawStart();
    this.goto("draw", 1.5 * D);
    list.forEach((g, i) => {
      const u = g.userData;
      tw.animate(u, { lift: 2.3 + (i % 3) * 0.55 }, { duration: 1.1 * D, delay: i * 0.05 * D, ease: ease.outCubic });
      tw.animate(u.label.material, { opacity: 0 }, { duration: 0.5 * D });
    });
    tw.animate(this, { treeBoost: 1.7 }, { duration: 3.0 * D });
    await tw.custom({ duration: 3.1 * D, ease: ease.inCubic, update: (k) => { this.spinSpeed = this.spinIdle + k * 6.8; } });

    caption("Le stelle stanno scegliendo…");
    await Promise.all(list.map((g, i) =>
      tw.animate(g.userData, { R: 0.25, lift: 8.7, sc: 0.45 }, { duration: 1.0 * D, delay: i * 0.045 * D, ease: ease.inCubic })));

    this._boom(D);
    const slots = shuffled([...Array(n).keys()]);
    list.forEach((g, i) => { g.userData.ang = (slots[i] / n) * TAU; });
    this.ringSpin %= TAU;
    caption("Fatto! Ognuno ha il suo segreto.");
    tw.custom({ duration: 2.0 * D, ease: ease.outCubic, update: (k) => { this.spinSpeed = this.spinIdle + (1 - k) * 2.2; } });
    tw.animate(this, { treeBoost: 1 }, { duration: 2.4 * D });
    const R = this._ringR(n);
    list.forEach((g) => tw.animate(g.userData.label.material, { opacity: 1 }, { duration: 0.8 * D, delay: 1.0 * D }));
    await Promise.all(list.map((g, i) => {
      tw.animate(g.userData, { R, sc: 1 }, { duration: 1.3 * D, delay: i * 0.05 * D, ease: ease.outCubic });
      return tw.animate(g.userData, { lift: 0 }, { duration: 1.5 * D, delay: i * 0.05 * D, ease: ease.outBounce });
    }));
    sfx.sparkle();
    this.spinSpeed = this.spinIdle;
    this.drawing = false;
    this.mode = "organize";
    this.goto("organize", 1.6 * D);
  }

  _boom(D) {
    const s = this.starPos, tw = this.tw;
    sfx.boom();
    this.bloom.strength = 3.0;
    tw.animate(this.bloom, { strength: this.bloomBase }, { duration: 1.3, ease: ease.outCubic });
    this.shock.visible = true;
    this.shock.scale.setScalar(1);
    this.shock.material.opacity = 0.9;
    tw.animate(this.shock.scale, { x: 36, y: 36, z: 36 }, { duration: 1.5 * D, ease: ease.outCubic });
    tw.animate(this.shock.material, { opacity: 0 }, { duration: 1.5 * D }).then(() => (this.shock.visible = false));
    this.particles.burst(s.x, s.y, s.z, "#ffe2a0", this.mobile ? 100 : 170, 9, 0.42, 2.2, 1.4);
    this.confetti.burst(s.x, s.y, s.z, this.reduced ? 60 : 260, 8);
    for (let k = 0; k < 6; k++) {
      tw.wait((0.1 + k * 0.17) * D).then(() => {
        const a = Math.random() * TAU, r = 6 + Math.random() * 7;
        this.particles.firework(Math.sin(a) * r, 10 + Math.random() * 7, Math.cos(a) * r, FW);
        sfx.pop();
      });
    }
    this.rig.shake = 0.5;
    tw.animate(this.rig, { shake: 0 }, { duration: 0.9 });
  }

  /* ================= rivelazione ================= */
  _cleanReveal() {
    const rs = this.reveal;
    if (!rs) return;
    this.reveal = null;
    rs.objects.forEach((o) => { this.scene.remove(o); disposeObject(o); });
    this.canvas.style.cursor = "";
  }

  async dropGift() {
    this._cleanReveal();
    this._hideRing();
    this.mode = "reveal";
    const gift = createGift({ size: 2.0, pal: PALETTES[0] });
    gift.userData.isGift = true;
    gift.position.set(0, 18, 4.6);
    gift.rotation.y = 0.9;
    const blob = makeBlob(2.3, 0);
    blob.position.set(0, 0.02, 4.6);

    const top = gift.userData.bodyH;
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.25, 0.5), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    glow.position.set(0, top + 0.01, 4.6);
    const colU = { uTime: this.uTime, uOpacity: { value: 0 } };
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.55, 22, 36, 1, true).translate(0, 11, 0),
      new THREE.ShaderMaterial({
        uniforms: colU, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `
          varying vec2 vUv; uniform float uTime, uOpacity;
          void main(){
            float h = vUv.y;
            float a = pow(1.0 - h, 1.3) * smoothstep(0.0, 0.03, h);
            a *= 0.55 + 0.45 * sin(vUv.x*38.0 + uTime*3.0 + h*8.0);
            gl_FragColor = vec4(vec3(1.0, 0.8, 0.42) * 1.1, a * uOpacity * 0.3);
          }`,
      }),
    );
    column.position.set(0, top, 4.6);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 1.95, 72).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.5), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    halo.position.set(0, 0.05, 4.6);
    const objs = [gift, blob, glow, column, halo];
    objs.forEach((o) => this.scene.add(o));
    const rs = (this.reveal = { gift, blob, glow, column, colU, halo, objects: objs, falling: true, landed: false, opened: false, name: null, orbit: null });

    const D = this.reduced ? 0.4 : 1;
    sfx.drop();
    this.tw.animate(gift.rotation, { y: 0 }, { duration: 1.9 * D, ease: ease.outCubic });
    this.tw.animate(blob.material, { opacity: 0.6 }, { duration: 1.9 * D, ease: ease.inCubic });
    this.tw.wait(1.9 * D * 0.364).then(() => sfx.land());
    await this.tw.animate(gift.position, { y: 0 }, { duration: 1.9 * D, ease: ease.outBounce });
    if (this.reveal !== rs) return;
    rs.falling = false;
    rs.landed = true;
    this.particles.burst(0, 0.3, 4.6, "#dfeaff", 40, 3.2, 0.3, 1.2, 0.2);
    this.tw.animate(halo.material, { opacity: 0.4 }, { duration: 0.8 });
    this.canvas.style.cursor = "pointer";
  }

  async openGift(name) {
    const rs = this.reveal;
    if (!rs || !rs.landed || rs.opened) return;
    rs.opened = true;
    this.canvas.style.cursor = "";
    const { gift, glow, column, colU, halo } = rs;
    const tw = this.tw, D = this.reduced ? 0.4 : 1, top = gift.userData.bodyH * 1.0;
    this.tw.animate(halo.material, { opacity: 0 }, { duration: 0.5 });

    // 1) il regalo trema
    sfx.rattle();
    tw.animate(this.rig, { radius: this.rig.radius * 0.94 }, { duration: 1.2 * D, ease: ease.inOutCubic });
    await tw.custom({
      duration: 1.15 * D, ease: ease.linear,
      update: (k) => {
        const a = 0.03 + k * 0.16;
        gift.rotation.z = Math.sin(k * 85) * a;
        gift.rotation.x = Math.cos(k * 71) * a * 0.55;
        gift.scale.setScalar(1 + 0.05 * k);
        if (Math.random() < 0.7) this.particles.emit((Math.random() - 0.5) * 1.6, top + 0.1, 4.6 + (Math.random() - 0.5) * 1.6, 0, 1 + Math.random() * 2.5, 0, "#ffd98a", 0.22, 0.9, -0.5);
      },
    });
    gift.rotation.set(0, 0, 0);

    // 2) esplosione
    sfx.open();
    this.bloom.strength = 3.0;
    tw.animate(this.bloom, { strength: this.bloomBase }, { duration: 1.4, ease: ease.outCubic });
    const lid = gift.userData.lid;
    const vx = (Math.random() - 0.5) * 5, vz = -2 - Math.random() * 3;
    tw.animate(lid.position, { y: lid.position.y + 7.5, x: vx, z: vz }, { duration: 1.5 * D, ease: ease.outCubic });
    tw.animate(lid.rotation, { x: 3.2, z: -2.2 }, { duration: 1.5 * D, ease: ease.outCubic });
    tw.animate(lid.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { duration: 0.5 * D, delay: 1.1 * D, ease: ease.inCubic });
    tw.animate(gift.scale, { x: 1, y: 1, z: 1 }, { duration: 0.5, ease: ease.outElastic });
    tw.animate(glow.material, { opacity: 1 }, { duration: 0.4 });
    tw.animate(colU.uOpacity, { value: 1 }, { duration: 0.35 });
    column.scale.set(0.1, 0.2, 0.1);
    tw.animate(column.scale, { x: 1, y: 1, z: 1 }, { duration: 0.9 * D, ease: ease.outCubic });
    this.particles.burst(0, top + 0.4, 4.6, "#ffe2a0", this.mobile ? 110 : 190, 8, 0.4, 2.1, 1.6);
    this.confetti.burst(0, top + 0.4, 4.6, this.reduced ? 60 : 320, 9.5);
    this.rig.shake = 0.35;
    tw.animate(this.rig, { shake: 0 }, { duration: 0.7 });
    for (let k = 0; k < 8; k++) {
      tw.wait((0.15 + k * 0.28) * D).then(() => {
        if (this.reveal !== rs) return;
        const x = (Math.random() - 0.5) * 22, z = -4 - Math.random() * 16;
        this.particles.firework(x, 9 + Math.random() * 8, z, FW);
        sfx.pop();
      });
    }

    // 3) il nome sale dalla scatola
    await tw.wait(0.55 * D);
    if (this.reveal !== rs) return;
    const sp = makeNameSprite(name);
    const dist = this.camera.position.distanceTo(new THREE.Vector3(0, 3.8, 4.6));
    const visH = 2 * Math.tan((this.camera.fov * Math.PI) / 360) * dist;
    const w = Math.min(visH * this.camera.aspect * 0.88, 8.2);
    sp.userData.w = w;
    sp.scale.set(0.01, 0.01, 1);
    sp.position.set(0, top + 0.4, 4.6);
    this.scene.add(sp);
    rs.objects.push(sp);
    rs.name = sp;
    sp.material.opacity = 0;
    tw.animate(sp.material, { opacity: 1 }, { duration: 0.5 * D });
    tw.animate(sp.position, { y: 3.9 }, { duration: 1.6 * D, ease: ease.outCubic });
    await tw.animate(sp.scale, { x: w, y: w / 4 }, { duration: 1.5 * D, ease: ease.outBack });
    rs.orbit = sp;
    await tw.wait(0.4 * D);
  }

  async resetReveal() {
    this._cleanReveal();
    return this.dropGift();
  }

  /* ================= loop ================= */
  start() {
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const dt = Math.min(this.maxDt, (now - last) / 1000);
      last = now;
      this._update(dt);
      this.composer.render();
    });
  }

  _update(dt) {
    this.t += dt;
    this.uTime.value = this.t;
    this.tw.update(dt);
    this.particles.update(dt);
    this.confetti.update(dt, this.t);

    // albero
    const b = this.treeBoost;
    this.bulbU.uBoost.value = b;
    for (const l of this.treeLights) l.intensity = 16 * Math.min(b, 1.7);
    this.starLight.intensity = 20 * Math.min(b, 1.7);
    this.starMat.emissiveIntensity = 0.2 + 1.7 * Math.min(b, 1.7);
    this.starGlow.material.opacity = Math.min(1, b);
    this.starGlow.scale.setScalar(2.2 + Math.sin(this.t * 2) * 0.15 + b * 0.7);
    this.star.rotation.y = Math.atan2(this.camera.position.x, this.camera.position.z) + Math.sin(this.t * 0.8) * 0.3;

    // anello di regali
    this.ringSpin += this.spinSpeed * dt;
    this.gifts.forEach((g) => {
      const u = g.userData;
      u.hov += (u.hovT - u.hov) * Math.min(1, dt * 10);
      const a = u.ang + this.ringSpin;
      const bob = Math.sin(this.t * 1.4 + u.bobPh) * 0.035;
      const y = u.lift + u.hov * 0.35 + bob;
      g.position.set(Math.sin(a) * u.R, y, Math.cos(a) * u.R);
      g.rotation.y = a + (this.drawing ? this.t * 3 : 0);
      g.scale.setScalar(Math.max(0.0001, u.sc * (1 + 0.12 * u.hov)));
      const ls = Math.min(1.7, Math.max(0.9, this.camera.position.distanceTo(g.position) / 11)) * (1 + 0.1 * u.hov);
      const mb = this.aspectScale > 1 ? 1 + (this.aspectScale - 1) * 0.5 : 1;
      u.label.scale.set(2.5 * ls * mb, 0.625 * ls * mb, 1);
      u.blob.position.set(g.position.x, 0.03, g.position.z);
      const sh = 1 / (1 + Math.max(0, y) * 0.22);
      u.blob.scale.setScalar(Math.max(0.0001, sh * u.sc));
      u.blob.material.opacity = 0.6 * sh;
      if (this.drawing && Math.random() < dt * 40) {
        const s = this.spinSpeed / 7;
        this.particles.emit(g.position.x, y + 0.7, g.position.z, (Math.random() - 0.5) * 1.5, 0.8 + Math.random() * 1.5, (Math.random() - 0.5) * 1.5, FW[Math.floor(Math.random() * 3)], 0.16 + s * 0.15, 0.8, 0, 0.8);
      }
    });

    // rivelazione
    const rs = this.reveal;
    if (rs) {
      const g = rs.gift;
      if (rs.falling && Math.random() < 0.9) {
        this.particles.emit(g.position.x + (Math.random() - 0.5) * 1.6, g.position.y + 1, 4.6 + (Math.random() - 0.5) * 1.6, 0, 1.5, 0, "#ffdc9a", 0.26, 0.7, 0, 1);
      }
      if (rs.landed && !rs.opened) {
        const t = this.t;
        const jig = Math.max(0, Math.sin(t * 0.9)) ** 8;
        g.rotation.z = Math.sin(t * 38) * 0.035 * jig;
        g.position.y = Math.abs(Math.sin(t * 1.8)) * 0.05;
        rs.halo.material.opacity = 0.35 + 0.25 * Math.sin(t * 2.4);
        rs.halo.scale.setScalar(1 + 0.12 * Math.sin(t * 2.4));
        if (Math.random() < dt * 8) this.particles.emit((Math.random() - 0.5) * 2.2, 0.2 + Math.random() * 2, 4.6 + (Math.random() - 0.5) * 2.2, 0, 0.6, 0, "#ffe0a0", 0.2, 1.2, 0, 0.3);
      }
      if (rs.orbit) {
        const sp = rs.orbit, w = sp.userData.w;
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * TAU;
          this.particles.emit(sp.position.x + Math.cos(a) * w * 0.5 * Math.random(), sp.position.y + Math.sin(a) * (w / 4) * 0.45, sp.position.z + 0.2, (Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.5, 0, FW[Math.floor(Math.random() * 2) + 1], 0.2, 1.4, 0, 0.5);
        }
        sp.position.y = 3.9 + Math.sin(this.t * 1.6) * 0.08;
        if (Math.random() < dt * 1.4) sfx.sparkle();
      }
    }

    // camera
    const rig = this.rig;
    if (!this.reduced) rig.az += rig.driftSpeed * dt;
    const par = this.pointer;
    par.px += (par.x - par.px) * Math.min(1, dt * 2.2);
    par.py += (par.y - par.py) * Math.min(1, dt * 2.2);
    const pf = this.reduced ? 0 : 1;
    const az = rig.az + par.px * 0.1 * pf;
    this._rf += (this.ringFit - this._rf) * Math.min(1, dt * 2.5);
    const r = rig.radius * (1 + (this._rf - 1) * rig.rf) * (1 + (this.aspectScale - 1) * rig.aw);
    const hgt = rig.height * (1 + (this.aspectScale - 1) * 0.7 * rig.aw) - par.py * 0.7 * pf;
    const sk = rig.shake;
    this.camera.position.set(Math.sin(az) * r + (Math.random() - 0.5) * sk, hgt + (Math.random() - 0.5) * sk, Math.cos(az) * r + (Math.random() - 0.5) * sk);
    this.camera.lookAt(0, rig.ty, rig.tz);
    const f = this.frame;
    f.cx += (f.x - f.cx) * Math.min(1, dt * 5);
    f.cy += (f.y - f.cy) * Math.min(1, dt * 5);
    this._frameApply();
  }

  _frameApply() {
    const f = this.frame, { w, h } = this.size;
    if (Math.abs(f.cx) < 0.5 && Math.abs(f.cy) < 0.5 && Math.abs(f.x) < 0.5 && Math.abs(f.y) < 0.5) {
      if (this.camera.view && this.camera.view.enabled) { this.camera.clearViewOffset(); this.camera.updateProjectionMatrix(); }
      return;
    }
    this.camera.setViewOffset(w, h, -f.cx / 2, f.cy / 2, w, h);
    this.camera.updateProjectionMatrix();
  }
}
