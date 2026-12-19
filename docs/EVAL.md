# Evaluation

Gold labels come from the generator (`exam.json`, `alignment.json`). `make eval` scores all eval exams.

| Stage | Metric | Baseline | Main |
|---|---|---|---|
| STT | Word error rate (clean / light / heavy noise) | whisper small | whisper medium / large-v3 |
| Speakers | Turn-level speaker accuracy | 2-cluster fallback | pyannote |
| Timestamps | Mean start/end error per field (s) | — | — |
| Extraction | Field precision / recall | rules | LLM + schema |
| Measurements | Exact value accuracy (degrees, side, +/−) | rules | LLM |
| Corrections | % corrections resolved to the final value | — | — |
| Contradictions | Recall of planted contradictions | — | — |
| Verifier | Ungrounded fields shipped (target 0) | — | — |
| System | Real-time factor, end-to-end latency per field | — | — |

## Results
_Real numbers only._

## What synthetic audio can't show
- TTS voices are cleaner and more regular than real speech; accents and overlapping talk are under-represented.
- Scripts are written by the same person who labels them.
- No clinician has validated the note format yet.
