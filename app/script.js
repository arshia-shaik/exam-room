// Synthetic demo exams (fictional people, no real patient data).
// Each scenario plants exactly one spoken correction and one history contradiction.
const SCENARIOS = {
  lumbar: { title: "Lumbar spine", short: "Lumbar", lines: [
    ["physician","Good morning. I'm Dr. Ruiz, and I'll be doing your evaluation today. Can you tell me how the injury happened?"],
    ["patient","I was lifting a sixty pound box off a pallet at work and felt a pop in my lower back, with pain going down my left leg."],
    ["physician","And what date was that?"],
    ["patient","March fourteenth, twenty twenty five."],
    ["physician","Have you had any prior injuries to your back?"],
    ["patient","No, never. I've never hurt my back before."],
    ["physician","How would you rate your pain today?"],
    ["patient","About a six out of ten. It gets to an eight at night."],
    ["physician","Are you working right now?"],
    ["patient","Modified duty. No lifting over twenty pounds."],
    ["physician","Okay, let's examine you. Gait is antalgic, favoring the left."],
    ["physician","Lumbar flexion forty degrees. Actually, make that forty five degrees."],
    ["physician","Extension fifteen degrees. Left lateral bending twenty degrees. Right lateral bending twenty five degrees."],
    ["physician","Straight leg raise is positive on the left at forty degrees, negative on the right."],
    ["patient","That one really pulls down my leg."],
    ["physician","Left EHL strength four plus out of five. Right EHL five out of five."],
    ["physician","Patellar reflexes two plus and symmetric. Left Achilles reflex one plus. Right Achilles reflex two plus."],
    ["physician","Decreased sensation over the lateral left calf."],
    ["patient","Oh, I should mention, back in twenty nineteen I strained my back at my old job, but it got better with therapy."],
    ["physician","Thank you, that's helpful. That completes the exam."],
  ]},
  shoulder: { title: "Right shoulder", short: "Shoulder", lines: [
    ["physician","Good morning. I'm Dr. Ruiz, and I'll be doing your evaluation today. This is about your right shoulder. How did the injury happen?"],
    ["patient","I was reaching overhead to stack boxes on a high shelf at work, and I felt a pop in my right shoulder."],
    ["physician","What date was that?"],
    ["patient","June third, twenty twenty five."],
    ["physician","Any problems with that shoulder before this?"],
    ["patient","No, nothing before this."],
    ["physician","How is the pain today?"],
    ["patient","Around a five out of ten. It goes to a seven when I reach overhead."],
    ["physician","Are you working?"],
    ["patient","Light duty. No lifting over fifteen pounds, and nothing overhead."],
    ["physician","Let's take a look. Right shoulder flexion one hundred forty degrees."],
    ["physician","Abduction ninety degrees. Sorry, make that one hundred degrees."],
    ["physician","External rotation sixty degrees. Internal rotation forty five degrees."],
    ["physician","Left shoulder flexion one hundred eighty degrees, abduction one hundred eighty degrees."],
    ["physician","Hawkins test is positive on the right. Neer test is positive on the right."],
    ["patient","Yes, that hurts right at the top."],
    ["physician","Right deltoid strength four out of five. Left deltoid five out of five. Right grip strength four plus out of five."],
    ["physician","Biceps reflexes two plus and symmetric. Sensation is intact in both arms."],
    ["patient","Oh, I should say, in twenty sixteen I dislocated my right shoulder playing football, but it healed fine."],
    ["physician","Thank you. That completes the exam."],
  ]},
  knee: { title: "Left knee", short: "Knee", lines: [
    ["physician","Good afternoon, I'm Dr. Ruiz. We're here about your left knee. Tell me what happened."],
    ["patient","I slipped on a wet floor in the warehouse at work and twisted my left knee."],
    ["physician","When was that?"],
    ["patient","January ninth, twenty twenty five."],
    ["physician","Any injuries to that knee before?"],
    ["patient","No, never had any knee problems before."],
    ["physician","Pain level today?"],
    ["patient","Maybe a four out of ten. It gets up to a seven on the stairs."],
    ["physician","Are you working?"],
    ["patient","I'm off work right now."],
    ["physician","Okay. Gait is antalgic, favoring the left. There is mild effusion of the left knee."],
    ["physician","Left knee flexion one hundred degrees. Scratch that, one hundred ten degrees."],
    ["physician","Extension zero degrees. Right knee flexion one hundred thirty five degrees."],
    ["physician","McMurray test is positive on the left. Lachman is negative on the left."],
    ["patient","That clicking is what I feel on the stairs."],
    ["physician","Left quadriceps strength four plus out of five. Right quadriceps five out of five."],
    ["physician","Patellar reflexes two plus and symmetric. Sensation is intact."],
    ["patient","Oh, I should mention, back in twenty eighteen I tore my left meniscus playing soccer, and had it scoped."],
    ["physician","Thank you, that's helpful. That completes the exam."],
  ]},
};
const DEMO_SCRIPT = SCENARIOS.lumbar.lines;

