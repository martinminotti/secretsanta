// Link senza server: l'abbinamento viaggia nella parte #hash dell'URL
// (che il browser non invia mai al server). I dati sono offuscati con XOR +
// base64url: bastano per non farli leggere a colpo d'occhio, ma NON sono
// crittografia. Va benissimo tra amici, non è a prova di smanettone.

const KEY = new TextEncoder().encode("natale-segreto-v3");

const toB64u = (bytes) => {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64u = (str) => {
  const b = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const xor = (bytes) => bytes.map((b, i) => b ^ KEY[i % KEY.length]);

/** kind: "s" = biglietto personale, "g" = link di gruppo */
export function encode(kind, data) {
  const clean = {};
  for (const [k, v] of Object.entries(data)) if (v !== "" && v != null) clean[k] = v;
  const bytes = new TextEncoder().encode(JSON.stringify(clean));
  return `${kind}.${toB64u(xor(bytes))}`;
}

const str = (v, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");

export function decode(hash) {
  const m = /^#?([sg])\.([A-Za-z0-9_-]+)$/.exec(hash || "");
  if (!m) return null;
  try {
    const raw = JSON.parse(new TextDecoder().decode(xor(fromB64u(m[2]))));
    const base = { e: str(raw.e, 60), b: str(raw.b, 30), d: str(raw.d, 40), n: str(raw.n, 200) };
    if (m[1] === "s") {
      if (!raw.g || !raw.r) return null;
      return { kind: "s", g: str(raw.g, 40), r: str(raw.r, 40), ...base };
    }
    if (!Array.isArray(raw.p) || raw.p.length < 2) return null;
    const p = raw.p.slice(0, 80).map((x) => [str(x[0], 40), str(x[1], 40)]);
    return { kind: "g", p, ...base };
  } catch {
    return null;
  }
}
