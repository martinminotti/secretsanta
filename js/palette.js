// Colori dei regali, condivisi tra UI e scena 3D (nessuna dipendenza da three).
export const PALETTES = [
  { box: "#c4202b", rib: "#f3c969" },
  { box: "#16794f", rib: "#e8413d" },
  { box: "#244f9e", rib: "#e9eef7" },
  { box: "#efe9dc", rib: "#c4202b" },
  { box: "#7a2f9c", rib: "#f3c969" },
  { box: "#d6741b", rib: "#1d5a3d" },
  { box: "#0f8a8a", rib: "#f6e7b4" },
];

export function paletteFor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTES[h % PALETTES.length];
}
