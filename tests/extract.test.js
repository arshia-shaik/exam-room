// Run: node tests/extract.test.js   (no dependencies)
const assert = require("assert");
const { Extractor, normalize } = require("../app/extract.js");
const { DEMO_SCRIPT } = require("../app/script.js");

function run(lines) {
  const x = new Extractor(), fields = new Map(), events = [];
  lines.forEach(([speaker, text], i) => {
    for (const a of x.process({ id: i, speaker, text, t0: i, t1: i + 1 })) {
      events.push(a);
      if (a.type === "field") fields.set(a.field.key, a.field.value);
      if (a.type === "correction") fields.set(a.fieldKey, a.newValue);
    }
  });
  return { fields, events };
}

// normalizer
assert.strictEqual(normalize("forty five degrees"), "45 degrees");
assert.strictEqual(normalize("twenty twenty five"), "2025");
assert.strictEqual(normalize("back in twenty nineteen"), "back in 2019");
assert.ok(normalize("SLR positive").includes("straight leg raise"));

// demo script: every planted finding is extracted with the right value
const { fields, events } = run(DEMO_SCRIPT);
const expect = {
  "rom:lumbar:flexion:-": 45, "rom:lumbar:extension:-": 15,
  "rom:lumbar:lateral bending:left": 20, "rom:lumbar:lateral bending:right": 25,
  "slr:left": "Positive at 40°", "slr:right": "Negative",
  "str:ehl:left": "4+/5", "str:ehl:right": "5/5",
  "ref:patellar:both": "2+, symmetric", "ref:achilles:left": "1+", "ref:achilles:right": "2+",
  "pain:now": "6/10", "pain:worst": "8/10", "work:lift": "No lifting over 20 lb",
  "hx:doi": "March 14, 2025", "gait": "Antalgic, favoring left",
};
for (const [k, v] of Object.entries(expect)) assert.strictEqual(fields.get(k), v, `field ${k}`);
assert.strictEqual(events.filter(e => e.type === "correction").length, 1, "one correction");
assert.strictEqual(events.filter(e => e.type === "field" && e.field.key === "hx:prior").length, 1, "denial recorded once per turn");
assert.strictEqual(events.filter(e => e.type === "conflict").length, 1, "one contradiction");
assert.ok(!fields.has("hx:mechanism") || !/^No lifting/.test(fields.get("hx:mechanism")), "no false mechanism");

// dictation-style input (what Chrome speech recognition returns)
const live = run([["physician", "Lumbar flexion 45° and extension 10 degrees."], ["physician", "SLR positive on the right at 50 degrees."], ["physician", "Make that 55."]]);
assert.strictEqual(live.fields.get("rom:lumbar:flexion:-"), 45);
assert.strictEqual(live.fields.get("slr:right"), "Positive at 55°", "correction keeps the field format");

