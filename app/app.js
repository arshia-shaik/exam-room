// Exam Room: UI + session logic. Extraction lives in extract.js (rules, deterministic).
(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const FAST = params.has("fast");
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const SMOOTH = REDUCED ? "auto" : "smooth";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const capFirst = s => s.charAt(0).toUpperCase() + s.slice(1);
const PROPER = new Set(["Achilles", "Hawkins", "Neer", "McMurray", "Lachman", "Spurling", "Phalen", "Tinel", "Patrick", "FABER", "EHL"]);
const lcLabel = s => s.replace(/\b[A-Z][a-zA-Z]*\b/g, w => PROPER.has(w) || /^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase());

const SECTIONS = [
  ["history", "History as given by the patient"], ["complaints", "Current complaints"], ["observation", "Observation & gait"],
  ["rom", "Range of motion"], ["strength", "Strength"], ["reflexes", "Reflexes"], ["sensation", "Sensation"],
  ["special_tests", "Special tests"], ["work_status", "Work status & restrictions discussed"],
];
const LOCKED = [["impression", "Impression"], ["impairment", "Impairment rating"], ["causation", "Causation"], ["apportionment", "Apportionment"]];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const SEC_COLOR = { history: "#5d6b7e", complaints: "#a3512b", observation: "#6c7a2c", rom: "#2c4f82", strength: "#1f5f4f",
  reflexes: "#7a4a6d", sensation: "#2e7878", special_tests: "#97690f", work_status: "#6b655b" };
const STATUS_TIP = { pending: "Checking the source…", verified: "Source verified: the words are in the transcript", confirmed: "Confirmed by the physician", rejected: "Rejected; excluded from the report" };
const LOCK_SVG = `<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="none" stroke="currentColor"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor"/></svg>`;

let scenario = SCENARIOS[params.get("scenario")] ? params.get("scenario") : "lumbar";
let voiceOn = !FAST, reportOpen = params.has("report");

let S;
function fresh() {
  return { start: null, running: false, mode: null, stopped: false, turns: [], fields: new Map(), order: [], selected: null, filter: null,
    extractor: new Extractor(), speaker: "physician", stats: { corr: 0, conf: 0, ms: [], lat: [] }, pcm: [], rate: 48000,
    lastFinal: null, ticks: new Map(), lit: new Set(), reportText: "", micActive: false, autoSpeaker: true, answerDone: null,
    pipe: { asr: 0, ctx: null, ex: 0, ver: 0, drop: 0 }, replayT: null, tlDur: 1, ghosts: new Map(), asymBy: new Map(), asymList: [], asymSig: "",
    cov: null, conflicts: [], chain: { head: "0".repeat(64), n: 0, entries: [], p: Promise.resolve() } };
}
S = fresh();

// ---------- clock ----------
const now = () => S.start == null ? 0 : (performance.now() - S.start) / 1000;
const fmt = t => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
let clockTicks = 0;
setInterval(() => { $("#clock").textContent = fmt(now()); if (S.running && ++clockTicks % 4 === 0) renderTimeline(); }, 250);

// ---------- note skeleton ----------
function buildNote() {
  const note = $("#note"); note.innerHTML = "";
  SECTIONS.forEach(([id, title], i) => {
    const sec = document.createElement("section"); sec.className = "sec"; sec.id = "sec-" + id;
    sec.innerHTML = `<h3><span class="sd" style="--c:${SEC_COLOR[id]}"></span>${title}<span class="cnt"></span></h3>`
      + (id === "rom" ? `<div class="romhead"><span></span><span>Motion</span><span class="r">Measured</span><span class="g">Against reference</span><span class="r rf">Ref.</span><span></span></div>` : "")
      + `<div class="alerts"></div><div class="body"><div class="empty">Nothing recorded yet.</div></div><div class="expect" hidden></div>`;
    note.appendChild(sec);
  });
  const lk = document.createElement("section"); lk.className = "sec locked";
  lk.innerHTML = `<h3><span class="sd lockd">${LOCK_SVG}</span>Physician determinations</h3>
    <p class="locknote">${LOCK_SVG}<span>Never auto-filled. The scribe records what was said; these judgments belong to the physician.</span></p>
    <div class="lockgrid">${LOCKED.map(([, t]) => `<div class="lockrow"><span>${t}</span><i></i></div>`).join("")}</div>`;
  note.appendChild(lk);
}
function setScenario(sc) {
  if (S.running || !SCENARIOS[sc]) return;
  scenario = sc;
  if (loadCharts().find(c => c.id === chartId)?.scenario !== sc) setChartId(pickChartFor(sc));
  $$("#scen button").forEach(b => b.classList.toggle("on", b.dataset.sc === sc));
  $("#doc-title").textContent = SCENARIOS[sc].title;
  reset(); showHint();
}

// ---------- events log ----------
function log(kind, detail, cls = "") {
  const d = document.createElement("div"); d.className = "e";
  d.innerHTML = `<span class="t">${fmt(now())}.${String(Math.floor((now() % 1) * 10))}</span>  <span class="k ${cls}">${kind.padEnd(18)}</span> ${esc(detail)}`;
  const L = $("#log"); L.appendChild(d); L.scrollTop = L.scrollHeight;
  chainAppend(d, { t: +now().toFixed(2), kind, detail: String(detail) });
  if (tour && tour.wait === kind) setTimeout(() => tourNext(), 900);
  renderStats();
}
// ---------- tamper-evident audit trail: every event is SHA-256 chained to the previous one ----------
const ENC = new TextEncoder(), GENESIS = "0".repeat(64);
const SECURE = !!(window.crypto && crypto.subtle);
async function sha256(str) {
  if (SECURE) { const b = await crypto.subtle.digest("SHA-256", ENC.encode(str)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
  let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, "0").repeat(8); // file:// fallback
}
const entryBody = e => JSON.stringify([e.i, e.t, e.kind, e.detail]);
function chainAppend(el, e) {
  const C = S.chain;
  C.p = C.p.then(async () => {
    e.i = C.n++; e.prev = C.head; e.hash = await sha256(e.prev + entryBody(e)); C.head = e.hash; C.entries.push(e);
    const h = document.createElement("span"); h.className = "h"; h.textContent = " #" + e.hash.slice(0, 8);
    h.dataset.tip = `SHA-256 of (previous hash + this event). prev ${e.prev.slice(0, 12)}… → ${e.hash.slice(0, 12)}…`; el.appendChild(h);
    if (S.chain === C) { $("#st-chain").textContent = e.hash.slice(0, 12) + "…"; $("#st-chain-n").textContent = `${C.n} events chained${SECURE ? "" : " (fallback hash)"}`; }
  });
}
async function verifyChain(tamperAt) {
  const C = S.chain; await C.p;
  const E = C.entries.map(e => ({ ...e }));
  if (tamperAt != null && E[tamperAt]) E[tamperAt].detail += " [edited after the fact]";
  let prev = GENESIS;
  for (const e of E) { const h = await sha256(prev + entryBody(e)); if (e.prev !== prev || h !== e.hash) return { ok: false, at: e.i, n: E.length, e }; prev = h; }
  return { ok: true, n: E.length, head: prev };
}
const needsReview = f => f.review.length > 0 && f.status !== "confirmed" && f.status !== "rejected";
function renderStats() {
  const f = [...S.fields.values()];
  const avg = S.stats.ms.length ? (S.stats.ms.reduce((a, b) => a + b, 0) / S.stats.ms.length) : 0;
  $("#st-turns").textContent = S.turns.length;
  $("#st-fields").textContent = f.length;
  $("#st-ver").textContent = f.filter(x => x.status === "verified" || x.status === "confirmed").length;
  $("#st-review").textContent = f.filter(needsReview).length;
  $("#st-corr").textContent = S.stats.corr;
  $("#st-conf").textContent = S.stats.conf;
  $("#st-ms").textContent = avg ? avg.toFixed(2) + " ms" : "–";
  const L = [...S.stats.lat].sort((a, b) => a - b), q = p => L[Math.min(L.length - 1, Math.floor(p * L.length))];
  $("#st-lat").textContent = L.length ? `${Math.round(q(.5))} / ${Math.round(q(.95))} ms` : "–";
}
function renderTally() {
  const f = [...S.fields.values()].filter(x => x.status !== "rejected");
  const ver = f.filter(x => x.status === "verified" || x.status === "confirmed").length, conf = f.filter(x => x.status === "confirmed").length, rv = f.filter(needsReview).length;
  const tile = (n, k, cls = "", tipText = "") => `<div class="mt ${cls}"${tipText ? ` data-tip="${esc(tipText)}"` : ""}><b data-n="${String(n).replace(/<[^>]+>/g, "")}">${n}</b><span>${k}</span></div>`;
  const prev = [...$$("#tally .mt b")].map(b => b.dataset.n);
  $("#tally").innerHTML =
    tile(f.length || "0", "Findings", "pri", "Placed in the note, each linked to the second it was said") +
    tile(f.length ? Math.round(ver / f.length * 100) + "<small>%</small>" : "–", "Source-verified", "", STATUS_TIP.verified) +
    tile(conf, "Confirmed", "", "Press Enter on a finding, or Shift+Enter to confirm all clean ones") +
    tile(rv, "Need review", rv ? "warn" : "", "Unit missing, side unclear, corrected, low ASR confidence, or spoken by the patient") +
    tile(S.conflicts.length, "Conflicts", S.conflicts.length ? "red" : "", "History statements that disagree; flagged for the physician");
  $$("#tally .mt b").forEach((b, i) => { const to = parseFloat(b.dataset.n), from = parseFloat(prev[i]); if (!isNaN(to) && !isNaN(from) && to !== from) countUp(b, from, to, b.innerHTML.includes("%") ? "%" : ""); });
}
function countUp(el, from, to, suffix) {
  if (REDUCED) return; const t0 = performance.now(), D = 600; el.classList.add("bump");
  const f = now => { const k = Math.min(1, (now - t0) / D), v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
    el.innerHTML = v + (suffix ? "<small>%</small>" : ""); if (k < 1) requestAnimationFrame(f); else el.classList.remove("bump"); };
  requestAnimationFrame(f);
}

// ---------- transcript ----------
const T = () => $("#transcript");
const nearBottom = () => { const t = T(); return t.scrollHeight - t.scrollTop - t.clientHeight < 70; };
function follow(wasNear) { const t = T(); if (wasNear) { t.scrollTop = t.scrollHeight; $("#jump").hidden = true; } else $("#jump").hidden = false; }
function newTurn(speaker, t0) {
  const turn = { id: S.turns.length, speaker, text: "", t0, t1: t0, done: false, el: document.createElement("div"), seg: null };
  turn.el.className = `turn ${speaker}`;
  turn.el.innerHTML = `<span class="av">${speaker === "physician" ? "DR" : "PT"}</span><div class="tb"><div class="th"><span class="sp">${speaker === "physician" ? "Physician" : "Patient"}</span><span class="ts">${fmt(t0)}</span></div><span class="tx typing"></span><div class="routes"></div></div>`;
  turn.el.onclick = e => { if (e.target.closest(".route")) return; const f = [...S.fields.values()].find(x => x.evidence.turnId === turn.id); if (f) select(f.key, true); };
  const was = nearBottom(); T().querySelector(".hint")?.remove(); T().appendChild(turn.el); follow(was);
  S.turns.push(turn);
  turn.el.classList.add("recent"); S.turns.slice(0, -3).forEach(t => t.el.classList.remove("recent"));
  log("turn.started", speaker);
  return turn;
}
function setTurnText(turn, text, interim = "") {
  const was = nearBottom();
  turn.text = text;
  turn.el.querySelector(".tx").innerHTML = esc(text) + (interim ? ` <span class="interim">${esc(interim)}</span>` : "");
  follow(was);
}
function dropTurn(turn) {
  if (S.turns.at(-1) === turn) S.turns.pop();
  turn.el.remove(); turn.seg?.remove();
}
function setTurnSpeaker(turn, sp, auto) {
  if (turn.speaker === sp && !auto) return;
  turn.speaker = sp; turn.el.classList.remove("physician", "patient"); turn.el.classList.add(sp);
  turn.el.querySelector(".sp").innerHTML = `${sp === "physician" ? "Physician" : "Patient"}${auto ? `<em data-tip="Speaker inferred from what was said (exam language vs. first person). Tab or the chips override.">auto</em>` : ""}`;
  turn.el.querySelector(".av").textContent = sp === "physician" ? "DR" : "PT";
  if (turn.seg) turn.seg.className = sp;
}
// diarization-lite for single-mic live mode: exam/question language vs. first-person narrative
function classifySpeaker(text) {
  const s = text.toLowerCase(); let d = 0, p = 0;
  if (/\b(flexion|extension|rotation|abduction|adduction|bending|degrees|reflex(es)?|strength|sensation|straight leg|slr|gait|effusion|out of 5|over 5|hawkins|neer|mcmurray|lachman|spurling)\b/.test(s)) d += 3;
  if (/\b(positive|negative)\b/.test(s)) d += 1;
  if (/^(how|what|when|where|any|are you|have you|do you|did you|can you|could you|tell me|let's|lets|okay,? let's|please)\b/.test(s)) d += 2;
  if (/\?\s*$/.test(text)) d += 1;
  if (/\b(i|i'm|im|my|me|i've|ive|myself|mine)\b/.test(s)) p += 2;
  if (/^(yes|yeah|no|nope|yep|about|around|maybe|probably|it was|it's)\b/.test(s)) p += 1;
  return d === p ? null : d > p ? "physician" : "patient";
}
// "Exam Room, …" hands-free commands: the turn is kept in the transcript, marked as a command, never extracted
function runVoiceCommand(turn, cmd) {
  turn.el.classList.add("cmd");
  const label = { missing: "showing what's missing", confirm_all: "confirming clean findings", report: "opening the report", summary: "opening the summary", sign: "signing and logging to the chart", trace: "opening the trace graph", stop: "stopping the session", unknown: "command not recognized" }[cmd];
  addRoute(turn.id, `<i class="ri">⌘</i><span>Voice command · <b>${esc(label)}</b></span>`, "vcmd", "Starts with the wake phrase “Exam Room”, so it is treated as a command, not as exam content");
  log("voice.command", `${cmd}: “${turn.text}”`);
  const run = { missing: () => $("#cov").click(), confirm_all: confirmVerified, report: () => toggleReport(true), summary: openSummary, sign: signReport, trace: openGraph,
    stop: () => { if (S.mode === "live") stopLive(); }, unknown: () => toast("Say “Exam Room” then: what's missing, confirm all, open the report, show the summary, trace, or sign the report.") }[cmd];
  setTimeout(() => { if (cmd === "sign" && S.running && S.mode === "live") { stopLive(); setTimeout(signReport, 400); } else run(); }, 250);
}
function addRoute(turnId, html, cls = "", tipText = "", key = null) {
  const turn = S.turns[turnId]; if (!turn) return;
  const r = document.createElement(key ? "button" : "span"); r.className = "route " + cls; r.innerHTML = html;
  if (tipText) r.dataset.tip = tipText;
  if (key) r.onclick = e => { e.stopPropagation(); select(key, true); };
  turn.el.querySelector(".routes").appendChild(r);
  if (nearBottom()) T().scrollTop = T().scrollHeight;
  return r;
}
const SEC_NUM = id => String(SECTIONS.findIndex(s => s[0] === id) + 1).padStart(2, "0");
function finishTurn(turn, t1) {
  turn.t1 = t1 ?? now(); turn.done = true; turn.finalAt = performance.now(); turn.el.querySelector(".tx").classList.remove("typing");
  if (turn.conf > 0) { const c = document.createElement("span"); c.className = "asr" + (turn.conf < 0.7 ? " lo" : ""); c.textContent = "asr " + turn.conf.toFixed(2).replace(/^0/, "");
    c.dataset.tip = `Speech-recognition confidence ${turn.conf.toFixed(2)}${turn.conf < 0.7 ? ": findings from this turn are flagged for review" : ""}`; turn.el.querySelector(".ts").appendChild(c); }
  if (S.mode === "live" && S.autoSpeaker) { const g = classifySpeaker(turn.text); if (g) { setTurnSpeaker(turn, g, true); setSpeakerChip(g); } else setTurnSpeaker(turn, turn.speaker, true); }
  const cmd = parseCommand(turn.text);
  if (cmd) return runVoiceCommand(turn, cmd);
  S.pipe.asr++; pulse("asr", `${S.turns.length} turns`);
  log("transcript.final", `"${turn.text.slice(0, 64)}${turn.text.length > 64 ? "…" : ""}"`);
  const t = performance.now();
  const actions = S.extractor.process({ id: turn.id, speaker: turn.speaker, text: turn.text, t0: turn.t0, t1: turn.t1 });
  S.stats.ms.push(performance.now() - t);
  if (!actions.some(a => a.type !== "context")) pulse("ex", `${S.fields.size} fields · ${(S.stats.ms.reduce((a, b) => a + b, 0) / S.stats.ms.length).toFixed(2)} ms`, true);
  actions.forEach(a => { a._turn = turn.id; });
  actions.forEach((a, i) => setTimeout(() => apply(a), S.mode === "restored" ? 0 : i * (FAST ? 30 : 140)));
  renderTimeline();
}

// ---------- fields ----------
function apply(a) {
  if (a.type === "context") {
    const turnId = a._turn ?? S.turns.length - 1;
    S.pipe.ctx = a.topic; pulse("ctx", `expecting ${a.label}`);
    addRoute(turnId, `<i class="ri">?</i>listening for ${esc(a.label)}`, "ctx", "Dialogue context: the next patient answer is read in light of this question, so short replies like “a seven” or “nope” land in the right place.");
    log("context.set", `next answer → ${a.label}`);
    return;
  }
  if (a.type === "field") {
    const f = a.field;
    pulse("ex", `${S.fields.size + 1} fields · ${(S.stats.ms.reduce((x, y) => x + y, 0) / S.stats.ms.length).toFixed(2)} ms`);
    pulse("route", `${f.label} ${f.value}${f.unit || ""} → §${SEC_NUM(f.section)} ${SECTIONS.find(x => x[0] === f.section)[1]}`);
    const short = (t, n) => t.length > n ? t.slice(0, n - 1) + "…" : t;
    const chip = addRoute(f.evidence.turnId, `<i class="ri">${esc(({ history: "History", complaints: "Complaints", observation: "Observation", rom: "ROM", strength: "Strength", reflexes: "Reflexes", sensation: "Sensation", special_tests: "Tests", work_status: "Work" })[f.section])}</i><span>${esc(short(f.label, 26))} <b>${esc(short(String(f.value), 30))}${f.unit || ""}</b></span>${f.via ? `<em>ctx</em>` : ""}${f.review?.length ? `<i class="rvd"></i>` : ""}`,
      "sec-" + f.section, `Placed in ${SECTIONS.find(x => x[0] === f.section)[1]}${f.via ? ". " + f.via : ""}${f.review?.length ? ". Needs review: " + f.review.join("; ") : ""}`, f.key);
    addField(f);
    const tgt = S.fields.get(f.key);
    if (tgt?.el) fly(chip, tgt.el, `<i>${esc(SECTIONS.find(x => x[0] === f.section)[1].split(" ")[0])}</i>${esc(short(f.label, 24))} <b>${esc(short(String(f.value), 22))}${f.unit || ""}</b>`, "#0070f3");
    return;
  }
  if (a.type === "correction") {
    const f = S.fields.get(a.fieldKey); if (!f) return;
    f.history.push({ value: f.value, evidence: f.evidence });
    f.value = a.newValue; f.evidence = a.evidence; f.status = "pending";
    if (!f.review.includes("Value changed by a spoken correction")) f.review.push("Value changed by a spoken correction");
    S.stats.corr++; log("field.corrected", `${f.label}: ${f.history.at(-1).value} → ${f.value}`, "corr");
    railPulse("var(--amber)");
    addRoute(a.evidence.turnId, `<i class="ri">↺</i>${esc(f.label)} <s>${esc(String(f.history.at(-1).value))}</s> <b>${esc(String(f.value))}${f.unit || ""}</b>`, "corr", "Spoken correction: the earlier value is kept, struck through, for the audit trail.", f.key);
    pulse("route", `correction · ${f.label} → ${f.value}${f.unit || ""}`);
    renderField(f); flash(f); verifyLater(f);
  }
  if (a.type === "retract") {
    const f = S.fields.get(a.fieldKey); if (!f) return;
    f.status = "rejected"; f.retracted = a.evidence;
    S.stats.corr++; log("field.retracted", `${f.label} (“${a.evidence.text}”)`, "corr");
    addRoute(a.evidence.turnId, `<i class="ri">✕</i>retracted ${esc(f.label)}`, "corr", "The speaker withdrew this finding; it is excluded from the report.", f.key);
    renderField(f); flash(f);
  }
  if (a.type === "conflict") {
    const A = S.fields.get(a.a.key), B = S.fields.get(a.b.key); if (!A || !B) return;
    [A, B].forEach(f => { f.conflict = true; renderField(f); flash(f); });
    S.stats.conf++;
    S.conflicts.push({ a: A.key, b: B.key, label: a.label });
    const box = document.createElement("div"); box.className = "alert"; box._t = Math.max(A.evidence.t0, B.evidence.t0);
    box.innerHTML = `<b>Inconsistent history</b>At <button class="tsb" data-k="${esc(A.key)}">${fmt(A.evidence.t0)}</button> <q>${esc(A.evidence.text)}</q>
      Later, at <button class="tsb" data-k="${esc(B.key)}">${fmt(B.evidence.t0)}</button> <q>${esc(B.evidence.text.length > 90 ? B.evidence.text.slice(0, 88) + "…" : B.evidence.text)}</q> Left for the physician to weigh.`;
    box.querySelectorAll(".tsb").forEach(b => b.onclick = () => select(b.dataset.k, true));
    $("#sec-history .alerts").appendChild(box);
    log("conflict.flagged", a.label, "conf");
    addRoute(B.evidence.turnId, `<i class="ri">!</i>contradicts ${fmt(A.evidence.t0)}`, "conf", a.label, A.key);
    railPulse("var(--red)");
    pulse("route", `contradiction · ${a.label}`);
    refresh();
  }
}
function addField(nf) {
  const existing = S.fields.get(nf.key);
  if (existing && String(existing.value) === String(nf.value)) { // restated with the same value: keep the first citation
    log("field.restated", `${existing.label} = ${existing.value} (again at ${fmt(nf.evidence.t0)})`); flash(existing); return;
  }
  if (existing) { // same measurement, new value: treat as update
    existing.history.push({ value: existing.value, evidence: existing.evidence });
    Object.assign(existing, { value: nf.value, evidence: nf.evidence, status: "pending", review: nf.review || [] });
    renderField(existing); flash(existing); verifyLater(existing); return;
  }
  const f = { ...nf, review: [...(nf.review || [])], status: "pending", history: [], conflict: false, el: null };
  const src = S.turns[f.evidence.turnId];
  if (src?.conf > 0 && src.conf < 0.7) f.review.push(`Low speech-recognition confidence (${src.conf.toFixed(2)})`);
  if (src?.finalAt) S.stats.lat.push(performance.now() - src.finalAt);
  S.fields.set(f.key, f); S.order.push(f.key);
  const body = $(`#sec-${f.section} .body`); body.querySelector(".empty")?.remove();
  f.el = document.createElement("div"); f.el.onclick = e => { if (!e.target.closest(".src")) select(f.key, true); };
  body.insertBefore(f.el, body.querySelector(".ghost"));
  renderField(f);
  if (!fieldHidden(f)) f.el.scrollIntoView({ block: "nearest" });
  S.turns[f.evidence.turnId]?.el.classList.add("has-fields");
  log("field.candidate", `${f.label} = ${f.value}${f.unit || ""}${f.review.length ? "  [review: " + f.review.join("; ") + "]" : ""}`, f.review.length ? "corr" : "");
  verifyLater(f);
}
function verifyLater(f) {
  setTimeout(() => {
    // verifier: the matched evidence must exist verbatim (normalized) in the source turn
    const turn = S.turns[f.evidence.turnId];
    const ok = turn && normalize(turn.text).includes(normalize(f.evidence.text).trim().replace(/[.!?]$/, ""));
    if (f.status === "rejected") return;
    if (ok) { S.pipe.ver++; pulse("ver", `${S.pipe.ver} grounded · ${S.pipe.drop} dropped`); if (f.status === "pending") f.status = "verified"; log("field.verified", `${f.label} ← turn ${f.evidence.turnId} @ ${fmt(f.evidence.t0)}`); }
    else { S.pipe.drop++; pulse("ver", `${S.pipe.ver} grounded · ${S.pipe.drop} dropped`); f.status = "rejected"; log("field.dropped", `${f.label}: ungrounded`, "conf"); }
    renderField(f);
  }, FAST ? 120 : 650);
}
const fieldHidden = f => !!S.filter && !partsFor(f).includes(S.filter);
// Event-sourced view: in time-travel mode, rebuild each field's value as of S.replayT from its history.
function viewOf(f) {
  if (S.replayT == null) return { value: f.value, prev: f.history.length ? f.history.at(-1).value : null, ev: f.evidence, status: f.status, hidden: false, live: true };
  const T0 = S.replayT;
  const E = [...f.history.map(h => ({ value: h.value, ev: h.evidence })), { value: f.value, ev: f.evidence }].filter(e => e.ev.t0 <= T0);
  if (!E.length) return { hidden: true, value: f.value, prev: null, ev: f.evidence, status: f.status };
  const cur = E.at(-1);
  return { value: cur.value, prev: E.length > 1 ? E.at(-2).value : null, ev: cur.ev, status: f.retracted && f.retracted.t0 <= T0 ? "rejected" : "verified", hidden: false };
}
function fieldClass(f, v = viewOf(f)) {
  return `field ${v.status}${String(v.value).length > 34 ? " long" : ""}${f.conflict && v.live ? " conflict" : ""}${S.selected === f.key ? " sel" : ""}${fieldHidden(f) || v.hidden ? " hide" : ""}`;
}
function renderField(f) {
  const v = viewOf(f), unit = f.unit || "";
  const old = v.prev != null ? `<s class="old">${esc(String(v.prev))}${unit}</s>` : "";
  const a = v.live ? S.asymBy.get(f.key) : null;
  const asym = a ? `<em class="asym" data-tip="Side-to-side: ${esc(a.what)}, left ${esc(a.left)} vs right ${esc(a.right)}${a.pct ? ` (${a.pct}% less on the ${a.weaker})` : ""}">${a.pct ? "−" + a.pct + "%" : "weaker"}</em>` : "";
  const val = `${old}<b>${esc(String(v.value))}${unit}</b>`;
  const st = `<i class="st" data-tip="${esc(f.retracted ? "Retracted by the speaker: “" + f.retracted.text + "”" : STATUS_TIP[v.status])}"></i>`;
  const rv = v.live && needsReview(f) ? `<i class="rv" data-tip="Needs review: ${esc(f.review.join(" · "))}"></i>` : "";
  const src = `<button class="src" data-tip="Play the source: “${esc(v.ev.text)}”">${fmt(v.ev.t0)}</button>`;
  const hadFlash = f.el.classList.contains("flash");
  f.el.className = fieldClass(f, v) + (hadFlash ? " flash" : "");
  if (f.section === "rom") {
    const val0 = +v.value;
    const pct = f.ref ? Math.max(3, Math.min(100, (val0 / f.ref) * 100)) : (f.ref === 0 ? (val0 <= 0 ? 100 : 60) : 0);
    const from = f._pct ?? 0; f._pct = pct;
    const L = 125.66, low = pct < 75, ang = Math.PI * (1 - pct / 100), nx = 50 + 40 * Math.cos(ang), ny = 50 - 40 * Math.sin(ang);
    const pctTxt = f.ref ? `${Math.round(val0 / f.ref * 100)}% of normal` : f.ref === 0 ? (val0 <= 0 ? "full" : "limited") : "no reference";
    f.el.innerHTML = `<div class="dialw" data-tip="${f.ref != null ? `${esc(f.label)}: ${val0}° measured, ${f.ref}° typical reference (${pctTxt})` : "No reference value"}">
        <svg class="dial" viewBox="0 0 100 58" aria-hidden="true"><path class="dt" d="M10 50 A40 40 0 0 1 90 50"/>
        <path class="dv${low ? " low" : ""}" d="M10 50 A40 40 0 0 1 90 50" style="stroke-dasharray:${(from / 100) * L} ${L}"/>
        <circle class="tip2${low ? " low" : ""}" cx="${nx.toFixed(1)}" cy="${ny.toFixed(1)}" r="0"/></svg>
        <div class="dnum">${old}<b>${esc(String(v.value))}°</b></div></div>
      <div class="dlbl">${st}<span>${esc(f.label)}</span>${rv}${asym}</div>
      ${v.live ? priorDelta(f) : ""}<div class="dmeta"><span class="ref">${v.prev != null ? `<s>was ${esc(String(v.prev))}°</s> · ` : ""}${f.ref != null ? `${pctTxt} · ref ${f.ref}°` : "no reference"}</span>${src}</div>`;
    if (from !== pct) requestAnimationFrame(() => requestAnimationFrame(() => { const i = f.el.querySelector(".dv"); if (i) i.style.strokeDasharray = `${(pct / 100) * L} ${L}`; }));
  } else {
    f.el.innerHTML = `${st}<span class="lbl"><span>${esc(f.label)}</span>${rv}${asym}${v.live && S.prior ? priorDelta(f).replace('class="pd same"', 'class="pd same hide-row"') : ""}</span><span class="val">${val}</span>${src}`;
  }
  f.el.querySelector(".src").onclick = e => { e.stopPropagation(); select(f.key, true); };
  refresh();
}
function flash(f) { f.el.classList.remove("flash"); void f.el.offsetWidth; f.el.classList.add("flash"); setTimeout(() => f.el.classList.remove("flash"), 1500); }

// batched repaint of everything derived from fields
let rq = 0;
function refresh() {
  if (rq) return;
  rq = requestAnimationFrame(() => {
    rq = 0; computeAsym(); renderCoverage(); renderStats(); renderTally(); renderBody(); renderTimeline(); renderCounts(); if (reportOpen) renderReport();
  });
}
const liveFields = () => [...S.fields.values()].filter(f => f.status !== "rejected");
function computeAsym() {
  const list = asymmetries(liveFields()), by = new Map();
  for (const a of list) by.set(a.weaker === "left" ? a.keys[0] : a.keys[1], a);
  const sig = JSON.stringify([...by].map(([k, a]) => [k, a.pct, a.left, a.right]));
  S.asymList = list;
  if (sig === S.asymSig) return;
  const touched = new Set([...S.asymBy.keys(), ...by.keys()]);
  const added = [...by.keys()].filter(k => !S.asymBy.has(k));
  S.asymBy = by; S.asymSig = sig;
  touched.forEach(k => { const f = S.fields.get(k); if (f) renderField(f); });
  added.forEach(k => { const a = by.get(k); log("asymmetry.found", `${a.what}: left ${a.left} vs right ${a.right}${a.pct ? ` (${a.pct}%)` : ""}`, "corr"); });
}
// ---------- exam completeness: template items render as placeholders until spoken (in any order) ----------
function renderCoverage() {
  const cv = coverage(scenario, liveFields().map(f => f.key)); S.cov = cv;
  for (const [id] of SECTIONS) {
    const box = $(`#sec-${id} .expect`); if (!box) continue;
    const open = cv.items.filter(i => i.section === id && !i.done);
    const show = open.length && S.replayT == null && !S.filter;
    box.hidden = !show; if (!show) { box.innerHTML = ""; continue; }
    const sig = open.map(i => i.label).join("|"); if (box.dataset.sig === sig) continue; box.dataset.sig = sig;
    box.innerHTML = `<span class="ex-l">Expected</span>` + open.map(i => `<button data-tip="Not documented yet. For example: “${esc(i.say)}”">${esc(i.label)}</button>`).join("");
    box.querySelectorAll("button").forEach((b, n) => b.onclick = () => toast(`Not documented yet: ${open[n].label}. For example, say “${open[n].say}”`));
  }
  const open = cv.items.filter(i => !i.done), C = 2 * Math.PI * 15;
  $("#cov-arc").style.strokeDasharray = `${(cv.pct / 100) * C} ${C}`;
  $("#cov").classList.toggle("full", cv.pct === 100);
  const pv = parseInt($("#cov-n").textContent) || 0; if (pv !== cv.pct && !REDUCED) countUp($("#cov-n"), pv, cv.pct, ""), setTimeout(() => $("#cov-n").textContent = cv.pct + "%", 650); else $("#cov-n").textContent = cv.pct + "%";
  $("#cov-sub").textContent = `${open.length} open · ${S.asymList.length} asym.`;
  if (!$("#covpop").hidden) renderCovPop();
}
function renderCovPop() {
  const cv = S.cov, open = cv.items.filter(i => !i.done), rv = liveFields().filter(needsReview);
  $("#covpop").innerHTML = `<div class="cp-h">Exam intelligence <span>${esc(SCENARIOS[scenario].title)} template · ${cv.done}/${cv.total} documented</span></div>
    <div class="cp-s"><b>Not yet documented</b>${open.length ? open.map(i => `<div class="cp-i"><span class="cp-d"></span>${esc(i.label)}<em>“${esc(i.say)}”</em></div>`).join("") : `<div class="cp-ok">Every expected element is documented.</div>`}</div>
    <div class="cp-s"><b>Side-to-side differences</b>${S.asymList.length ? S.asymList.map(a => `<button class="cp-i" data-k="${esc(a.weaker === "left" ? a.keys[0] : a.keys[1])}"><span class="cp-d am"></span>${esc(capFirst(a.what))}: L ${esc(a.left)} · R ${esc(a.right)}<em>${a.pct ? a.pct + "% less on the " + a.weaker : "weaker on the " + a.weaker}</em></button>`).join("") : `<div class="cp-ok">None of 15% or more yet.</div>`}</div>
    <div class="cp-s"><b>For physician attention</b><div class="cp-i"><span class="cp-d rd"></span>${S.conflicts.length} history contradiction${S.conflicts.length === 1 ? "" : "s"}</div><div class="cp-i"><span class="cp-d am"></span>${rv.length} finding${rv.length === 1 ? "" : "s"} need review</div></div>
    <div class="cp-f">Computed live from the findings. Nothing here is a clinical judgment.</div>`;
  $$("#covpop [data-k]").forEach(b => b.onclick = () => { $("#covpop").hidden = true; select(b.dataset.k, true); });
}
function gapNudge() {
  const open = (S.cov?.items || []).filter(i => !i.done); if (!open.length || !S.fields.size) return;
  log("coverage.gaps", open.map(i => i.label).join(", "), "corr");
  setTimeout(() => toast(`Before the patient leaves: ${open.length} expected item${open.length > 1 ? "s" : ""} not documented (${open.slice(0, 3).map(i => i.label).join(", ")}${open.length > 3 ? "…" : ""}).`), 3000);
}
function renderCounts() {
  for (const [id] of SECTIONS) {
    const fs = [...S.fields.values()].filter(f => f.section === id && f.status !== "rejected");
    const sec = $(`#sec-${id}`); if (!sec) continue;
    const tot = (S.cov?.items || []).filter(i => i.section === id);
    sec.querySelector(".cnt").textContent = tot.length ? `${tot.filter(i => i.done).length}/${tot.length}` : (fs.length || "");
    sec.classList.toggle("out", !!S.filter && !fs.some(f => !fieldHidden(f)));
  }
}

// ---------- selection / provenance ----------
function select(key, play) {
  const f = S.fields.get(key); if (!f) return;
  if (fieldHidden(f)) setFilter(null);
  const prev = S.fields.get(S.selected); S.selected = key;
  if (prev && prev !== f) renderField(prev);
  renderField(f); f.el.scrollIntoView({ block: "nearest", behavior: SMOOTH });
  showSource(f, true);
  log("source.opened", `${f.label} → ${fmt(f.evidence.t0)}–${fmt(f.evidence.t1)}`);
  if (play) playSource(f);
  if (!tour) openInspector(f); else closeInspector();
}
// ---------- evidence inspector: everything about one finding, with review actions ----------
const RULES = { rom: "Range-of-motion rule (motion + degrees, side from context)", slr: "Straight-leg-raise rule", st: "Special-test rule (test + result + side)",
  str: "Strength-grade rule (x/5, “over 5”, “4+”)", ref: "Reflex rule (grade + side or symmetric)", sen: "Sensation rule", gait: "Gait rule", obs: "Observation rule",
  pain: "Pain-scale rule (x/10, or a bare number after a pain question)", work: "Work-status rule", hx: "History rule (patient statements, question-aware)" };
function openInspector(f) {
  const I = $("#insp"), turn = S.turns[f.evidence.turnId]; if (!turn || !f.el.isConnected) return closeInspector();
  const v = viewOf(f), sp = f.evidence.speaker, i = turn.text.indexOf(f.evidence.text);
  const quote = i >= 0 ? esc(turn.text.slice(0, i)) + `<mark>${esc(f.evidence.text)}</mark>` + esc(turn.text.slice(i + f.evidence.text.length)) : esc(turn.text);
  const st = f.status, steps = [["Extracted", true], ["Verified", st === "verified" || st === "confirmed"], ["Confirmed", st === "confirmed"]];
  const a = S.asymBy.get(f.key), parts = partsFor(f);
  I.innerHTML = `<div class="in-h"><span class="in-av ${sp}">${sp === "physician" ? "DR" : "PT"}</span><b>${sp === "physician" ? "Physician" : "Patient"}</b><span class="in-t">${fmt(f.evidence.t0)}–${fmt(f.evidence.t1)}${turn.conf > 0 ? ` · asr ${turn.conf.toFixed(2)}` : ""}</span><button class="in-x" aria-label="Close">×</button></div>
    <blockquote>${quote}</blockquote>
    <div class="in-v"><span>${esc(f.label)}</span><b>${esc(String(v.value))}${f.unit || ""}</b>${v.prev != null ? `<s>${esc(String(v.prev))}${f.unit || ""}</s>` : ""}</div>
    <div class="in-steps">${steps.map(([k, ok]) => `<span class="${ok ? "ok" : ""}"><i></i>${k}</span>`).join("")}</div>
    <dl>
      <dt>Rule</dt><dd>${esc(RULES[f.key.split(":")[0]] || "Rules engine")}</dd>
      ${f.via ? `<dt>Context</dt><dd>${esc(f.via)}</dd>` : ""}
      ${f.ref != null ? `<dt>Reference</dt><dd>${f.ref}° typical${f.ref ? ` · ${Math.round(+v.value / f.ref * 100)}% of normal` : ""}</dd>` : ""}
      ${a ? `<dt>Side-to-side</dt><dd>${esc(a.what)}: L ${esc(a.left)} · R ${esc(a.right)}${a.pct ? ` (${a.pct}% less on the ${a.weaker})` : ""}</dd>` : ""}
      ${parts.length ? `<dt>Body region</dt><dd>${parts.map(p => capFirst(PART_NAME(p))).join(", ")}</dd>` : ""}
      ${f.conflict ? `<dt class="r">Conflict</dt><dd class="r">${esc((S.conflicts.find(c => c.a === f.key || c.b === f.key) || {}).label || "Contradicts another statement")}</dd>` : ""}
      ${needsReview(f) ? `<dt class="w">Review</dt><dd class="w">${esc(f.review.join(" · "))}</dd>` : ""}
    </dl>
    <div class="in-a"><button class="btn sm" data-a="play">▶ Play</button><span></span>
      ${S.signed ? `<span class="in-lock">Logged ✓</span>` : `<button class="btn sm ghost" data-a="reject">Reject <kbd>X</kbd></button><button class="btn sm primary" data-a="confirm">${st === "confirmed" ? "Confirmed ✓" : "Confirm"} <kbd>⏎</kbd></button>`}</div>`;
  I.hidden = false; I.dataset.k = f.key;
  I.querySelector(".in-x").onclick = closeInspector;
  I.querySelectorAll("[data-a]").forEach(b => b.onclick = e => { e.stopPropagation(); ({ play: () => playSource(f), confirm: () => setStatus("confirmed"), reject: () => setStatus("rejected") })[b.dataset.a](); });
  placeInspector();
}
function placeInspector() {
  const I = $("#insp"); if (I.hidden) return; const f = S.fields.get(I.dataset.k); if (!f?.el?.isConnected) return closeInspector();
  const r = f.el.getBoundingClientRect(), np = $("#note").getBoundingClientRect(), w = I.offsetWidth, h = I.offsetHeight;
  if (r.bottom < np.top || r.top > np.bottom || !r.width) { I.classList.add("off"); return; } I.classList.remove("off");
  const left = Math.min(np.right - w - 12, Math.max(np.left + 12, r.right - w));
  const below = r.bottom + 8 + h < innerHeight - 8;
  I.style.left = left + "px"; I.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + "px";
}
function closeInspector() { $("#insp").hidden = true; }
function clearMarks() {
  $$(".turn.focus").forEach(e => e.classList.remove("focus"));
  $$(".turn .tx mark").forEach(m => { const tx = m.parentNode; m.replaceWith(...m.childNodes); tx.normalize(); });
}
function showSource(f, scroll) {
  clearMarks();
  const turn = S.turns[f.evidence.turnId]; if (!turn) return;
  turn.el.classList.add("focus");
  if (scroll) turn.el.scrollIntoView({ block: "center", behavior: SMOOTH });
  const tx = turn.el.querySelector(".tx"), i = turn.text.indexOf(f.evidence.text);
  if (i >= 0) tx.innerHTML = esc(turn.text.slice(0, i)) + `<mark>${esc(f.evidence.text)}</mark>` + esc(turn.text.slice(i + f.evidence.text.length));
}
let peeked = null;
function peek(key) {
  const f = S.fields.get(key); if (!f) return;
  peeked = f; f.el.classList.add("peek"); f.el.scrollIntoView({ block: "nearest", behavior: SMOOTH }); showSource(f, true);
  S.ticks.get(key)?.classList.add("sel");
}
function unpeek() {
  if (!peeked) return;
  peeked.el.classList.remove("peek"); if (peeked.key !== S.selected) S.ticks.get(peeked.key)?.classList.remove("sel");
  peeked = null;
  const sel = S.fields.get(S.selected); if (sel) showSource(sel, false); else clearMarks();
}
function playSource(f) {
  if (S.pcm.length && (S.mode === "live" || f.evidence.speaker === "patient")) return playPcm(f.evidence.t0 - 0.2, f.evidence.t1 + 0.4);
  if (S.running || !("speechSynthesis" in window) || !voiceOn) return;
  speechSynthesis.cancel(); speak(f.evidence.text, f.evidence.speaker);
}

// ---------- body map ----------
// Simple geometric figure (own drawing). Front view: the patient's right is on the viewer's left.
const SHAPES = [
  ["r", 20.5, 44, 23, 16, 6, "TORSO_LO"], ["r", 19, 22.5, 26, 22, 9, "TORSO_UP"], ["r", 21, 58, 22, 10, 4.5, "pelvis"],
  ["r", 8.6, 28, 7.6, 38, 3.8, "arm-A"], ["r", 47.8, 28, 7.6, 38, 3.8, "arm-B"],
  ["c", 16.8, 27.5, 6.2, "shoulder-A"], ["c", 47.2, 27.5, 6.2, "shoulder-B"],
  ["r", 28.6, 18, 6.8, 6, 2, "neck"], ["c", 32, 10.5, 8.2, "head"],
  ["r", 21.2, 68.5, 10.4, 27, 5.2, "thigh-A"], ["r", 32.4, 68.5, 10.4, 27, 5.2, "thigh-B"],
  ["r", 22.4, 104.5, 8, 23.5, 4, "leg-A"], ["r", 33.6, 104.5, 8, 23.5, 4, "leg-B"],
  ["c", 26.4, 99.5, 5, "knee-A"], ["c", 37.6, 99.5, 5, "knee-B"],
];
const PART_NAME = p => {
  const [b, s] = p.split("-"); const side = s === "L" ? "Left " : s === "R" ? "Right " : "";
  return side + ({ lumbar: "lumbar spine", thoracic: "thoracic spine", neck: "cervical spine", arm: "arm", shoulder: "shoulder", thigh: "thigh", knee: "knee", leg: "lower leg", head: "head" }[b] || b);
};
function bodySVG(view) {
  const sideOf = ab => view === "front" ? (ab === "A" ? "R" : "L") : (ab === "A" ? "L" : "R");
  const part = id => {
    if (id === "TORSO_UP") return view === "back" ? "thoracic" : null;
    if (id === "TORSO_LO") return view === "back" ? "lumbar" : null;
    if (id === "neck") return "neck";
    if (id === "head" || id === "pelvis") return null;
    const [b, ab] = id.split("-"); return `${b}-${sideOf(ab)}`;
  };
  const el = s => {
    const p = part(s.at(-1)), attr = `class="shape"${p ? ` data-part="${p}"` : ""}`;
    return s[0] === "c" ? `<circle cx="${s[1]}" cy="${s[2]}" r="${s[3]}" ${attr}/>` : `<rect x="${s[1]}" y="${s[2]}" width="${s[3]}" height="${s[4]}" rx="${s[5]}" ${attr}/>`;
  };
  const [l, r] = view === "front" ? ["R", "L"] : ["L", "R"];
  return `<figure><svg viewBox="0 0 64 130">${SHAPES.map(el).join("")}<text class="side" x="1" y="128">${l}</text><text class="side" x="57" y="128">${r}</text></svg><figcaption>${view}</figcaption></figure>`;
}
function partsFor(f) {
  const k = f.key.split(":"), sd = s => s === "left" ? "L" : s === "right" ? "R" : null;
  const P = (b, s) => s ? [`${b}-${s}`] : [`${b}-L`, `${b}-R`];
  switch (k[0]) {
    case "rom": {
      const reg = k[1], s = sd(k[3]);
      if (reg === "lumbar") return ["lumbar"]; if (reg === "thoracic") return ["thoracic"]; if (reg === "cervical") return ["neck"];
      if (reg === "shoulder") return P("shoulder", s); if (reg === "elbow" || reg === "wrist") return P("arm", s);
      if (reg === "knee") return P("knee", s); if (reg === "hip") return P("thigh", s); if (reg === "ankle") return P("leg", s);
      return [];
    }
    case "slr": return ["lumbar", ...P("leg", sd(k[1]))];
    case "st": {
      const t = k[1], s = sd(k[2]);
      if (t === "hawkins" || t === "neer") return P("shoulder", s); if (t === "mcmurray" || t === "lachman") return P("knee", s);
      if (t === "spurling") return ["neck"]; if (t === "phalen" || t === "tinel") return P("arm", s); return P("thigh", s);
    }
    case "str": {
      const m = k[1], s = sd(k[2]);
      if (/^(ehl|edl|tibialis|gastrocnemius|gastroc|peroneal|peroneus|plantarflexion|dorsiflexion|ankle)/.test(m)) return P("leg", s);
      if (/^(quadriceps|quads|quad|hamstrings?|iliopsoas|hip)/.test(m)) return P("thigh", s);
      if (/^(deltoid|supraspinatus|infraspinatus|rotator|shoulder)/.test(m)) return P("shoulder", s);
      return P("arm", s);
    }
    case "ref": {
      const m = k[1], s = sd(k[2]);
      if (m === "patellar" || m === "knee") return P("knee", s); if (m === "achilles" || m === "ankle") return P("leg", s); return P("arm", s);
    }
    case "sen": {
      const site = k[1], s = /\bleft\b/.test(site) ? "L" : /\bright\b/.test(site) ? "R" : null;
      if (/calf|leg|foot|shin|ankle|toe/.test(site)) return P("leg", s); if (/thigh/.test(site)) return P("thigh", s);
      if (/arm|hand|forearm|finger|wrist/.test(site)) return P("arm", s); return [];
    }
    case "obs": return k[1] === "effusion" ? P("knee", sd(k[2])) : [];
  }
  return [];
}
function renderBody() {
  const counts = {};
  for (const f of S.fields.values()) if (f.status !== "rejected") for (const p of partsFor(f)) counts[p] = (counts[p] || 0) + 1;
  $$("#bodymap [data-part]").forEach(el => {
    const p = el.dataset.part, n = counts[p] || 0;
    el.classList.toggle("lit", n > 0); el.classList.toggle("on", S.filter === p);
    el.dataset.tip = `${PART_NAME(p)} · ${n ? `${n} finding${n > 1 ? "s" : ""}, click to filter` : "no findings"}`;
    if (n && !S.lit.has(el)) { S.lit.add(el); el.classList.remove("ping"); void el.getBBox(); el.classList.add("ping"); }
  });
}
function setFilter(p) {
  S.filter = S.filter === p ? null : p;
  for (const f of S.fields.values()) f.el.className = fieldClass(f);
  const bar = $("#filterbar");
  if (S.filter) { bar.hidden = false; bar.innerHTML = `<span>Showing findings for <b>${PART_NAME(S.filter)}</b></span><button id="clearFilter">Show all (Esc)</button>`; $("#clearFilter").onclick = () => setFilter(null); log("note.filtered", PART_NAME(S.filter)); }
  else bar.hidden = true;
  refresh();
}

// ---------- session timeline ----------
function renderTimeline() {
  const last = Math.max(0, ...S.turns.map(t => t.done ? t.t1 : now()));
  const dur = S.running ? Math.max(20, now() + 2) : Math.max(4, last * 1.03);
  const pc = t => (Math.max(0, Math.min(1, t / dur)) * 100).toFixed(3) + "%";
  S.tlDur = dur;
  if (S.replayT != null) $("#playhead").style.left = pc(S.replayT);
  for (const t of S.turns) {
    if (!t.seg) { t.seg = document.createElement("i"); t.seg.className = t.speaker; $("#tl-turns").appendChild(t.seg); }
    const t1 = t.done ? t.t1 : now();
    t.seg.style.left = pc(t.t0); t.seg.style.width = `calc(${pc(Math.max(0.2, t1 - t.t0))} - 1px)`;
  }
  const placed = [];
  for (const key of S.order) {
    const f = S.fields.get(key); if (!f) continue;
    let tk = S.ticks.get(key);
    if (!tk) { tk = document.createElement("button"); tk.className = "tick"; tk.onclick = () => select(key, true); $("#tl-ticks").appendChild(tk); S.ticks.set(key, tk); }
    const turn = S.turns[f.evidence.turnId];
    const frac = turn && turn.text.length ? Math.max(0, turn.text.indexOf(f.evidence.text)) / turn.text.length : 0;
    const t = f.evidence.t0 + ((turn?.done ? turn.t1 : now()) - f.evidence.t0) * frac;
    const x = t / dur, near = placed.filter(p => Math.abs(p - x) < 0.006).length; placed.push(x);
    tk.style.left = `calc(${pc(t)} + ${near * 5}px)`;
    tk.style.background = f.conflict ? "var(--red)" : f.history.length || f.retracted ? "var(--amber)" : "#525252";
    tk.className = `tick${f.status === "rejected" ? " rejected" : ""}${S.selected === key ? " sel" : ""}${fieldHidden(f) || (S.replayT != null && t > S.replayT) ? " dim" : ""}`;
    tk.dataset.tip = `${fmt(f.evidence.t0)} · ${SECTIONS.find(s => s[0] === f.section)[1]}: ${f.label} ${f.value}${f.unit || ""}${f.conflict ? " · contradiction" : f.history.length ? " · corrected" : ""}`;
  }
  $("#tl-end").textContent = fmt(dur);
}

// ---------- report preview (deterministic templates) ----------
function buildReport() {
  const H = [], X = [];
  const live = f => f && f.status !== "rejected" ? f : null;
  const F = key => live(S.fields.get(key));
  const all = sec => S.order.map(k => S.fields.get(k)).filter(f => f && f.section === sec && f.status !== "rejected");
  const pend = f => f.status === "pending" || needsReview(f);
  let cites = 0, pending = 0;
  const head = t => { H.push(`<h2>${esc(t)}</h2>`); X.push("", t.toUpperCase()); };
  const para = (parts, cls = "") => {
    let h = "", x = "";
    for (const p of parts) {
      if (p == null || p === false || p === "") continue;
      if (typeof p === "string") { h += esc(p); x += p; continue; }
      const f = p.f, pd = pend(f); cites++; if (pd) pending++;
      h += `<span class="cl${pd ? " pend" : ""}" data-k="${esc(f.key)}">${esc(p.t)}<button class="cite" data-k="${esc(f.key)}">${fmt(f.evidence.t0)}</button>${pd ? `<em class="pr">[pending review]</em>` : ""}</span>`;
      x += `${p.t} [${fmt(f.evidence.t0)}]${pd ? " [pending review]" : ""}`;
    }
    H.push(`<p${cls ? ` class="${cls}"` : ""}>${h}</p>`); X.push(x);
  };
  const none = t => { H.push(`<p class="none">${esc(t)}</p>`); };
  const join = (fs, mk, sep = ", ") => fs.flatMap((f, i) => [i ? sep : "", ...mk(f)]);
  const total = [...S.fields.values()].filter(live).length;

  H.push(`<div class="rp-meta"><b>${esc(SCENARIOS[scenario].title)}</b> · Qualified Medical Evaluation · chart ${esc(chartId)} · visit ${visitNo()}<br>Drafted from ${total} transcript-cited finding${total === 1 ? "" : "s"}. Hover any phrase to see where it was said.</div>`);
  X.push(`DRAFT: ${SCENARIOS[scenario].title} (chart ${chartId}, visit ${visitNo()}, synthetic)`);
  const openItems = (S.cov?.items || []).filter(i => !i.done);
  if (total && openItems.length) H.push(`<div class="gaps"><b>Before signing · ${openItems.length} expected item${openItems.length > 1 ? "s" : ""} not documented</b>${openItems.map(i => esc(i.label)).join(" · ")}<span>Shown here only; not part of the copied text.</span></div>`);
  if (!total) { none("Nothing to draft yet. Play the demo exam or start the live mic; source-verified findings become prose here as they're spoken."); return { html: H.join(""), text: X.join("\n") }; }

  head("History");
  const mech = F("hx:mechanism"), doi = F("hx:doi"), den = F("hx:prior"), pri = F("hx:prior2");
  if (mech) para(["Mechanism of injury, as described by the applicant: ", { f: mech, t: `“${mech.value}.”` }]);
  if (doi) para(["Date of injury, per the applicant: ", { f: doi, t: doi.value }, "."]);
  const priText = pri ? pri.value.replace(/ \(per patient\)$/, "") : "";
  if (den && pri) para(["When first asked, the applicant ", { f: den, t: den.value.replace(/^Denies/, "denied") }, ", but later reported ", { f: pri, t: priText }, ". This inconsistency is noted for the physician’s review."], "flag");
  else if (den) para(["The applicant ", { f: den, t: den.value.replace(/^Denies/, "denies") }, "."]);
  else if (pri) para(["Prior injury reported by the applicant: ", { f: pri, t: priText }, "."]);
  const pn = F("pain:now"), pw = F("pain:worst");
  if (pn || pw) para([pn ? "Current pain is rated " : "Pain is rated ", pn && { f: pn, t: pn.value }, pn && pw ? ", rising to " : "", pw && { f: pw, t: pw.value }, pw && /night/.test(pw.label) ? " at night" : (pw && !pn ? " at worst" : ""), "."]);
  const wk = F("work:status"), wl = F("work:lift");
  if (wk || wl) para(["Work status: ", wk && { f: wk, t: wk.value.toLowerCase() }, wk && wl ? ", with " : "", wl && { f: wl, t: wl.value.toLowerCase() }, "."]);
  if (!mech && !doi && !den && !pri && !pn && !pw && !wk && !wl) none("No history recorded yet.");

  head("Physical examination");
  let exam = 0;
  for (const f of all("observation")) {
    exam++;
    if (f.key === "gait") para(["Gait was ", { f, t: f.value.toLowerCase().replace("favoring ", "favoring the ") }, "."]);
    else if (f.key.startsWith("obs:effusion")) para([{ f, t: `${f.value} effusion${f.side ? ` of the ${f.side} ${f.region}` : ""}` }, " was noted."]);
  }
  const groups = new Map();
  for (const f of all("rom")) {
    const spine = SPINE.includes(f.region);
    const g = spine ? `${capFirst(f.region)} spine` : capFirst(`${f.side ? f.side + " " : ""}${f.region}`);
    if (!groups.has(g)) groups.set(g, []); groups.get(g).push(f);
  }
  for (const [g, fs] of groups) {
    exam++;
    para([`${g} range of motion: `, ...join(fs, f => [{ f, t: `${SPINE.includes(f.region) && f.side ? f.side + " " : ""}${f.motion} ${f.value}°` }, f.ref != null ? ` (reference ${f.ref}°)` : ""]), "."]);
  }
  const str = all("strength"); if (str.length) { exam++; para(["Manual muscle testing: ", ...join(str, f => [{ f, t: `${lcLabel(f.label)} ${f.value}` }]), "."]); }
  const asy = (S.asymList || []).filter(a => a.keys.every(k => F(k)));
  if (asy.length) {
    exam++;
    para(["Side-to-side comparison: ", ...join(asy, a => {
      const [lk, rk] = a.keys, wk = a.weaker === "left" ? lk : rk, ok = a.weaker === "left" ? rk : lk, other = a.weaker === "left" ? "right" : "left";
      return [{ f: F(wk), t: `${a.weaker} ${a.what} ${a.weaker === "left" ? a.left : a.right}` }, " vs. ", { f: F(ok), t: `${a.weaker === "left" ? a.right : a.left} on the ${other}` }, a.pct ? ` (${a.pct}% less)` : ""];
    }, "; "), "."]);
  }
  if (S.prior?.changes.length) {
    exam++;
    para([`Compared with the prior exam (${new Date(S.prior.when).toLocaleDateString("en-US", { month: "short", day: "numeric" })}): `,
      ...join(S.prior.changes.map(c => S.fields.get(c.key)).filter(f => f && f.status !== "rejected"), f => { const c = S.prior.changes.find(x => x.key === f.key);
        return [{ f, t: `${lcLabel(f.label).replace(/^current /, "")} ${String(c.was).toLowerCase()}${f.unit || ""} → ${String(c.now).toLowerCase()}${f.unit || ""}` }]; }, "; "), "."]);
  }
  const rfx = all("reflexes"); if (rfx.length) { exam++; para(["Deep tendon reflexes: ", ...join(rfx, f => [{ f, t: `${lcLabel(f.label)} ${f.value}` }], "; "), "."]); }
  for (const f of all("sensation")) {
    exam++;
    para(["Sensation was ", { f, t: f.key === "sen:general" ? f.value.toLowerCase() : `${f.value.toLowerCase()} over the ${f.label.toLowerCase()}` }, "."]);
  }
  const tests = new Map();
  for (const f of all("special_tests")) { const n = f.test === "slr" ? "Straight leg raise" : `${TEST_NAME[f.test] || capFirst(f.test)} test`; if (!tests.has(n)) tests.set(n, []); tests.get(n).push(f); }
  for (const [n, fs] of tests) {
    exam++;
    para([`${n} was `, ...join(fs, f => { const m = String(f.value).match(/^(\w+)(?: at (.+))?$/) || [, f.value]; return [{ f, t: `${m[1].toLowerCase()}${f.side ? ` on the ${f.side}` : ""}${m[2] ? ` at ${m[2]}` : ""}` }]; }, " and "), "."]);
  }
  if (!exam) none("No examination findings recorded yet.");

  head("Physician determinations");
  for (const [, t] of LOCKED) { H.push(`<p class="todo"><b>${t}.</b> <i>To be completed by the physician.</i></p>`); X.push(`${t}. To be completed by the physician.`); }
  const rej = [...S.fields.values()].filter(f => f.status === "rejected").length;
  H.push(`<div class="foot">${cites} citation${cites === 1 ? "" : "s"} to the transcript${pending ? ` · ${pending} pending review` : ""}${rej ? ` · ${rej} rejected finding${rej === 1 ? "" : "s"} excluded` : ""}. Generated by fixed templates from confirmed and source-verified findings; nothing is paraphrased or inferred.</div>`);
  X.push("", "Times in brackets cite the exam recording. Synthetic data.");
  if (S.signed) {
    H.push(`<div class="seal"><div class="seal-m">LOGGED</div><div><b>Signed and logged to chart ${esc(chartId)} · visit ${visitNo()}</b><span>Dr. A. Ruiz (fictional examiner) · ${esc(S.signed.when)} · ${S.signed.n} findings · ${S.signed.events} audit events</span><code>Integrity hash (SHA-256) ${esc(S.signed.seal)}</code></div></div>`);
    X.push("", `Electronically signed: Dr. A. Ruiz (fictional examiner), ${S.signed.when}. Logged to chart ${chartId}, visit ${visitNo()}. Integrity hash SHA-256 ${S.signed.seal}`);
  }
  return { html: H.join(""), text: X.join("\n") };
}
function renderReport() { const r = buildReport(); $("#report-body").innerHTML = r.html; S.reportText = r.text; }
function toggleReport(force) {
  closeInspector();
  reportOpen = force ?? !reportOpen;
  $("#main").classList.toggle("with-report", reportOpen); $("#report").classList.toggle("on", reportOpen);
  if (reportOpen) { renderReport(); log("report.opened", `${[...S.fields.values()].filter(f => f.status !== "rejected").length} findings drafted`); }
  setTimeout(resize, 30);
}
async function copyReport() {
  renderReport();
  try { await navigator.clipboard.writeText(S.reportText); }
  catch { const ta = document.createElement("textarea"); ta.value = S.reportText; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); }
  toast("Report section copied, with citations."); log("report.copied", `${S.reportText.length} chars`);
}

// ---------- waveform ----------
const cv = $("#wave"), cx = cv.getContext("2d"); let bars = [], level = 0, levelSpeaker = "physician", analyser = null, COL = {};
const readColors = () => { const cs = getComputedStyle(document.documentElement); COL = { physician: cs.getPropertyValue("--doc").trim(), patient: cs.getPropertyValue("--pat").trim(), line: cs.getPropertyValue("--line2").trim(), faint: cs.getPropertyValue("--faint").trim() }; };
function resize() { cv.width = cv.clientWidth * devicePixelRatio; cv.height = cv.clientHeight * devicePixelRatio; }
addEventListener("resize", resize); resize(); readColors();
let lastBar = 0; const meterBars = $$(".meter i");
function draw(ts) {
  if (analyser && (S.micActive || S.mode === "live")) { const a = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(a); let s = 0; for (const v of a) s += ((v - 128) / 128) ** 2; level = Math.min(1, Math.sqrt(s / a.length) * 4.5); }
  if (ts - lastBar > 45) {
    bars.push({ v: S.running ? level : 0, sp: levelSpeaker }); if (bars.length > 500) bars.shift(); lastBar = ts; if (!(analyser && (S.micActive || S.mode === "live"))) level *= 0.86;
    meterBars.forEach((b, i) => { const v = S.running ? Math.max(0.15, Math.min(1, level * 1.6 - i * 0.12 + (i % 2) * 0.08)) : 0.15; b.style.transform = `scaleY(${v.toFixed(2)})`; });
  }
  const W = cv.width, H = cv.height, bw = 3 * devicePixelRatio, gap = 2.5 * devicePixelRatio, n = Math.floor(W / (bw + gap));
  cx.clearRect(0, 0, W, H);
  cx.fillStyle = COL.line; cx.globalAlpha = .6; cx.fillRect(0, H / 2, W, 1); cx.globalAlpha = 1;
  const vis = bars.slice(-n);
  const x0 = W - vis.length * (bw + gap);
  const GR = { physician: "#171717", patient: "#a3a3a3" };
  vis.forEach((b, i) => { if (b.v < 0.03) return; const h = Math.max(bw, b.v * H * 0.86); cx.fillStyle = GR[b.sp]; cx.globalAlpha = 0.18 + 0.82 * Math.pow(i / vis.length, 1.6);
    const x = Math.max(0, x0) + i * (bw + gap); if (cx.roundRect) { cx.beginPath(); cx.roundRect(x, (H - h) / 2, bw, h, bw / 2); cx.fill(); } else cx.fillRect(x, (H - h) / 2, bw, h); });
  cx.globalAlpha = 1;
  if (!S.running && !vis.some(b => b.v >= 0.03)) {
    cx.font = `500 ${12 * devicePixelRatio}px Geist, system-ui, sans-serif`; cx.fillStyle = COL.faint || "#a3abb5"; cx.textAlign = "center"; cx.textBaseline = "middle";
    cx.fillText(S.turns.length ? "Session ended · scrub the timeline below to time-travel" : "Live audio appears here when the exam starts", W / 2, H / 2 - 9 * devicePixelRatio);
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
// pipeline strip: each stage lights when a real event passes through it
function pulse(stage, text, quiet) {
  const el = $(`.pipe [data-stg="${stage}"]`);
  if (stage === "route") { const r = $("#pipe-route"); r.textContent = text; r.classList.remove("in"); void r.offsetWidth; r.classList.add("in");
    const h = $("#hstat-t"); h.textContent = text; const hs = $("#hstat"); hs.classList.remove("ping"); void hs.offsetWidth; hs.classList.add("ping"); return; }
  if (!el) return;
  el.querySelector("b").textContent = text;
  if (quiet) return;
  el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit");
}
function setListen(state) {
  const L = $("#listen"); L.className = "listen " + ({ listening: "live", restarting: "warn", playing: "play", paused: "warn" }[state] || "");
  $("#listen-t").textContent = { idle: "Ready", playing: S.mode === "roleplay" ? "Physician speaking" : "Playing synthetic exam", listening: S.mode === "roleplay" ? "Your turn · listening…" : "Listening…", restarting: "Reconnecting…", paused: "Paused for privacy" }[state];
}

// ---------- demo playback (scripted synthetic exam, TTS) ----------
let voices = [];
const loadVoices = () => { voices = ("speechSynthesis" in window) ? speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)) : []; };
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function pickVoice(speaker) {
  if (!voices.length) return null;
  const pref = speaker === "physician" ? [/Google US English/, /Samantha/, /Aria/, /Jenny/, /Female/] : [/Google UK English Male/, /Daniel/, /Guy/, /Alex/, /Male/];
  for (const r of pref) { const v = voices.find(x => r.test(x.name)); if (v) return v; }
  return speaker === "physician" ? voices[0] : voices[Math.min(1, voices.length - 1)];
}
function speak(text, speaker, onb, onend) {
  const u = new SpeechSynthesisUtterance(text.replace(/\bEHL\b/g, "E H L"));
  const v = pickVoice(speaker); if (v) u.voice = v;
  u.rate = speaker === "physician" ? 1.04 : 0.98; u.pitch = speaker === "physician" ? 1.0 : 0.9;
  if (onb) u.onboundary = onb; if (onend) { u.onend = onend; u.onerror = onend; }
  speechSynthesis.speak(u); return u;
}
async function playDemo() {
  const sc = SCENARIOS[scenario];
  reset(); S.mode = "demo"; S.running = true; S.start = performance.now();
  const mine = S;
  setRunning(true);
  log("session.started", `demo · ${sc.title} · ${sc.lines.length} turns · voice ${voiceOn ? "on" : "off"}`);
  for (const [speaker, text] of sc.lines) {
    while (mine.paused && mine.running) await sleep(200);
    if (!mine.running) break;
    levelSpeaker = speaker; setSpeakerChip(speaker);
    const turn = newTurn(speaker, now());
    await sayTurn(turn, text);
    finishTurn(turn);
    await sleep(FAST ? 60 : 420);
  }
  if (S !== mine) return;
  const stopped = !S.running; S.running = false; setRunning(false);
  log("session.ended", `${S.fields.size} fields · ${S.stats.corr} correction · ${S.stats.conf} contradiction${stopped ? " · stopped early" : ""}`);
  toast(stopped ? "Stopped. Everything captured so far is kept." : "Exam complete. Click any finding to hear the moment it was said.");
  gapNudge();
  saveSession();
  if (!stopped && !params.has("nosummary")) setTimeout(() => { if (!S.running) openSummary(); }, FAST ? 900 : 2200);
  renderTimeline();
  if (params.get("pick")) select(params.get("pick"), false);
}
function stopDemo() { S.running = false; try { speechSynthesis.cancel(); } catch {} }
function sayTurn(turn, text, forceVoice) {
  return new Promise(res => {
    let shown = 0, done = false;
    const reveal = upto => { shown = Math.max(shown, upto); setTurnText(turn, text.slice(0, shown)); };
    const pump = () => { level = 0.35 + Math.random() * 0.55; };
    const finish = () => { if (done) return; done = true; clearInterval(iv); clearInterval(lv); reveal(text.length); res(); };
    const lv = setInterval(pump, 60);
    const charMs = FAST ? 8 : 62;
    let iv;
    if ((voiceOn || forceVoice) && "speechSynthesis" in window && voices.length) {
      let gotBoundary = false;
      speak(text, turn.speaker, e => { gotBoundary = true; const end = text.indexOf(" ", e.charIndex + 1); reveal(end < 0 ? text.length : end); }, finish);
      iv = setInterval(() => { if (S.paused) return; if (!gotBoundary) reveal(shown + 1); if (!S.running) finish(); }, charMs); // fallback if no boundary events
    } else {
      iv = setInterval(() => { if (S.paused && S.running) return; reveal(shown + (FAST ? 4 : 1)); if (shown >= text.length || !S.running) finish(); }, charMs);
    }
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- live mic mode ----------
let rec = null, stream = null, actx = null, liveTurn = null;
async function openMic() {
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { toast("Microphone permission was denied. Serve from localhost in Chrome and allow the mic."); return false; }
  actx = actx || new AudioContext(); if (actx.state === "suspended") await actx.resume(); S.rate = actx.sampleRate;
  const src = actx.createMediaStreamSource(stream);
  analyser = actx.createAnalyser(); analyser.fftSize = 1024; src.connect(analyser);
  const proc = actx.createScriptProcessor(4096, 1, 1); const mute = actx.createGain(); mute.gain.value = 0;
  src.connect(proc); proc.connect(mute); mute.connect(actx.destination);
  const mine = S; // capture continuously so source replay lines up with the session clock
  proc.onaudioprocess = e => { if (S === mine && S.running) { const ch = e.inputBuffer.getChannelData(0); S.pcm.push(S.paused ? new Float32Array(ch.length) : new Float32Array(ch)); } }; // silence while paused keeps replay timing aligned
  return true;
}
function closeMic() { stream && stream.getTracks().forEach(t => t.stop()); stream = null; analyser = null; }

// ---------- role-play: the recorded physician asks, you answer as the patient ----------
async function playRoleplay() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast("Role-play needs Google Chrome (Web Speech API).");
  const sc = SCENARIOS[scenario];
  reset(); S.mode = "roleplay";
  if (!await openMic()) { S.mode = null; return; }
  S.running = true; S.start = performance.now();
  const mine = S;
  setRunning(true);
  log("session.started", `role-play · ${sc.title} · physician voice + your microphone as the patient`);
  for (const [speaker, text] of sc.lines) {
    while (mine.paused && mine.running) await sleep(200);
    if (!mine.running) break;
    if (speaker === "physician") {
      levelSpeaker = "physician"; setSpeakerChip("physician"); setListen("playing");
      const turn = newTurn("physician", now());
      await sayTurn(turn, text, true);
      finishTurn(turn);
      await sleep(250);
    } else await patientAnswer(SR, text, mine);
  }
  if (S !== mine) return;
  const stopped = !S.running; S.running = false; closeMic(); setRunning(false);
  log("session.ended", `${S.fields.size} fields · ${S.stats.corr} correction · ${S.stats.conf} contradiction${stopped ? " · stopped early" : ""}`);
  toast(stopped ? "Stopped. Everything captured so far is kept." : "Exam complete. Click any finding: your own voice plays back.");
  gapNudge();
  saveSession();
  if (!stopped) setTimeout(() => { if (!S.running) openSummary(); }, 2200);
  renderTimeline();
}
function patientAnswer(SR, suggestion, mine) {
  return new Promise(res => {
    let turn = null, finals = "", finished = false, silence = null, minConf = 1;
    const P = $("#prompt");
    P.querySelector(".sug").textContent = `“${suggestion}”`; P.hidden = false;
    setSpeakerChip("patient"); levelSpeaker = "patient"; S.micActive = true; setListen("listening");
    const r = new SR(); r.lang = "en-US"; r.continuous = true; r.interimResults = true;
    const done = () => {
      if (finished) return; finished = true; clearTimeout(silence); clearTimeout(maxT);
      r.onend = null; try { r.stop(); } catch {}
      S.micActive = false; P.hidden = true; S.answerDone = null;
      if (turn && turn.text) { if (minConf < 1) turn.conf = minConf; finishTurn(turn); } else { if (turn) dropTurn(turn); if (mine.running) toast("No answer heard; moving on."); }
      setTimeout(res, 200);
    };
    const maxT = setTimeout(done, 30000);
    r.onresult = ev => {
      if (S.paused) return;
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const x = ev.results[i], t = x[0].transcript.trim(); if (!t) continue;
        if (x.isFinal) { finals += (finals ? " " : "") + cleanLive(t); if (x[0].confidence > 0) minConf = Math.min(minConf, x[0].confidence); } else interim += " " + t;
      }
      if (!turn) turn = newTurn("patient", Math.max(0, now() - 1.0));
      setTurnText(turn, finals, interim.trim());
      clearTimeout(silence); silence = setTimeout(done, interim.trim() ? 3500 : 1700); // answer ends after a short pause
    };
    r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { toast("Speech recognition was blocked. Serve from localhost in Chrome."); mine.running = false; done(); } };
    r.onend = () => { if (!finished) try { r.start(); } catch {} };
    S.answerDone = done;
    try { r.start(); } catch { done(); }
  });
}
async function toggleLive() {
  if (S.mode === "live" && S.running) return stopLive();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast("Live mode needs Google Chrome (Web Speech API).");
  reset(); S.mode = "live";
  if (!await openMic()) return;
  S.running = true; S.start = performance.now();
  startRecognition(SR);
  $("#live").classList.add("on"); $("#live span").textContent = "Stop live";
  setRunning(true);
  log("session.started", "live microphone · Web Speech API (en-US)");
  toast("Listening. Press Tab to switch speaker.");
}
function startRecognition(SR) {
  rec = new SR(); rec.lang = "en-US"; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onstart = () => setListen("listening");
  rec.onresult = ev => {
    if (S.paused) return;
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i], txt = r[0].transcript.trim(); if (!txt) continue;
      if (!liveTurn) { liveTurn = newTurn(S.speaker, Math.max(0, now() - 1.2)); levelSpeaker = S.speaker; S.micActive = true; }
      if (r.isFinal) {
        const clean = cleanLive(txt), key = clean.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (S.lastFinal && S.lastFinal.key === key && now() - S.lastFinal.t < 4) { dropTurn(liveTurn); liveTurn = null; log("stt.duplicate", "repeated final result ignored"); continue; }
        S.lastFinal = { key, t: now() };
        liveTurn.conf = r[0].confidence || 0;
        setTurnText(liveTurn, clean); finishTurn(liveTurn); liveTurn = null;
      } else setTurnText(liveTurn, "", txt);
    }
  };
  rec.onerror = e => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { toast("Speech recognition was blocked. Serve from localhost in Chrome."); return stopLive(); }
    log("stt.error", e.error, "conf");
  };
  rec.onend = () => { // Chrome ends sessions after silence or ~60 s; restart transparently
    if (!(S.running && S.mode === "live")) return;
    setListen("restarting"); log("stt.restarted", "recognition session ended; restarting");
    setTimeout(() => { if (S.running && S.mode === "live") try { rec.start(); } catch { startRecognition(SR); } }, 250);
  };
  rec.start();
}
function cleanLive(t) {
  t = collapseAcronyms(t).replace(/\bslr\b/gi, "SLR").replace(/\behl\b/gi, "EHL").replace(/\s+/g, " ");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(t) ? t : t + ".";
}
function stopLive() {
  S.running = false;
  if (rec) { rec.onend = null; try { rec.stop(); } catch {} }
  closeMic();
  if (liveTurn) { if (liveTurn.text) finishTurn(liveTurn); else dropTurn(liveTurn); liveTurn = null; }
  $("#live").classList.remove("on"); $("#live span").textContent = "Live mic";
  setRunning(false);
  log("session.ended", `${S.fields.size} fields`);
  gapNudge(); saveSession();
}
function playPcm(t0, t1) {
  if (!S.pcm.length) return;
  const ctx = actx || new AudioContext();
  const all = new Float32Array(S.pcm.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of S.pcm) { all.set(a, o); o += a.length; }
  const a = Math.max(0, Math.floor(t0 * S.rate)), b = Math.min(all.length, Math.floor(t1 * S.rate)); if (b <= a) return;
  const buf = ctx.createBuffer(1, b - a, S.rate); buf.copyToChannel(all.subarray(a, b), 0);
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start();
}
function setSpeakerChip(sp, manual) { if (manual) { S.autoSpeaker = false; $("#chip-auto").classList.remove("active"); } S.speaker = sp; $("#chip-doc").classList.toggle("active", sp === "physician"); $("#chip-pat").classList.toggle("active", sp === "patient"); }
function setRunning(on) {
  if (on) showHome(false);
  $("#rec").classList.toggle("on", on);
  const demo = on && S.mode === "demo", rp = on && S.mode === "roleplay";
  $("#play").disabled = on && !demo;
  $("#play span").textContent = demo ? "Stop" : "Play demo";
  $("#play svg").innerHTML = demo ? `<rect x="2" y="2" width="6" height="6" fill="currentColor"/>` : `<path d="M2 1.2v7.6L8.6 5z" fill="currentColor"/>`;
  $("#play").classList.toggle("on", demo);
  $("#rp").disabled = on && !rp; $("#rp").classList.toggle("on", rp); $("#rp span").textContent = rp ? "Stop role-play" : "Be the patient";
  $("#live").disabled = on && S.mode !== "live";
  $("#src-t").textContent = !on ? "idle" : S.mode === "demo" ? "TTS · scripted" : S.mode === "roleplay" ? "TTS + mic" : "microphone";
  $$("#scen button").forEach(b => b.disabled = on);
  setListen(on ? (S.mode === "live" ? "listening" : "playing") : "idle");
}

