# Exam Room

**The note writes itself while the physician examines, and every line can be traced back to the second it was said.**

An evidence-linked ambient scribe for medical-legal evaluations (QME / AME / IME). It listens to the exam, places each finding in a structured note, links every value to its source sentence, flags corrections, contradictions and gaps, and leaves every clinical judgment to the physician.

> **Synthetic data only.** Charts use generated IDs (`SYN-0417`); no names or real identifiers are stored. Exam Room documents what was said. It does not diagnose, rate impairment or give medical advice.

## Open it

- **Hosted:** enable GitHub Pages for this repo (Settings → Pages → branch `main`, folder `/`). The root `index.html` opens `app/Exam_Room.html`.
- **Locally:** `cd app && python -m http.server 8765` → http://127.0.0.1:8765/Exam_Room.html (Chrome).
- Quick check without audio: `Exam_Room.html?fast&autoplay`.

No build server, no backend, **no API key, and no AI model doing the extraction**. The whole app is one static HTML file. (Optional gesture control loads Google's MediaPipe hand-tracking model in the browser when you switch it on.)

Deploys as-is to **GitHub Pages** or **Vercel** (framework: Other, no build command, output: repo root).

## How it works for a physician

0. **Start the day.** The workspace shows today's schedule, visits waiting for your signature, and what's connected (mic, phone, speech-to-text, EHR export, gestures).
1. **Open the chart.** Press `C` (Patient charts), or *Start visit* from today's schedule. Find the chart by its ID, or create a new synthetic one. Follow-ups open the same chart as the next visit.
2. **Examine and talk normally.** Choose *Live mic* (or *Be the patient* to rehearse with a voiced physician). Exam Room transcribes, labels who is speaking, and places findings into the note as they're said, in any order.
3. **Speak naturally, including corrections.** "Flexion forty… actually forty-five" updates the value and keeps the old one visible. "Scratch that" withdraws a finding. Short answers like "about a seven" land correctly because it tracks what was just asked.
4. **Hands busy? Use gestures (optional).** Gloved, hands on the patient: hold a closed fist to pause recording during a sensitive moment, point left or right so "flexion 110" gets the right side, thumb up or down to confirm or reject.
5. **Watch what it flags, not what it decides.**
   - Amber: needs review (missing unit or side, corrected value, low confidence).
   - Red: history contradiction.
   - Dashed chips: exam items not yet documented ("Left rotation").
   - Side-to-side differences in measured values.
   - "Exam Room, what's missing?" opens the gaps hands-free.
5. **Review in one pass.** Click any finding: the source sentence, rule, context and flags appear, with Play / Confirm / Reject. `Shift+Enter` confirms every clean, verified finding; the flagged ones need a look each.
6. **Draft, sign, log.** The report section is generated from confirmed findings with a citation on every phrase. Impression, impairment, causation and apportionment stay blank for the physician. **Sign & log** records the visit in the chart with an integrity hash.
7. **Next follow-up.** Open the chart, start visit 2. Measured findings are compared with the previous visit automatically ("flexion ▲5° vs prior").

## What runs where

| Step | How |
|---|---|
| Audio capture | Browser `getUserMedia` + Web Audio API (level meter, local recording for click-to-replay) |
| Speech → text | Chrome **Web Speech API** (built in; audio is processed by Google's speech service, so synthetic data only) |
| Physician voice (demo / role-play) | Browser `speechSynthesis` (OS / browser voices) |
| Who is speaking | Role-play: known by turn. Live mic: a small rule-based classifier (exam vocabulary and questions vs. first-person narrative); `Tab` overrides |
| Understanding the dialogue | Rules that track what the physician just asked (pain, dates, prior injuries, mechanism, work) |
| Extraction | Hand-written, deterministic rules in `app/extract.js` (number words, °, "4+/5", sides, corrections, retractions, contradictions) |
| Verification | Every finding's evidence must appear verbatim in its source turn, or it's dropped |
| Completeness, asymmetry | Region templates and left/right comparison in `extract.js` |
| Report | Fixed templates over confirmed findings; nothing paraphrased |
| Audit trail, sign & log | SHA-256 hash chain of every event (WebCrypto) |
| Charts, visits | Browser `localStorage` (on this device only) |
| Hands-free gestures (optional) | MediaPipe Hand Landmarker, on-device: closed fist held ~1 s = privacy pause / resume · point left or right = set the side for unsided measurements (flagged for review) · thumb up / down = confirm / reject · open-hand swipe = next / previous finding · pinch = replay the source |
| Phone | Same link; responsive recorder-first layout (no cross-device sync yet) |
| Export | JSON, FHIR R4 Bundle (Observation + DocumentReference + Provenance), audit chain, PDF |

## Tests

```bash
python app/build.py           # inlines app/*.js and app.css into app/Exam_Room.html
node tests/extract.test.js    # rules, scenarios, answer keys, dictation phrasings, voice commands
```

The same hand-labelled answer keys power the in-app **Benchmark** (`B`): 60/60 findings, 100% precision and recall on the three synthetic exams, 16/16 robustness probes. It's a small synthetic set: it shows the pipeline works, not clinical accuracy at scale.

Docs: [Spec](docs/SPEC.md) · [Plan](docs/PLAN.md) · [Eval](docs/EVAL.md)

Built by Arshia Shaik.