// ---------- scenarios: every planted finding, exactly one correction and one contradiction ----------
const { SCENARIOS } = require("../app/script.js");
function full(lines) {
  const x = new Extractor(), fields = new Map(), events = [];
  lines.forEach(([speaker, text], i) => {
    for (const a of x.process({ id: i, speaker, text, t0: i, t1: i + 1 })) {
      events.push(a);
      if (a.type === "field") fields.set(a.field.key, a.field);
      if (a.type === "correction") fields.get(a.fieldKey).value = a.newValue;
    }
  });
  return { fields, events, val: k => fields.get(k)?.value };
}
const scenarioExpect = {
  shoulder: {
    "rom:shoulder:flexion:right": 140, "rom:shoulder:abduction:right": 100,
    "rom:shoulder:external rotation:right": 60, "rom:shoulder:internal rotation:right": 45,
    "rom:shoulder:flexion:left": 180, "rom:shoulder:abduction:left": 180,
    "st:hawkins:right": "Positive", "st:neer:right": "Positive",
    "str:deltoid:right": "4/5", "str:deltoid:left": "5/5", "str:grip:right": "4+/5",
    "ref:biceps:both": "2+, symmetric", "sen:general": "Intact",
    "pain:now": "5/10", "pain:worst": "7/10", "work:status": "Light duty", "work:lift": "No lifting over 15 lb",
    "hx:doi": "June 3, 2025", "hx:prior": "Denies prior shoulder injury",
    "hx:prior2": "2016: dislocated right shoulder playing football, resolved (per patient)",
  },
  knee: {
    "rom:knee:flexion:left": 110, "rom:knee:extension:left": 0, "rom:knee:flexion:right": 135,
    "st:mcmurray:left": "Positive", "st:lachman:left": "Negative",
    "str:quadriceps:left": "4+/5", "str:quadriceps:right": "5/5",
    "ref:patellar:both": "2+, symmetric", "sen:general": "Intact",
    "gait": "Antalgic, favoring left", "obs:effusion:left": "Mild",
    "pain:now": "4/10", "pain:worst": "7/10", "work:status": "Off work",
    "hx:doi": "January 9, 2025", "hx:prior": "Denies prior knee injury",
    "hx:prior2": "2018: tore left meniscus playing soccer (per patient)",
  },
};
for (const [name, exp] of Object.entries(scenarioExpect)) {
  const r = full(SCENARIOS[name].lines);
  for (const [k, v] of Object.entries(exp)) assert.strictEqual(r.val(k), v, `${name}: field ${k}`);
  assert.strictEqual(r.events.filter(e => e.type === "correction").length, 1, `${name}: one correction`);
  assert.strictEqual(r.events.filter(e => e.type === "conflict").length, 1, `${name}: one contradiction`);
  assert.ok(r.fields.has("hx:mechanism"), `${name}: mechanism captured`);
  // no field from a planted demo should be missing its side on a limb
  for (const f of r.fields.values()) if (f.section === "rom") assert.ok(!f.review.includes("Side not stated"), `${name}: ${f.key} has a side`);
}
assert.strictEqual(full(SCENARIOS.lumbar.lines).fields.get("rom:lumbar:flexion:-").review.length, 0, "clean lumbar flexion not flagged");

// ---------- needs review ----------
const nr = full([["physician", "Lumbar flexion 40."], ["physician", "Shoulder abduction 90 degrees."], ["patient", "My left EHL is 5 out of 5."]]);
assert.ok(nr.fields.get("rom:lumbar:flexion:-").review.some(r => /unit/.test(r)), "bare number flagged");
assert.ok(nr.fields.get("rom:shoulder:abduction:-").review.includes("Side not stated"), "ambiguous side flagged");
assert.ok(nr.fields.get("str:ehl:left").review.some(r => /patient/.test(r)), "patient-spoken exam finding flagged");

// ---------- live dictation phrasing (what Chrome speech recognition returns) ----------
const dict = full([
  ["physician", "Left EHL 4 over 5."], ["physician", "Right EHL four over five."], ["physician", "Left deltoid 4+/5."],
  ["physician", "Patellar reflexes 2+ and symmetric."], ["physician", "S.L.R. negative on the left."],
  ["physician", "Right knee flexion 120°."], ["physician", "Make that 125."],
]);
assert.strictEqual(dict.val("str:ehl:left"), "4/5", "'4 over 5'");
assert.strictEqual(dict.val("str:ehl:right"), "4/5", "'four over five'");
assert.strictEqual(dict.val("str:deltoid:left"), "4+/5", "'4+/5'");
assert.strictEqual(dict.val("ref:patellar:both"), "2+, symmetric", "'2+'");
assert.strictEqual(dict.val("slr:left"), "Negative", "'S.L.R.'");
assert.strictEqual(dict.val("rom:knee:flexion:right"), 125, "'make that' after degree sign");
const scratch = full([["physician", "Right shoulder flexion 150 degrees."], ["physician", "Scratch that."]]);
assert.ok(scratch.events.some(e => e.type === "retract" && e.fieldKey === "rom:shoulder:flexion:right"), "'scratch that' retracts last field");
const scratchNum = full([["physician", "Left knee flexion 100 degrees. Scratch that, 110 degrees."]]);
assert.strictEqual(scratchNum.val("rom:knee:flexion:left"), 110, "'scratch that, N' corrects");
const strike = full([["physician", "Gait is normal."], ["physician", "Strike that."]]);
assert.ok(strike.events.some(e => e.type === "retract" && e.fieldKey === "gait"), "'strike that' retracts");