// ---------- review + export ----------
function move(d) {
  const keys = S.order.filter(k => S.fields.has(k) && !fieldHidden(S.fields.get(k))); if (!keys.length) return;
  let i = keys.indexOf(S.selected); i = i < 0 ? 0 : Math.max(0, Math.min(keys.length - 1, i + d)); select(keys[i], false);
}
function setStatus(st) {
  const f = S.fields.get(S.selected); if (!f) return;
  if (S.signed) return toast("This visit is signed and logged. An amendment would be logged as a new version of the visit.");
  f.status = st; if (st === "confirmed") f.review = [];
  renderField(f); log(st === "confirmed" ? "field.confirmed" : "field.rejected", f.label, st === "rejected" ? "conf" : ""); move(1);
  if (S.selected === f.key && !$("#insp").hidden) openInspector(f);
}
function exportNote() {
  const out = { synthetic: true, generated: new Date().toISOString(), extractor: "rules-v2", scenario: S.mode === "demo" ? scenario : S.mode,
    fields: [...S.fields.values()].filter(f => f.status !== "rejected").map(f => ({ section: f.section, label: f.label, value: f.value, unit: f.unit || null,
      status: f.status, needs_review: needsReview(f) ? f.review : [], corrected_from: f.history.map(h => h.value), conflict: f.conflict,
      source: { speaker: f.evidence.speaker, text: f.evidence.text, start_s: +f.evidence.t0.toFixed(2), end_s: +f.evidence.t1.toFixed(2) } })),
    excluded: [...S.fields.values()].filter(f => f.status === "rejected").map(f => ({ label: f.label, value: f.value, reason: f.retracted ? "retracted by speaker" : "rejected" })),
    physician_only: LOCKED.map(l => l[0]) };
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
  a.download = "exam_note.json"; a.click(); log("note.exported", `${out.fields.length} fields`);
}
function download(name, obj) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
  a.download = name; a.click();
}
// FHIR R4: one Observation per finding (exam category where applicable), the transcript as a DocumentReference,
// and a Provenance tying every Observation to it. Codes are text-only on purpose: no invented terminology mappings.
function exportFHIR() {
  const pid = chartId, ts = new Date().toISOString(), doc = "transcript-1";
  const transcript = S.turns.map(t => `[${fmt(t.t0)}] ${t.speaker.toUpperCase()}: ${t.text}`).join("\n");
  const tag = { tag: [{ system: "urn:examroom:tag", code: "synthetic", display: "Synthetic data" }] };
  const obs = liveFields().map((f, i) => {
    const secName = SECTIONS.find(x => x[0] === f.section)[1];
    const o = { resourceType: "Observation", id: `obs-${i + 1}`, meta: tag, status: f.status === "confirmed" ? "final" : "preliminary",
      category: [EXAM_SECTIONS.has(f.section) ? { coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "exam", display: "Exam" }], text: secName } : { text: secName }],
      code: { text: f.label }, subject: { reference: `Patient/${pid}` }, effectiveDateTime: ts,
      derivedFrom: [{ reference: `DocumentReference/${doc}` }],
      note: [{ text: `Source (${f.evidence.speaker}, ${f.evidence.t0.toFixed(1)}–${f.evidence.t1.toFixed(1)} s): "${f.evidence.text}"` }],
      extension: [{ url: "urn:examroom:source-span", valueString: JSON.stringify({ speaker: f.evidence.speaker, start_s: +f.evidence.t0.toFixed(2), end_s: +f.evidence.t1.toFixed(2), text: f.evidence.text }) }] };
    if (f.unit === "°") o.valueQuantity = { value: +f.value, unit: "deg", system: "http://unitsofmeasure.org", code: "deg" }; else o.valueString = String(f.value);
    const parts = partsFor(f); if (parts.length) o.bodySite = { text: parts.map(PART_NAME).join(", ") };
    if (needsReview(f)) o.note.push({ text: "Needs physician review: " + f.review.join("; ") });
    if (f.history.length) o.note.push({ text: "Corrected during the exam from: " + f.history.map(h => h.value + (f.unit || "")).join(", ") });
    return o;
  });
  const bundle = { resourceType: "Bundle", type: "collection", timestamp: ts, meta: tag, entry: [
    { fullUrl: `Patient/${pid}`, resource: { resourceType: "Patient", id: pid, meta: tag, identifier: [{ system: "urn:examroom:synthetic-chart", value: chartId }], name: [{ text: `Synthetic chart ${chartId}` }] } },
    { fullUrl: `DocumentReference/${doc}`, resource: { resourceType: "DocumentReference", id: doc, meta: tag, status: "current", subject: { reference: `Patient/${pid}` }, description: "Exam transcript with speaker labels (synthetic)", content: [{ attachment: { contentType: "text/plain", title: "transcript.txt", data: btoa(unescape(encodeURIComponent(transcript))) } }] } },
    ...obs.map(o => ({ fullUrl: `Observation/${o.id}`, resource: o })),
    { fullUrl: "Provenance/examroom-1", resource: { resourceType: "Provenance", id: "examroom-1", meta: tag, target: obs.map(o => ({ reference: `Observation/${o.id}` })), recorded: ts,
      agent: [{ type: { text: "assembler" }, who: { display: "Exam Room rules-v2 (deterministic extraction)" } }, { type: { text: "verifier" }, who: { display: "Physician (pending signature)" } }],
      entity: [{ role: "source", what: { reference: `DocumentReference/${doc}` } }],
      extension: [{ url: "urn:examroom:audit-chain-head", valueString: S.chain.head }] } },
  ] };
  download("exam_note.fhir.json", bundle); log("fhir.exported", `Bundle: ${obs.length} Observations + DocumentReference + Provenance`);
}
async function exportAudit() {
  await S.chain.p; const v = await verifyChain();
  download("exam_audit_chain.json", { synthetic: true, algorithm: SECURE ? "SHA-256(prev_hash + JSON([i, t, kind, detail]))" : "FNV fallback (insecure context)", genesis: GENESIS, head: S.chain.head, verified: v.ok, events: S.chain.entries });
  log("audit.exported", `${S.chain.entries.length} events · head ${S.chain.head.slice(0, 12)}…`);
}
// ---------- time travel: scrub the timeline to see the note as it stood at any second ----------
function setReplay(t) {
  if (S.running || !S.turns.length) t = null;
  S.replayT = t;
  for (const f of S.fields.values()) renderField(f);
  S.turns.forEach(tn => tn.el.classList.toggle("future", t != null && tn.t0 > t));
  $$(".alert").forEach(a => a.hidden = t != null && a._t > t);
  const bar = $("#replaybar"), ph = $("#playhead");
  if (t == null) { bar.hidden = true; ph.hidden = true; T().classList.remove("replaying"); }
  else {
    bar.hidden = false; ph.hidden = false; T().classList.add("replaying");
    const shown = [...S.fields.values()].filter(f => !viewOf(f).hidden).length;
    bar.innerHTML = `<b>Time travel</b><span>Note rebuilt from the event log as it stood at <code>${fmt(t)}</code> · ${shown} of ${S.fields.size} findings existed then</span><button id="liveBtn">Back to live <kbd>Esc</kbd></button>`;
    $("#liveBtn").onclick = () => setReplay(null);
    const last = [...S.turns].reverse().find(tn => tn.t0 <= t); last?.el.scrollIntoView({ block: "nearest" });
  }
  refresh();
}
// ---------- provenance graph ----------
function openGraph() {
  if (!S.fields.size) return toast("Run an exam first: the graph traces every finding back to the transcript.");
  const fs = SECTIONS.flatMap(([id]) => S.order.map(k => S.fields.get(k)).filter(f => f && f.section === id));
  const used = new Set(fs.flatMap(f => [f.evidence.turnId, ...f.history.map(h => h.evidence.turnId)]));
  const turns = S.turns.filter(t => used.has(t.id));
  const edges = fs.length + fs.reduce((n, f) => n + f.history.length, 0) + S.conflicts.length;
  $("#graph").hidden = false;
  $("#gstats").textContent = `${turns.length} source turns → ${fs.length} findings · ${edges} edges · ${S.conflicts.length} contradiction${S.conflicts.length === 1 ? "" : "s"}`;
  $("#gbody").innerHTML = `<svg class="gsvg"></svg>
    <div class="gcol gl"><div class="gch">Transcript</div>${turns.map(t => `<div class="gn gt ${t.speaker}" data-t="${t.id}"><span>${fmt(t.t0)}</span><b>${t.speaker === "physician" ? "DR" : "PT"}</b><em>${esc(t.text.length > 64 ? t.text.slice(0, 62) + "…" : t.text)}</em></div>`).join("")}</div>
    <div class="gcol gm"><div class="gch">rules-v2 → verifier</div></div>
    <div class="gcol gr"><div class="gch">Structured note</div>${fs.map(f => `<div class="gn gf ${f.status}" data-k="${esc(f.key)}" style="--c:${SEC_COLOR[f.section]}"><i>§${SEC_NUM(f.section)}</i><em>${esc(f.label)}</em><b>${esc(String(f.value).length > 26 ? String(f.value).slice(0, 25) + "…" : String(f.value))}${f.unit || ""}</b></div>`).join("")}</div>`;
  requestAnimationFrame(drawGraph);
  log("graph.opened", `${fs.length} findings ← ${turns.length} turns`);
}
function drawGraph() {
  const B = $("#gbody"); if ($("#graph").hidden || !B.querySelector(".gsvg")) return;
  const svg = B.querySelector(".gsvg"), br = B.getBoundingClientRect(), W = B.scrollWidth, H = B.scrollHeight;
  svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const pos = (el, side) => { const r = el.getBoundingClientRect(); return { x: (side === "r" ? r.right : r.left) - br.left + B.scrollLeft, y: r.top + r.height / 2 - br.top + B.scrollTop }; };
  const tEl = id => B.querySelector(`.gt[data-t="${id}"]`), fEl = k => B.querySelector(`.gf[data-k="${CSS.escape(k)}"]`);
  let out = "";
  const curve = (a, b, cls, color, t, k) => { const dx = (b.x - a.x) * 0.55; out += `<path class="${cls}" data-t="${t}" data-k="${esc(k)}" d="M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}" stroke="${color}"/>`; };
  for (const f of S.fields.values()) {
    const fe = fEl(f.key); if (!fe) continue; const b = pos(fe, "l");
    const te = tEl(f.evidence.turnId); if (te) curve(pos(te, "r"), b, "lk" + (f.status === "rejected" ? " rej" : ""), SEC_COLOR[f.section], f.evidence.turnId, f.key);
    for (const h of f.history) { const he = tEl(h.evidence.turnId); if (he) curve(pos(he, "r"), b, "lk corr", "var(--amber)", h.evidence.turnId, f.key); }
  }
  for (const c of S.conflicts) {
    const a = fEl(c.a), b = fEl(c.b); if (!a || !b) continue; const p = pos(a, "r"), q = pos(b, "r");
    out += `<path class="lk conf" data-k="${esc(c.a)} ${esc(c.b)}" d="M${p.x},${p.y} C${p.x + 70},${p.y} ${q.x + 70},${q.y} ${q.x},${q.y}" stroke="var(--red)"/>`;
  }
  svg.innerHTML = out;
}
function graphHover(e) {
  const B = $("#gbody"), n = e.target.closest(".gn");
  B.classList.toggle("focus", !!n);
  $$("#gbody .on").forEach(x => x.classList.remove("on")); if (!n) return;
  n.classList.add("on");
  const paths = n.dataset.k ? $$("#gbody path").filter(p => (p.dataset.k || "").split(" ").includes(n.dataset.k)) : $$(`#gbody path[data-t="${n.dataset.t}"]`);
  paths.forEach(p => { p.classList.add("on"); if (p.dataset.t) B.querySelector(`.gt[data-t="${p.dataset.t}"]`)?.classList.add("on"); (p.dataset.k || "").split(" ").forEach(k => k && B.querySelector(`.gf[data-k="${CSS.escape(k)}"]`)?.classList.add("on")); });
}
// ---------- motion: a finding visibly travels from the words to its place in the note ----------
function fly(fromEl, toEl, html, color) {
  if (S.mode === "restored") return;
  if (REDUCED || !fromEl || !toEl || document.hidden) return;
  const a = fromEl.getBoundingClientRect(), b0 = toEl.getBoundingClientRect(), np = $("#note").getBoundingClientRect();
  if (!a.width || !b0.width) return;
  const by = Math.max(np.top + 8, Math.min(np.bottom - 30, b0.top + b0.height / 2 - 11));
  const el = document.createElement("div"); el.className = "flyer"; el.innerHTML = html; el.style.setProperty("--c", color);
  el.style.left = a.left + "px"; el.style.top = a.top + "px"; document.body.appendChild(el);
  const dx = b0.left + 6 - a.left, dy = by - a.top, lift = Math.min(90, Math.abs(dx) * 0.18);
  const d = FAST ? 380 : 780;
  toEl.style.animationDelay = ""; toEl.classList.remove("landing");
  el.animate([
    { transform: "translate(0,0) scale(1)", opacity: 0.0 },
    { transform: "translate(0,-4px) scale(1.04)", opacity: 1, offset: 0.12 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - lift}px) scale(1.06)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.94)`, opacity: 0.9, offset: 0.92 },
    { transform: `translate(${dx}px, ${dy}px) scale(.9)`, opacity: 0 },
  ], { duration: d, easing: "cubic-bezier(.45,0,.2,1)" }).onfinish = () => { el.remove(); void toEl.offsetWidth; toEl.classList.add("landing"); setTimeout(() => toEl.classList.remove("landing"), 750); };
}
function railPulse(color) {
  if (REDUCED) return;
  const r = $("#rail"), p = document.createElement("i"); p.className = "pulse"; p.style.setProperty("--c", color); r.appendChild(p);
  p.animate([{ left: "0%", opacity: 0 }, { opacity: 1, offset: 0.15 }, { left: "100%", opacity: 1, offset: 0.92 }, { left: "100%", opacity: 0 }],
    { duration: FAST ? 500 : 1100, easing: "cubic-bezier(.4,0,.2,1)" }).onfinish = () => p.remove();
  const out = $('.pipe [data-stg="out"]'); setTimeout(() => { out.classList.remove("hit"); void out.offsetWidth; out.classList.add("hit"); setTimeout(() => out.classList.remove("hit"), 900); }, FAST ? 420 : 950);
}

// ---------- command bar (Ctrl/Cmd+K): every action and every finding, one keystroke away ----------
let kbItems = [], kbSel = 0;
function kbSource() {
  const C = (t, run, s = "", ic = "›") => ({ g: "Commands", t, s, ic, run });
  const items = [
    C("Play demo exam", () => playDemo(), SCENARIOS[scenario].title, "▶"), C("Be the patient (role-play with your mic)", () => playRoleplay(), "mic", "◉"),
    C("Live mic: free exam", () => toggleLive(), "mic", "●"),
    ...Object.entries(SCENARIOS).map(([k, v]) => C(`Exam type: ${v.title}`, () => setScenario(k), k === scenario ? "current" : "", "⇄")),
    C("Draft report section", () => toggleReport(true), "G", "¶"), C("Provenance graph", () => openGraph(), "V", "⤳"),
    C("Exam intelligence: gaps and asymmetries", () => $("#cov").click(), "I", "%"), C("Exam summary", () => openSummary(), "S", "Σ"),
    C("Director's cut: event log", () => toggleDrawer(), "D", "≡"),
    C("Verify audit chain", () => $("#verifyChain").click(), "SHA-256", "#"), C("Simulate tampering", () => $("#tamper").click(), "audit", "#"),
    C("Export exam note (JSON)", () => exportNote(), "", "↓"), C("Export FHIR R4 Bundle", () => exportFHIR(), "", "↓"), C("Export audit chain", () => exportAudit(), "", "↓"),
    C(voiceOn ? "Mute demo voice" : "Unmute demo voice", () => $("#voice").click(), "", "♪"), C("Toggle light / dark", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"), "T", "◐"),
    C("Guided tour (presenter mode)", () => tourStart(), "P", "★"), C("Run extraction benchmark", () => openBench(), "B", "✓"),
    C("Confirm all source-verified findings", () => confirmVerified(), "Shift+Enter", "✓"), C(S.signed ? "Verify the logged report" : "Sign & log to chart", () => signReport(), "", "◈"),
    C("Patient charts: find a chart, start a follow-up", () => openPortal(), "C", "▤"),
    C("Physician workspace: today, signatures, connections", () => showHome(true), "H", "⌂"),
    C(hands.on ? "Turn off gesture control" : "Gesture control: hands-free while gloved", () => toggleHands(), "W", "✋"),
    C(S.paused ? "Resume recording" : "Privacy pause (stop transcribing)", () => setPrivacy(!S.paused, "command bar"), "", "‖"),
    C("Set side: left (for unsided measurements)", () => setSideHint("left", "command bar"), "", "L"), C("Set side: right", () => setSideHint("right", "command bar"), "", "R"), C("Clear side", () => setSideHint(null, "command bar"), "", "×"),
    ...loadCharts().map(c => ({ g: "Charts", t: `${c.id} · ${SCENARIOS[c.scenario].title}`, s: `${visitsOf(c.id).length} visit(s)`, ic: "▤", run: () => openChart(c.id) })),
    C("Save report as PDF", () => $("#printBtn").click(), "print", "⎙"),
    ...loadSessions().slice(0, 5).map(x => ({ g: "Recent sessions", t: `${SCENARIOS[x.scenario]?.title || x.scenario} · ${x.stats.fields} findings · ${x.stats.pct}%`, s: new Date(x.when).toLocaleString(), ic: "↺", run: () => restoreSession(x.id) })),
    C("Keyboard shortcuts", () => toggleHelp(true), "?", "?"),
  ];
  for (const k of S.order) { const f = S.fields.get(k); if (f) items.push({ g: "Findings", t: `${f.label} · ${f.value}${f.unit || ""}`, s: `§${SEC_NUM(f.section)} · ${fmt(f.evidence.t0)}`, ic: "§", run: () => select(k, true) }); }
  for (const it of (S.cov?.items || []).filter(i => !i.done)) items.push({ g: "Not documented yet", t: it.label, s: `say “${it.say}”`, ic: "○", run: () => toast(`Not documented yet: ${it.label}. For example, say “${it.say}”`) });
  for (const t of S.turns) items.push({ g: "Transcript", t: t.text, s: `${t.speaker === "physician" ? "DR" : "PT"} · ${fmt(t.t0)}`, ic: t.speaker === "physician" ? "DR" : "PT",
    run: () => { const f = [...S.fields.values()].find(x => x.evidence.turnId === t.id); if (f) select(f.key, true); else { t.el.scrollIntoView({ block: "center", behavior: SMOOTH }); t.el.classList.add("focus"); setTimeout(() => t.el.classList.remove("focus"), 1500); } } });
  return items;
}
function kbRender() {
  const q = $("#kb-q").value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const all = kbSource();
  kbItems = (q.length ? all.filter(i => q.every(w => (i.t + " " + i.s + " " + i.g).toLowerCase().includes(w))) : all.filter(i => i.g !== "Transcript")).slice(0, 60);
  kbSel = Math.min(kbSel, Math.max(0, kbItems.length - 1));
  let html = "", g = "";
  kbItems.forEach((i, n) => { if (i.g !== g) { g = i.g; html += `<div class="kb-g">${esc(g)}</div>`; } html += `<button class="kb-i${n === kbSel ? " on" : ""}" data-n="${n}"><span class="kb-ic">${esc(i.ic)}</span><span class="kb-t">${esc(i.t)}</span><span class="kb-s">${esc(i.s)}</span></button>`; });
  $("#kb-list").innerHTML = html || `<div class="kb-empty">No match. Try “flexion”, “2019”, “fhir”, “gaps”.</div>`;
  $("#kb-n").textContent = `${kbItems.length} result${kbItems.length === 1 ? "" : "s"} · ${S.fields.size} findings · ${S.turns.length} turns indexed`;
  $("#kb-list .kb-i.on")?.scrollIntoView({ block: "nearest" });
}
function openKbar() { $("#kbar").hidden = false; $("#kb-q").value = ""; kbSel = 0; kbRender(); $("#kb-q").focus(); }
function closeKbar() { $("#kbar").hidden = true; }
function kbRun(n) { const i = kbItems[n]; if (!i) return; closeKbar(); log("command.run", i.t.slice(0, 60)); i.run(); }

// ---------- exam summary: what just happened, in numbers a CEO can read in five seconds ----------
function openSummary() {
  if (!S.fields.size) return toast("Run an exam first.");
  document.querySelector(".overlay.sum")?.remove();
  const live = liveFields(), ver = live.filter(f => f.status === "verified" || f.status === "confirmed").length;
  const cv = S.cov || coverage(scenario, live.map(f => f.key)), openN = cv.items.filter(i => !i.done).length;
  const t0 = performance.now(), rep = buildReport(), buildMs = performance.now() - t0;
  const cites = (rep.html.match(/class="cite"/g) || []).length;
  const dur = Math.max(0, ...S.turns.map(t => t.t1)), rv = live.filter(needsReview).length;
  const L = [...S.stats.lat].sort((a, b) => a - b), p50 = L.length ? Math.round(L[Math.floor(L.length / 2)]) : null;
  const sections = new Set(live.map(f => f.section)).size;
  const romN = live.filter(f => f.section === "rom").length, strN = live.filter(f => f.section === "strength").length;
  const o = document.createElement("div"); o.className = "overlay sum";
  o.innerHTML = `<div class="sm-card" role="dialog" aria-label="Exam summary">
    <div class="sm-h"><div><h2>${esc(SCENARIOS[scenario].title)} exam, documented as it happened</h2>
      <p>${fmt(dur)} of conversation · ${S.turns.length} turns · ${S.mode === "roleplay" ? "role-play: live patient voice" : S.mode === "live" ? "live microphone" : "scripted synthetic exam"} · synthetic data</p></div>
      <button class="btn sm ghost sq sm-x" aria-label="Close">×</button></div>
    <div class="sm-big">
      <div class="sm-k acc"><b>${live.length}</b><span>Findings placed</span><em>across ${sections} sections, each linked to its second</em></div>
      <div class="sm-k"><b>${live.length ? Math.round(ver / live.length * 100) : 0}<small>%</small></b><span>Source-verified</span><em>words found verbatim in the transcript</em></div>
      <div class="sm-k ${openN ? "amb" : "acc"}"><b>${cv.pct}<small>%</small></b><span>Exam completeness</span><em>${openN ? `${openN} expected item${openN > 1 ? "s" : ""} flagged before the patient leaves` : "every expected element documented"}</em></div>
      <div class="sm-k"><b>${cites}</b><span>Cited report sentences</span><em>draft built in ${buildMs.toFixed(1)} ms after the last word</em></div>
    </div>
    <div class="sm-flow"><b>Where this step sits in a medical-legal workflow</b>
      <div class="sm-steps">
        <div class="sm-st"><i>Upstream</i><b>Record review</b><p>Prior records and history. The exam's ${S.conflicts.length} flagged contradiction${S.conflicts.length === 1 ? "" : "s"} can be checked against them.</p></div><div class="sm-ar">→</div>
        <div class="sm-st me"><i>This session</i><b>Exam, scribed with evidence</b><p>${live.length} cited findings · ${S.stats.corr} spoken correction${S.stats.corr === 1 ? "" : "s"} kept · ${S.chain.n} events hash-chained.</p></div><div class="sm-ar">→</div>
        <div class="sm-st"><i>Hand-off</i><b>Impairment-rating inputs</b><p>${romN} ROM values vs. reference, ${strN} strength grades, ${S.asymList.length} side-to-side difference${S.asymList.length === 1 ? "" : "s"}. Prepared, never rated.</p></div><div class="sm-ar">→</div>
        <div class="sm-st"><i>Hand-off</i><b>Report drafting</b><p>${cites} cited sentences ready. Impression, impairment, causation and apportionment left to the physician.</p></div>
      </div></div>
    <div class="sm-notes">
      ${S.conflicts.length ? `<div class="r">${S.conflicts.length} history contradiction flagged for the physician, not resolved by software</div>` : ""}
      ${S.asymList.length ? `<div class="w">${S.asymList.map(a => `${a.what} ${a.pct ? a.pct + "%" : ""} weaker on the ${a.weaker}`).slice(0, 2).join("; ")}${S.asymList.length > 2 ? "; …" : ""}</div>` : ""}
      ${rv ? `<div class="w">${rv} finding${rv > 1 ? "s" : ""} marked for review (correction, missing unit or side, low ASR confidence)</div>` : ""}
      <div>Speech → note ${p50 != null ? `p50 ${p50} ms` : "measured live"} · extraction ${(S.stats.ms.reduce((a, b) => a + b, 0) / Math.max(1, S.stats.ms.length)).toFixed(2)} ms per turn, on-device</div>
      <div>Audit chain head <code>${S.chain.head.slice(0, 16)}…</code> · tamper-evident</div>
      <div>FHIR R4 export: ${live.length} Observations + Provenance, ready for an EHR or any downstream system</div>
    </div>
    <div class="sm-act"><button class="btn primary" data-a="report">Open the report</button><button class="btn" data-a="graph">Trace every finding</button><button class="btn" data-a="fhir">Export FHIR R4</button><button class="btn ghost" data-a="close">Back to the note</button><span class="fine">Press S any time</span></div>
  </div>`;
  document.body.appendChild(o);
  const close = () => o.remove();
  o.onclick = e => { if (e.target === o) close(); };
  o.querySelector(".sm-x").onclick = close;
  o.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { close(); ({ report: () => toggleReport(true), graph: openGraph, fhir: exportFHIR, close: () => {} })[b.dataset.a](); });
  log("summary.opened", `${live.length} findings · ${cv.pct}% complete · ${cites} citations`);
}
// ---------- sign & seal: the physician attests; report + findings + audit chain go under one hash ----------
const sealPayload = () => JSON.stringify({ report: buildReport().text.replace(/\n\nElectronically signed:[\s\S]*$/, ""), findings: liveFields().map(f => [f.key, f.value, f.status, +f.evidence.t0.toFixed(2)]), chain: S.signed?.chain ?? S.chain.head, signer: "Dr. A. Ruiz (fictional)", when: S.signed?.when });
function confirmVerified() {
  if (S.signed) return toast("Already signed and logged.");
  const ok = liveFields().filter(f => f.status === "verified" && !needsReview(f));
  ok.forEach(f => { f.status = "confirmed"; renderField(f); });
  log("fields.confirmed_bulk", `${ok.length} source-verified findings confirmed; ${liveFields().filter(needsReview).length} flagged left for individual review`);
  toast(`${ok.length} source-verified findings confirmed. Flagged ones still need a look.`);
}
async function signReport() {
  if (S.running) return toast("Finish the exam first.");
  if (!S.fields.size) return toast("Nothing to sign yet.");
  if (S.signed) return verifySeal();
  const flagged = liveFields().filter(needsReview), pending = liveFields().filter(f => f.status === "pending");
  if (flagged.length || pending.length) {
    const f = flagged[0] || pending[0]; select(f.key, false);
    return toast(`${flagged.length + pending.length} finding${flagged.length + pending.length > 1 ? "s" : ""} must be confirmed or rejected before signing (Enter / X). Selected: ${f.label}.`);
  }
  liveFields().filter(f => f.status === "verified").forEach(f => { f.status = "confirmed"; renderField(f); });
  await S.chain.p;
  const when = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  S.signed = { when, chain: S.chain.head, n: liveFields().length, events: S.chain.n, seal: "" };
  S.signed.seal = await sha256(sealPayload());
  log("report.signed", `seal ${S.signed.seal.slice(0, 16)}… over ${S.signed.n} findings + chain head ${S.signed.chain.slice(0, 12)}…`);
  document.body.classList.add("sealed"); $("#sign").innerHTML = SEAL_ICON + "Logged"; $("#sign").classList.add("done");
  markVisitSigned();
  toggleReport(true); renderReport(); renderTally();
  setTimeout(() => $("#report-body .seal")?.scrollIntoView({ block: "center", behavior: SMOOTH }), 120);
  toast(`Signed and logged to chart ${chartId} · visit ${visitNo()}. It opens with this chart at the next follow-up.`);
}
async function verifySeal() {
  if (!S.signed) return toast("Not signed yet.");
  const ok = (await sha256(sealPayload())) === S.signed.seal;
  log("log.verified", ok ? "report, findings and chain match the logged hash" : "MISMATCH", ok ? "" : "conf");
  toast(ok ? `Logged visit verified: ${S.signed.seal.slice(0, 16)}… still matches the report, its ${S.signed.n} findings and the audit chain.` : "Mismatch: something changed after the visit was logged.");
}
const SEAL_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l1.6 1.2 2-.1.6 1.9 1.6 1.2-.6 1.9.6 1.9-1.6 1.2-.6 1.9-2-.1L8 14.5l-1.6-1.2-2 .1-.6-1.9-1.6-1.2.6-1.9-.6-1.9 1.6-1.2.6-1.9 2 .1z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.6 8.1l1.6 1.6 3.2-3.3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;

// ---------- benchmark: the engine scored against hand-labelled answer keys, live in the browser ----------
function openBench() {
  document.querySelector(".overlay.bench")?.remove();
  const o = document.createElement("div"); o.className = "overlay bench";
  o.innerHTML = `<div class="bn-card" role="dialog" aria-label="Benchmark">
    <div class="bn-h"><div><h2>Extraction benchmark</h2><p>rules-v2 · runs here, in your browser, on every click · scored against hand-labelled answer keys</p></div><button class="btn sm ghost sq bn-x" aria-label="Close">×</button></div>
    <table class="bn-t"><thead><tr><th>Exam script</th><th>Expected</th><th>Correct</th><th>Precision</th><th>Recall</th><th>Corrections</th><th>Contradictions</th><th>Time / exam</th></tr></thead><tbody id="bn-rows"></tbody></table>
    <div class="bn-p"><b>Robustness probes</b><span>the same facts, said the way people talk or Chrome transcribes them</span><div id="bn-probes"></div></div>
    <div class="bn-tot" id="bn-tot">Running…</div>
  </div>`;
  document.body.appendChild(o);
  const close = () => o.remove(); o.onclick = e => { if (e.target === o) close(); }; o.querySelector(".bn-x").onclick = close;
  const names = Object.keys(GOLD); let n = 0, T = { tp: 0, total: 0, wrong: 0, extra: 0, ms: 0, pass: 0 };
  const pct = (a, b) => b ? (a / b * 100).toFixed(1).replace(/\.0$/, "") + "%" : "–";
  const step = () => {
    if (n < names.length) {
      const k = names[n++], g = GOLD[k], lines = SCENARIOS[k].lines;
      const t0 = performance.now(); let r; const REPS = 40; for (let i = 0; i < REPS; i++) r = scoreRun(lines, g.fields, Extractor); const ms = (performance.now() - t0) / REPS;
      T.tp += r.tp; T.total += r.total; T.wrong += r.wrong.length; T.extra += r.extra.length; T.ms += ms;
      const prec = r.tp / Math.max(1, r.tp + r.wrong.length + r.extra.length);
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><b>${esc(SCENARIOS[k].title)}</b><span>${lines.length} turns</span></td><td>${r.total}</td><td>${r.tp}</td><td class="${prec === 1 ? "ok" : "bad"}">${pct(r.tp, r.tp + r.wrong.length + r.extra.length)}</td><td class="${r.tp === r.total ? "ok" : "bad"}">${pct(r.tp, r.total)}</td><td class="${r.corr === g.corrections ? "ok" : "bad"}">${r.corr} / ${g.corrections}</td><td class="${r.conf === g.conflicts ? "ok" : "bad"}">${r.conf} / ${g.conflicts}</td><td>${ms.toFixed(2)} ms</td>`;
      $("#bn-rows").appendChild(tr);
      if (r.miss.length || r.wrong.length || r.extra.length) tr.title = `missed: ${r.miss.join(", ")} · wrong: ${r.wrong.join(", ")} · extra: ${r.extra.join(", ")}`;
      return setTimeout(step, 160);
    }
    const box = $("#bn-probes");
    PROBES.forEach((pr, i) => setTimeout(() => {
      const r = scoreRun(pr.lines, pr.expect, Extractor), pass = !r.miss.length && !r.wrong.length && (pr.conflicts == null || r.conf === pr.conflicts);
      if (pass) T.pass++;
      const c = document.createElement("span"); c.className = "bn-c " + (pass ? "ok" : "bad"); c.textContent = (pass ? "✓ " : "✗ ") + pr.name;
      c.dataset.tip = pr.lines.map(([sp, t]) => `${sp === "physician" ? "DR" : "PT"}: ${t}`).join("  ·  "); box.appendChild(c);
      if (i === PROBES.length - 1) {
        const prec = T.tp / Math.max(1, T.tp + T.wrong + T.extra);
        $("#bn-tot").innerHTML = `<b>${T.tp}/${T.total}</b> findings correct · <b>${(prec * 100).toFixed(1).replace(/\.0$/, "")}%</b> precision · <b>${(T.tp / T.total * 100).toFixed(1).replace(/\.0$/, "")}%</b> recall · <b>${T.pass}/${PROBES.length}</b> probes · <b>${(T.ms / names.length).toFixed(2)} ms</b> per exam, on-device<span>Same answer keys run in CI (node tests/extract.test.js). A small, hand-labelled synthetic set: it proves the pipeline, not clinical accuracy at scale.</span>`;
        log("benchmark.run", `${T.tp}/${T.total} findings · ${T.pass}/${PROBES.length} probes · ${(T.ms / names.length).toFixed(2)} ms/exam`);
      }
    }, 60 * i));
  };
  setTimeout(step, 200);
}

