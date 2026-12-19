# Plan

Rule: every milestone ends runnable, tests green, a LEARNING_NOTES entry, a commit.

## M0. Setup
- [ ] Repo `examroom`. Copy infra pattern from paperstorm (Compose, uv, Makefile, CI, /health, /status). Use ports 5452 / 6399 / 8020 / 3020 so all three projects can run side by side.

## M1. Synthetic exams with gold labels
- [ ] `exam.json` schema + lumbar exam generator (findings first, then script).
- [ ] Script messiness: corrections, number variants, small talk, contradictions, interruptions.
- [ ] Local TTS with two voices → `exam.wav` + gold `alignment.json`. Optional noise levels.
- [ ] Shoulder and knee exams; 30 eval exams; 60 s CI fixture.

## M2. Transcription
- [ ] faster-whisper with word timestamps; file mode then chunked streaming with VAD.
- [ ] Speaker labels (pyannote or fallback).
- [ ] Eval: WER per noise level, speaker accuracy, timestamp error, real-time factor.

## M3. First visual slice ← record a rough clip
- [ ] Waveform + live transcript driven by real events. Replay mode end to end.
- [ ] Director's Cut drawer.

## M4. Extraction + reconciliation
- [ ] Rules baseline for measurements (degrees, sides, positive/negative tests, pain scores, number words).
- [ ] LLM extraction with JSON schema; local fallback.
- [ ] Corrections and contradictions.
- [ ] Eval: field precision/recall, measurement value accuracy, correction handling.

## M5. Verifier + note UI
- [ ] Every field must map to a transcript span; otherwise dropped.
- [ ] Note panel, click-to-jump-to-audio, ROM table with gauges, correction and contradiction animations.

## M6. Physician review + export
- [ ] Keyboard review mode; audit of every confirm/edit/reject.
- [ ] Export note JSON + report section; optional handoff into Paper Storm.

## M7. Polish + ship
- [ ] Scorecard, README with GIF, reduced motion, light/dark, Playwright replay test.
- [ ] Record the video.

## Backlog
-