// ---------- dialogue context: natural answers land by the question that was asked ----------
const rp = full([
  ["physician", "Can you tell me how the injury happened?"], ["patient", "So I was carrying groceries up the stairs and my back just gave out."],
  ["physician", "When did this happen?"], ["patient", "It was the fourteenth of March, twenty twenty five."],
  ["physician", "How would you rate your pain today?"], ["patient", "Probably like a seven. A nine at night."],
  ["physician", "Any injuries to your back before this?"], ["patient", "Nope."],
  ["physician", "Are you working right now?"], ["patient", "Yeah, light duty. I can't lift more than twenty five pounds."],
]);
assert.ok(/^Carrying groceries/.test(rp.val("hx:mechanism")), "mechanism from context: " + rp.val("hx:mechanism"));
assert.strictEqual(rp.val("hx:doi"), "March 14, 2025", "'14th of March' date");
assert.strictEqual(rp.val("pain:now"), "7/10", "bare pain number after pain question");
assert.ok(rp.fields.get("pain:now").via, "pain field explains its context");
assert.strictEqual(rp.val("pain:worst"), "9/10", "'a nine at night'");
assert.strictEqual(rp.val("hx:prior"), "Denies prior back injury", "'Nope' after prior question");
assert.strictEqual(rp.val("work:status"), "Light duty");
assert.strictEqual(rp.val("work:lift"), "No lifting over 25 lb", "can't lift more than 25");
assert.ok(rp.events.filter(e => e.type === "context").length >= 5, "context events emitted");
// numbers out of context are not pain
const noctx = full([["physician", "Lumbar flexion 45 degrees."], ["patient", "I have two kids."]]);
assert.ok(!noctx.fields.has("pain:now"), "bare number without pain question is ignored");
// date without year is kept but flagged
const ny = full([["physician", "When was that?"], ["patient", "March 3rd."]]);
assert.strictEqual(ny.val("hx:doi"), "March 3"); assert.ok(ny.fields.get("hx:doi").review.includes("Year not stated"));
// out of order: prior injury volunteered first, denied later -> still a contradiction
const ooo = full([
  ["patient", "I actually hurt my back in twenty nineteen."], ["physician", "Lumbar flexion 50 degrees."],
  ["physician", "Any prior back problems?"], ["patient", "No, never."],
]);
assert.strictEqual(ooo.val("hx:prior2"), "2019: hurt back (per patient)");
assert.strictEqual(ooo.events.filter(e => e.type === "conflict").length, 1, "contradiction detected in reverse order");
assert.strictEqual(ooo.val("rom:lumbar:flexion:-"), 50, "exam finding between history statements");
const past = full([["patient", "I hurt my back in 2018 lifting at work."]]);
assert.ok(!past.fields.has("hx:mechanism"), "a past injury is not the current mechanism");
assert.ok(past.fields.has("hx:prior2"));

// ---------- completeness + asymmetry ----------
const { coverage, asymmetries } = require("../app/extract.js");
const keysOf = r => [...r.fields.values()].map(f => f.key);
const cvL = coverage("lumbar", keysOf(full(SCENARIOS.lumbar.lines)));
assert.deepStrictEqual(cvL.items.filter(i => !i.done).map(i => i.label), ["Left rotation", "Right rotation"], "lumbar demo: only rotation missing");
const cvK = coverage("knee", keysOf(full(SCENARIOS.knee.lines)));
assert.deepStrictEqual(cvK.items.filter(i => !i.done).map(i => i.label), ["Right knee extension"], "knee demo: right extension missing");
const cvS = coverage("shoulder", keysOf(full(SCENARIOS.shoulder.lines)));
assert.deepStrictEqual(cvS.items.filter(i => !i.done).map(i => i.label), ["Left shoulder external rotation", "Left shoulder internal rotation"], "shoulder demo: left rotations missing");
assert.strictEqual(coverage("knee", []).pct, 0);
const asS = asymmetries([...full(SCENARIOS.shoulder.lines).fields.values()]);
assert.ok(asS.some(a => a.what === "shoulder flexion" && a.weaker === "right" && a.pct === 22), "shoulder flexion 140 vs 180");
assert.ok(asS.some(a => a.what === "shoulder abduction" && a.pct === 44), "abduction 100 vs 180 after correction");
assert.ok(asS.some(a => a.kind === "strength" && a.what === "deltoid" && a.weaker === "right"), "deltoid 4/5 vs 5/5");
const asL = asymmetries([...full(SCENARIOS.lumbar.lines).fields.values()]);
assert.ok(asL.some(a => a.what === "lumbar lateral bending" && a.pct === 20), "lateral bending 20 vs 25");
assert.ok(asL.some(a => a.kind === "strength" && a.what === "EHL" && a.weaker === "left"), "EHL 4+/5 vs 5/5");