// ---------- guided tour: event-driven captions for presenting (P) ----------
let tour = null;
const TOUR = [
  { sel: ".hm-top", t: "The physician's workspace", b: "What a physician sees each morning: today's visits, anything waiting for a signature, open flags, and what's connected (mic, phone, speech-to-text, EHR export, gestures). Synthetic practice data; documentation only, no medical advice.", go: () => showHome(true) },
  { sel: ".modes", t: "An exam, documented as it happens", b: "Starting today's first visit. Exam Room listens, places every finding in a structured QME note, and links each one to the second it was said.", go: () => { showHome(false); const id = loadCharts().find(c => c.id === chartId)?.scenario === "lumbar" ? chartId : pickChartFor("lumbar"); openChart(id, () => playDemo()); }, wait: "field.candidate" },
  { sel: "#note", t: "Findings place themselves", b: "Each finding travels from the sentence that produced it into its section. Order doesn't matter; meaning does. Dashed chips are what a complete lumbar exam still needs.", wait: "context.set" },
  { sel: ".tpanel", t: "It follows the conversation", b: "When the doctor asks about pain, dates or prior injuries, the next answer is read in that light, so “a seven” or “nope” lands in the right place.", wait: "field.corrected" },
  { sel: "#sec-rom", t: "“40… actually 45”", b: "Spoken corrections are applied, the old value stays visible for the record, and the field is flagged for the physician.", wait: "conflict.flagged" },
  { sel: "#sec-history", t: "A contradiction, caught", b: "Denied a prior back injury, then described one from 2019. Flagged for the physician; software never resolves it. That matters for apportionment.", wait: "summary.opened" },
  { sel: ".sm-card", t: "What comes back from every exam", b: "Placed, verified, complete, cited, and where it hands off next: impairment-rating inputs and report drafting.", leave: () => document.querySelector(".overlay.sum")?.remove() },
  { sel: "#cov", t: "What's missing, before the patient leaves", b: "It knows what a complete lumbar exam includes. Two rotations were never measured, so it says so now, not in a supplemental report weeks later.", go: () => { $("#covpop").hidden = false; renderCovPop(); }, leave: () => { $("#covpop").hidden = true; } },
  { sel: ".timeline", t: "Time travel", b: "Every change is an event, so the note can be rebuilt as it stood at any second. Useful when a deposition asks what was known, and when.", go: () => sweepReplay(), leave: () => { tour && (tour.sweep = false); setReplay(null); } },
  { sel: ".gsheet", t: "Every finding, traced to its source", b: "Hover anything: a line back to the exact sentence. Amber for corrections, red for the contradiction.", go: () => openGraph(), leave: () => { $("#graph").hidden = true; } },
  { sel: "#drawer", t: "Tamper-evident by construction", b: "Every event is SHA-256 chained to the one before it. Editing a single entry after the fact breaks the chain, and verification shows exactly where.", go: () => { if (!$("#drawer").classList.contains("open")) toggleDrawer(); setTimeout(() => $("#tamper").click(), 700); }, leave: () => { if ($("#drawer").classList.contains("open")) toggleDrawer(); } },
  { sel: ".bn-card", t: "Measured, not claimed", b: "The engine re-scores itself against hand-labelled answer keys and real-speech variations, right here in the browser.", go: () => openBench(), leave: () => document.querySelector(".overlay.bench")?.remove() },
  { sel: "#rpanel", t: "A draft that cites itself", b: "Template prose from verified findings only, a citation on every phrase. Impression, impairment, causation and apportionment stay blank for the physician.", go: () => toggleReport(true) },
  { sel: "#sign", t: "Reviewed, signed, logged to the chart", b: "The physician confirms the findings and resolves the flagged correction, then signs. The visit is logged to the patient's chart, so it opens there at the next follow-up.", go: async () => { confirmVerified(); await sleep(900); for (const f of liveFields().filter(needsReview)) { select(f.key, false); await sleep(700); f.status = "confirmed"; f.review = []; renderField(f); log("field.confirmed", f.label); } await sleep(500); signReport(); } },
  { sel: ".pt-card", t: "Logged to the chart, ready for the follow-up", b: "Each patient has a chart with a generated synthetic ID. Signed visits are logged there; the next follow-up opens the same chart and compares measured findings with the last visit. Search and sort to find any chart.", go: () => openPortal(), leave: () => document.querySelector(".overlay.portal")?.remove() },
  { sel: "#handsbtn", t: "Hands-free while gloved", b: "Optional on-device hand tracking. Hold a closed fist to pause recording for privacy, point left or right so an unsided measurement gets the right side (flagged for review), thumb up or down to confirm or reject. Press W to try it." },
  { sel: null, t: "Exam Room", b: "The exam step of a medical-legal evaluation, done so that every line can be traced back to its source. Thank you.", last: true },
];
function sweepReplay() {
  if (!S.turns.length) return; tour.sweep = true;
  const end = Math.max(...S.turns.map(t => t.t1)), t0 = performance.now(), D = 3800;
  const f = () => { if (!tour?.sweep) return; const k = Math.min(1, (performance.now() - t0) / D); setReplay(Math.max(0.5, end * (0.08 + 0.92 * k))); if (k < 1) requestAnimationFrame(f); else setTimeout(() => tour?.sweep && setReplay(end * 0.45), 600); };
  requestAnimationFrame(f);
}
function tourShow() {
  const st = TOUR[tour.i];
  $$(".spot").forEach(e => e.classList.remove("spot"));
  setTimeout(() => { const tgt = st.sel && document.querySelector(st.sel); if (tgt && tour && TOUR[tour.i] === st) tgt.classList.add("spot"); }, 120);
  const c = $("#tourcard");
  c.hidden = false;
  c.innerHTML = `<div class="tc-n">${String(tour.i + 1).padStart(2, "0")} / ${TOUR.length}<span class="tc-bar"><i style="width:${(tour.i + 1) / TOUR.length * 100}%"></i></span></div><h3>${esc(st.t)}</h3><p>${esc(st.b)}</p>
    <div class="tc-a">${st.wait ? `<span class="tc-w"><i></i>advances when it happens live</span><button class="btn sm ghost" id="tc-skip">Skip →</button>` : st.last ? `<button class="btn sm primary" id="tc-end">Finish</button>` : `<button class="btn sm primary" id="tc-next">Next →</button>`}<button class="btn sm ghost" id="tc-x">End tour</button></div>`;
  c.classList.remove("in"); void c.offsetWidth; c.classList.add("in");
  $("#tc-next") && ($("#tc-next").onclick = tourNext); $("#tc-skip") && ($("#tc-skip").onclick = tourNext);
  $("#tc-end") && ($("#tc-end").onclick = tourEnd); $("#tc-x").onclick = tourEnd;
  tour.wait = st.wait || null;
  log("tour.step", `${tour.i + 1}. ${st.t}`);
  st.go?.();
}
function tourNext() { if (!tour) return; TOUR[tour.i].leave?.(); if (tour.i >= TOUR.length - 1) return tourEnd(); tour.i++; tourShow(); }
function tourStart() { if (S.running) return toast("Stop the current session first."); tour = { i: 0, wait: null }; document.body.classList.add("touring"); tourShow(); }
function tourEnd() { if (!tour) return; TOUR[tour.i].leave?.(); tour = null; $("#tourcard").hidden = true; $$(".spot").forEach(e => e.classList.remove("spot")); document.body.classList.remove("touring"); }

