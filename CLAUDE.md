# CLAUDE.md — Exam Room

Read this whole file before doing anything. Then run the checks in **Before every change**.

## 1. What this is, in one line
**Exam Room is an evidence-linked ambient scribe for medical-legal evaluations (QME / AME / IME, California workers' comp).** It listens to the exam, figures out who is speaking and what was just asked, places each finding in the right section of a structured exam note, and links every value to the second it was said. The physician confirms everything. Impression, impairment, causation and apportionment are never auto-filled.

> *"The note writes itself while the physician examines, and every line can be traced back to the second it was said."*

## 2. Who it's for and why it matters
- **Audience:** a founder in the medical-legal space, on a screen-shared call. Who, and the call plan, are in `CALL_PREP.md` (local only, git-ignored; never commit it). Owner: **Arshia Shaik**.
- **Where it fits:** a medical-legal workflow runs record review → the exam → impairment-rating support → report drafting. **Exam Room is an original product for the exam step, built for the medical-legal setting rather than primary care.**
- **Naming rule:** Exam Room is Arshia's own product. **Never use the audience's company or product names anywhere in the app, the docs shown on screen, or the talking points.** Say "a medical-legal workflow" instead.
- **Why medical-legal is different from a primary-care scribe:**
  1. **Defensibility.** A QME report is evidence: it gets deposed, cross-examined and audited. A finding nobody can trace back to its source is a liability. Every Exam Room field carries its source sentence, speaker and timestamp, and the verifier drops anything not literally in the transcript.
  2. **Contradictions matter.** "Denies prior injury" followed later by "I hurt it in 2019" bears directly on apportionment. Exam Room flags the inconsistency (in either order) but leaves judging it to the physician.
  3. **The physician owns the conclusions.** The physician-only sections are locked. The scribe records what was said; it never rates impairment or decides causation.
  4. **Real conversations are out of order.** Patients volunteer history mid-exam, and doctors correct themselves ("40… actually 45", "scratch that"). The note still has to come out in the right shape.

## 3. What exists now (working, tested)
```
app/
  extract.js   deterministic extraction engine (offline, Node-testable):
               normalizer (number words, °, "4+/5", S.L.R.) → sentence split → dialogue context →
               rules per section → corrections / retractions → contradiction detection → review flags
  script.js    SCENARIOS: lumbar, shoulder, knee (synthetic, fictional people). Each plants exactly one
               spoken correction and one history contradiction.
  app.js       UI + sessions: demo playback (browser TTS), role-play, live mic, pipeline strip,
               routing chips, note, verifier, click-to-source, timeline, body map, report, export
  app.css      design system (light "instrument panel": cool paper, ink, pine, sienna; dark via T)
  shell.html   page skeleton with /*CSS*/ /*EXTRACT*/ /*SCRIPT*/ /*APP*/ placeholders
  build.py     inlines everything → app/Exam_Room.html (the single file we demo)
tests/extract.test.js   node tests/extract.test.js  (no dependencies)
docs/          SPEC, PLAN (backlog), EVAL, DEMO_SCRIPT for the long-term version
templates/qme_exam.yaml
```

### Three ways to run a session
| Mode | What happens | Why it's in the demo |
|---|---|---|
| **Play demo** | Scripted synthetic exam, two TTS voices. `?fast&autoplay` runs it in ~5 s. | Reliable backup; shows the full feature set. |
| **Be the patient** (role-play) | The physician's lines are spoken by TTS; after each question **your mic opens and you answer as the patient, in your own words**. A card shows a suggested answer; `N` or a ~1.7 s pause ends your turn. | **Proves it's live:** the audience hears a real voice answer unpredictably and watches it land in the right place. Clicking a finding replays **your recorded voice**. |
| **Live mic** | Free dictation of a whole exam. Speaker is **inferred** (exam vocabulary and questions → physician; first-person narrative → patient), tagged "auto"; `Tab` or the chips override. | Shows it isn't tied to a script. |

### How it "thinks" (all visible on screen)
- **Pipeline strip:** `01 Audio → 02 Speech→text → 03 Dialogue context → 04 Extract → 05 Verify → 06 Placed in note`. Each stage lights up when a real event passes through it, with live counts and timings.
- **Dialogue context:** when the physician asks about pain, dates, prior injuries, mechanism or work, the next patient answer is read in that light. "Probably like a seven", "nope" and "the fourteenth of March" land correctly, and are tagged `CTX` with the reason shown in a tooltip.
- **Order doesn't matter:** sections are fixed, so findings are filed by meaning, not by when they were said. History volunteered at the end goes to §01; a contradiction is caught whichever statement comes first.
- **Routing chips** under each transcript line show exactly what was extracted and where it went (`§04 Lumbar flexion 45°`, `↺ correction`, `! contradicts 00:01`, `? listening for a pain rating`). Click a chip to select the field.
- **Verifier:** each field's evidence must exist verbatim (after normalization) in its source turn; otherwise it's dropped.
- **Needs review** (amber dot): no unit stated, side not stated, value changed by a correction, exam finding spoken by the patient, or a date without a year. Confirming with `Enter` clears it.

### Exam intelligence, audit and interoperability (v3)
- **Completeness engine** (`coverage()` in extract.js, tested): each region has a QME exam template (lumbar 20 items, shoulder 19, knee 19). Expected items appear in the note as dashed placeholders ("not yet documented") and fill in **in any order** as they're spoken. A completeness ring in the note header (`I` opens the intelligence panel) lists open items with an example phrase. When the session ends: "Before the patient leaves: 2 expected items not documented." The report shows a *Before signing* box (on screen only, not in the copied text). The demos have real gaps: lumbar rotation, right knee extension, left shoulder rotations.
- **Side-to-side asymmetry** (`asymmetries()`, tested): left vs. right ROM differences of 15% or more, and strength-grade differences, are tagged on the weaker side (`−44%`), listed in the panel, and written into the report as a cited "Side-to-side comparison" sentence. Factual comparison only, never an interpretation.
- **Time travel:** drag across the timeline. The note is rebuilt from the event history as it stood at that second (the values before corrections, findings that didn't exist yet hidden, later transcript lines greyed out). `Esc` returns to live.
- **Tamper-evident audit trail:** every logged event is SHA-256 hash-chained (`hash = SHA256(prev_hash + event)`). Director's Cut shows the chain head, **Verify chain**, and **Simulate tampering** (edits one event in a copy and shows the break being detected). Exportable.
- **Provenance graph** (`V` / Trace): full-screen view with curves from every source transcript line to every finding; amber dashes for corrected-from, red for contradictions; hover a node to trace its lineage, click to jump to it.
- **FHIR R4 export** (Export ▾): a Bundle with one Observation per finding (`exam` category where applicable; UCUM `deg` for ROM; source span in `note` + extension; review flags and corrections noted), the transcript as a DocumentReference, and a Provenance whose extension carries the audit-chain head. Codes are text-only on purpose: no invented LOINC/SNOMED mappings.
- **Speech-recognition confidence:** live and role-play turns show `asr .93`; below 0.70, findings from that turn are flagged for review. **Latency:** speech-final → on-screen p50/p95 in Director's Cut.

### Presentation layer (v4: decluttered, built to be read by a CEO in seconds)
- **Mode switch + icon toolbar:** one control for Play demo / Be the patient / Live mic; everything else is an icon (report, trace, export, Director's Cut, help) or lives in the **command bar** (`Ctrl/Cmd+K` or `/`). The command bar searches every finding, every transcript line and every open gap, and runs every action.
- **Findings fly:** each extracted finding visibly travels from its transcript line into its section of the note, and a pulse runs along the **signal rail** (Audio → Speech→text → Dialogue context → Extract → Verify → Placed in note).
- **Calmer note:** expected items show as one row of dashed "Expected" chips per section; routing chips stay full only on the three newest turns (older turns collapse to section badges, which expand on hover).
- **Exam summary** (opens automatically when an exam ends; `S` any time): four big real numbers (findings placed, % source-verified, % complete, cited report sentences and build time), a strip showing where this step sits in a medical-legal workflow (record review → **this exam** → impairment-rating inputs → report drafting, with live counts handed to each step), and one-click next steps (report, trace, FHIR). `?nosummary` disables the auto-open.

### Proof, closure, presentation (v5)
- **Benchmark** (`B`, Director's Cut, Ctrl+K): scores the engine live against hand-labelled answer keys (`GOLD` in script.js: 60 findings across the 3 exams) and 16 natural-speech rewording cases (`PROBES`: dictation forms, context answers, reverse contradictions, negatives). Shows precision/recall/corrections/contradictions/time per exam. The **same keys run in CI** (`scoreRun` is shared by the tests). Current: 60/60, 100% precision, 100% recall, 16/16 probes, ~1 ms per exam. The caption says honestly that this is a small synthetic set.
- **Sign & log** (report header; formerly sign & seal): blocked until every flagged/pending finding is confirmed or rejected (it selects the first one). "Confirm verified" (`Shift+Enter`) bulk-confirms clean, source-verified findings. Signing computes SHA-256 over the report text + every finding + the audit-chain head, shows a seal block (also in the copied text), marks the header SEALED, and locks review. Clicking again re-verifies the seal.
- **Guided tour** (`P`, or the button on the start screen): 14 captioned steps for presenting. Steps 1–5 advance **on real events** from a live demo exam (first finding → context → correction → contradiction → summary); the rest advance with `→`: intelligence, a time-travel sweep, trace graph, tamper test, benchmark, report, then confirm + sign + seal. `Esc` ends it. **This is the safest way to run the call.**

### Voice commands (v8)
In live mic (and role-play), a turn that **starts with the wake phrase "Exam Room"** is a command, not exam content: "Exam Room, what's missing / confirm all / open the report / show the summary / trace / sign the report / stop listening". `parseCommand()` in extract.js is tested. Commands show in the transcript in blue with a "Voice command" chip and are logged. Demo line: *"Exam Room, what's missing?"* opens the gaps panel hands-free.

### Sessions, PDF, start screen (v9)
- **Saved sessions:** every finished exam saves its *transcript only* to localStorage (last 8). The start screen lists "Recent sessions"; clicking one rebuilds the whole note by re-running extraction (~ms): same input, same note. Also in Ctrl+K.
- **PDF:** the "PDF" button in the report header prints just the report (print stylesheet), citations included.
- **Start screen:** three mode cards and a Guided tour button. The note header compacts when the note scrolls. Verified findings carry no marker (it's the normal state); only pending, confirmed, conflict and rejected show one.

### Evidence inspector (v10)
Clicking any finding (or J/K to it) opens a card beside it with the source sentence (matched words highlighted), speaker and time span, ASR confidence, the rule that produced it, the dialogue context if any, the reference value, the side-to-side comparison, the body region, conflicts and review flags, and a 3-step trail (Extracted → Verified → Confirmed). **Play / Reject / Confirm** buttons let you review with the mouse; confirming moves on to the next finding. Esc or a click outside closes it.

### Prior-exam comparison (v11)
When a previous saved session of the same exam type exists, the new session is compared with it (measured and graded findings only; free-text history is excluded). The note header shows "vs. prior exam · N changed"; dials show "▲ 5° vs prior" (green if closer to the reference, amber if further) or "= prior"; other rows show "prior 6/10"; the report adds a cited "Compared with the prior exam" sentence. Demo: run Play demo, then Be the patient on the same exam type and answer slightly differently.

### Patient charts, visits and follow-ups (v12)
- **Charts are synthetic by design:** IDs are generated (`SYN-0417` lumbar, `SYN-0522` shoulder, `SYN-0638` knee, plus any created with "New chart"). No names, birth dates or real identifiers can be entered or stored (HIPAA posture for a prototype).
- **Sign & log** (was "sign & seal"): signing logs the visit to its chart with an integrity hash (SHA-256 over report + findings + audit chain). The header and report say *Logged*, and the visit opens with the chart at the next follow-up.
- **Charts portal** (`C`, the toolbar chart icon, the chart chip in the note header, or Ctrl+K): search by chart ID or exam type; sort by last visit / chart ID / most visits / open flags; each chart shows its visits (newest or oldest first) with mode, findings, % complete, conflicts, Logged/Draft, and "N changed vs visit N−1". **Start follow-up** (Play demo / Be the patient / Live mic) opens the chart as the next visit, and the prior-visit comparison runs against that chart's previous visit.
- **No advice:** the portal, help sheet and summary state that Exam Room documents what was said and gives no medical advice; physician determinations stay blank.
- The start screen shows the current chart, its visit number ("Follow-up · visit 3") and that chart's visits.

### Physician workspace, gestures, phone (v13)
- **Workspace (home, `H`, or click the logo):** shown first when the page opens with no URL flags. Greeting, today's synthetic schedule (Start visit → opens that chart), "Waiting for your signature" (draft visits → Review & sign), stats (visits left, awaiting signature, open flags, logged this week, charts), **Connections** with honest statuses (laptop mic permission, phone recorder = same link / sync is roadmap, speech-to-text = prototype cloud, EHR = FHIR export ready, gesture control on/off, storage = this browser), and "How a visit works".
- **Gesture control (`W`, hand icon):** webcam hand tracking with **MediaPipe Hand Landmarker** (loaded from jsDelivr/Google storage only when switched on; runs on-device). Real exam uses: **closed fist held ~1 s = privacy pause / resume** (an open hand is neutral, so showing your hand never pauses by accident; a progress bar shows the hold) (nothing transcribed; audio replaced by silence so replay timing stays aligned; transcript marker); **point left / right = side hint** for unsided measurements (`Extractor.sideHint`, tested; spoken sides win; each use flagged "Side taken from the physician's pointing gesture"; point the same way again to clear); thumb up / down = confirm / reject; open-hand swipe = next / previous; pinch = replay. No emoji in the UI. **This is the only ML model in the app, it's optional, and it needs internet to load.** Pitch: the physician's hands are on the patient.
- **Phone layout (≤760px):** recorder-first, single column with big mode buttons; the workspace stacks. No cross-device sync (static site; a backend is roadmap).

### Other working features
Correction strike-through ("40 → 45"); retraction ("scratch that", "strike that"); identical restatements are ignored. Click a field to highlight its source sentence; `Space` replays it. `J`/`K`/`Enter`/`X` to review. **Report preview** (`G`): template prose with a citation chip per phrase; hover a phrase to highlight its field and transcript sentence; pending fields are marked `[pending review]`; rejected fields are excluded; Copy keeps the citations. **Session timeline:** one tick per finding, colored by section, amber for corrections, red for contradictions. **Body map:** front/back figure that lights up as findings arrive; click a region to filter the note, `Esc` clears. **Director's Cut** (`D`): event log and stats. Export JSON includes evidence, review flags and excluded fields. `?` shows the shortcut sheet; `T` toggles light/dark; reduced-motion is respected; layout is checked at 1440×900 and 1280×720.

Keys: `G` report · `V` trace graph · `I` intelligence · `D` Director's Cut · `T` theme · `?` all keys. URL flags: `?fast` `?autoplay` `?scenario=lumbar|shoulder|knee` `?report` `?theme=dark` `?pick=<fieldKey>`.

## 4. Run it
**No AI model for extraction, no API key.** Extraction is hand-written rules. (The optional gesture control loads an on-device hand-tracking model.) Live mic / role-play use Chrome's built-in Web Speech API (audio goes to Google's speech service, so synthetic data only); the voices are the browser's or OS's own. Hosting: any static host, e.g. GitHub Pages (`index.html` at the repo root redirects to `app/Exam_Room.html`; HTTPS makes the mic work).

```bash
python app/build.py && node tests/extract.test.js      # Windows: python, not python3
cd app && python -m http.server 8765 --bind 127.0.0.1  # port 8000 is taken on Arshia's machine
# open http://127.0.0.1:8765/Exam_Room.html in Chrome
# fast check:  http://127.0.0.1:8765/Exam_Room.html?fast&autoplay
```
Role-play and live mic need **Chrome**, served from **localhost** (not file://), with mic permission allowed. Chrome's speech recognition runs in Google's cloud: fine for synthetic demos, never for real PHI (see section 9).

## 5. Run of show for the call (≈7 minutes)
0. **Easiest path:** press `P` and narrate over the guided tour; it covers everything below in ~3 minutes and can't get lost. Use the manual steps for Q&A.
1. **Frame (30 s).** "The exam step of a medical-legal evaluation, done so that every line can be traced back to its source."
2. **Play demo, Lumbar (90 s).** Point at the pipeline strip and the routing chips. When "40… actually 45" happens, point at the strike-through and the amber review dot. When the 2019 injury comes up, point at the red contradiction in §01.
3. **Click *Lumbar flexion*, press Space (20 s).** "Every value has a source; this is the second it was said."
4. **Be the patient, Knee or Shoulder (2–3 min).** Answer naturally and slightly off-script: "probably like a seven", "nope", and volunteer an old injury early. Show the `CTX` tags and the contradiction appearing anyway. Click a patient finding: your own voice plays back.
4b. **Exam summary (auto at the end) (30 s).** "This is what your team gets back from every exam: placed, verified, complete, cited, and where it hands off to the rest of the workflow." Then Ctrl+K, type "2019" to show that every line is searchable.
5. **Exam intelligence (`I`) (30 s).** "It knows what a complete shoulder exam looks like. It tells the doctor what's missing *before the patient leaves*, not in a supplemental report three weeks later." Point at the −44% asymmetry tag.
6. **Report (`G`), then Copy (45 s).** Hover a phrase to show the citation; point at the *Before signing* box and the four physician-only sections.
7. **Time travel (20 s).** Drag the timeline back: "This is the note at minute two, rebuilt from the event history. Useful when a deposition asks what was known when."
8. **Trace (`V`) (20 s).** Hover a finding: its line back to the second it was said.
9. **Director's Cut (`D`) → Simulate tampering (20 s).** "Every event is hash-chained. Change one, and the chain shows it."
10. **Export ▾ → FHIR R4 (10 s).** "Standards-shaped output, ready for an EHR or any downstream system."
11. **Close:** the roadmap (section 8) and how the exam step hands off to rating and report drafting.

## 6. Hard rules
1. **Never break the demo.** Checkpoint before each upgrade: `git add -A && git commit -m "checkpoint: <what works>"`. If an upgrade isn't working within its time box, `git reset --hard` to the last checkpoint.
2. **Single file at the end:** `app/Exam_Room.html`, built by `build.py`. No npm, bundler, framework or new CDN dependencies; it must work offline apart from Google Fonts (Geist / Geist Mono, with system fallbacks).
3. **Every visual change comes from a real event** (transcript turn, extraction, verification, user click). No fake progress or canned timers outside demo-script playback.
4. **Synthetic data only.** Keep the "Synthetic data" badge.
5. **The physician decides.** Never auto-fill impression, impairment rating, causation or apportionment. Never invent a value that wasn't said.
6. **No API keys in the browser.** Any LLM layer is a later milestone behind a small local server.
7. After every change: `node tests/extract.test.js`, rebuild, run `?fast&autoplay`, and confirm **zero console errors**. **Add a test for every new extraction rule or phrase.**
8. Ask Arshia before changing the visual direction or removing a feature. **Current direction (Arshia picked it explicitly): Linear / Vercel.** The v8 "LINEAR" skin is the last block in app.css: white and #fafafa, monochrome ink with **one accent (#0070f3)**, amber and red only for meaning, 1px #ebebeb lines, 8–10px radii, Geist/Geist Mono, no gradients, no glass, no colored badges, two columns (the report replaces the note). Rejected looks: cream paper/serif, grey cards, the gradient "Aurora" glass look, and dark themes. Keep it calm and uncluttered.

## 7. Before every change
- `git status` is clean (commit first).
- `node tests/extract.test.js` passes.
- `?fast&autoplay` runs with no console errors.
- For UI work, check 1440×900 and 1280×720.

## 8. Roadmap (what to say when asked "what's next")
| Stage | What | Why |
|---|---|---|
| **Now (prototype)** | Rules engine with dialogue context; browser speech recognition; one file. | Fast, predictable, auditable; the demo works offline. |
| **Next** | Local/HIPAA-compliant speech-to-text (faster-whisper, word timestamps) + real diarization (pyannote). | Exam audio is PHI; word-level timestamps sharpen the citations. |
| **Then** | An LLM extraction layer that **must cite a transcript span for every field**; the existing verifier rejects anything uncited. Rules remain as a deterministic floor and regression suite. | Broader coverage of free speech without losing traceability. |
| **Then** | Templates per body region and per report type (QME/AME/IME); AMA Guides–aware fields that *prepare* (never decide) impairment-rating inputs. | Connects the exam to impairment rating. |
| **Integrate** | Push confirmed, cited findings into report drafting; link them to the record-review evidence. | One evidence chain from records → exam → report. |
| **Measure** | Field-level precision/recall per section on synthetic + consented exams (see docs/EVAL.md); time saved per report; physician edit rate. | Proof for buyers and for the physician. |

Backlog details live in `docs/PLAN.md` (Whisper, pyannote, LLM extraction, backend, auth).

## 9. How to talk about it
- **Rules-based on purpose:** fast, predictable, auditable, and testable in CI. The LLM layer comes next, and it will still have to cite a span for every field.
- **"It understands the conversation":** it tracks what was just asked, so short answers land correctly; findings are filed by meaning, so order doesn't matter; contradictions are caught whichever statement comes first.
- **Speech:** the prototype uses Chrome's built-in recognition. Production runs Whisper locally or in a HIPAA-compliant environment, because exam audio is PHI.
- **Trust:** every field has a timestamp, a speaker and a source sentence; nothing reaches the note without evidence; the physician confirms everything and owns every clinical judgment.
- **Honest limits:** single-mic speaker inference is a heuristic (the physician can override it); the rule set covers spine, shoulder and knee exams; numbers come from speech recognition, so they're flagged when units or sides are missing.

## 10. Rehearsal checklist
- [ ] Fresh Chrome window, zoom 100%, other tabs and notifications closed.
- [ ] Serve on localhost (port 8765), open the page, **click once on the page first** so audio is allowed.
- [ ] Run **Play demo** (Lumbar) with voice on, start to finish. Click *Lumbar flexion*, press Space.
- [ ] **Be the patient** (Knee): allow the mic, answer off-script once, volunteer the old injury early. Confirm the `CTX` tags and the contradiction.
- [ ] Open Director's Cut (D), then the report (G), then Copy.
- [ ] Live mic: say "Lumbar flexion 50 degrees. Actually make that 55." Confirm the correction.
- [ ] Keep `?fast&autoplay` open in a second tab as a backup if voices or the mic fail.
- [ ] Press `I` (intelligence), drag the timeline (time travel, then Esc), press `V` (trace), Director's Cut → Simulate tampering.
- [ ] Export ▾ → FHIR R4 Bundle once and open the JSON to confirm it's clean.
