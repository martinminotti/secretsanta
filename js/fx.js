import * as THREE from "three";

/* ---------- easing ---------- */
export const ease = {
  linear: (t) => t,
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  inBack: (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  outElastic: (t) =>
    t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin(((t * 10 - 0.75) * (2 * Math.PI)) / 3) + 1,
  outBounce: (t) => {
    const n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
};

/* ---------- tween minimale ---------- */
export class Tweener {
  constructor() { this.list = []; }

  /** Anima le proprietà numeriche di target verso i valori in props. */
  animate(target, props, { duration = 1, delay = 0, ease: e = ease.inOutCubic } = {}) {
    // una nuova animazione sulla stessa proprietà sostituisce la vecchia
    for (const it of this.list) {
      if (it.target !== target || !it.props) continue;
      for (const k of Object.keys(props)) delete it.props[k];
    }
    return new Promise((resolve) => {
      this.list.push({ target, props: { ...props }, from: null, t: -delay, duration, e, resolve });
    });
  }

  /** Callback con k in [0,1] (già con easing applicato). */
  custom({ duration = 1, delay = 0, ease: e = ease.linear, update } = {}) {
    return new Promise((resolve) => {
      this.list.push({ update, t: -delay, duration, e, resolve });
    });
  }

  wait(sec) { return this.custom({ duration: sec }); }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const it = this.list[i];
      it.t += dt;
      if (it.t < 0) continue;
      const raw = Math.min(1, it.t / Math.max(1e-4, it.duration));
      const k = it.e(raw);
      if (it.props) {
        if (!it.from) {
          it.from = {};
          for (const key of Object.keys(it.props)) it.from[key] = it.target[key];
        }
        for (const key of Object.keys(it.props)) it.target[key] = it.from[key] + (it.props[key] - it.from[key]) * k;
      } else if (it.update) it.update(k, raw);
      if (raw >= 1) {
        this.list.splice(i, 1);
        it.resolve();
      }
    }
  }

  clear() {
    const l = this.list;
    this.list = [];
    l.forEach((it) => it.resolve());
  }
}

/* ---------- particelle luminose (pool unico, additivo) ---------- */
export class Particles {
  constructor(max = 7000) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", this.aPos);
    g.setAttribute("aColor", this.aCol);
    g.setAttribute("aSize", this.aSize);
    g.setAttribute("aAlpha", this.aAlpha);
    g.setDrawRange(0, 0);

    this.uniforms = { uScale: { value: 800 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale; varying vec3 vC; varying float vA;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = clamp(aSize * uScale / -mv.z, 0.0, 90.0);
          gl_Position = projectionMatrix * mv;
          vC = aColor; vA = aAlpha;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC; varying float vA;
        void main(){
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(clamp(1.0 - r, 0.0, 1.0), 1.8);
          float core = pow(clamp(1.0 - r * 1.8, 0.0, 1.0), 2.0);
          gl_FragColor = vec4(vC * (a + core), (a + core) * vA);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this._c = new THREE.Color();
  }

  emit(x, y, z, vx, vy, vz, color, size = 0.2, life = 1.2, grav = 0, drag = 0.5) {
    if (this.n >= this.max) return;
    const i = this.n++;
    const c = this._c.set(color);
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = c.r * 1.6; this.col[i3 + 1] = c.g * 1.6; this.col[i3 + 2] = c.b * 1.6;
    this.base[i] = size; this.size[i] = size;
    this.life[i] = life; this.maxLife[i] = life;
    this.grav[i] = grav; this.drag[i] = drag;
    this.alpha[i] = 1;
  }

  /** esplosione sferica */
  burst(x, y, z, color, count = 60, speed = 4, size = 0.25, life = 1.4, grav = 2.2) {
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.55 + Math.random() * 0.6);
      this.emit(x, y, z, s * Math.cos(th) * sp, u * sp, s * Math.sin(th) * sp, color, size * (0.6 + Math.random() * 0.8), life * (0.7 + Math.random() * 0.6), grav, 0.9);
    }
  }

  firework(x, y, z, palette) {
    const c = palette[Math.floor(Math.random() * palette.length)];
    this.burst(x, y, z, c, 90, 7.5, 0.34, 1.9, 3.2);
    this.burst(x, y, z, "#ffffff", 22, 4.5, 0.22, 1.2, 2.5);
  }

  update(dt) {
    let i = 0;
    while (i < this.n) {
      const l = (this.life[i] -= dt);
      if (l <= 0) {
        const j = --this.n;
        if (i !== j) this._copy(j, i);
        continue;
      }
      const i3 = i * 3;
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= d;
      this.vel[i3 + 1] = this.vel[i3 + 1] * d - this.grav[i] * dt;
      this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const k = l / this.maxLife[i];
      this.alpha[i] = Math.min(1, k * 2.2);
      this.size[i] = this.base[i] * (0.4 + 0.6 * Math.min(1, k * 1.6));
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
  }

  _copy(from, to) {
    const a = from * 3, b = to * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[b + k] = this.pos[a + k];
      this.col[b + k] = this.col[a + k];
      this.vel[b + k] = this.vel[a + k];
    }
    for (const arr of [this.size, this.alpha, this.life, this.maxLife, this.grav, this.drag, this.base]) arr[to] = arr[from];
  }
}

/* ---------- coriandoli ---------- */
export class Confetti {
  constructor(max = 520) {
    this.max = max;
    const geo = new THREE.PlaneGeometry(0.09, 0.16);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, fog: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.items = [];
    this.dummy = new THREE.Object3D();
    this.palette = ["#ff4a4a", "#ffd166", "#35d07f", "#fff0cf", "#5aa9ff", "#ff7ad9"].map((c) => new THREE.Color(c).multiplyScalar(0.95));
  }

  burst(x, y, z, count = 220, power = 7) {
    for (let k = 0; k < count && this.items.length < this.max; k++) {
      const th = Math.random() * Math.PI * 2;
      const up = 0.8 + Math.random() * 1.0;
      const sp = power * (0.3 + Math.random() * 0.7);
      this.items.push({
        p: new THREE.Vector3(x, y, z),
        v: new THREE.Vector3(Math.cos(th) * sp * 0.55, up * sp, Math.sin(th) * sp * 0.4 - sp * 0.15),
        r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        s: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
        life: 5 + Math.random() * 3,
        ph: Math.random() * 10,
        c: this.palette[Math.floor(Math.random() * this.palette.length)],
      });
    }
  }

  update(dt, t) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const c = it[i];
      c.life -= dt;
      if (c.life <= 0) { it.splice(i, 1); continue; }
      c.v.y -= 9 * dt;
      c.v.multiplyScalar(Math.max(0, 1 - 1.2 * dt));
      if (c.v.y < -2.2) c.v.y = -2.2;
      c.p.x += (c.v.x + Math.sin(t * 3 + c.ph) * 0.6) * dt;
      c.p.y += c.v.y * dt;
      c.p.z += (c.v.z + Math.cos(t * 2.6 + c.ph) * 0.6) * dt;
      if (c.p.y < 0.03) { c.p.y = 0.03; c.v.set(0, 0, 0); c.s.multiplyScalar(0.9); }
      c.r.addScaledVector(c.s, dt);
    }
    this.mesh.count = it.length;
    const d = this.dummy;
    for (let i = 0; i < it.length; i++) {
      const c = it[i];
      d.position.copy(c.p);
      d.rotation.set(c.r.x, c.r.y, c.r.z);
      const sc = Math.min(1, c.life * 1.5);
      d.scale.setScalar(sc);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      this.mesh.setColorAt(i, c.c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
