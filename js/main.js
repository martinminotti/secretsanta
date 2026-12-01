import { drawPairs } from "./pairing.js";
import { encode, decode } from "./codec.js";
import { unlock, sfx, setMuted, isMuted } from "./audio.js";
import { paletteFor } from "./palette.js";

const $ = (id) => document.getElementById(id);
const body = document.body;
const LS = "ss3-draft";
const LR = "ss3-result";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- stato ---------- */
const st = { people: [], ex: [], noMutual: true, e: "", b: "", d: "", n: "" };
try { Object.assign(st, JSON.parse(localStorage.getItem(LS) || "{}")); } catch {}
st.people = (Array.isArray(st.people) ? st.people : []).filter((x) => typeof x === "string").slice(0, 40);
st.ex = (Array.isArray(st.ex) ? st.ex : []).filter((p) => Array.isArray(p) && p.length === 2 && st.people.includes(p[0]) && st.people.includes(p[1]));
const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch {} };
const sig = () => JSON.stringify([st.people, st.ex, st.noMutual, st.e, st.b, st.d, st.n]);
const base = () => location.href.split("#")[0].split("?")[0];

let world = null;
let result = null;
try {
  const r = JSON.parse(localStorage.getItem(LR) || "null");
  if (r && r.sig === sig() && Array.isArray(r.links)) result = r;
} catch {}

/* ---------- viste e layout ---------- */
const panels = { org: $("pOrg"), res: $("pRes"), pick: $("pPick"), rev: $("pRev") };
function setView(v) {
  body.dataset.view = v;
  if (v !== "draw") for (const k in panels) panels[k].classList.toggle("hidden", k !== v);
  requestAnimationFrame(syncFrame);
}
function syncFrame() {
  if (!world) return;
  const v = body.dataset.view;
  const p = panels[v];
  if (!p || v === "draw") return world.setFrame(0, 0);
  const r = p.getBoundingClientRect();
  if (p.classList.contains("side") && innerWidth >= 900) world.setFrame(r.right, 0);
  else world.setFrame(0, Math.min(innerHeight * 0.62, Math.max(0, innerHeight - r.top)));
}
const ro = new ResizeObserver(syncFrame);
Object.values(panels).forEach((p) => ro.observe(p));
addEventListener("resize", syncFrame);

let toastT;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove("on"), 1800);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.append(ta); ta.select();
    try { document.execCommand("copy"); } catch {}
    ta.remove();
  }
  toast("Copiato ✓");
}
const caption = (t) => {
  const c = $("caption");
  c.textContent = t || "";
  c.classList.toggle("on", !!t);
};

/* ---------- organizzatore: nomi, regole ---------- */
function renderPeople() {
  const ul = $("people");
  ul.textContent = "";
  st.people.forEach((name) => {
    const li = document.createElement("li");
    li.className = "chip";
    const dot = document.createElement("i");
    dot.style.setProperty("--c", paletteFor(name).box);
    const s = document.createElement("span");
    s.textContent = name;
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "×";
    x.setAttribute("aria-label", "Rimuovi " + name);
    x.onclick = () => removePerson(name);
    li.append(dot, s, x);
    ul.append(li);
  });
  const n = st.people.length;
  $("count").textContent = n === 0 ? "Servono almeno 3 persone." : n < 3 ? `Ne servono ancora ${3 - n}.` : `${n} partecipanti: tutto pronto.`;
  $("btnDraw").disabled = n < 3;
  for (const id of ["exA", "exB"]) {
    const sel = $(id);
    const keep = sel.value;
    sel.textContent = "";
    st.people.forEach((p) => sel.append(new Option(p, p)));
    if (st.people.includes(keep)) sel.value = keep;
  }
  if (n > 1 && $("exA").value === $("exB").value) $("exB").selectedIndex = ($("exA").selectedIndex + 1) % n;
  const l = $("exList");
  l.textContent = "";
  st.ex.forEach((p, i) => {
    const li = document.createElement("li");
    const t = document.createElement("span");
    t.textContent = `${p[0]} ↔ ${p[1]}`;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn ghost sm";
    b.textContent = "Togli";
    b.onclick = () => { st.ex.splice(i, 1); changed(); };
    li.append(t, b);
    l.append(li);
  });
}
function changed() {
  save();
  renderPeople();
  world?.setNames(st.people);
  $("err").textContent = "";
}
function addPerson(raw) {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return;
  if (st.people.some((p) => p.toLowerCase() === name.toLowerCase())) {
    $("err").textContent = "C'è già qualcuno con questo nome: aggiungi un'iniziale per distinguerli.";
    return;
  }
  if (st.people.length >= 30) { $("err").textContent = "Massimo 30 partecipanti."; return; }
  st.people.push(name);
  sfx.add();
  changed();
}
function removePerson(name) {
  st.people = st.people.filter((p) => p !== name);
  st.ex = st.ex.filter((p) => p[0] !== name && p[1] !== name);
  sfx.remove();
  changed();
}
$("addForm").addEventListener("submit", (e) => {
  e.preventDefault();
  unlock();
  addPerson($("inName").value);
  $("inName").value = "";
  $("inName").focus();
});
$("exAdd").onclick = () => {
  const a = $("exA").value, b = $("exB").value;
  if (!a || !b || a === b) return;
  if (!st.ex.some((p) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a))) st.ex.push([a, b]);
  changed();
};
$("noMutual").checked = st.noMutual;
$("noMutual").onchange = (e) => { st.noMutual = e.target.checked; save(); };
[["fE", "e"], ["fB", "b"], ["fD", "d"], ["fN", "n"]].forEach(([id, k]) => {
  $(id).value = st[k] || "";
  $(id).addEventListener("input", () => { st[k] = $(id).value.trim(); save(); });
});

