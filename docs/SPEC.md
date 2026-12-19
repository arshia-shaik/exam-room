# Exam Room: Spec

## 1. The problem
In a medical-legal evaluation, the physician takes a history, examines the patient, and calls out measurements as they go ("lumbar flexion 45 degrees", "straight leg raise positive on the left at 40"). All of it has to end up, accurately, in a long structured report. Today that means dictating afterwards or typing from memory. Errors in a measurement or a quote can matter legally.

Exam Room captures the exam as it happens and turns it into a structured note, with every field traceable to the moment it was said.

## 2. Demo persona
Dr. Elena Ruiz (fictional QME) examining a fictional claimant with a lumbar injury. Same claimant as Paper Storm's `lumbar_strain` case, so the two projects connect.

## 3. Synthetic exams with ground truth (the secret weapon again)
`data/generator/` writes each exam **as a structured truth first**, then a script, then audio:
- `exam.json` — truth: every finding with its value (e.g. `{region: lumbar, motion: flexion, degrees: 45, side: null}`), history statements, pain scores, restrictions discussed, and which line of the script states each one.
- `script.json` — turns with speaker (physician / patient), text, and links to findings. Includes realistic messiness: corrections ("flexion 40… actually 45"), small talk, interruptions, the patient contradicting an earlier answer, numbers said different ways ("forty-five", "four five"), measurements said once and confirmed later.
- `exam.wav` — two TTS voices, natural pauses, optional room noise at 3 levels.
- `alignment.json` — gold start/end time of every turn (known from TTS), so timestamp accuracy is scorable.

Ship 3 demo exams (lumbar, shoulder, knee) and 30 eval exams. Commit a 60-second fixture for CI.

## 4. Pipeline (each stage publishes events to WebSocket + `runs/<id>.jsonl`)
| Stage | Output | UI event |
|---|---|---|
| Capture | audio chunks (file or mic) | `audio.chunk` (waveform grows) |
| VAD + STT | words with timestamps + confidence | `transcript.words` (words appear) |
| Speakers | speaker label per turn | `transcript.turn` (turn colored by speaker) |
| Extract | candidate fields with transcript span + time range | `field.candidate` (field slides into note, pending) |
| Reconcile | corrections override earlier values; contradictions flagged | `field.updated`, `field.conflict` |
| Verify | field grounded in transcript span, or dropped | `field.verified`, `field.dropped` |
| Physician review | confirm / edit / reject per field | `field.confirmed` |
| Export | structured note + report section draft | `note.exported` |

## 5. The note (template, `templates/qme_exam.yaml`)
Sections: History as given by patient · Current complaints & pain scores · Observation & gait · Range of motion (table: region, motion, degrees, side, normal) · Strength · Reflexes · Sensation · Special tests (SLR, Spurling, etc.) · Work status & restrictions discussed · **Physician-only:** impression, impairment, causation, apportionment (never auto-filled).

## 6. UI — the cinematic part
- **Left:** live waveform with a playhead; transcript scrolling below it, turns colored by speaker.
- **Right:** the structured note filling itself. New fields glow in as pending, turn solid when verified.
- **Click any field** → the waveform jumps to that moment, plays the clip, and highlights the words. This is the signature moment.
- **Corrections:** "40… actually 45" shows 40 crossed out and replaced, with both moments linked.
- **Contradictions:** if the patient says "no prior injuries" and later "I hurt my back in 2019", both get a spark and a flag.
- **Range-of-motion table** fills cell by cell, with a small gauge per motion against normal values.
- **Director's Cut drawer (`D`):** live latency per stage, real-time factor, WER so far (in replay vs. gold), model versions, cost.
- Physician review mode: keyboard-first (`J/K` move, `Enter` confirm, `E` edit, `X` reject).

## 7. API
`POST /sessions` (file or live) · `WS /sessions/{id}/events` · `GET /sessions/{id}/transcript|note|fields/{fid}|audio` · `POST /fields/{id}/confirm|edit|reject` · `GET /eval/scorecard` · `POST /runs/{id}/replay`

## 8. Link to Paper Storm (stretch)
Export the confirmed exam note as JSON that Paper Storm's report template reads into its "Physical Examination" section: records → exam → report in one flow.

## 9. Success = the 60–90 second video works
See `docs/DEMO_SCRIPT.md`.
