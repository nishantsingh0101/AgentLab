# AgentLab

### A/B test your coding agent's instructions with Flagsmith. A human approves the winner.

Every team now writes a `CLAUDE.md` (or `AGENTS.md`, or skills) for its coding agents, and changes it by gut feeling: "add our conventions", "be more concise". Nobody measures whether a change makes the agent better or just makes it cost more.

**AgentLab turns a CLAUDE.md change into a Flagsmith experiment.** Each agent run is a Flagsmith identity. Flagsmith decides which instructions it gets. Real tests grade the agent's code, and the results come back as Flagsmith events. When Flagsmith's numbers meet a rule written before the runs, the AgentLab agent explains the result and **stops for a person**. Only after a human types `ship` does it complete the experiment and open a pull request with the winning CLAUDE.md.

Toggle Wars (WeMakeDevs × Flagsmith), **Track 02: AI Agents and Feature Flags**.

## How it works

```
 instructions/control.md ──┐                                               ┌─ tests_passed
 instructions/candidate.md ┴─ flag: agent_instructions ─► agent run ─► real tests ─┼─ agent_turns
                              (Flagsmith experiment, 50/50)                       └─ tokens_used
                                                                                          │
                      pull request with the winning CLAUDE.md ◄── human types "ship" ◄── verdict (Admin API)
```

1. **`npm run setup`** creates everything in Flagsmith through the Admin API: the multivariate flag `agent_instructions` (control `control`, variant `candidate`), three metrics, and a 50/50 experiment with a written hypothesis.
2. **`npm run run -- 40`** runs the coding agent on the benchmark. Each run is a new Flagsmith identity; `getExperimentFlag('agent_instructions')` picks its CLAUDE.md and records the exposure. The agent (Qwen 3.8 27B on Groq) gets a ticket, writes the file, and real tests grade it. Like an agent iterating on CI, it sees the failing test output and can try again, up to three turns. Then `trackEvent` sends:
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

RESULTS_PLACEHOLDER

## Run it

Needs Node 20+, Docker and a free Groq key.

```bash
# 1. Self-hosted Flagsmith
git clone https://github.com/Flagsmith/flagsmith && cd flagsmith && docker compose up -d
# create an admin user at http://localhost:8000, then:

# 2. AgentLab
npm install
cp .env.example .env          # add GROQ_API_KEY, FLAGSMITH_EMAIL, FLAGSMITH_PASSWORD
npm run setup                 # flag, metrics and experiment, via the Admin API
npm run run -- 40             # 40 real agent runs, assigned by Flagsmith
npm run console               # the console: watch the runs, read the verdict, approve
npm run verdict               # or the same in the terminal: it waits for you to type "ship"
```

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