/* ---------- estrazione ---------- */
function buildResult(pairs) {
  const meta = { e: st.e, b: st.b, d: st.d, n: st.n };
  const b = base();
  result = {
    sig: sig(),
    links: pairs.map(([g, r]) => ({ name: g, url: `${b}#${encode("s", { g, r, ...meta })}` })),
    group: `${b}#${encode("g", { p: pairs, ...meta })}`,
  };
  try { localStorage.setItem(LR, JSON.stringify(result)); } catch {}
}
const evt = () => (st.e ? ` «${st.e}»` : "");
const msgPersonal = (name, url) =>
  `🎅 Ciao ${name}! Ecco il tuo biglietto Secret Santa${evt()}. Aprilo per scoprire a chi devi fare il regalo (e non dirlo a nessuno! 🤫):\n${url}`;
const msgGroup = (url) =>
  `🎅 Secret Santa${evt()}! Aprite il link, toccate il VOSTRO regalo e scoprite a chi dovete pensare. Niente sbirciate 😉\n${url}`;

function renderResult() {
  const ul = $("links");
  ul.textContent = "";
  result.links.forEach(({ name, url }) => {
    const li = document.createElement("li");
    const s = document.createElement("strong");
    s.textContent = name;
    const c = document.createElement("button");
    c.type = "button";
    c.className = "btn ghost sm";
    c.textContent = "Copia";
    c.onclick = () => { copy(msgPersonal(name, url)); li.classList.add("done"); };
    const w = document.createElement("a");
    w.className = "btn wa sm";
    w.textContent = "WhatsApp";
    w.target = "_blank";
    w.rel = "noopener";
    w.href = "https://wa.me/?text=" + encodeURIComponent(msgPersonal(name, url));
    w.onclick = () => li.classList.add("done");
    li.append(s, c, w);
    ul.append(li);
  });
  $("gWa").href = "https://wa.me/?text=" + encodeURIComponent(msgGroup(result.group));
  $("gCopy").onclick = () => copy(msgGroup(result.group));
}
const tab = (g) => {
  $("tabP").setAttribute("aria-selected", String(!g));
  $("tabG").setAttribute("aria-selected", String(g));
  $("tpP").classList.toggle("hidden", g);
  $("tpG").classList.toggle("hidden", !g);
};
$("tabP").onclick = () => tab(false);
$("tabG").onclick = () => tab(true);

let showing = false;
async function playShow() {
  if (showing) return;
  showing = true;
  unlock();
  setView("draw");
  caption("Sto mescolando i regali…");
  if (world) await world.playDraw(caption);
  else { await sleep(1200); caption("Fatto! Ognuno ha il suo segreto."); await sleep(900); }
  await sleep(reduced ? 200 : 900);
  caption("");
  renderResult();
  setView("res");
  showing = false;
}
async function doDraw() {
  if (st.people.length < 3 || showing) return;
  const pairs = drawPairs(st.people, st.ex, st.noMutual);
  if (!pairs) {
    $("err").textContent = "Con queste regole non si riesce a fare un'estrazione valida: togli qualche esclusione.";
    return;
  }
  buildResult(pairs);
  await playShow();
}
$("btnDraw").onclick = doDraw;
$("btnRedo").onclick = doDraw;
$("btnReplay").onclick = playShow;
$("btnEdit").onclick = () => { setView("org"); world?.setNames(st.people); };

