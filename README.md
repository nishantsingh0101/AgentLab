# AgentLab

### A/B test your coding agent's instructions with Flagsmith. The agent reads the result and stops. A person decides what ships.

**Demo video (1:57): https://youtu.be/s9VIOrCoJlE** · Toggle Wars (WeMakeDevs × Flagsmith) · **Track 02: AI Agents and Feature Flags** · also fits Track 03 (built on self-hosted Flagsmith)

![The AgentLab console after shipping: the change under test, the agent runs, Flagsmith's verdict, and the human gate](docs/console.jpg)

## In one minute

- **The problem.** Every team now gives its coding agents a `CLAUDE.md` (or `AGENTS.md`, or skills) and edits it by gut feeling. Nobody measures whether an edit makes the agent better, or just makes every run cost more.
- **What we built.** AgentLab turns a CLAUDE.md change into a **Flagsmith experiment**. Both versions sit behind one flag. Every agent run is a Flagsmith identity, real tests grade the code, and the results go back to Flagsmith as events. An agent reads Flagsmith's verdict, checks it against a rule written before any run, and **stops for a person**. Only after someone types `ship` does it complete the experiment and open a pull request with the winning CLAUDE.md.
- **What it found.** Adding the team's conventions to CLAUDE.md took the agent from **69% to 100%** of tickets passed, in **half the turns**, for **55% fewer tokens**. Flagsmith gave the change **over a 99% chance** to win.

## Contents

1. [The problem](#1-the-problem)
2. [What we built](#2-what-we-built)
3. [How Flagsmith fits in](#3-how-flagsmith-fits-in)
4. [How it works, step by step](#4-how-it-works-step-by-step)
5. [Where the agent stops: the human gate](#5-where-the-agent-stops-the-human-gate)
6. [The benchmark](#6-the-benchmark)
7. [Results](#7-results)
8. [What went wrong, honestly](#8-what-went-wrong-honestly)
9. [Run it yourself](#9-run-it-yourself)
10. [Use it on your own instructions](#10-use-it-on-your-own-instructions)
11. [Project structure](#11-project-structure)
12. [How this meets the Track 02 criteria](#12-how-this-meets-the-track-02-criteria)
13. [Limits and next steps](#13-limits-and-next-steps)
14. [Built with, and how we used AI tools](#14-built-with-and-how-we-used-ai-tools)

## 1. The problem

A coding agent's instructions are now part of the codebase. Teams write them, review them and change them every week: "add our error-handling rules", "tell it to always write tests", "make it more concise". Each edit is a bet:

- **More instructions** can make the agent get it right the first time,
- or they can make **every single prompt longer and more expensive** for no gain.

Today that bet is settled by someone trying three examples and saying "it felt better". There is no control group, no metric, no record of why the change was made, and nobody signs off on the evidence. That is exactly the kind of decision feature flags and experiments were invented for, and nobody applies them to agent instructions.

## 2. What we built

AgentLab is a small, focused tool with four parts:

| Part | What it does | Where |
|---|---|---|
| **Setup** | Creates the flag, three metrics and a 50/50 experiment in Flagsmith through the Admin API | `npm run setup`, [`scripts/setup.mjs`](scripts/setup.mjs) |
| **Harness** | Runs a real coding agent on real tickets. Flagsmith picks each run's CLAUDE.md; real tests grade the code; results go back as events | `npm run run:parallel`, [`scripts/run.mjs`](scripts/run.mjs) |
| **The agent** | Reads Flagsmith's verdict, applies the decision rule, writes a readout, **waits for a person**, then completes the experiment and opens a PR | [`scripts/agent.mjs`](scripts/agent.mjs) |
| **Console** | One page for the whole loop: the change under test, the runs as they arrive, Flagsmith's verdict, and the approval gate | `npm run console`, [`public/index.html`](public/index.html) |

The console has four sections, read top to bottom like a lab notebook:

1. **The change under test:** both CLAUDE.md versions side by side, the added lines marked.
2. **Agent runs:** each run's identity, the instructions Flagsmith gave it, the ticket, pass or fail, turns and tokens.
3. **Flagsmith's verdict:** each metric with Flagsmith's chance that the candidate is better, and the decision rule checked line by line.
4. **The human gate:** the verdict in plain words, what the agent will do if approved, and an input that only accepts `ship`.

## 3. How Flagsmith fits in

Flagsmith is not a side integration here; it is the engine. Without it there is no assignment, no measurement and no rollout.

| Flagsmith feature | What it does in AgentLab |
|---|---|
| **Multivariate flag** `agent_instructions` | Holds both versions: control value `control` (today's CLAUDE.md) and variant `candidate` (the proposed edit). After approval, it ships the winner. |
| **Experimentation** | Splits agent runs 50/50, records exposures, aggregates three metrics, and computes a Bayesian chance to win with credible intervals. |
| **JavaScript SDK** | Every run calls `getExperimentFlag('agent_instructions')` to get its instructions and record the exposure, then `trackEvent` for each result. |
| **Admin API** | Setup, refreshing and reading results, and completing the experiment with the winning variant. |
| **Self-hosted Flagsmith** | Everything runs against Flagsmith in Docker; SDK events land in its own Postgres, used as the experiment warehouse. |

**In the code.** Each agent run is one identity:

```js
// scripts/run.mjs: Flagsmith decides which instructions this run gets
const fs = createFlagsmithInstance()
await fs.init({ environmentID, api, identity: `run_${stamp}_${i}`, enableEvents: true, eventProcessorConfig: { eventsApiUrl } })
const arm = String(fs.getExperimentFlag('agent_instructions')?.value ?? 'control')   // records the exposure
const instructions = readFileSync(`instructions/${arm}.md`, 'utf8')

// ...the agent solves the ticket, real tests grade it...

fs.trackEvent('tests_passed', { value: r.pass ? 1 : 0 })
fs.trackEvent('agent_turns', { value: r.turns })
fs.trackEvent('tokens_used', { value: r.tokens })
```

**The metrics**, created by setup:

| Event | Aggregation | Better | Role |
|---|---|---|---|
| `tests_passed` | mean of 1/0 | higher | primary |
| `agent_turns` | mean | lower | efficiency |
| `tokens_used` | mean | lower | cost guardrail |

**Admin API calls the agent makes:**

| When | Call |
|---|---|
| Setup | `POST /auth/login/`, organisation, project, environment, warehouse connection, `POST /projects/{id}/features/` (the flag), `mv-options/` (the variant), `experiment-metrics/`, `experiments/`, `experiments/{id}/start/` |
| Verdict | `POST /experiments/{id}/results/refresh/`, `GET /experiments/{id}/results/`, `GET /experiments/{id}/` |
| Ship (after approval) | `POST /experiments/{id}/complete/` with `{ rollout_decision: 'variant', rollout_variant }` |

![Flagsmith dashboard: the experiment with over 99% winner probability, candidate +56.8%](docs/flagsmith-experiment.jpg)

## 4. How it works, step by step

![How AgentLab works: two CLAUDE.md versions, Flagsmith, agent runs graded by real tests, the agent, and a person typing ship](docs/how-it-works.jpg)

1. **Set up.** `npm run setup` logs in to self-hosted Flagsmith and creates the organisation, project, environment, warehouse connection, the `agent_instructions` flag with its variant, the three metrics, and a 50/50 experiment with the hypothesis written in. It is safe to run again: it finds what exists before creating anything.
2. **Run.** `npm run run:parallel -- 120` starts real agent runs in three separate processes. For each run:
   1. A new identity asks Flagsmith for `agent_instructions`, and gets `control` or `candidate`.
   2. The agent (Qwen 3.8 27B on Groq) gets that CLAUDE.md as its system prompt and a ticket from the benchmark, and writes the file.
   3. Real tests grade it. If they fail, the agent sees the failing output and tries again, up to three turns, like an agent iterating on CI.
   4. The result goes back to Flagsmith as three events, and one line goes to the harness log for the console.
3. **Wait for Flagsmith.** Flagsmith computes a chance to win only once each variant has **50 identities**. Until then the agent reports "waiting for Flagsmith" and nothing can ship.
4. **Verdict.** The agent asks Flagsmith to recompute, reads the result through the Admin API, and applies the decision rule.
5. **Stop.** If the rule says ship, the agent explains why and stops. The console's approve button stays disabled until a person types `ship`.
6. **Ship.** Only then does it complete the Flagsmith experiment, rolling the candidate out through the same flag, and open a GitHub pull request that replaces `CLAUDE.md`, with the full readout as the description. The pull request is a second human review before anything merges.

## 5. Where the agent stops: the human gate

| The agent does on its own | The agent never does on its own |
|---|---|
| Creates the flag, metrics and experiment | Ship anything |
| Runs the agents and records every result in Flagsmith | Complete the experiment |
| Asks Flagsmith to recompute and reads the verdict | Change the flag's rollout |
| Checks the decision rule and explains it | Open a pull request |
| Refuses when the rule is not met | Merge the pull request (that stays with a reviewer) |

**The decision rule, written before any run.** Ship the candidate only if all three hold:

1. At least 10 runs per arm (and Flagsmith itself needs 50 per variant before it computes anything).
2. Flagsmith gives the candidate at least a **95% chance** to pass more tests.
3. Tokens rise **no more than 20%**.

If the current CLAUDE.md is 95% likely to be better, the verdict is "keep current". Anything in between is "inconclusive", and nothing changes.

**Safety built in, and tested** ([`test/agentlab.test.mjs`](test/agentlab.test.mjs)):

- The rule is a pure function, tested to never ship below 95%, with too few runs, over the token limit, with an unknown token change, or while Flagsmith has not computed a result.
- The approve button and the `/api/ship` endpoint accept only the word `ship`, and only when the rule is met.
- Once an experiment is completed, both the console and the terminal refuse to ship again, even after a restart.

## 6. The benchmark

Six tickets in [`bench/tasks.mjs`](bench/tasks.mjs), written the way a teammate files them. **The tickets describe behaviour only.** The tests also check the team's conventions, which only the candidate CLAUDE.md spells out:

> Functions never throw: return `{ ok: true, value }` or `{ ok: false, error: 'INVALID_…' }`. Money is an integer number of cents. Dates are ISO 8601 strings in UTC. Named exports only.

| Ticket | What the teammate asks for |
|---|---|
| `duration` | `parseDuration("1h30m")` returns minutes |
| `vat` | `addVat(amount, ratePercent)` adds VAT |
| `days` | `daysBetween(a, b)` counts whole days |
| `split` | `splitBill(total, people)` splits as evenly as possible |
| `isodate` | `toDateString(input)` turns a timestamp or Date into a date string |
| `percent` | `parsePercent("12.5%")` reads a percentage |

This is the real question a team faces: is it worth putting this knowledge in the instructions, when it makes every prompt longer?

**The benchmark is proven fair.** `npm test` checks, for every ticket, that a correct solution that follows the conventions passes, and that a solution with correct behaviour but no conventions fails. So the tests measure exactly what the instructions change.

## 7. Results

Experiment #16 on self-hosted Flagsmith, Qwen 3.8 27B on Groq, up to three turns per ticket.

**From the harness log** (one line per run, written when the tests graded it, with the arm Flagsmith assigned):

| | Current CLAUDE.md | With team conventions | Change |
|---|---|---|---|
| Runs | 61 | 51 | |
| Tests passed | 69% (42 of 61) | **100% (51 of 51)** | +31 points |
| Passed on the first try | 0% | 51% | |
| Turns per ticket | 3.00 | **1.49** | **-50%** |
| Tokens per run | 2,096 | **948** | **-55%** |

**From Flagsmith** (its Bayesian engine, read through the Admin API):

| Metric | Current | Candidate | Lift | Chance candidate is better |
|---|---|---|---|---|
| Tests passed | 59% | 93% | +56.8% (95% interval +24% to +89%) | over 99% |
| Agent turns | 2.58 | 1.38 | -46.4% | over 99% |
| Tokens used | 1,801 | 879 | -51.2% | over 99% |

All three rule checks passed, the agent stopped, approval was typed into the gate, and the agent completed the experiment and opened [pull request #1](https://github.com/nishantsingh0101/AgentLab/pull/1), which still waits for a human to review and merge.

![Flagsmith analysis: credible intervals and win probability per variant](docs/flagsmith-analysis.jpg)

![The pull request the agent opened, with the readout as its description](docs/pull-request.jpg)

**What it means.** The conventions cost about 120 extra tokens per prompt, and save far more by not making the agent fail, read the test output and try again. The longer CLAUDE.md is both better and half the price.

**Time saved.** By hand, this means creating a flag, metrics and an experiment, running a hundred agent runs, collecting the results, reading the statistics and writing it up for review: an afternoon at least. With AgentLab it is three commands and one human decision, and the evidence arrives in the pull request.

## 8. What went wrong, honestly

- **Flagsmith's numbers are slightly noisier than the harness log.** Flagsmith counted 126 identities where the harness ran 112 in experiment #16: 14 identities from our earlier two-turn experiment (#15, same flag) were included, and running several SDK instances in parallel inside one process re-sent some events. Both pull Flagsmith's numbers around without changing the direction: the clean log, on #16 alone, gives the same verdict by a bigger margin (over 99.99% by a Beta-Binomial comparison). Fixes: runs default to one per process, `run:parallel` uses separate processes, and every process gets unique identities.
- **In the recorded demo, the approval was typed by the recording script**, not by hand. The gate itself is real, and the pull request still needs a human to merge.
- **Flagsmith facts we only found in its source** (`experimentation/constants.py`): no chance to win until each variant has **50 identities** (`RESULTS_MIN_IDENTITIES_PER_VARIANT`), and the sample-ratio check needs 100 in total. Plan for at least 100 agent runs.

## 9. Run it yourself

**Needs:** Node 20+, Docker, and a free Groq API key (console.groq.com).

```bash
# 1. Self-hosted Flagsmith
git clone https://github.com/Flagsmith/flagsmith && cd flagsmith && docker compose up -d
# open http://localhost:8000 and sign up: the first account is the admin

# 2. AgentLab
git clone https://github.com/nishantsingh0101/AgentLab && cd AgentLab
npm install
npm test                      # 19 tests: the benchmark is fair and the rule never ships early
cp .env.example .env          # fill in the values below
npm run setup                 # flag, metrics and experiment, through the Admin API
npm run run:parallel -- 120   # real agent runs in 3 processes (Flagsmith needs 50 per variant);
                              # about 40 minutes on Groq's free tier
npm run console               # open http://localhost:4173: watch, read the verdict, approve
npm run verdict               # or the same in the terminal: it waits for you to type "ship"
```

**`.env`:**

| Variable | What it is |
|---|---|
| `FLAGSMITH_URL` | Your Flagsmith, default `http://127.0.0.1:8000` |
| `FLAGSMITH_EMAIL`, `FLAGSMITH_PASSWORD` | Your Flagsmith admin login (required) |
| `AGENTLAB_ORG`, `AGENTLAB_PROJECT` | Names for your organisation and project, created if missing |
| `GROQ_API_KEY` | Free key from Groq |
| `GROQ_MODEL` | Optional, default `qwen/qwen3.8-27b` |
| `FLAGSMITH_ENVIRONMENT_KEY`, `FLAGSMITH_EXPERIMENT_ID`, `FLAGSMITH_PROJECT_ID` | Written by `npm run setup` |

**Good to know:**

- Self-hosted Flagsmith without a licence allows **one project per organisation**, so give each AgentLab project its own `AGENTLAB_ORG`. Setup explains this if you hit it.
- Opening a pull request needs the [GitHub CLI](https://cli.github.com) logged in and a remote for the repo. Without one, the agent commits the change on a local branch instead.
- `.env` and `.work/` (the run log) are git-ignored.

## 10. Use it on your own instructions

1. Put your current file in `instructions/control.md` and your proposed edit in `instructions/candidate.md`.
2. Replace the tickets and tests in `bench/tasks.mjs` with tasks from your own codebase (each has a `ticket`, a `file` and a `test`).
3. Pick a new `AGENTLAB_PROJECT` (and `AGENTLAB_ORG`), then `npm run setup`, `npm run run:parallel -- 120`, `npm run console`.

## 11. Project structure

```
instructions/
  control.md        today's CLAUDE.md (arm A)
  candidate.md      the proposed edit (arm B)
bench/tasks.mjs     six tickets with hidden tests
scripts/
  setup.mjs         creates everything in Flagsmith (Admin API)
  run.mjs           one agent run per Flagsmith identity (SDK)
  run-parallel.mjs  the same, in separate processes
  agent.mjs         verdict, decision rule, and ship after approval
  verdict.mjs       the agent in the terminal
  server.mjs        the console's server and its human gate
  lib.mjs           settings and the Admin API client
public/index.html   the AgentLab console
test/               the benchmark and the decision rule, tested
docs/               screenshots
```

## 12. How this meets the Track 02 criteria

| What judges look for | Where it is |
|---|---|
| **Uses the Flagsmith CLI, API or MCP server** | The Admin API for setup, verdict and completing the experiment; the SDK for every run ([section 3](#3-how-flagsmith-fits-in)) |
| **Saves real time** | An afternoon of setup, runs, stats and write-up becomes three commands ([section 7](#7-results)) |
| **A human approves changes** | The agent stops at a gate that accepts only `ship`, and the change lands as a pull request a human must merge ([section 5](#5-where-the-agent-stops-the-human-gate)) |
| **Clear output** | The console, and a readout with every number, written into the pull request ([section 7](#7-results)) |

## 13. Limits and next steps

- **Small benchmark:** six tickets and one model. The loop is the point; it works for any instructions, tickets and model.
- **A minimal agent:** one file, up to three turns. A headless coding agent (Claude Code, Codex) only changes how `scripts/run.mjs` calls the model.
- **Next:** more metrics (review comments, lint errors), testing skills and `AGENTS.md` the same way, and a GitHub Action that runs an AgentLab experiment on every pull request that touches `CLAUDE.md`.

## 14. Built with, and how we used AI tools

Node.js (no framework, one dependency: the Flagsmith JavaScript SDK), self-hosted Flagsmith in Docker with its Admin API and Experimentation, the GitHub CLI for the pull request, and `node --test` for the 19 tests. The console is one HTML file with no build step.

AI tools: the coding agent under test is Qwen 3.8 27B on Groq, called from `scripts/run.mjs`. Claude Code helped write and review the code, tests and this README. Every verdict in this README is Flagsmith's own analysis.

MIT licence.