// Hand-labelled answer keys: every finding a correct scribe should produce from each script, with the
// planted correction applied. "~text" means the value must start with that text (free-text history).
const GOLD = {
  lumbar: { fields: { "hx:mechanism": "~Lifting a sixty pound box", "hx:doi": "March 14, 2025", "hx:prior": "Denies prior back injury",
    "hx:prior2": "2019: strained back at a previous job, resolved (per patient)", "pain:now": "6/10", "pain:worst": "8/10",
    "work:status": "Modified duty", "work:lift": "No lifting over 20 lb", "gait": "Antalgic, favoring left",
    "rom:lumbar:flexion:-": 45, "rom:lumbar:extension:-": 15, "rom:lumbar:lateral bending:left": 20, "rom:lumbar:lateral bending:right": 25,
    "slr:left": "Positive at 40°", "slr:right": "Negative", "str:ehl:left": "4+/5", "str:ehl:right": "5/5",
    "ref:patellar:both": "2+, symmetric", "ref:achilles:left": "1+", "ref:achilles:right": "2+", "sen:lateral left calf": "Decreased" },
    corrections: 1, conflicts: 1 },
  shoulder: { fields: { "hx:mechanism": "~Reaching overhead", "hx:doi": "June 3, 2025", "hx:prior": "Denies prior shoulder injury",
    "hx:prior2": "2016: dislocated right shoulder playing football, resolved (per patient)", "pain:now": "5/10", "pain:worst": "7/10",
    "work:status": "Light duty", "work:lift": "No lifting over 15 lb",
    "rom:shoulder:flexion:right": 140, "rom:shoulder:abduction:right": 100, "rom:shoulder:external rotation:right": 60, "rom:shoulder:internal rotation:right": 45,
    "rom:shoulder:flexion:left": 180, "rom:shoulder:abduction:left": 180, "st:hawkins:right": "Positive", "st:neer:right": "Positive",
    "str:deltoid:right": "4/5", "str:deltoid:left": "5/5", "str:grip:right": "4+/5", "ref:biceps:both": "2+, symmetric", "sen:general": "Intact" },
    corrections: 1, conflicts: 1 },
  knee: { fields: { "hx:mechanism": "~I slipped on a wet floor", "hx:doi": "January 9, 2025", "hx:prior": "Denies prior knee injury",
    "hx:prior2": "2018: tore left meniscus playing soccer (per patient)", "pain:now": "4/10", "pain:worst": "7/10", "work:status": "Off work",
    "gait": "Antalgic, favoring left", "obs:effusion:left": "Mild", "rom:knee:flexion:left": 110, "rom:knee:extension:left": 0, "rom:knee:flexion:right": 135,
    "st:mcmurray:left": "Positive", "st:lachman:left": "Negative", "str:quadriceps:left": "4+/5", "str:quadriceps:right": "5/5",
    "ref:patellar:both": "2+, symmetric", "sen:general": "Intact" },
    corrections: 1, conflicts: 1 },
};

