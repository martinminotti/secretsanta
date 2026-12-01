import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

import { PALETTES, paletteFor } from "./palette.js";
export { PALETTES, paletteFor };

/** Regalo con corpo e coperchio separati (il coperchio vola via all'apertura). */
export function createGift({ size = 1, pal = PALETTES[0] } = {}) {
  const g = new THREE.Group();
  const bodyH = size * 0.82;
  const lidH = size * 0.22;
  const boxMat = new THREE.MeshStandardMaterial({ color: pal.box, roughness: 0.42, metalness: 0.06 });
  const ribMat = new THREE.MeshStandardMaterial({
    color: pal.rib, roughness: 0.28, metalness: 0.55, emissive: pal.rib, emissiveIntensity: 0.09,
  });

  const body = new THREE.Group();
  const b = new THREE.Mesh(new RoundedBoxGeometry(size, bodyH, size, 3, size * 0.035), boxMat);
  b.position.y = bodyH / 2;
  const rw = size * 0.18;
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(rw, bodyH * 1.003, size * 1.012), ribMat);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(size * 1.012, bodyH * 1.003, rw), ribMat);
  r1.position.y = r2.position.y = bodyH / 2;
  body.add(b, r1, r2);

  const lid = new THREE.Group();
  lid.position.y = bodyH;
  const l = new THREE.Mesh(new RoundedBoxGeometry(size * 1.08, lidH, size * 1.08, 3, size * 0.03), boxMat);
  l.position.y = lidH / 2;
  const lr1 = new THREE.Mesh(new THREE.BoxGeometry(rw, lidH * 1.01, size * 1.09), ribMat);
  const lr2 = new THREE.Mesh(new THREE.BoxGeometry(size * 1.09, lidH * 1.01, rw), ribMat);
  lr1.position.y = lr2.position.y = lidH / 2;
  const bow = new THREE.Group();
  bow.position.y = lidH;
  const loopGeo = new THREE.TorusGeometry(size * 0.13, size * 0.038, 10, 24);
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(loopGeo, ribMat);
    loop.scale.set(1, 1.25, 0.55);
    loop.position.set(s * size * 0.12, size * 0.1, 0);
    loop.rotation.set(0.15, 0, s * 0.55);
    bow.add(loop);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(size * 0.07, size * 0.2, size * 0.015), ribMat);
    tail.position.set(s * size * 0.1, size * 0.01, size * 0.06);
    tail.rotation.z = s * 0.5;
    bow.add(tail);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(size * 0.065, 14, 12), ribMat);
  knot.position.y = size * 0.07;
  bow.add(knot);
  lid.add(l, lr1, lr2, bow);

  g.add(body, lid);
  g.userData = { body, lid, bodyH, lidH, size, boxMat, ribMat, pal };
  return g;
}

export function disposeObject(o) {
  o.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.material) {
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      mats.forEach((m) => { if (m.map && !m.map.userData.shared) m.map.dispose(); m.dispose(); });
    }
  });
}

/** Ombra morbida finta sotto gli oggetti. */
let shadowTex = null;
export function makeBlob(radius, opacity = 0.55) {
  if (!shadowTex) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d");
    const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(0,0,0,0.9)");
    gr.addColorStop(0.6, "rgba(0,0,0,0.35)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = gr;
    x.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.userData.shared = true;
  }
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false, fog: false }),
  );
  m.position.y = 0.02;
  m.renderOrder = 1;
  return m;
}

/* ---------- etichette con i nomi ---------- */
const FONT = '"DM Serif Display", Georgia, "Times New Roman", serif';

function drawName(ctx, w, h, text, { fontPx, color, glow, pill, seen }) {
  ctx.clearRect(0, 0, w, h);
  let px = fontPx;
  ctx.font = `${px}px ${FONT}`;
  const label = (seen ? "✓ " : "") + text;
  const maxW = w - (pill ? 70 : 40);
  while (ctx.measureText(label).width > maxW && px > 20) {
    px -= 2;
    ctx.font = `${px}px ${FONT}`;
  }
  const tw = ctx.measureText(label).width;
  if (pill) {
    const pw = tw + 56, ph = px * 1.5, x = (w - pw) / 2, y = (h - ph) / 2;
    ctx.fillStyle = "rgba(6,14,32,0.62)";
    ctx.strokeStyle = "rgba(255,222,150,0.55)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, ph / 2);
    ctx.fill();
    ctx.stroke();
  }
  if (!pill) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, (h / w) * 1.15);
    const bg = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    bg.addColorStop(0, "rgba(3,9,26,0.82)");
    bg.addColorStop(0.65, "rgba(3,9,26,0.5)");
    bg.addColorStop(1, "rgba(3,9,26,0)");
    ctx.fillStyle = bg;
    ctx.fillRect(-w / 2, -w / 2, w, w);
    ctx.restore();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  if (!pill) {
    ctx.lineWidth = px * 0.09;
    ctx.strokeStyle = "rgba(40,16,0,0.92)";
    ctx.strokeText(label, w / 2, h / 2 + px * 0.04);
  }
  ctx.shadowColor = glow;
  ctx.shadowBlur = pill ? 14 : 38;
  ctx.fillStyle = color;
  ctx.fillText(label, w / 2, h / 2 + px * 0.04);
  if (!pill) {
    ctx.shadowBlur = 0;
  }
}

export function makeLabel(text) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
  );
  sp.scale.set(2.2, 0.55, 1);
  sp.renderOrder = 5;
  sp.userData.set = (t, seen = false) => {
    drawName(c.getContext("2d"), 512, 128, t, {
      fontPx: 62, color: seen ? "#9fb0c8" : "#ffe6a8", glow: "rgba(255,200,90,0.9)", pill: true, seen,
    });
    tex.needsUpdate = true;
  };
  sp.userData.set(text);
  return sp;
}

/** Grande nome dorato che esce dal regalo. */
export function makeNameSprite(text) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  drawName(c.getContext("2d"), 1024, 256, text, {
    fontPx: 170, color: "#ffe39a", glow: "rgba(255,170,40,0.9)", pill: false, seen: false,
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
  );
  sp.renderOrder = 20;
  return sp;
}