// =====================================================================
// Physician workspace (home): today's schedule, signature queue, practice stats, connections
// =====================================================================
function showHome(on) {
  const h = $("#home"); if (!h) return;
  if (on && S.running) return toast("Finish the current session first.");
  h.hidden = !on; document.body.classList.toggle("at-home", on);
  $("#homebtn").classList.toggle("on", on);
  if (on) { renderHome(); log("home.opened", "physician workspace"); }
}
async function micState() { try { return (await navigator.permissions.query({ name: "microphone" })).state; } catch { return "unknown"; } }
async function renderHome() {
  const charts = loadCharts(), all = loadSessions(), today = new Date().toDateString();
  const t = new Date(), hr = t.getHours(), greet = hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  const drafts = all.filter(x => !x.signed), logged = all.filter(x => x.signed);
  const weekAgo = Date.now() - 7 * 864e5, wk = logged.filter(x => Date.parse(x.signed.when) > weekAgo).length;
  const flags = charts.reduce((n, c) => { const l = visitsOf(c.id)[0]; return n + (l && !l.signed ? (l.stats.conflicts || 0) + (l.stats.review || 0) : 0); }, 0);
  const slots = ["9:00", "10:30", "1:00", "2:30", "4:00", "5:15"];
  const sched = charts.slice(0, 6).map((c, i) => { const v = visitsOf(c.id), doneToday = v.find(x => new Date(x.when).toDateString() === today);
    return { c, time: slots[i], type: v.length ? `Follow-up · visit ${v.length + (doneToday ? 0 : 1)}` : "Initial evaluation", done: doneToday }; });
  const mic = await micState();
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const conn = [
    ["This laptop · microphone", mic === "granted" ? "Allowed" : mic === "denied" ? "Blocked" : "Asks on first use", mic === "granted" ? "ok" : mic === "denied" ? "bad" : "", "Records the exam here; audio stays on this device for click-to-replay."],
    ["Phone recorder", "Same link", "", "Open this page on your phone: it switches to a recorder layout. Phone ↔ laptop sync needs the hosted backend (roadmap)."],
    ["Speech → text", "Prototype", "", "Chrome's built-in speech recognition (cloud; synthetic data only). Production: on-device Whisper."],
    ["EHR hand-off", "Export ready", "ok", "FHIR R4 Bundle: Observation · DocumentReference · Provenance, with the audit-chain head."],
    ["Gesture control", hands.on ? "On" : "Off", hands.on ? "ok" : "", "Hands-free while gloved: hold a closed fist to pause recording for privacy, point left or right to set the side, thumb up or down to confirm or reject. On-device hand tracking.", "gest"],
    ["Storage", `${all.length} visit${all.length === 1 ? "" : "s"} · this browser`, "", "Charts and visits live in this browser only. Synthetic IDs; no names or identifiers."],
  ];
  $("#home").innerHTML = `<div class="hm">
    <div class="hm-top"><div><div class="hm-date">${t.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div><h2>${greet}, Dr. Ruiz</h2><p>Fictional examiner · synthetic practice data · documentation only, no medical advice</p></div>
      <div class="hm-acts"><button class="btn accent-tour" id="hm-tour">Guided tour <kbd>P</kbd></button><button class="btn" id="hm-charts">Patient charts <kbd>C</kbd></button><button class="btn primary" id="hm-exam">Open exam room</button></div></div>
    <div class="hm-stats">
      <div><b>${sched.filter(x => !x.done).length}</b><span>Visits left today</span></div>
      <div><b>${drafts.length}</b><span>Awaiting signature</span></div>
      <div><b class="${flags ? "w" : ""}">${flags}</b><span>Open flags</span></div>
      <div><b>${wk}</b><span>Logged this week</span></div>
      <div><b>${charts.length}</b><span>Charts</span></div>
    </div>
    <div class="hm-grid">
      <div class="hm-col">
        <section class="hm-card"><div class="hm-h"><b>Today</b><span>synthetic schedule</span></div>
          ${sched.map(x => `<div class="ap${x.done ? " done" : ""}"><span class="ap-t">${x.time}</span><span class="ap-m"><b>${esc(x.c.id)} · ${esc(SCENARIOS[x.c.scenario].title)}</b><em>${x.type}</em></span>
            ${x.done ? `<span class="pill ok">Done ✓</span>` : `<button class="btn sm" data-start="${x.c.id}">Start visit</button>`}</div>`).join("")}</section>
        <section class="hm-card"><div class="hm-h"><b>Waiting for your signature</b><span>${drafts.length} draft${drafts.length === 1 ? "" : "s"}</span></div>
          ${drafts.length ? drafts.slice(0, 5).map(x => `<button class="sq" data-sid="${x.id}"><span><b>${esc(chartOf(x))} · visit ${x.visit || "–"}</b><em>${esc(SCENARIOS[x.scenario].title)} · ${ago(x.when)} · ${x.stats.fields} findings · ${x.stats.pct}%${x.stats.conflicts ? ` · ${x.stats.conflicts} conflict` : ""}</em></span><span class="sq-o">Review & sign →</span></button>`).join("")
            : `<div class="hm-empty">Nothing waiting. Every visit is signed and logged.</div>`}</section>
      </div>
      <div class="hm-col">
        <section class="hm-card"><div class="hm-h"><b>Connections</b><span>what's hooked up</span></div>
          ${conn.map(([n, st, cls, d, act]) => `<div class="cn"><div class="cn-h"><b>${n}</b><em class="pill ${cls}">${st}</em></div><p>${d}</p>${act === "gest" ? `<button class="btn sm" id="hm-gest">${hands.on ? "Turn off" : "Try gesture control"}</button>` : ""}</div>`).join("")}</section>
        <section class="hm-card hm-how"><div class="hm-h"><b>How a visit works</b></div>
          <ol><li>Start the visit from today's schedule or a chart.</li><li>Examine and talk normally; findings place themselves, with sources.</li><li>Review what's flagged; confirm by click, key, voice or gesture.</li><li>Sign &amp; log. The next follow-up opens the same chart.</li></ol></section>
      </div>
    </div></div>`;
  $("#hm-exam").onclick = () => showHome(false);
  $("#hm-charts").onclick = openPortal;
  $("#hm-tour").onclick = tourStart;
  $("#hm-gest").onclick = () => { toggleHands(); setTimeout(renderHome, 300); };
  $$("#home [data-start]").forEach(b => b.onclick = () => openChart(b.dataset.start));
  $$("#home [data-sid]").forEach(b => b.onclick = () => { restoreSession(b.dataset.sid); setTimeout(() => toggleReport(true), 900); });
}