// Robustness probes: the same facts said the way people actually talk (or the way Chrome transcribes them).
const PROBES = [
  { name: "“4 over 5” (dictation)", lines: [["physician", "Left EHL 4 over 5."]], expect: { "str:ehl:left": "4/5" } },
  { name: "“four over five” (words)", lines: [["physician", "Right EHL four over five."]], expect: { "str:ehl:right": "4/5" } },
  { name: "“4+/5” (symbols)", lines: [["physician", "Left deltoid 4+/5."]], expect: { "str:deltoid:left": "4+/5" } },
  { name: "“2+” reflexes", lines: [["physician", "Patellar reflexes 2+ and symmetric."]], expect: { "ref:patellar:both": "2+, symmetric" } },
  { name: "“S.L.R.” acronym", lines: [["physician", "S.L.R. negative on the left."]], expect: { "slr:left": "Negative" } },
  { name: "degree sign + “make that”", lines: [["physician", "Right knee flexion 120°."], ["physician", "Make that 125."]], expect: { "rom:knee:flexion:right": 125 } },
  { name: "“scratch that, 110”", lines: [["physician", "Left knee flexion 100 degrees. Scratch that, 110 degrees."]], expect: { "rom:knee:flexion:left": 110 } },
  { name: "“strike that” retracts", lines: [["physician", "Gait is normal."], ["physician", "Strike that."]], expect: { "gait": null } },
  { name: "bare “a seven” after pain question", lines: [["physician", "How would you rate your pain today?"], ["patient", "Probably like a seven."]], expect: { "pain:now": "7/10" } },
  { name: "“the fourteenth of March”", lines: [["physician", "When did this happen?"], ["patient", "It was the fourteenth of March, twenty twenty five."]], expect: { "hx:doi": "March 14, 2025" } },
  { name: "“Nope” after prior-injury question", lines: [["physician", "Any injuries to your back before this?"], ["patient", "Nope."]], expect: { "hx:prior": "Denies prior back injury" } },
  { name: "“can't lift more than 25”", lines: [["physician", "Are you working right now?"], ["patient", "Yeah, light duty. I can't lift more than twenty five pounds."]], expect: { "work:status": "Light duty", "work:lift": "No lifting over 25 lb" } },
  { name: "story without keywords (context)", lines: [["physician", "Can you tell me how the injury happened?"], ["patient", "So I was carrying groceries up the stairs and my back just gave out."]], expect: { "hx:mechanism": "~Carrying groceries" } },
  { name: "contradiction in reverse order", lines: [["patient", "I actually hurt my back in twenty nineteen."], ["physician", "Any prior back problems?"], ["patient", "No, never."]], expect: { "hx:prior2": "2019: hurt back (per patient)", "hx:prior": "Denies prior back injury" }, conflicts: 1 },
  { name: "past injury ≠ current mechanism", lines: [["patient", "I hurt my back in 2018 lifting at work."]], expect: { "hx:mechanism": null } },
  { name: "number without pain question ignored", lines: [["physician", "Lumbar flexion 45 degrees."], ["patient", "I have two kids."]], expect: { "pain:now": null } },
];

// Run the extractor over a script and score it against expectations. Shared by the tests and the in-app benchmark.
function scoreRun(lines, expect, ExtractorClass) {
  const x = new ExtractorClass(), F = new Map(); let corr = 0, conf = 0;
  lines.forEach(([speaker, text], i) => {
    for (const a of x.process({ id: i, speaker, text, t0: i, t1: i + 1 })) {
      if (a.type === "field") F.set(a.field.key, a.field.value);
      if (a.type === "correction" && F.has(a.fieldKey)) { F.set(a.fieldKey, a.newValue); corr++; }
      if (a.type === "retract") { F.delete(a.fieldKey); corr++; }
      if (a.type === "conflict") conf++;
    }
  });
  const ok = (want, got) => typeof want === "string" && want.startsWith("~") ? typeof got === "string" && got.startsWith(want.slice(1)) : got === want;
  let tp = 0; const miss = [], wrong = [];
  for (const [k, want] of Object.entries(expect)) {
    if (want === null) { if (F.has(k)) wrong.push(k); else tp++; continue; }
    if (!F.has(k)) miss.push(k); else if (ok(want, F.get(k))) tp++; else wrong.push(k);
  }
  const extra = [...F.keys()].filter(k => !(k in expect));
  return { tp, miss, wrong, extra, total: Object.keys(expect).length, produced: F.size, corr, conf, fields: F };
}
if (typeof module !== "undefined") module.exports = { DEMO_SCRIPT, SCENARIOS, GOLD, PROBES, scoreRun };
