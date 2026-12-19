// Exam Room: rules-based extraction of exam findings from transcript sentences.
// Deterministic and offline. Every field carries the exact evidence text it came from.

const NUM_UNITS = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
const NUM_TENS = {twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const ORD = {first:1,second:2,third:3,fourth:4,fifth:5,sixth:6,seventh:7,eighth:8,ninth:9,tenth:10,eleventh:11,twelfth:12,thirteenth:13,fourteenth:14,fifteenth:15,sixteenth:16,seventeenth:17,eighteenth:18,nineteenth:19,twentieth:20,thirtieth:30};

function readGroup(toks, i) {
  // returns [value, nextIndex] for "forty five", "sixty", "twelve", or null
  const t = toks[i];
  if (t in NUM_TENS) {
    let v = NUM_TENS[t], j = i + 1;
    if (toks[j] in NUM_UNITS && NUM_UNITS[toks[j]] > 0 && NUM_UNITS[toks[j]] < 10) { v += NUM_UNITS[toks[j]]; j++; }
    else if (toks[j] in ORD && ORD[toks[j]] < 10) { v += ORD[toks[j]]; j++; }
    return [v, j];
  }
  if (t in NUM_UNITS) return [NUM_UNITS[t], i + 1];
  if (t in ORD) return [ORD[t], i + 1];
  return null;
}

function normalize(text) {
  // words → digits; "twenty nineteen" → 2019; "twenty twenty five" → 2025; "4 plus" kept as words.
  const toks = text.toLowerCase().replace(/[“”"]/g, "").replace(/-/g, " ").split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < toks.length;) {
    const m = toks[i].match(/^([a-z]+)([.,!?;:]*)$/);
    const word = m ? m[1] : null;
    if (word && (word in NUM_TENS || word in NUM_UNITS || word in ORD)) {
      const clean = toks.map(t => t.replace(/[.,!?;:]+$/, ""));
      let g = readGroup(clean, i);
      if (g) {
        let [v, j] = g, punct = toks[j - 1].match(/[.,!?;:]+$/)?.[0] || "";
        // years: "twenty nineteen", "twenty twenty five"
        if ((v === 19 || v === 20) && !punct) {
          const g2 = readGroup(clean, j);
          if (g2 && g2[0] >= 10 && g2[0] <= 99) { v = v * 100 + g2[0]; j = g2[1]; punct = toks[j - 1].match(/[.,!?;:]+$/)?.[0] || ""; }
        }
        // "hundred"
        if (clean[j] === "hundred") { v = v * 100; j++; const g3 = readGroup(clean, j); if (g3) { v += g3[0]; j = g3[1]; } punct = toks[j - 1].match(/[.,!?;:]+$/)?.[0] || ""; }
        out.push(String(v) + punct); i = j; continue;
      }
    }
    out.push(toks[i]); i++;
  }
  return out.join(" ")
    .replace(/(\d)\s*(?:°|degree\b|deg\b)/g, "$1 degrees")
    .replace(/\bdegrees\s+degrees\b/g, "degrees")
    .replace(/(\d)\s*\+/g, "$1 plus")                 // "4+/5", "2+" (dictation)
    .replace(/\bs\.?\s?l\.?\s?r\.?(?=\s|$)/g, "straight leg raise")
    .replace(/\bslr\b/g, "straight leg raise");
}

function splitSentences(text) {
  text = collapseAcronyms(text);
  return (text.match(/[^.!?]+[.!?]?/g) || []).map(s => s.trim()).filter(Boolean);
}
// "S.L.R." → "SLR", "E.H.L." → "EHL" (dictation), so they don't split sentences
function collapseAcronyms(text) {
  return text.replace(/\b(?:[A-Za-z]\.\s?){2,}(?=\s|$|[,;])/g, m => m.replace(/[.\s]/g, ""));
}

const REGIONS = ["lumbar", "cervical", "thoracic", "shoulder", "knee", "hip", "wrist", "elbow", "ankle"];
const REF = { // typical reference values, illustrative only
  lumbar: { flexion: 60, extension: 25, "lateral bending": 25, rotation: 30 },
  cervical: { flexion: 50, extension: 60, "lateral bending": 45, rotation: 80 },
  shoulder: { flexion: 180, extension: 50, abduction: 180, adduction: 50, "internal rotation": 90, "external rotation": 90 },
  knee: { flexion: 135, extension: 0 }, hip: { flexion: 120, extension: 30, abduction: 45, adduction: 30 },
};
const cap = s => s.replace(/\b[a-z]/g, c => c.toUpperCase());
const sentenceCase = s => s.charAt(0).toUpperCase() + s.slice(1);
const SPINE = ["lumbar", "cervical", "thoracic"];
const LIMBS = ["shoulder", "knee", "hip", "wrist", "elbow", "ankle"];
const EXAM_SECTIONS = new Set(["rom", "strength", "reflexes", "sensation", "special_tests", "observation"]);
const BODY_WORD = { lumbar: "back", thoracic: "back", cervical: "neck" };
const TEST_NAME = { mcmurray: "McMurray", faber: "FABER", slr: "Straight leg raise" };
const HINT_NOTE = "Side taken from the physician's pointing gesture";
const STOPWORDS = new Set(["is", "and", "was", "strength", "the", "of", "be", "at", "to", "are", "were", "out", "over"]);
const INJURY_VERB = "strained|hurt|injured|sprained|broke|tore|dislocated|twisted";

const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december";
const TOPIC_LABEL = { pain: "a pain rating", date: "the date of injury", prior: "prior injury history", mechanism: "how the injury happened", work: "work status" };

// Dialogue context: what did the physician just ask? Lets short answers ("probably a seven", "nope") land correctly.
function detectTopic(s) {
  if (/\b(rate|scale|level|how bad|how is|how's|how would)\b[^.?]*\bpain\b|\bpain\b[^.?]*\b(rate|scale|level|today|now|like)\b/.test(s)) return "pain";
  if (/\b(what date|which date|what day|when (?:was|did|were|is)|when exactly)\b/.test(s)) return "date";
  if (/\b(prior|previous|before|ever)\b[^.?]*\b(injur\w*|problems?|issues?|hurt|trouble)\b|\b(injur\w*|problems?|issues?|trouble)\b[^.?]*\b(before|prior|previously)\b/.test(s)) return "prior";
  if (/\b(happened|how did (?:it|you|this|the)|what were you doing)\b/.test(s)) return "mechanism";
  if (/\b(are you (?:working|back at work|at work)|work status|working right now|your job|back to work)\b/.test(s)) return "work";
  return null;
}

function priorSummary(s) {
  const what = (s.match(new RegExp(`\\b(${INJURY_VERB})\\s+my\\s+([a-z ]+?)(?:\\s+at\\b|\\s+(?:back\\s+)?in\\s+\\d|,|\\.?$)`)) || []);
  const where = /old job|previous job|last job/.test(s) ? " at a previous job" : "";
  const better = /better|resolved|healed/.test(s) ? ", resolved" : "";
  return what[2] ? `${what[1]} ${what[2]}${where}${better}` : "prior injury reported";
}

class Extractor {
  constructor() {
    this.hasMech = false; this.region = "lumbar"; this.limbSide = null;
    this.lastNumeric = null; this.lastKey = null; this.priorDenial = null; this.priorReport = null; this.seq = 0;
    this.topic = null;
    this.sideHint = null; // set by the physician's pointing gesture; spoken sides always win
  }

  // turn: {id, speaker: 'physician'|'patient', text, t0, t1}
  // returns actions: {type:'field', field} | {type:'correction', fieldKey, newValue, evidence}
  //                | {type:'retract', fieldKey, evidence} | {type:'conflict', a, b, label}
  //                | {type:'context', topic, label}   (physician asked about something)
  // Every field carries `review`: reasons a physician should look twice (empty = none),
  // and `via` when dialogue context (not keywords alone) decided where it goes.
  process(turn) {
    const actions = [];
    if (turn.speaker === "physician") {
      this.topic = detectTopic(normalize(turn.text));
      if (this.topic) actions.push({ type: "context", topic: this.topic, label: TOPIC_LABEL[this.topic] });
    }
    const topic = turn.speaker === "patient" ? this.topic : null;
    const via = topic ? `Answer to the question about ${TOPIC_LABEL[topic]}` : undefined;
    let painNow = false, deniedThisTurn = false;
    for (const raw of splitSentences(turn.text)) {
      const s = normalize(raw);
      const ev = { turnId: turn.id, text: raw, t0: turn.t0, t1: turn.t1, speaker: turn.speaker };
      const add = (section, key, label, value, extra = {}) => {
        const review = [...(extra.review || [])];
        if (turn.speaker === "patient" && EXAM_SECTIONS.has(section)) review.push("Exam finding spoken by the patient, not the examiner");
        const f = { id: `f${++this.seq}`, section, key, label, value, evidence: ev, ...extra, review };
        actions.push({ type: "field", field: f });
        this.lastKey = key;
        return f;
      };

      // body region + side context ("your right shoulder", "left knee flexion")
      const prevRegion = this.region;
      for (const r of REGIONS) if (new RegExp(`\\b${r}\\b`).test(s)) this.region = r;
      const limb = s.match(/\b(left|right)\s+(shoulder|knee|hip|wrist|elbow|ankle)\b/);
      if (limb) { this.limbSide = limb[1]; this.region = limb[2]; }
      else if (this.region !== prevRegion) this.limbSide = null;
      const spine = SPINE.includes(this.region);
      const ctxSide = spine ? null : this.limbSide;

      // corrections: "actually, make that 45 degrees", "scratch that, 110"
      const corr = s.match(/\b(?:actually|correction|make that|i mean|sorry|scratch that|strike that|no wait)\b[^0-9]*(\d{1,3})\b/);
      const hasMotion = /(flexion|extension|bending|rotation|abduction|adduction)/.test(s);
      if (corr && !hasMotion && this.lastNumeric) {
        const fmtv = this.lastNumeric.fmt || (n => n);
        actions.push({ type: "correction", fieldKey: this.lastNumeric.key, newValue: fmtv(Number(corr[1])), evidence: ev });
        continue;
      }
      // retraction without a new value: "scratch that", "strike that", "disregard that"
      if (/\b(?:scratch that|strike that|delete that|disregard that)\b/.test(s) && !/\d/.test(s)) {
        if (this.lastKey) actions.push({ type: "retract", fieldKey: this.lastKey, evidence: ev });
        this.lastKey = null; this.lastNumeric = null;
        continue;
      }

      // range of motion ("degrees" optional: a bare number is kept but flagged)
      const romRe = /(?:\b(left|right)\s+)?(lateral bending|side bending|internal rotation|external rotation|flexion|extension|rotation|abduction|adduction)(?:\s+(?:to the\s+)?(left|right))?\s+(?:is\s+|of\s+|at\s+|to\s+|was\s+)?(\d{1,3})\b(?!\s*(?:plus|minus)?\s*(?:out of|over|\/))(\s+degrees)?/g;
      let m;
      if (!/straight leg raise/.test(s)) while ((m = romRe.exec(s))) {
        const explicit = m[1] || m[3] || null;
        const motion = m[2] === "side bending" ? "lateral bending" : m[2];
        const fromHint = !explicit && !ctxSide && !!this.sideHint && (!spine || /lateral bending|rotation/.test(motion));
        const side = explicit || ctxSide || (fromHint ? this.sideHint : null);
        const ref = REF[this.region]?.[motion] ?? null;
        const review = [];
        if (!m[5]) review.push("Number said without a unit (degrees assumed)");
        if (fromHint) review.push(HINT_NOTE);
        if (!side && (!spine || /lateral bending|rotation/.test(motion))) review.push("Side not stated");
        const key = `rom:${this.region}:${motion}:${side || "-"}`;
        const label = spine ? `${cap(this.region)} ${side ? side + " " : ""}${motion}` : sentenceCase(`${side ? side + " " : ""}${this.region} ${motion}`);
        add("rom", key, label, Number(m[4]), { unit: "°", ref, region: this.region, motion, side, match: m[0], review });
        this.lastNumeric = { key };
      }

      // straight leg raise
      const slr = s.match(/straight leg raise\s+(?:is\s+|was\s+)?(positive|negative)\s+(?:on the\s+)?(left|right)(?:\s+at\s+(\d{1,3})\s*(?:degrees)?)?(?:,?\s*(?:and\s+)?(positive|negative)\s+(?:on the\s+)?(left|right))?/);
      if (slr) {
        const f = add("special_tests", `slr:${slr[2]}`, `Straight leg raise, ${slr[2]}`, cap(slr[1]) + (slr[3] ? ` at ${slr[3]}°` : ""), { match: slr[0], test: "slr", side: slr[2] });
        if (slr[3]) { const res = cap(slr[1]); this.lastNumeric = { key: f.key, fmt: n => `${res} at ${n}°` }; }
        if (slr[4]) add("special_tests", `slr:${slr[5]}`, `Straight leg raise, ${slr[5]}`, cap(slr[4]), { match: slr[0], test: "slr", side: slr[5] });
      }
      const st = s.match(/\b(spurling|phalen|tinel|hawkins|neer|mcmurray|lachman|faber|patrick)(?:'s)?(?:\s+(?:test|sign|maneuver))?\s+(?:is\s+|was\s+)?(positive|negative)(?:\s+(?:on the\s+)?(left|right))?/);
      if (st) {
        const stHint = !st[3] && !ctxSide && this.sideHint;
        const side = st[3] || ctxSide || (stHint ? this.sideHint : null);
        add("special_tests", `st:${st[1]}:${side || "-"}`, `${TEST_NAME[st[1]] || cap(st[1])}${side ? ", " + side : ""}`, cap(st[2]),
            { match: st[0], test: st[1], side, review: side ? (stHint ? [HINT_NOTE] : []) : ["Side not stated"] });
      }

      // strength: "left ehl strength 4 plus out of 5", "right ehl 5 over 5", "grip 4/5"
      const strRe = /(?:\b(left|right)\s+)?\b([a-z]{2,})\s+(?:strength\s+)?(?:is\s+|was\s+)?(\d)(\s*plus|\s*minus)?\s*(?:out of|over|\/)\s*5\b/g;
      while ((m = strRe.exec(s))) {
        if (STOPWORDS.has(m[2])) continue;
        const sHint = !m[1] && !ctxSide && this.sideHint;
        const side = m[1] || ctxSide || (sHint ? this.sideHint : null);
        const grade = `${m[3]}${m[4] ? (m[4].includes("plus") ? "+" : "−") : ""}/5`;
        const muscle = m[2].length <= 3 ? m[2].toUpperCase() : m[2];
        add("strength", `str:${m[2]}:${side || "-"}`, sentenceCase(`${side ? side + " " : ""}${muscle}`), grade,
            { match: m[0], side, review: side ? (sHint ? [HINT_NOTE] : []) : ["Side not stated"] });
      }

      // reflexes: "patellar reflexes 2 plus and symmetric", "left achilles reflex 1 plus"
      const refRe = /(?:\b(left|right)\s+)?(patellar|achilles|ankle|knee|biceps|triceps|brachioradialis)\s+reflex(?:es)?\s+(?:is\s+|are\s+)?(\d)\s*plus(\s+and\s+symmetric)?/g;
      while ((m = refRe.exec(s))) {
        const side = m[1] ? cap(m[1]) : (m[4] ? "Bilateral" : "");
        add("reflexes", `ref:${m[2]}:${m[1] || "both"}`, `${side ? side + " " : ""}${cap(m[2])}`, `${m[3]}+${m[4] ? ", symmetric" : ""}`,
            { match: m[0], review: side ? [] : ["Side not stated"] });
      }

      // sensation
      const sen = s.match(/\b(decreased|diminished|absent|reduced|intact|normal)\s+(?:light touch\s+)?sensation(?:\s+(?:over|in|along|to)\s+(?:the\s+)?([a-z ]+?))?\s*(?:[.,;]|$)/) || s.match(/sensation\s+(?:is\s+)?(intact|normal)/);
      if (sen) add("sensation", `sen:${sen[2] || "general"}`, sen[2] ? sentenceCase(sen[2]) : "General", cap(sen[1]), { match: sen[0] });

      // observation: gait, effusion
      const gait = s.match(/\bgait\s+(?:is\s+)?(antalgic|normal|steady|unsteady|guarded|slow)(?:,?\s*favou?ring the\s+(left|right))?/);
      if (gait) add("observation", "gait", "Gait", cap(gait[1]) + (gait[2] ? `, favoring ${gait[2]}` : ""), { match: gait[0] });
      const eff = s.match(/\b(no|trace|mild|moderate|small|large|significant)\s+(?:joint\s+)?effusion/);
      if (eff) add("observation", `obs:effusion:${ctxSide || "-"}`, `Effusion${ctxSide ? `, ${ctxSide} ${this.region}` : ""}`, cap(eff[1]),
          { match: eff[0], side: ctxSide, region: this.region, review: ctxSide ? [] : ["Side not stated"] });

      // pain (patient)
      const pain = s.match(/(?:about|around|maybe|probably)?\s*(?:a|an)?\s*(\d{1,2})\s*(?:out of|over|on a scale of|\/)\s*10\b/);
      const worst = s.match(/(?:gets to|up to|goes to|goes up to|as high as|gets as bad as)\s+(?:a|an)?\s*(\d{1,2})(\s+at night)?/) || s.match(/\b(\d{1,2})\s+(at night|at its worst|at worst|on bad days)/);
      if (pain && !(worst && worst.index <= pain.index)) { add("complaints", "pain:now", "Pain today", `${pain[1]}/10`, { match: pain[0] }); painNow = true; }
      if (topic === "pain" && !pain && !painNow) {
        const bare = s.match(/\b(\d{1,2})\b(?!\s*(?:pounds|lbs?|years?|degrees|days|weeks|months|%|at night|at worst|at its worst|on bad days))/);
        if (bare && +bare[1] <= 10 && (!worst || bare.index < worst.index)) { add("complaints", "pain:now", "Pain today", `${bare[1]}/10`, { match: bare[0], via }); painNow = true; }
      }
      if (worst) add("complaints", "pain:worst", `Pain at worst${/night/.test(worst[0]) ? " (night)" : ""}`, `${worst[1]}/10`, { match: worst[0] });

      // work status
      const duty = s.match(/\b(modified duty|light duty|restricted duty|full duty|regular duty|off work|not working|temporarily disabled|back to work|back at work)\b/);
      if (duty) add("work_status", "work:status", "Current work status", sentenceCase(duty[1].replace(/back (?:to|at) work/, "working, full duty")), { match: duty[0], via: topic === "work" ? via : undefined });
      const lift = s.match(/(?:no lifting|can't lift|cannot lift|can not lift|not lift|not to lift|lift no more than|lifting limit of|nothing)\s+(?:over|more than|above|heavier than)?\s*(\d{1,3})\s*(?:pounds|lbs|lb)/);
      if (lift) add("work_status", "work:lift", "Lifting restriction", `No lifting over ${lift[1]} lb`, { match: lift[0] });

      // history (patient statements)
      if (turn.speaker === "patient") {
        const mech = s.match(/\b(lifting|fell|slipped|twisted|pulling|pushing|bending|tripped|reaching|stacking|carrying)\b/);
        const story = topic === "mechanism" && raw.split(/\s+/).length >= 5 && !/^(no|yes|yeah|okay|um)\b/.test(s);
        const pastInjury = new RegExp(`\\b(${INJURY_VERB})\\b[^.]*\\bin\\s+(?:19|20)\\d{2}\\b|\\bin\\s+(?:19|20)\\d{2}\\b[^.]*\\b(${INJURY_VERB})\\b`).test(s);
        if (!this.hasMech && !pastInjury && !/\bno lifting\b/.test(s) && ((mech && /\b(work|box|boxes|pallet|load|floor|ladder|warehouse|shelf)\b/.test(s)) || story) && (this.hasMech = true))
          add("history", "hx:mechanism", "Mechanism of injury", sentenceCase(raw.replace(/^(i was|so i was|well,? i was|so,? )\s*/i, "").replace(/\.$/, "")), { match: raw, via: story && !mech ? via : undefined });
        const date = s.match(new RegExp(`\\b(${MONTHS})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`)) ;
        const date2 = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(${MONTHS})(?:,?\\s+(\\d{4}))?`));
        const date3 = topic === "date" && s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
        const MN = MONTHS.split("|");
        const D = date ? [date[1], date[2], date[3]] : date2 ? [date2[2], date2[1], date2[3]] : date3 ? [MN[+date3[1] - 1], date3[2], date3[3].length === 2 ? "20" + date3[3] : date3[3]] : null;
        if (D && D[0] && +D[1] >= 1 && +D[1] <= 31 && (D[2] || topic === "date"))
          add("history", "hx:doi", "Date of injury (per patient)", `${cap(D[0])} ${+D[1]}${D[2] ? ", " + D[2] : ""}`,
              { match: (date || date2 || date3)[0], via: topic === "date" ? via : undefined, review: D[2] ? [] : ["Year not stated"] });
        const deny = s.match(/\b(no|never)\b[^.]*\b(prior|before|previous|previously)\b/) || (topic === "prior" && s.match(/^(no|nope|never|not really|nothing|none|no,|nah)\b/));
        const prior = s.match(new RegExp(`\\b(?:back in|in)\\s+((?:19|20)\\d{2})\\b[^.]*\\b(${INJURY_VERB})\\b[^.]*`)) || s.match(new RegExp(`\\b(${INJURY_VERB})\\b[^.]*\\b(?:back in|in)\\s+((?:19|20)\\d{2})\\b`));
        const year = prior && (/^\d{4}$/.test(prior[1]) ? prior[1] : prior[2]);
        if (deny && !prior && !deniedThisTurn) {
          deniedThisTurn = true;
          this.priorDenial = add("history", "hx:prior", "Prior injuries", `Denies prior ${BODY_WORD[this.region] || this.region} injury`, { match: raw, via: deny[0] && !/prior|before|previous/.test(s) ? via : undefined });
          if (this.priorReport) actions.push({ type: "conflict", a: this.priorReport, b: this.priorDenial, label: "Prior injury: reported earlier, denied later" });
        }
        if (prior) {
          const f = this.priorReport = add("history", "hx:prior2", "Prior injury reported", `${year}: ${priorSummary(s)} (per patient)`, { match: raw });
          if (this.priorDenial) actions.push({ type: "conflict", a: this.priorDenial, b: f, label: "Prior injury: denied earlier, reported later" });
        }
      }
    }
    if (turn.speaker === "patient") this.topic = null;
    return actions;
  }
}

// ---------- exam templates: what a complete QME exam of this region documents ----------
// Each item is satisfied by any non-rejected field whose key matches (exact, or prefix when it ends with "*").
const T = (section, label, keys, say) => ({ section, label, keys: [].concat(keys), say });
const HX = [T("history", "Mechanism of injury", "hx:mechanism", "How did the injury happen?"), T("history", "Date of injury", "hx:doi", "What date was that?"),
  T("history", "Prior injuries", ["hx:prior", "hx:prior2"], "Any prior injuries to this area?"), T("complaints", "Pain today", "pain:now", "How would you rate your pain today?"),
  T("work_status", "Work status", "work:status", "Are you working right now?")];
const TEMPLATES = {
  lumbar: [...HX, T("observation", "Gait", "gait", "Gait is antalgic, favoring the left."),
    T("rom", "Lumbar flexion", "rom:lumbar:flexion:*", "Lumbar flexion 45 degrees."), T("rom", "Lumbar extension", "rom:lumbar:extension:*", "Extension 15 degrees."),
    T("rom", "Left lateral bending", "rom:lumbar:lateral bending:left", "Left lateral bending 20 degrees."), T("rom", "Right lateral bending", "rom:lumbar:lateral bending:right", "Right lateral bending 25 degrees."),
    T("rom", "Left rotation", "rom:lumbar:rotation:left", "Left rotation 25 degrees."), T("rom", "Right rotation", "rom:lumbar:rotation:right", "Right rotation 25 degrees."),
    T("strength", "Left EHL", "str:ehl:left", "Left EHL 5 out of 5."), T("strength", "Right EHL", "str:ehl:right", "Right EHL 5 out of 5."),
    T("reflexes", "Patellar reflexes", "ref:patellar:*", "Patellar reflexes 2 plus and symmetric."),
    T("reflexes", "Left Achilles", ["ref:achilles:left", "ref:achilles:both"], "Left Achilles reflex 2 plus."), T("reflexes", "Right Achilles", ["ref:achilles:right", "ref:achilles:both"], "Right Achilles reflex 2 plus."),
    T("sensation", "Sensation", "sen:*", "Sensation is intact."),
    T("special_tests", "SLR, left", "slr:left", "Straight leg raise negative on the left."), T("special_tests", "SLR, right", "slr:right", "Straight leg raise negative on the right.")],
  shoulder: [...HX,
    ...["right", "left"].flatMap(sd => ["flexion", "abduction", "external rotation", "internal rotation"].map(m =>
      T("rom", `${sd[0].toUpperCase() + sd.slice(1)} shoulder ${m}`, `rom:shoulder:${m}:${sd}`, `${sd[0].toUpperCase() + sd.slice(1)} shoulder ${m} 90 degrees.`))),
    T("special_tests", "Hawkins", "st:hawkins:*", "Hawkins test is negative on the right."), T("special_tests", "Neer", "st:neer:*", "Neer test is negative on the right."),
    T("strength", "Right deltoid", "str:deltoid:right", "Right deltoid 5 out of 5."), T("strength", "Left deltoid", "str:deltoid:left", "Left deltoid 5 out of 5."),
    T("reflexes", "Biceps reflexes", "ref:biceps:*", "Biceps reflexes 2 plus and symmetric."), T("sensation", "Sensation", "sen:*", "Sensation is intact.")],
  knee: [...HX, T("observation", "Gait", "gait", "Gait is normal."), T("observation", "Effusion", "obs:effusion:*", "There is no effusion of the left knee."),
    ...["left", "right"].flatMap(sd => ["flexion", "extension"].map(m =>
      T("rom", `${sd[0].toUpperCase() + sd.slice(1)} knee ${m}`, `rom:knee:${m}:${sd}`, `${sd[0].toUpperCase() + sd.slice(1)} knee ${m} ${m === "flexion" ? "130" : "zero"} degrees.`))),
    T("special_tests", "McMurray", "st:mcmurray:*", "McMurray test is negative on the left."), T("special_tests", "Lachman", "st:lachman:*", "Lachman is negative on the left."),
    T("strength", "Left quadriceps", "str:quadriceps:left", "Left quadriceps 5 out of 5."), T("strength", "Right quadriceps", "str:quadriceps:right", "Right quadriceps 5 out of 5."),
    T("reflexes", "Patellar reflexes", "ref:patellar:*", "Patellar reflexes 2 plus and symmetric."), T("sensation", "Sensation", "sen:*", "Sensation is intact.")],
};
const keyMatches = (pat, key) => pat.endsWith("*") ? key.startsWith(pat.slice(0, -1)) : key === pat;
// keys: field keys present (not rejected). Returns {items:[{...item, done}], done, total, pct}
function coverage(region, keys) {
  const items = (TEMPLATES[region] || []).map(it => ({ ...it, done: keys.some(k => it.keys.some(p => keyMatches(p, k))) }));
  const done = items.filter(i => i.done).length;
  return { items, done, total: items.length, pct: items.length ? Math.round(done / items.length * 100) : 0 };
}

// ---------- side-to-side comparison ----------
const gradeNum = g => { const m = String(g).match(/^(\d)([+−-])?\/5/); return m ? +m[1] + (m[2] === "+" ? 0.33 : m[2] ? -0.33 : 0) : null; };
// fields: [{key, value, label}] (non-rejected). Returns [{kind, what, left, right, weaker, pct, keys}] for meaningful gaps.
function asymmetries(fields) {
  const by = new Map(fields.map(f => [f.key, f])), out = [];
  for (const f of fields) {
    const k = f.key.split(":");
    if (k[0] === "rom" && k[4 - 1] === "left") {
      const r = by.get(`rom:${k[1]}:${k[2]}:right`); if (!r) continue;
      const L = +f.value, R = +r.value, hi = Math.max(L, R); if (!hi || L === R) continue;
      const pct = Math.round(Math.abs(L - R) / hi * 100);
      if (pct >= 15) out.push({ kind: "rom", what: `${k[1]} ${k[2]}`, left: `${L}°`, right: `${R}°`, weaker: L < R ? "left" : "right", pct, keys: [f.key, r.key] });
    }
    if (k[0] === "str" && k[2] === "left") {
      const r = by.get(`str:${k[1]}:right`); if (!r) continue;
      const L = gradeNum(f.value), R = gradeNum(r.value); if (L == null || R == null || Math.abs(L - R) < 0.3) continue;
      out.push({ kind: "strength", what: k[1].length <= 3 ? k[1].toUpperCase() : k[1], left: f.value, right: r.value, weaker: L < R ? "left" : "right", pct: null, keys: [f.key, r.key] });
    }
  }
  return out;
}

// ---------- voice commands: "Exam Room, <command>" (only the wake phrase triggers them) ----------
const COMMANDS = [
  ["missing", /\b(what'?s missing|what is missing|what did i miss|show (the )?gaps|anything missing)\b/],
  ["confirm_all", /\b(confirm (all|everything)|approve (all|everything))\b/],
  ["report", /\b(open|show)( the)? (report|draft)\b/],
  ["summary", /\b(show |open )?(the )?summary\b/],
  ["sign", /\b(sign|seal)( and seal)?( the)?( report| note)?\b/],
  ["trace", /\b(trace|show (the )?(provenance|graph))\b/],
  ["stop", /\b(stop|end) (listening|the session|session|recording)\b/],
];
function parseCommand(text) {
  const s = text.toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  const m = s.match(/^(?:ok(?:ay)? |hey )?exam ?room\b(.*)$/); if (!m) return null;
  for (const [cmd, re] of COMMANDS) if (re.test(m[1])) return cmd;
  return "unknown";
}

if (typeof module !== "undefined") module.exports = { parseCommand, Extractor, normalize, splitSentences, collapseAcronyms, detectTopic, coverage, asymmetries, TEMPLATES };
