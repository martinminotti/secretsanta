// Estrazione Secret Santa: ognuno regala a una persona, nessuno a se stesso,
// rispettando le coppie escluse e (opzionalmente) evitando gli scambi A→B e B→A.

const shuffle = (a) => {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};

/**
 * @param {string[]} people  nomi unici
 * @param {string[][]} exclusions  coppie [a,b] che non si estraggono a vicenda
 * @param {boolean} noMutual  se true, evita che A regali a B e B regali ad A
 * @returns {string[][]|null} lista di [chi regala, chi riceve] oppure null se impossibile
 */
export function drawPairs(people, exclusions = [], noMutual = true) {
  const n = people.length;
  if (n < 2) return null;
  const idx = new Map(people.map((p, i) => [p, i]));
  const banned = people.map((_, i) => new Set([i]));
  for (const [a, b] of exclusions) {
    if (!idx.has(a) || !idx.has(b)) continue;
    banned[idx.get(a)].add(idx.get(b));
    banned[idx.get(b)].add(idx.get(a));
  }

  const valid = (assign) => {
    for (let g = 0; g < n; g++) {
      const r = assign[g];
      if (banned[g].has(r)) return false;
      if (noMutual && n > 2 && assign[r] === g) return false;
    }
    return true;
  };

  // 1) tentativi casuali veloci: distribuzione più uniforme
  const base = people.map((_, i) => i);
  for (let t = 0; t < 400; t++) {
    const s = shuffle(base);
    if (valid(s)) return people.map((g, i) => [g, people[s[i]]]);
  }

  // 2) ricerca esaustiva randomizzata: trova una soluzione se esiste
  const assign = new Array(n).fill(-1);
  const taken = new Array(n).fill(false);
  const order = shuffle(base);
  let steps = 0;
  const dfs = (k) => {
    if (k === n) return true;
    if (++steps > 300000) return false;
    const g = order[k];
    for (const r of shuffle(base)) {
      if (taken[r] || banned[g].has(r)) continue;
      if (noMutual && n > 2 && assign[r] === g) continue;
      assign[g] = r;
      taken[r] = true;
      if (dfs(k + 1)) return true;
      assign[g] = -1;
      taken[r] = false;
    }
    return false;
  };
  if (dfs(0)) return people.map((g, i) => [g, people[assign[i]]]);
  return null;
}
