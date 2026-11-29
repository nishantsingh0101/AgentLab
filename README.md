# AgentLab

### A/B test your coding agent's instructions with Flagsmith. A human approves the winner.

Every team now writes a `CLAUDE.md` (or `AGENTS.md`, or skills) for its coding agents, and changes it by gut feeling: "add our conventions", "be more concise". Nobody measures whether a change makes the agent better or just makes it cost more.

**AgentLab turns a CLAUDE.md change into a Flagsmith experiment.** Each agent run is a Flagsmith identity. Flagsmith decides which instructions it gets. Real tests grade the agent's code, and the results come back as Flagsmith events. When Flagsmith's numbers meet a rule written before the runs, the AgentLab agent explains the result and **stops for a person**. Only after a human types `ship` does it complete the experiment and open a pull request with the winning CLAUDE.md.

Toggle Wars (WeMakeDevs × Flagsmith), **Track 02: AI Agents and Feature Flags**.

**Demo video (1:57): https://youtu.be/s9VIOrCoJlE**

![The AgentLab console after shipping: the change under test, 112 agent runs, Flagsmith's verdict, and the human gate](docs/console.jpg)

## How it works

![How AgentLab works](docs/how-it-works.jpg)

```
 instructions/control.md ──┐                                               ┌─ tests_passed
 instructions/candidate.md ┴─ flag: agent_instructions ─► agent run ─► real tests ─┼─ agent_turns
                              (Flagsmith experiment, 50/50)                       └─ tokens_used
                                                                                          │
                      pull request with the winning CLAUDE.md ◄── human types "ship" ◄── verdict (Admin API)
```

1. **`npm run setup`** creates everything in Flagsmith through the Admin API: the multivariate flag `agent_instructions` (control `control`, variant `candidate`), three metrics, and a 50/50 experiment with a written hypothesis.
2. **`npm run run -- 120`** runs the coding agent on the benchmark. Each run is a new Flagsmith identity; `getExperimentFlag('agent_instructions')` picks its CLAUDE.md and records the exposure. The agent (Qwen 3.8 27B on Groq) gets a ticket, writes the file, and real tests grade it. Like an agent iterating on CI, it sees the failing test output and can try again, up to three turns. Then `trackEvent` sends:
   - `tests_passed`: 1 or 0 (primary, higher is better)
   - `agent_turns`: 1 to 3 (lower is better)
   - `tokens_used`: total tokens for the run (lower is better, the cost guardrail)
3. **`npm run console`** opens the AgentLab console at http://localhost:4173: both CLAUDE.md versions with the change marked, the runs as they arrive, Flagsmith's verdict against the rule, and the human gate. The terminal version is `npm run verdict`.
4. **The agent** (`scripts/agent.mjs`, used by both). It asks Flagsmith to recompute, reads the Bayesian result through the Admin API, applies the decision rule and writes a plain-English readout. If the rule says ship, it **stops and asks a person**. On `ship` it calls Flagsmith to complete the experiment and roll out the winning variant, then opens a pull request that replaces `CLAUDE.md`, with the readout as the description. Anything else, and nothing changes.

### The decision rule (written before any run)

Ship the candidate only if: at least 10 runs per arm, Flagsmith gives it at least a **95% chance** to pass more tests, and tokens rise **no more than 20%**. Keep the current CLAUDE.md if it is 95% likely to be better. Anything in between is inconclusive, and nothing changes.

### The benchmark

Six tickets written the way a teammate files them ("Write `addVat(amount, ratePercent)`…"), in [`bench/tasks.mjs`](bench/tasks.mjs). The tickets describe behaviour only. The tests also check the team's conventions (never throw, return `{ ok, value }` or `{ ok, error: 'INVALID_…' }`, money in integer cents), which only the candidate CLAUDE.md spells out. That is the real question a team faces: is it worth putting this knowledge in the instructions, given that it makes every prompt longer?

## Results

Experiment #16 on self-hosted Flagsmith, model Qwen 3.8 27B on Groq, up to three turns per ticket. The rule said ship; approval was typed into the console's gate (in the recorded demo, by the recording script), and the agent completed the experiment and opened [pull request #1](https://github.com/nishantsingh0101/AgentLab/pull/1), which still waits for a human to review and merge.

**From the harness log** (one line per run, written when the tests graded it, with the arm Flagsmith assigned):

| | Current CLAUDE.md | With team conventions | Change |
|---|---|---|---|
| Runs | 61 | 51 | |
| Tests passed | 69% (42 of 61) | **100% (51 of 51)** | +31 points |
| Passed on the first try | 0% | 51% | |
| Turns per ticket | 3.00 | **1.49** | **-50%** |
| Tokens per run | 2,096 | **948** | **-55%** |

The conventions cost about 120 extra tokens per prompt, and save far more by not making the agent fail, read the test output and try again. Better and half the price.

**From Flagsmith** (its Bayesian engine, read through the Admin API): tests passed 59% vs 93%, a +56.8% lift with a 95% interval of +24% to +89% and over 99% chance to win; turns -46%; tokens -51%. All three cleared the decision rule.

![Flagsmith: over 99% winner probability, candidate +56.8%](docs/flagsmith-experiment.jpg)

**What we got wrong, and what it means.** Flagsmith's numbers count 126 identities while the harness ran 112 in this experiment: 14 identities from our earlier two-turn experiment (#15, same flag) were included, and running several SDK instances in parallel inside one process re-sent some events (25 runs have duplicate events). Both make Flagsmith's numbers noisier, not different in direction: the clean log above, on experiment #16 alone, gives the same verdict with a bigger margin (over 99.99% by a Beta-Binomial comparison). Runs now go one at a time by default (`WORKERS=1`), and each new experiment should get fresh identities, which the harness already does.

**Two Flagsmith facts we learned the hard way** (from its source, `experimentation/constants.py`): it shows no chance to win until **each** variant has **50 identities** (`RESULTS_MIN_IDENTITIES_PER_VARIANT`), and the sample-ratio check needs 100 in total. Plan for at least 100 agent runs.

## Run it

Needs Node 20+, Docker and a free Groq key.

```bash
# 1. Self-hosted Flagsmith
git clone https://github.com/Flagsmith/flagsmith && cd flagsmith && docker compose up -d
# create an admin user at http://localhost:8000, then:

# 2. AgentLab
npm install
cp .env.example .env          # add GROQ_API_KEY, FLAGSMITH_EMAIL, FLAGSMITH_PASSWORD (and pick AGENTLAB_PROJECT)
npm run setup                 # flag, metrics and experiment, via the Admin API
npm run run:parallel -- 120   # real agent runs, assigned by Flagsmith (it needs 50 per arm),
                              # in 3 separate processes; about 40 minutes on Groq's free tier
npm run console               # the console: watch the runs, read the verdict, approve
npm run verdict               # or the same in the terminal: it waits for you to type "ship"
npm test                      # the benchmark is valid, and the rule never ships early
```

Self-hosted Flagsmith without a licence allows one project per organisation, so give each AgentLab project its own `AGENTLAB_ORG`.

To test your own instructions, put your current file in `instructions/control.md`, your change in `instructions/candidate.md`, and your own tickets and tests in `bench/tasks.mjs`.

## How Flagsmith is used

| Flagsmith | What it does here |
|---|---|
| Multivariate flag `agent_instructions` | Holds both CLAUDE.md versions; ships the winner |
| Experimentation | 50/50 split of agent runs, exposures, three metrics, Bayesian result |
| JS SDK | `getExperimentFlag` per run, `trackEvent` for every result |
| Admin API | Setup, results refresh and readout, completing the experiment with the winning variant |
| Self-hosted Flagsmith | Everything runs on a local Docker Flagsmith; events land in its Postgres |

## Honest limits

- Six tickets and one model is a small benchmark. The point is the loop, which works for any instructions, tickets and model.
- The agent is a minimal one (one file, up to three turns), not Claude Code itself. Swapping in a headless coding agent only changes `scripts/run.mjs`.
- The human approval is a typed `ship` in the terminal, plus the pull request review. Nothing ships without both.

MIT licence.