// =====================================================================
// Hands-free: on-device hand tracking (MediaPipe Hand Landmarker, loaded only when switched on)
// Uses during an exam (gloved hands, patient on the table):
//   closed fist held ~1 s      -> privacy pause / resume recording (deliberate; an open hand is neutral)
//   index finger pointing L/R  -> set the side for the next unsided measurements (flagged for review)
//   thumb up / thumb down      -> confirm / reject the selected finding
//   open-hand swipe            -> next / previous finding;  pinch -> replay the source
// =====================================================================
const hands = { on: false, video: null, lm: null, raf: 0, last: 0, hist: [], cool: 0, stream: null };
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
async function toggleHands() {
  if (hands.on) return stopHands();
  const box = $("#handbox"); box.hidden = false; $("#hand-st").textContent = "Loading hand model…";
  try {
    hands.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: "user" } });
    hands.video = $("#hand-v"); hands.video.srcObject = hands.stream; await hands.video.play();
    if (!hands.lm) {
      const vision = await import(/* webpackIgnore: true */ MP + "/vision_bundle.mjs");
      const fs = await vision.FilesetResolver.forVisionTasks(MP + "/wasm");
      const opts = d => ({ baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", delegate: d }, runningMode: "VIDEO", numHands: 1, minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.5 });
      try { hands.lm = await vision.HandLandmarker.createFromOptions(fs, opts("GPU")); } catch { hands.lm = await vision.HandLandmarker.createFromOptions(fs, opts("CPU")); }
    }
    hands.on = true; $("#handsbtn").classList.add("on"); $("#hand-st").textContent = "Show your hand";
    log("gestures.on", "on-device hand tracking (MediaPipe Hand Landmarker, 21 points per hand)");
    toast("Gesture control on. Hold a fist: privacy pause. Point left or right: set the side. Thumb up or down: confirm or reject. Open hand: swipe.");
    loopHands();
  } catch (e) {
    stopHands(); toast("Gesture control needs a camera and an internet connection for the hand model.");
    log("gestures.error", String(e && e.message || e), "conf");
  }
}
function stopHands() {
  hands.on = false; cancelAnimationFrame(hands.raf);
  hands.stream?.getTracks().forEach(t => t.stop()); hands.stream = null;
  $("#handbox").hidden = true; $("#handsbtn").classList.remove("on");
  log("gestures.off", "camera released");
}
const H = { WRIST: 0, T_TIP: 4, T_IP: 3, I_MCP: 5, I_PIP: 6, I_TIP: 8, M_PIP: 10, M_TIP: 12, R_PIP: 14, R_TIP: 16, P_PIP: 18, P_TIP: 20 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function classifyHand(L) {
  const w = L[H.WRIST], scale = dist(w, L[9]) || 1;
  const ext = (tip, pip) => dist(L[tip], w) > dist(L[pip], w) * 1.12;
  const fingers = [ext(H.I_TIP, H.I_PIP), ext(H.M_TIP, H.M_PIP), ext(H.R_TIP, H.R_PIP), ext(H.P_TIP, H.P_PIP)];
  const curled = fingers.filter(x => !x).length, thumbOut = dist(L[H.T_TIP], L[H.I_MCP]) / scale > 0.75;
  if (dist(L[H.T_TIP], L[H.I_TIP]) / scale < 0.28 && fingers[1]) return "pinch";
  if (curled >= 4 && thumbOut) { const dy = (L[H.T_TIP].y - L[H.I_MCP].y) / scale; if (dy < -0.45) return "up"; if (dy > 0.45) return "down"; }
  if (fingers[0] && !fingers[1] && !fingers[2] && !fingers[3]) {
    const dx = ((1 - L[H.I_TIP].x) - (1 - L[H.I_MCP].x)) / scale, dy = (L[H.I_TIP].y - L[H.I_MCP].y) / scale;
    if (Math.abs(dx) > 0.55 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? "point-left" : "point-right";
  }
  if (curled >= 4 && !thumbOut) return "fist";
  if (curled === 0) return "open";
  return "other";
}
const GESTURE_LABEL = { up: "Confirmed", down: "Rejected", next: "Next finding", prev: "Previous finding", pinch: "Replaying source",
  pause: "Recording paused", resume: "Recording resumed", "point-left": "Side set: left", "point-right": "Side set: right", "side-clear": "Side cleared" };
function fireGesture(g) {
  const label = GESTURE_LABEL[g];
  $("#hand-g").textContent = label; $("#hand-g").classList.remove("pop"); void $("#hand-g").offsetWidth; $("#hand-g").classList.add("pop");
  log("gesture." + g, label);
  if (g === "pause" || g === "resume") return S.running ? setPrivacy(g === "pause", "fist gesture") : gestureHint("Privacy pause works during an exam. Start one first.");
  if (g === "point-left" || g === "point-right" || g === "side-clear") return setSideHint(g === "side-clear" ? null : g.slice(6), "pointing gesture");
  if (!S.fields.size && g !== "point-left" && g !== "point-right") return gestureHint("Recognized. Run an exam first: it acts on the findings in the note.");
  if (!S.selected && g !== "next" && g !== "prev") { move(1); return gestureHint("Selected the first finding. Repeat the gesture to act on it."); }
  ({ up: () => S.selected && setStatus("confirmed"), down: () => S.selected && setStatus("rejected"), next: () => move(1), prev: () => move(-1), pinch: () => S.selected && playSource(S.fields.get(S.selected)) })[g]();
}
function gestureHint(m) { $("#hand-st").textContent = m; toast(m); }
// ---------- privacy pause: nothing is transcribed or kept while paused ----------
function setPrivacy(on, via) {
  if (!S.running) return toast("Privacy pause works during a session (it pauses recording and transcription).");
  if (!!S.paused === on) return;
  S.paused = on; document.body.classList.toggle("paused", on);
  try { on ? speechSynthesis.pause() : speechSynthesis.resume(); } catch {}
  const m = document.createElement("div"); m.className = "pmark" + (on ? " on" : "");
  m.innerHTML = `<span>${on ? "Recording paused by the physician (privacy)" : "Recording resumed"}</span><em>${fmt(now())}${via ? " · " + esc(via) : ""}</em>`;
  T().appendChild(m); if (nearBottom()) T().scrollTop = T().scrollHeight;
  setListen(on ? "paused" : (S.mode === "live" || S.micActive ? "listening" : "playing"));
  log(on ? "privacy.paused" : "privacy.resumed", `${via || "manual"} · nothing is transcribed or stored while paused`);
  toast(on ? "Paused. Nothing is transcribed or kept until you resume (same gesture, or Ctrl+K)." : "Recording resumed.");
}
// ---------- side from pointing: applies to unsided measurements; always flagged ----------
function setSideHint(side, via) {
  S.extractor.sideHint = side;
  const c = $("#sidechip"); c.hidden = !side; if (side) c.textContent = `Side: ${side}`;
  c.dataset.tip = side ? `Next measurements without a spoken side use “${side}”. Spoken sides always win; each use is flagged for review. Point the same way again to clear.` : "";
  log(side ? "side.set" : "side.cleared", `${side || "none"}${via ? " · " + via : ""}`);
  if (side) toast(`Side set to ${side} for unsided measurements (flagged for review). Point again to clear.`);
}
function loopHands() {
  if (!hands.on) return;
  hands.raf = requestAnimationFrame(loopHands);
  const v = hands.video; if (!v || v.readyState < 2) return;
  const t = performance.now(); if (t - hands.last < 50) return; hands.last = t;
  const r = hands.lm.detectForVideo(v, t), cv = $("#hand-c"), g = cv.getContext("2d");
  cv.width = 320; cv.height = 240; g.clearRect(0, 0, 320, 240);
  const L = r.landmarks?.[0];
  if (!L) { $("#hand-st").textContent = "Show your hand"; hands.hist = []; return; }
  // skeleton overlay (mirrored to match the preview)
  const P = p => [(1 - p.x) * 320, p.y * 240], E = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  g.strokeStyle = "#0070f3"; g.lineWidth = 2.5; g.beginPath(); for (const [a, b] of E) { const [x1, y1] = P(L[a]), [x2, y2] = P(L[b]); g.moveTo(x1, y1); g.lineTo(x2, y2); } g.stroke();
  g.fillStyle = "#fff"; for (const p of L) { const [x, y] = P(p); g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); g.strokeStyle = "#0070f3"; g.lineWidth = 1.5; g.stroke(); }
  const pose = classifyHand(L);
  $("#hand-st").textContent = { up: "Thumb up: hold to confirm", down: "Thumb down: hold to reject", pinch: "Pinch: hold to replay", fist: S.paused ? "Fist: hold to resume" : "Fist: hold to pause recording", open: "Open hand: swipe to move", "point-left": "Pointing left: hold to set side", "point-right": "Pointing right: hold to set side", other: "Hand found" }[pose];
  if (t < hands.cool) return;
  // swipe: an open hand moving fast across the frame (mirrored: moving right on screen = next)
  hands.hist.push({ t, x: 1 - L[0].x }); hands.hist = hands.hist.filter(h => t - h.t < 350);
  const h0 = hands.hist[0], dx = hands.hist.length > 3 ? hands.hist.at(-1).x - h0.x : 0;
  let fired = null;
  const NEED = { up: 450, down: 450, pinch: 450, "point-left": 650, "point-right": 650, fist: 1100 };
  if (pose === "open" && hands.hist.length > 3 && Math.abs(dx) > 0.18) { fired = dx > 0 ? "next" : "prev"; hands.hold = null; }
  else if (NEED[pose]) {
    hands.hold = hands.hold?.p === pose ? hands.hold : { p: pose, t };
    const k = Math.min(1, (t - hands.hold.t) / NEED[pose]); $("#hand-p").style.width = (k * 100).toFixed(0) + "%";
    if (k >= 1) fired = pose === "fist" ? (S.paused ? "resume" : "pause") : pose.startsWith("point") && S.extractor.sideHint === pose.slice(6) ? "side-clear" : pose;
  }
  else { hands.hold = null; $("#hand-p").style.width = "0%"; }
  if (fired) { fireGesture(fired); hands.cool = t + (fired === "pause" || fired === "resume" ? 1800 : 1100); hands.hist = []; hands.hold = null; $("#hand-p").style.width = "0%"; }
}

function reset() {
  try { speechSynthesis.cancel(); } catch {}
  S.running = false; S = fresh(); bars = []; peeked = null;
  $("#transcript").innerHTML = ""; $("#log").innerHTML = ""; $("#tl-turns").innerHTML = ""; $("#tl-ticks").innerHTML = "";
  $("#filterbar").hidden = true; $("#jump").hidden = true; $("#prompt").hidden = true; $("#replaybar").hidden = true; $("#playhead").hidden = true; $("#covpop").hidden = true;
  T().classList.remove("replaying"); closeInspector(); document.body.classList.remove("paused"); $("#sidechip").hidden = true; $("#priorchip").hidden = true; setTimeout(renderChartChip, 0); document.querySelector(".overlay.sum")?.remove(); $("#rail").innerHTML = "";
  document.body.classList.remove("sealed"); $("#sign").innerHTML = SEAL_ICON + "Sign &amp; log"; $("#sign").classList.remove("done");
  $$(".pipe .stg b").forEach(b => b.textContent = "–"); $("#pipe-route").textContent = "Waiting for speech…"; $("#hstat-t").textContent = "Ready · waiting for speech"; $("#chip-auto").classList.add("active");
  $$("#bodymap .ping").forEach(e => e.classList.remove("ping"));
  buildNote(); renderStats(); renderTally(); renderBody(); renderTimeline(); if (reportOpen) renderReport();
  refresh();
}
function showHint() {
  const sc = SCENARIOS[scenario], list = visitsOf(chartId);
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  $("#transcript").innerHTML = `<div class="hint v9">
    <div class="h-eyebrow">${esc(sc.title)} · chart <b>${esc(chartId)}</b> · <button class="linkbtn" id="hintCharts">all charts (C)</button></div>
    <p class="lead">${list.length ? `Follow-up · visit ${list.length + 1}` : "Start an exam"}</p>
    <div class="modecards">
      <button class="mc" data-go="play"><span class="mc-i">▶</span><b>Play demo</b><span>Scripted exam with two voices. Watch the note write itself.</span></button>
      <button class="mc hero" data-go="rp"><span class="mc-i">◉</span><b>Be the patient</b><span>The doctor's voice asks; you answer into the mic, in your own words.</span></button>
      <button class="mc" data-go="live"><span class="mc-i">●</span><b>Live mic</b><span>Dictate a free exam. Speakers are inferred; say “Exam Room, …” for commands.</span></button>
    </div>
    <button class="tourbtn" id="hintTour"><span>★</span> Guided tour <em>the whole story in ~3 minutes</em><kbd>P</kbd></button>
    ${list.length ? `<div class="recent"><div class="rc-h">Visits in ${esc(chartId)} <span>logged in this browser · click to reopen</span></div>
      ${list.slice(0, 5).map(x => `<button class="rc" data-sid="${x.id}"><span class="rc-t"><b>Visit ${x.visit || "–"}</b><em>${esc({ demo: "Demo", roleplay: "Role-play", live: "Live mic", restored: "Rebuilt" }[x.mode] || x.mode)} · ${ago(x.when)}</em></span><span class="rc-s">${x.stats.fields} findings · ${x.stats.pct}%${x.stats.conflicts ? ` · <i>${x.stats.conflicts} conflict</i>` : ""}${x.signed ? " · ✓ logged" : " · draft"}</span></button>`).join("")}</div>` : ""}
    <p class="keys"><kbd>Ctrl</kbd><kbd>K</kbd> command bar · <kbd>?</kbd> all shortcuts</p></div>`;
}
// ---------- saved sessions: transcripts persist locally; the note is rebuilt from them on demand ----------
const SKEY = "er-sessions", CKEY = "er-charts", CURKEY = "er-current-chart";
// Synthetic charts only: IDs are generated, never typed in, and no names or real identifiers are stored.
const DEFAULT_CHART = { lumbar: "SYN-0417", shoulder: "SYN-0522", knee: "SYN-0638" };
function loadCharts() {
  let c = []; try { c = JSON.parse(localStorage.getItem(CKEY) || "[]"); } catch {}
  for (const [sc, id] of Object.entries(DEFAULT_CHART)) if (!c.find(x => x.id === id)) c.push({ id, scenario: sc, created: "2026-12-01T09:00:00.000Z" });
  return c;
}
function saveCharts(c) { try { localStorage.setItem(CKEY, JSON.stringify(c)); } catch {} }
const chartOf = x => x.chartId || DEFAULT_CHART[x.scenario];
const visitsOf = id => loadSessions().filter(x => chartOf(x) === id).sort((a, b) => b.id - a.id);
function visitNo() { const v = visitsOf(chartId); if (S.savedId) { const r = v.find(x => x.id === S.savedId); if (r) return r.visit || v.length - v.indexOf(r); } return v.length + 1; }
function pickChartFor(sc) {
  const cs = loadCharts().filter(c => c.scenario === sc);
  cs.sort((a, b) => ((visitsOf(b.id)[0]?.id) || 0) - ((visitsOf(a.id)[0]?.id) || 0));
  return (cs[0] || {}).id || DEFAULT_CHART[sc];
}
let chartId = (() => { try { return localStorage.getItem(CURKEY); } catch { return null; } })();
function setChartId(id) { chartId = id; try { localStorage.setItem(CURKEY, id); } catch {} renderChartChip(); }
function openChart(id, then) {
  const ch = loadCharts().find(x => x.id === id); if (!ch || S.running) return;
  showHome(false);
  setChartId(id);
  if (ch.scenario !== scenario) setScenario(ch.scenario); else { reset(); showHint(); }
  log("chart.opened", `${id} · ${visitsOf(id).length} prior visit(s)`);
  then?.();
}
function renderChartChip() {
  const c = $("#chartchip"); if (!c || !chartId) return;
  const n = visitNo();
  c.innerHTML = `<b>${esc(chartId)}</b> · Visit ${n}${n > 1 ? " · follow-up" : ""}`;
  c.dataset.tip = `Synthetic chart ${chartId}: ${visitsOf(chartId).length} logged visit(s). Click to open the charts portal (C).`;
}
function markVisitSigned() {
  const all = loadSessions(), r = all.find(x => x.id === S.savedId); if (!r) return;
  r.signed = { when: new Date().toISOString(), hash: S.signed.seal };
  try { localStorage.setItem(SKEY, JSON.stringify(all)); } catch {}
  log("chart.logged", `${chartId} visit ${r.visit || "?"} signed and logged`);
}
function newChart(sc) {
  const c = loadCharts(); let id;
  do { id = "SYN-" + String(1000 + Math.floor(Math.random() * 9000)); } while (c.find(x => x.id === id));
  c.push({ id, scenario: sc, created: new Date().toISOString() }); saveCharts(c);
  log("chart.created", `${id} · ${SCENARIOS[sc].title} (synthetic)`);
  return id;
}
// measured findings that differ between two logged visits (free-text history excluded)
function visitDelta(a, b) {
  if (!a || !b) return null;
  const fa = scoreRun(a.turns.map(([sp, t]) => [sp, t]), {}, Extractor).fields, fb = scoreRun(b.turns.map(([sp, t]) => [sp, t]), {}, Extractor).fields;
  return [...fa.keys()].filter(k => !k.startsWith("hx:") && fb.has(k) && String(fa.get(k)) !== String(fb.get(k))).length;
}

// ---------- charts portal: find a chart, see its visits, start a follow-up ----------
let portalSort = "last", portalQ = "", portalSel = null, visitOrder = "new";
function openPortal() {
  document.querySelector(".overlay.portal")?.remove();
  portalSel = portalSel || chartId;
  const o = document.createElement("div"); o.className = "overlay portal";
  o.innerHTML = `<div class="pt-card" role="dialog" aria-label="Patient charts">
    <div class="pt-h"><div><h2>Patient charts</h2><p>Synthetic charts only · IDs are generated, no names or real identifiers are stored · Exam Room documents what was said and gives no medical advice</p></div><button class="btn sm ghost sq pt-x" aria-label="Close">×</button></div>
    <div class="pt-tools"><div class="pt-search"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/></svg><input id="pt-q" placeholder="Find a chart by ID or exam type…" value="${esc(portalQ)}" autocomplete="off"></div>
      <label class="pt-sort">Sort <select id="pt-sort"><option value="last">Last visit</option><option value="id">Chart ID</option><option value="visits">Most visits</option><option value="flags">Open flags</option></select></label>
      <span class="pt-new"><select id="pt-newsc">${Object.entries(SCENARIOS).map(([k, v]) => `<option value="${k}"${k === scenario ? " selected" : ""}>${v.title}</option>`).join("")}</select><button class="btn sm" id="pt-newbtn">+ New chart</button></span></div>
    <div class="pt-body"><div class="pt-list" id="pt-list"></div><div class="pt-detail" id="pt-detail"></div></div>
  </div>`;
  document.body.appendChild(o);
  $("#pt-sort").value = portalSort;
  const close = () => o.remove(); o.onclick = e => { if (e.target === o) close(); }; o.querySelector(".pt-x").onclick = close;
  $("#pt-q").oninput = e => { portalQ = e.target.value; renderPortal(); };
  $("#pt-sort").onchange = e => { portalSort = e.target.value; renderPortal(); };
  $("#pt-newbtn").onclick = () => { portalSel = newChart($("#pt-newsc").value); renderPortal(); toast(`Chart ${portalSel} created (synthetic). Start its first visit from the right.`); };
  renderPortal(); $("#pt-q").focus();
  log("portal.opened", `${loadCharts().length} charts`);
}
function renderPortal() {
  const q = portalQ.toLowerCase().trim();
  let rows = loadCharts().map(c => { const v = visitsOf(c.id), last = v[0]; return { c, v, last, flags: last ? (last.stats.conflicts || 0) + (last.stats.review || 0) : 0 }; })
    .filter(r => !q || r.c.id.toLowerCase().includes(q) || SCENARIOS[r.c.scenario].title.toLowerCase().includes(q));
  const by = { last: (a, b) => (b.last?.id || 0) - (a.last?.id || 0), id: (a, b) => a.c.id.localeCompare(b.c.id), visits: (a, b) => b.v.length - a.v.length, flags: (a, b) => b.flags - a.flags }[portalSort];
  rows.sort(by);
  if (!rows.find(r => r.c.id === portalSel)) portalSel = rows[0]?.c.id || null;
  const when = iso => iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
  $("#pt-list").innerHTML = `<div class="ptr ptr-h"><span>Chart</span><span>Exam</span><span class="n">Visits</span><span>Last visit</span><span class="n">Complete</span><span>Status</span></div>` +
    (rows.length ? rows.map(r => `<button class="ptr${r.c.id === portalSel ? " on" : ""}" data-id="${r.c.id}"><span class="id">${esc(r.c.id)}${r.c.id === chartId ? `<i>current</i>` : ""}</span><span>${esc(SCENARIOS[r.c.scenario].title)}</span><span class="n">${r.v.length}</span><span>${when(r.last?.when)}</span><span class="n">${r.last ? r.last.stats.pct + "%" : "—"}</span>
      <span>${!r.last ? `<em class="pill">New</em>` : r.last.signed ? `<em class="pill ok">Logged</em>` : `<em class="pill dr">Draft</em>`}${r.flags ? `<em class="pill fl">${r.flags} flag${r.flags > 1 ? "s" : ""}</em>` : ""}</span></button>`).join("")
      : `<div class="pt-empty">No chart matches “${esc(portalQ)}”.</div>`);
  $$("#pt-list .ptr[data-id]").forEach(b => b.onclick = () => { portalSel = b.dataset.id; renderPortal(); });
  const r = rows.find(x => x.c.id === portalSel); const D = $("#pt-detail");
  if (!r) { D.innerHTML = ""; return; }
  const vs = visitOrder === "new" ? r.v : [...r.v].reverse();
  D.innerHTML = `<div class="pd-h"><div><span class="pd-id">${esc(r.c.id)}</span><h3>${esc(SCENARIOS[r.c.scenario].title)}</h3><p>Synthetic chart · created ${when(r.c.created)} · ${r.v.length} logged visit${r.v.length === 1 ? "" : "s"}</p></div></div>
    <div class="pd-start"><b>${r.v.length ? `Start follow-up · visit ${r.v.length + 1}` : "Start first visit"}</b><span>Opens this chart; findings are compared with its previous visit.</span>
      <div class="pd-btns"><button class="btn sm" data-go="play">▶ Play demo</button><button class="btn sm primary" data-go="rp">◉ Be the patient</button><button class="btn sm" data-go="live">● Live mic</button></div></div>
    <div class="pd-vh"><b>Visits</b><button class="pd-ord" id="pd-ord">${visitOrder === "new" ? "Newest first ↓" : "Oldest first ↑"}</button></div>
    ${vs.length ? vs.map(x => { const i = r.v.indexOf(x), n = x.visit || r.v.length - i, prev = r.v[i + 1], dl = visitDelta(x, prev);
      return `<button class="pv" data-sid="${x.id}"><span class="pv-n">Visit ${n}</span><span class="pv-m"><b>${when(x.when)}</b><em>${esc({ demo: "Demo", roleplay: "Role-play", live: "Live mic", restored: "Rebuilt" }[x.mode] || x.mode)} · ${x.stats.fields} findings · ${x.stats.pct}% complete${x.stats.conflicts ? ` · ${x.stats.conflicts} conflict` : ""}${dl != null ? ` · ${dl ? dl + " changed vs visit " + (n - 1) : "no change vs visit " + (n - 1)}` : ""}</em></span>
        <span class="pv-s">${x.signed ? `<em class="pill ok">Logged ✓</em>` : `<em class="pill dr">Draft</em>`}<span class="pv-o">Open →</span></span></button>`; }).join("")
      : `<div class="pt-empty">No visits yet. Start the first one above.</div>`}`;
  D.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { const go = b.dataset.go, id = r.c.id; document.querySelector(".overlay.portal")?.remove(); openChart(id, () => ({ play: playDemo, rp: playRoleplay, live: toggleLive })[go]()); });
  D.querySelectorAll(".pv").forEach(b => b.onclick = () => { document.querySelector(".overlay.portal")?.remove(); restoreSession(b.dataset.sid); });
  $("#pd-ord").onclick = () => { visitOrder = visitOrder === "new" ? "old" : "new"; renderPortal(); };
}
function loadSessions() { try { return JSON.parse(localStorage.getItem(SKEY) || "[]"); } catch { return []; } }
function saveSession() {
  if (!S.fields.size || S.mode === "restored") return;
  const cv = S.cov || { pct: 0 };
  const rec = { id: Date.now(), chartId, visit: visitsOf(chartId).length + 1, scenario, mode: S.mode, when: new Date().toISOString(), dur: Math.max(...S.turns.map(t => t.t1)),
    turns: S.turns.map(t => [t.speaker, t.text, +t.t0.toFixed(2), +t.t1.toFixed(2)]),
    stats: { fields: liveFields().length, pct: cv.pct, conflicts: S.conflicts.length, review: liveFields().filter(needsReview).length } };
  try { localStorage.setItem(SKEY, JSON.stringify([rec, ...loadSessions()].slice(0, 60))); } catch {}
  S.savedId = rec.id; loadPrior(); renderChartChip();
  log("session.saved", `${rec.turns.length} turns kept locally (transcript only; the note is derived)`);
}
// ---------- longitudinal: compare with the previous saved exam of the same type ----------
function loadPrior() {
  const all = visitsOf(chartId), i = all.findIndex(x => x.id === S.savedId);
  const prev = all.slice(i < 0 ? 0 : i + 1).find(x => x.id !== S.savedId);
  if (!prev) { S.prior = null; return; }
  const fields = scoreRun(prev.turns.map(([sp, t]) => [sp, t]), {}, Extractor).fields;
  const changes = [];
  const comparable = k => !k.startsWith("hx:"); // free-text history wording is not a measurement
  for (const f of liveFields()) if (comparable(f.key) && fields.has(f.key) && String(fields.get(f.key)) !== String(f.value)) changes.push({ key: f.key, was: fields.get(f.key), now: f.value });
  S.prior = { when: prev.when, fields, changes };
  log("compare.prior", `vs exam from ${new Date(prev.when).toLocaleTimeString()}: ${changes.length} finding${changes.length === 1 ? "" : "s"} changed`);
  for (const f of S.fields.values()) renderField(f);
  renderPriorChip(); if (reportOpen) renderReport();
}
function renderPriorChip() {
  const c = $("#priorchip"); if (!S.prior) { c.hidden = true; return; }
  const m = Math.round((Date.now() - Date.parse(S.prior.when)) / 60000);
  c.hidden = false; c.textContent = `vs. previous visit (${m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"}) · ${S.prior.changes.length} changed`;
  c.dataset.tip = S.prior.changes.length ? S.prior.changes.map(x => `${S.fields.get(x.key)?.label}: ${x.was} → ${x.now}`).join(" · ") : "No measured value differs from the prior exam of this type";
}
function priorDelta(f) {
  if (!S.prior || !S.prior.fields.has(f.key) || f.key.startsWith("hx:")) return "";
  const was = S.prior.fields.get(f.key); if (String(was) === String(f.value)) return `<span class="pd same" data-tip="Same as the prior exam">= prior</span>`;
  if (f.unit === "°") { const dlt = +f.value - +was, better = f.ref ? Math.abs(f.ref - +f.value) < Math.abs(f.ref - +was) : dlt > 0;
    return `<span class="pd ${better ? "up" : "down"}" data-tip="Prior exam: ${was}°">${dlt > 0 ? "▲" : "▼"} ${Math.abs(dlt)}° vs prior</span>`; }
  return `<span class="pd chg" data-tip="Value at the prior exam of this type">prior ${esc(String(was))}</span>`;
}
function restoreSession(id) {
  const x = loadSessions().find(v => v.id === +id); if (!x || S.running) return;
  showHome(false);
  setChartId(chartOf(x));
  if (x.scenario !== scenario) setScenario(x.scenario); else reset();
  S.mode = "restored"; S.start = performance.now() - x.dur * 1000;
  const t0 = performance.now();
  for (const [sp, text, a, b] of x.turns) { const tn = newTurn(sp, a); setTurnText(tn, text); finishTurn(tn, b); }
  const ms = performance.now() - t0;
  log("session.restored", `${x.turns.length} turns re-extracted in ${ms.toFixed(1)} ms`);
  S.savedId = x.id; renderChartChip(); setTimeout(loadPrior, 400);
  setTimeout(() => { renderTimeline(); toast(`Rebuilt from the saved transcript: ${x.turns.length} turns re-extracted in ${ms.toFixed(1)} ms. Same input, same note.`); }, 600);
}

