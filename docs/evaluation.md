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
| 30 demo searches: every home in the right group | 30/30 | 30/30 |
| 2 campus questions: one ambiguous, one unknown | Not supported | 2/2 |
| 36 searches over 500 simulated homes: homes wrongly shown or left out | 0 | 0 |
| Explanations with only correct figures, gaps admitted | 73/73 | 73/73 |

Both gave identical results and order in 30/30 demo and
36/36 simulated searches. The agents call the same services, so the
workflow is not more accurate, and wasn't meant to be.

The 72 simulated searches, both ways, used 1 listing request and 21 travel time requests in
all. The rest came from saved results.

## Conversation

106 phrases a student might type, each checked for the campus, settings and next step the assistant
should give: **106 read correctly now**. A second set of 32, written after the rules and first tried
without changes, scored **21 of 32**. That first try is the better guess for new wording. The rules were then
improved with it, and it scores 32 of 32 now. One person wrote every phrase, so real students will do worse.

## Time

Milliseconds, median / 95th percentile.

| Condition | Runs each | Plain pipeline | Agent workflow | Added | Budget Agent alone | First progress shown |
|---|---|---|---|---|---|---|
| Demo, 8 homes | 200 | 0.11 / 0.13 | 1.7 / 2.01 | 1.59 | 0.25 | 0.49 |
| 500 homes, all saved | 60 | 15.36 / 53.96 | 17.95 / 48.81 | 2.59 | 2.5 | 0.44 |
| 500 homes, nothing saved, simulated 200 ms listing and 500 ms routing | 12 | 780.52 / 858.93 | 787.13 / 839.44 | 6.61 | 2.32 | 1.4 |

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
| Travel times take 2 s, with the agent’s limit set to 0.5 s | Full result, 20 scored, after 2.0 s | Usable: 472 homes listed, 0 scored, problem reported, after 0.6 s |
| Cost calculation fails once | Crash (RuntimeError) | Full result, 20 scored |
| Cost calculation always fails | Crash (RuntimeError) | Clear error |

## Not measured

- **AI wording and AI reading of described searches.** No AI key was available. Tests use a scripted
  stand-in to check that bad answers are rejected, but the quality, speed and cost of real answers
  are unknown.
- Many people searching at once.