/* ---------- partecipante: scelta del nome (link di gruppo) ---------- */
let groupData = null;
let pickKey = "";
function showGroup(d) {
  groupData = d;
  pickKey = "ss3-pick-" + location.hash.slice(-32);
  let who = null;
  try { who = localStorage.getItem(pickKey); } catch {}
  const pair = who && d.p.find((x) => x[0] === who);
  if (pair) return showReveal({ g: pair[0], r: pair[1], e: d.e, b: d.b, d: d.d, n: d.n }, { group: true });

  setView("pick");
  $("pickEvent").textContent = d.e || "Secret Santa";
  $("pickConfirm").classList.add("hidden");
  const ul = $("pickChips");
  ul.textContent = "";
  ul.classList.add("pick");
  d.p.map((x) => x[0]).sort((a, b) => a.localeCompare(b, "it")).forEach((name) => {
    const li = document.createElement("li");
    li.className = "chip";
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    const dot = document.createElement("i");
    dot.style.setProperty("--c", paletteFor(name).box);
    const s = document.createElement("span");
    s.textContent = name;
    li.append(dot, s);
    li.onclick = () => askPick(name);
    li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); askPick(name); } };
    ul.append(li);
  });
  world?.setNames(d.p.map((x) => x[0]));
  world?.setMode("pick");
}
function askPick(name) {
  unlock();
  sfx.tick();
  $("pickWho").textContent = name;
  $("pickConfirm").classList.remove("hidden");
  $("pickYes").onclick = () => {
    try { localStorage.setItem(pickKey, name); } catch {}
    const pair = groupData.p.find((x) => x[0] === name);
    showReveal({ g: pair[0], r: pair[1], e: groupData.e, b: groupData.b, d: groupData.d, n: groupData.n }, { group: true });
  };
  $("pickNo").onclick = () => $("pickConfirm").classList.add("hidden");
  requestAnimationFrame(syncFrame);
}

/* ---------- partecipante: apri il regalo ---------- */
let reveal = null;
let opening = false;
let token = 0;
async function showReveal(d, { group = false } = {}) {
  const my = ++token;
  reveal = d;
  opening = false;
  setView("rev");
  $("revEvent").textContent = d.e || "Secret Santa";
  $("revHello").textContent = `Ciao ${d.g}!`;
  $("revWait").classList.remove("hidden");
  $("revDone").classList.add("hidden");
  panels.rev.classList.remove("done");
  $("btnNotMe").classList.toggle("hidden", !group);
  $("btnOpen").disabled = true;
  if (world) {
    if (!group) world.setNames([]);
    world.setMode("reveal");
    await world.dropGift();
  } else await sleep(300);
  if (my === token) $("btnOpen").disabled = false;
}
async function openGift() {
  if (opening || !reveal) return;
  opening = true;
  unlock();
  $("btnOpen").disabled = true;
  if (world) await world.openGift(reveal.r);
  $("revName").textContent = reveal.r;
  const f = $("revFacts");
  f.textContent = "";
  [["Budget", reveal.b], ["Scambio dei regali", reveal.d], ["Note", reveal.n]].forEach(([l, v]) => {
    if (!v) return;
    const el = document.createElement("div");
    el.className = "fact";
    const s = document.createElement("span");
    s.textContent = l;
    const b = document.createElement("b");
    b.textContent = v;
    el.append(s, b);
    f.append(el);
  });
  $("revWait").classList.add("hidden");
  $("revDone").classList.remove("hidden");
  panels.rev.classList.add("done");
  requestAnimationFrame(syncFrame);
}
$("btnOpen").onclick = openGift;
$("btnHide").onclick = async () => {
  const my = ++token;
  opening = false;
  $("revDone").classList.add("hidden");
  $("revWait").classList.remove("hidden");
  panels.rev.classList.remove("done");
  $("btnOpen").disabled = true;
  if (world) await world.resetReveal();
  if (my === token) $("btnOpen").disabled = false;
};
$("btnNotMe").onclick = () => {
  try { localStorage.removeItem(pickKey); } catch {}
  showGroup(groupData);
};

/* ---------- avvio ---------- */
function route(initial = false) {
  const d = decode(location.hash);
  if (!d) {
    setView(result ? "res" : "org");
    if (result) renderResult();
    renderPeople();
    world?.setNames(st.people);
    if (!initial) world?.setMode("organize");
  } else if (d.kind === "s") showReveal(d);
  else showGroup(d);
}
addEventListener("hashchange", () => route());

$("btnSound").onclick = () => {
  setMuted(!isMuted());
  sync();
  unlock();
};
function sync() {
  $("icOn").classList.toggle("hidden", isMuted());
  $("icOff").classList.toggle("hidden", !isMuted());
  $("btnSound").setAttribute("aria-pressed", String(isMuted()));
}
addEventListener("pointerdown", unlock, { once: true });

async function boot() {
  $("year").textContent = new Date().getFullYear();
  sync();
  try {
    const { World } = await import("./world.js");
    world = new World($("gl"), { reduced });
    world.onPick = askPick;
    world.onGiftClick = openGift;
    world.start();
    document.fonts?.ready.then(() => world?.refreshLabels());
    world.playIntro();
  } catch (err) {
    console.warn("3D non disponibile, uso la versione semplice:", err);
    body.classList.add("nogl");
    world = null;
  }
  if (location.search.includes("debug")) window.__ss = { get world() { return world; }, st };
  route(true);
}
boot();
