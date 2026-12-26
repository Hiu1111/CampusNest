# Agent workflow evaluation

Measured 2026-12-26 on Darwin arm64, Python 3.12.7. Written by
`backend/evaluation/run.py`; don't edit by hand. To repeat it, from `backend`:

```bash
.venv/bin/python -m evaluation.run
```

It compares the LangGraph workflow with the plain pipeline (`run_search`) it was built from.
It uses demo homes and simulated services, so no live request is made. AI is off. These numbers
say nothing about real listings, real commute times or how a deployed server performs.

## Accuracy

The right answers come from `evaluation/checker.py`, which reads the raw data and shares no
filter or cost code with the app.

| Check | Plain pipeline | Agent workflow |
|---|---|---|
| 25 demo searches: every home in the right group | 25/25 | 25/25 |
| 2 campus questions: one ambiguous, one unknown | Not supported | 2/2 |
| 36 searches over 500 simulated homes: homes wrongly shown or left out | 0 | 0 |
| Explanations with only correct figures, gaps admitted | 58/58 | 58/58 |

Both gave identical results and order in 25/25 demo and
36/36 simulated searches. The agents call the same services, so the
workflow is not more accurate, and wasn't meant to be.

The 72 simulated searches, both ways, used 1 listing request and 21 travel time requests in
all. The rest came from saved results.

## Time

Milliseconds, median / 95th percentile.

| Condition | Runs each | Plain pipeline | Agent workflow | Added | Budget Agent alone | First progress shown |
|---|---|---|---|---|---|---|
| Demo, 8 homes | 200 | 0.1 / 0.12 | 1.69 / 1.97 | 1.59 | 0.22 | 0.4 |
| 500 homes, all saved | 60 | 14.89 / 39.06 | 17.3 / 49.28 | 2.41 | 2.12 | 0.43 |
| 500 homes, nothing saved, simulated 200 ms listing and 500 ms routing | 12 | 776.93 / 780.98 | 787.29 / 833.68 | 10.35 | 1.83 | 1.37 |

The workflow is **not faster**. It adds a few milliseconds for coordination. Running Budget beside
Transportation saves at most the Budget Agent's own time, because adding up costs is quick. What the
user gains is seeing progress early instead of waiting for everything.

## Failures

| What goes wrong | Plain pipeline | Agent workflow |
|---|---|---|
| Listing service answers with an error | Clear error | Clear error |
| Listing service unreachable | Clear error | Clear error |
| Unexpected error in the listing code | Crash (RuntimeError) | Clear error |
| Travel time service answers with an error | Usable: 472 homes listed, 0 scored, problem reported | Usable: 472 homes listed, 0 scored, problem reported |
| Travel time service sends nonsense | Usable: 472 homes listed, 0 scored, problem reported | Usable: 472 homes listed, 0 scored, problem reported |
| Unexpected error in the travel time code | Crash (RuntimeError) | Usable: 472 homes listed, 0 scored, problem reported |
| Travel times take 2 s, with the agent’s limit set to 0.5 s | Full result, 20 scored, after 2.0 s | Usable: 472 homes listed, 0 scored, problem reported, after 0.5 s |
| Cost calculation fails once | Crash (RuntimeError) | Full result, 20 scored |
| Cost calculation always fails | Crash (RuntimeError) | Clear error |

## Not measured

- **AI wording and AI reading of described searches.** No AI key was available. Tests use a scripted
  stand-in to check that bad answers are rejected, but the quality, speed and cost of real answers
  are unknown.
- Many people searching at once.