// ---------- benchmark answer keys (also shown in-app): perfect precision and recall required ----------
const { GOLD, PROBES, scoreRun } = require("../app/script.js");
for (const [name, g] of Object.entries(GOLD)) {
  const r = scoreRun(SCENARIOS[name].lines, g.fields, Extractor);
  assert.deepStrictEqual({ miss: r.miss, wrong: r.wrong, extra: r.extra }, { miss: [], wrong: [], extra: [] }, `gold ${name}`);
  assert.strictEqual(r.corr, g.corrections, `gold ${name} corrections`); assert.strictEqual(r.conf, g.conflicts, `gold ${name} conflicts`);
}
for (const pr of PROBES) {
  const r = scoreRun(pr.lines, pr.expect, Extractor);
  assert.deepStrictEqual({ miss: r.miss, wrong: r.wrong }, { miss: [], wrong: [] }, `probe ${pr.name}`);
  if (pr.conflicts != null) assert.strictEqual(r.conf, pr.conflicts, `probe ${pr.name} conflicts`);
}

// ---------- voice commands ----------
const { parseCommand } = require("../app/extract.js");
assert.strictEqual(parseCommand("Exam Room, what's missing?"), "missing");
assert.strictEqual(parseCommand("Okay exam room confirm all."), "confirm_all");
assert.strictEqual(parseCommand("Exam room, open the report."), "report");
assert.strictEqual(parseCommand("Hey Exam Room, sign the report."), "sign");
assert.strictEqual(parseCommand("Exam room show the summary"), "summary");
assert.strictEqual(parseCommand("Exam room, stop listening."), "stop");
assert.strictEqual(parseCommand("Lumbar flexion 45 degrees."), null, "no wake phrase, no command");
assert.strictEqual(parseCommand("I hurt my back in the exam room."), null, "wake phrase must lead");

// ---------- pointing-gesture side hint ----------
{
  const x = new Extractor(); x.sideHint = "left";
  const acts = x.process({ id: 0, speaker: "physician", text: "Shoulder abduction 90 degrees. Deltoid strength 4 out of 5.", t0: 0, t1: 1 });
  const fs = acts.filter(a => a.type === "field").map(a => a.field);
  const ab = fs.find(f => f.key === "rom:shoulder:abduction:left");
  assert.ok(ab, "gesture side applied to ROM"); assert.ok(ab.review.some(r => /pointing gesture/.test(r)), "gesture side is flagged for review");
  assert.ok(fs.find(f => f.key === "str:deltoid:left"), "gesture side applied to strength");
  const y = new Extractor(); y.sideHint = "left";
  const sp = y.process({ id: 0, speaker: "physician", text: "Right shoulder flexion 150 degrees.", t0: 0, t1: 1 }).find(a => a.type === "field").field;
  assert.strictEqual(sp.key, "rom:shoulder:flexion:right", "spoken side beats the gesture");
  const z = new Extractor(); z.sideHint = "left";
  assert.ok(z.process({ id: 0, speaker: "physician", text: "Lumbar flexion 45 degrees.", t0: 0, t1: 1 }).find(a => a.type === "field").field.key === "rom:lumbar:flexion:-", "no side forced onto spine flexion");
}

console.log("All extractor tests passed.");