document.addEventListener("click", e => {
  if (e.target.closest("#hintTour")) return tourStart();
  if (e.target.closest("#hintCharts, #chartchip")) return openPortal();
  const g = e.target.closest(".mc")?.dataset.go; if (g) return ({ play: playDemo, rp: playRoleplay, live: toggleLive })[g]();
  const sid = e.target.closest(".rc")?.dataset.sid; if (sid) restoreSession(sid);
});
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2800); }
function setTheme(th) { document.documentElement.dataset.theme = th; try { localStorage.setItem("er-theme", th); } catch {} readColors(); }

// ---------- tooltips (one floating element; works inside scroll areas) ----------
const tip = $("#tip");
document.addEventListener("mouseover", e => {
  const t = e.target.closest?.("[data-tip]");
  if (!t) return tip.classList.remove("show");
  tip.textContent = t.dataset.tip; tip.classList.add("show");
  const r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
  tip.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + "px";
});
document.addEventListener("scroll", () => tip.classList.remove("show"), true);

// ---------- wiring ----------
$("#play").onclick = () => (S.running && S.mode === "demo") ? stopDemo() : playDemo();
$("#live").onclick = toggleLive;
$("#rp").onclick = () => { if (S.running && S.mode === "roleplay") { S.running = false; S.answerDone?.(); try { speechSynthesis.cancel(); } catch {} } else playRoleplay(); };
$("#nextBtn").onclick = () => S.answerDone?.();
$("#chip-auto").onclick = () => { S.autoSpeaker = !S.autoSpeaker; $("#chip-auto").classList.toggle("active", S.autoSpeaker); };
$("#export").onclick = e => { e.stopPropagation(); $("#exportMenu").hidden = !$("#exportMenu").hidden; };
$("#ex-json").onclick = () => { $("#exportMenu").hidden = true; exportNote(); };
$("#ex-fhir").onclick = () => { $("#exportMenu").hidden = true; exportFHIR(); };
$("#ex-audit").onclick = () => { $("#exportMenu").hidden = true; exportAudit(); };
$("#cov").onclick = e => { e.stopPropagation(); const p = $("#covpop"); p.hidden = !p.hidden; if (!p.hidden) { renderCovPop(); log("intelligence.opened", `${S.cov.pct}% complete`); } };
document.addEventListener("click", e => { if (!e.target.closest("#covpop")) $("#covpop").hidden = true; if (!e.target.closest("#exportMenu")) $("#exportMenu").hidden = true; });
$("#graphbtn").onclick = openGraph;
$("#homebtn").onclick = () => showHome($("#home").hidden);
$(".brand").onclick = () => showHome(true);
$("#handsbtn").onclick = toggleHands;
$("#hand-x").onclick = stopHands;
$("#chartsbtn").onclick = openPortal;
$("#note").addEventListener("scroll", () => { $(".npanel").classList.toggle("compact", $("#note").scrollTop > 60); requestAnimationFrame(placeInspector); }, { passive: true });
addEventListener("resize", placeInspector);
document.addEventListener("mousedown", e => { if (!$("#insp").hidden && !e.target.closest("#insp, .field, .route, .tick, .cite, .cl, .kb, .gf")) closeInspector(); });
addEventListener("beforeprint", () => { renderReport(); document.body.classList.add("printing"); });
addEventListener("afterprint", () => document.body.classList.remove("printing"));
$("#printBtn").onclick = () => { renderReport(); log("report.printed", S.signed ? "logged report" : "draft report"); window.print(); };
$("#sign").innerHTML = SEAL_ICON + "Sign &amp; log"; $("#sign").onclick = signReport;
$("#confirmAll").onclick = confirmVerified;
$("#benchBtn").onclick = openBench;
$("#kbtn").onclick = openKbar;
$("#kb-q").addEventListener("input", () => { kbSel = 0; kbRender(); });
$("#kb-q").addEventListener("keydown", e => {
  if (e.key === "ArrowDown") { e.preventDefault(); kbSel = Math.min(kbItems.length - 1, kbSel + 1); kbRender(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); kbSel = Math.max(0, kbSel - 1); kbRender(); }
  else if (e.key === "Enter") { e.preventDefault(); kbRun(kbSel); }
  else if (e.key === "Escape") { e.preventDefault(); closeKbar(); }
});
$("#kb-list").addEventListener("click", e => { const b = e.target.closest(".kb-i"); if (b) kbRun(+b.dataset.n); });
$("#kbar").addEventListener("click", e => { if (e.target.id === "kbar") closeKbar(); });
$("#closeGraph").onclick = () => { $("#graph").hidden = true; };
$("#gbody").addEventListener("mouseover", graphHover);
$("#gbody").addEventListener("mouseleave", () => { $("#gbody").classList.remove("focus"); $$("#gbody .on").forEach(x => x.classList.remove("on")); });
$("#gbody").addEventListener("click", e => { const k = e.target.closest(".gf")?.dataset.k; if (k) { $("#graph").hidden = true; select(k, true); } });
addEventListener("resize", drawGraph);
$("#verifyChain").onclick = async () => { const v = await verifyChain(); toast(v.ok ? `Audit chain intact: ${v.n} events, head ${v.head.slice(0, 12)}…` : `Chain broken at event #${v.at}`); log("audit.verified", v.ok ? `${v.n} events intact` : `broken at #${v.at}`, v.ok ? "" : "conf"); };
$("#tamper").onclick = async () => {
  await S.chain.p; const n = S.chain.entries.length; if (n < 3) return toast("Run an exam first.");
  const at = Math.floor(n / 2), v = await verifyChain(at), e = S.chain.entries[at];
  toast(v.ok ? "Unexpected: tampering not detected" : `Tampering detected: editing event #${at} (${e.kind}) breaks every hash after it.`);
  log("audit.tamper_test", `edited #${at} in a copy → detected at #${v.at}; original chain untouched`, "conf");
};
let scrubbing = false;
const tlTime = e => { const r = $(".tl-track").getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (S.tlDur || 1); };
$(".tl-track").addEventListener("mousedown", e => { if (e.target.closest(".tick") || S.running || !S.turns.length) return; scrubbing = true; setReplay(tlTime(e)); e.preventDefault(); });
addEventListener("mousemove", e => { if (scrubbing) setReplay(tlTime(e)); });
addEventListener("mouseup", () => { if (scrubbing) { scrubbing = false; if (S.replayT != null) log("replay.seek", `note rebuilt as of ${fmt(S.replayT)}`); } });
$("#report").onclick = () => toggleReport();
$("#closeReport").onclick = () => toggleReport(false);
$("#copy").onclick = copyReport;
const toggleDrawer = () => { $("#drawer").classList.toggle("open"); $("#dc").classList.toggle("on", $("#drawer").classList.contains("open")); };
$("#dc").onclick = toggleDrawer;
const toggleHelp = force => { $("#help").hidden = !(force ?? $("#help").hidden); };
$("#helpbtn").onclick = () => toggleHelp();
$("#help").onclick = e => { if (e.target.id === "help") toggleHelp(false); };
const voiceLabel = () => { $("#voice").classList.toggle("off", !voiceOn); $("#voice").dataset.tip = voiceOn ? "Voice on: the demo speaks (click to mute)" : "Voice off: the demo types silently"; };
$("#voice").onclick = () => { voiceOn = !voiceOn; voiceLabel(); if (!voiceOn) try { speechSynthesis.cancel(); } catch {} };
$("#chip-doc").onclick = () => setSpeakerChip("physician", true);
$("#chip-pat").onclick = () => setSpeakerChip("patient", true);
$$("#scen button").forEach(b => b.onclick = () => setScenario(b.dataset.sc));
$("#jump").onclick = () => { T().scrollTop = T().scrollHeight; $("#jump").hidden = true; };
T().addEventListener("scroll", () => { if (nearBottom()) $("#jump").hidden = true; });
$("#bodymap").innerHTML = bodySVG("front") + bodySVG("back");
$("#bodymap").addEventListener("click", e => {
  const p = e.target.closest("[data-part]")?.dataset.part; if (!p) return;
  if (!e.target.closest(".lit") && S.filter !== p) return toast(`No findings for the ${PART_NAME(p).toLowerCase()} yet.`);
  setFilter(p);
});
const rb = $("#report-body");
rb.addEventListener("mouseover", e => { const k = e.target.closest(".cl")?.dataset.k; if (k !== peeked?.key) { unpeek(); if (k) peek(k); } });
rb.addEventListener("mouseleave", unpeek);
rb.addEventListener("click", e => { const k = e.target.closest(".cite")?.dataset.k; if (k) { unpeek(); select(k, true); } });
addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); $("#kbar").hidden ? openKbar() : closeKbar(); return; }
  if (e.key === "/" && e.target.tagName !== "INPUT" && $("#kbar").hidden) { e.preventDefault(); openKbar(); return; }
  if (tour && (e.key === "ArrowRight" || e.key === "PageDown")) { e.preventDefault(); if (!TOUR[tour.i].wait) tourNext(); return; }
  if (e.key === "Escape" && tour && !document.querySelector(".overlay.sum, .overlay.bench") && $("#graph").hidden) { tourEnd(); return; }
  if (e.key === "Escape" && document.querySelector(".overlay.portal")) { document.querySelector(".overlay.portal").remove(); return; }
  if (e.key === "Escape" && document.querySelector(".overlay.bench")) { document.querySelector(".overlay.bench").remove(); return; }
  if (e.key === "Escape" && document.querySelector(".overlay.sum")) { document.querySelector(".overlay.sum").remove(); return; }
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === "Escape" && !$("#insp").hidden) { closeInspector(); return; }
  if (k === "Escape") { if (!$("#graph").hidden) $("#graph").hidden = true; else if (!$("#covpop").hidden) $("#covpop").hidden = true; else if (S.replayT != null) setReplay(null); else if (!$("#help").hidden) toggleHelp(false); else if (S.filter) setFilter(null); else if ($("#drawer").classList.contains("open")) toggleDrawer(); else if (reportOpen) toggleReport(false); }
  else if (k === "?") toggleHelp();
  else if (!$("#help").hidden) return;
  else if ((k === "n" || k === "N") && S.answerDone) S.answerDone();
  else if (k === "Tab") { e.preventDefault(); setSpeakerChip(S.speaker === "physician" ? "patient" : "physician", true); toast(`Speaker: ${S.speaker === "physician" ? "Physician" : "Patient"}`); }
  else if (k === "d" || k === "D") toggleDrawer();
  else if (k === "g" || k === "G") toggleReport();
  else if (k === "v" || k === "V") { if ($("#graph").hidden) openGraph(); else $("#graph").hidden = true; }
  else if (k === "i" || k === "I") $("#cov").click();
  else if (k === "s" || k === "S") openSummary();
  else if (k === "c" || k === "C") openPortal();
  else if (k === "h" || k === "H") showHome($("#home").hidden);
  else if (k === "w" || k === "W") toggleHands();
  else if (k === "p" || k === "P") { tour ? tourEnd() : tourStart(); }
  else if (k === "b" || k === "B") openBench();
  else if (k === "t" || k === "T") setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  else if (k === "j" || k === "ArrowDown") { e.preventDefault(); move(1); }
  else if (k === "k" || k === "ArrowUp") { e.preventDefault(); move(-1); }
  else if (k === "Enter" && e.shiftKey) { e.preventDefault(); confirmVerified(); }
  else if (k === "Enter") { e.preventDefault(); setStatus("confirmed"); }
  else if (k === "x" || k === "X") setStatus("rejected");
  else if (k === " " && S.selected) { e.preventDefault(); playSource(S.fields.get(S.selected)); }
});

// ---------- boot ----------
{ const ch = loadCharts().find(c => c.id === chartId);
  if (!ch) chartId = pickChartFor(scenario);
  else if (!params.get("scenario")) scenario = ch.scenario;
  else if (ch.scenario !== scenario) chartId = pickChartFor(scenario);
  try { localStorage.setItem(CURKEY, chartId); } catch {} }
let savedTheme = null; try { savedTheme = localStorage.getItem("er-theme"); } catch {}
setTheme(params.get("theme") || savedTheme || "light");
$("#doc-date").textContent = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
voiceLabel();
$$("#scen button").forEach(b => b.classList.toggle("on", b.dataset.sc === scenario));
$("#doc-title").textContent = SCENARIOS[scenario].title;
renderChartChip();
buildNote(); renderStats(); renderTally(); renderBody(); renderTimeline(); showHint(); setListen("idle"); refresh();
if (reportOpen) toggleReport(true);
if (params.has("autoplay")) setTimeout(playDemo, 300);
else if (![...params.keys()].length) showHome(true);
window.__S = () => S;
})();
