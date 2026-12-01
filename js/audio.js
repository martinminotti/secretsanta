// Suoni sintetizzati con WebAudio: nessun file da caricare.
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem("ss3-muted") === "1"; } catch {}

function init() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);
}

export function unlock() {
  init();
  if (ctx && ctx.state === "suspended") ctx.resume();
}
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  try { localStorage.setItem("ss3-muted", m ? "1" : "0"); } catch {}
  if (master) master.gain.value = m ? 0 : 0.55;
}

function bell(freq, at = 0, dur = 1.4, vol = 0.18) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  [[1, 1], [2.76, 0.35], [5.4, 0.12]].forEach(([mul, v]) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq * mul;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur / mul ** 0.4);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.1);
  });
}

function noise(at, dur, f0, f1, vol = 0.12) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const buf = ctx.createBuffer(1, Math.max(1, ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.5);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t);
}

function thump(at, f0 = 120, f1 = 40, vol = 0.5, dur = 0.5) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1318.5];

export const sfx = {
  add() { bell(SCALE[Math.floor(Math.random() * 5)] * 1.5, 0, 0.9, 0.12); },
  remove() { bell(392, 0, 0.5, 0.08); },
  tick() { bell(1568, 0, 0.25, 0.05); },
  drawStart() {
    noise(0, 3.2, 300, 5200, 0.16);
    SCALE.forEach((f, i) => bell(f, i * 0.42, 1.2, 0.07));
  },
  boom() {
    thump(0, 140, 38, 0.7, 0.8);
    noise(0, 0.9, 6000, 400, 0.2);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, 0.05 + i * 0.07, 2.4, 0.16));
  },
  land() { thump(0, 90, 45, 0.35, 0.3); },
  drop() { noise(0, 0.9, 4000, 900, 0.09); },
  rattle() {
    for (let i = 0; i < 14; i++) bell(1800 + Math.random() * 1600, i * 0.065, 0.12, 0.04);
  },
  open() {
    thump(0, 110, 36, 0.6, 0.7);
    noise(0, 0.8, 8000, 600, 0.18);
    [659.25, 783.99, 987.77, 1318.5, 1567.98].forEach((f, i) => bell(f, 0.1 + i * 0.1, 2.6, 0.15));
  },
  pop() { bell(1760 + Math.random() * 900, 0, 0.7, 0.07); },
  sparkle() { bell(SCALE[3 + Math.floor(Math.random() * 4)] * 2, 0, 0.9, 0.06); },
};
