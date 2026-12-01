# AgentLab pre-registration (v2)

Written and committed before any run of the experiments below. The git tag `prereg-v2` marks this commit; the runs, their results and the readouts all come after it. Nothing in this file changes after the tag. Any deviation is reported in the README next to the results.

## Why a v2

The first study (Flagsmith experiment #16) showed the idea works, and also had real weaknesses, all reported in the README:

- the "agent" was one model call that wrote one file, not a coding agent;
- six tiny single-file tickets, one model, one experiment, no replication;
- Flagsmith counted 126 identities against our 112 runs (14 identities from an earlier experiment, and duplicate events from several SDK instances in one process).

v2 fixes each of these, and adds a second hypothesis that we expect to fail.

## The agent

A tool-using agent loop (`scripts/coder.mjs`), the same shape as Claude Code or Codex in headless mode:

- the repository's `CLAUDE.md` is loaded into the agent's context;
- it gets one ticket, and works through five tools: `list_files`, `read_file`, `write_file`, `run_tests` (the repo's own tests plus the ticket's acceptance test, like CI on a pull request) and `finish`;
- a budget of **8 turns** (model calls) per ticket, temperature 0.2;
- it works on a fresh copy of the repository for every run.

## The benchmark

`bench/repo` is a small invoicing library (`ledger`) with existing code and tests. `bench/tasks.mjs` holds 12 tickets: nine add a module (one builds on existing code), three change existing code. The tickets describe behaviour only. Each acceptance test also checks the team conventions (results instead of exceptions, `INVALID_` error codes, integer cents, ISO dates, named exports). The conventions are in the candidate `CLAUDE.md`, and can also be learned by reading the existing code.

Fairness is unit tested (`npm test`): for every ticket, a reference solution that follows the conventions passes, and a plausible solution that ignores them fails. Run `i` gets ticket `i mod 12`, so each arm sees the same mix of tickets in expectation.

## The studies

Each study is its own Flagsmith flag and experiment, 50 / 50, and runs in its own process, one run at a time, so no two SDK instances share a process.

| Study | Flag | Control | Candidate | Model (Groq) |
|---|---|---|---|---|
| `conventions` | `claude_md_conventions` | `instructions/control.md` | `instructions/candidate.md` (adds the five team conventions) | Qwen 3.8 27B |
| `replication` | `claude_md_conventions_replication` | `instructions/control.md` | `instructions/candidate.md` | GPT-OSS 120B |
| `rulebook` | `claude_md_rulebook` | `instructions/control.md` | `instructions/rulebook.md` (adds a 30-rule generic engineering rulebook, no team conventions) | GPT-OSS 20B |

Hypotheses:

- **conventions:** adding the five team conventions to CLAUDE.md makes the agent pass more tickets within 8 turns, in fewer turns, without a large rise in tokens.
- **replication:** the same result holds on a different model.
- **rulebook:** a thorough 30-rule engineering rulebook makes the agent pass more tickets within 8 turns, without a large rise in tokens. We expect this one to fail: the rulebook is long and sounds responsible, but carries none of the knowledge the tickets leave out. It is here to show the gate refusing a change that looks like an improvement.

## Metrics

Sent to Flagsmith with `trackEvent` after every run, analysed by Flagsmith Experimentation:

| Event | Aggregation | Good direction | Role |
|---|---|---|---|
| `tests_passed` | mean of 1/0 | up | Primary: the repo tests and the acceptance test pass at the end of the run |
| `agent_turns` | mean | down | Secondary: model calls used |
| `tokens_used` | mean | down | Guardrail: total tokens |

## Sample size and stopping

- **120 runs per study.** Flagsmith shows no inference below 50 identities per variant, and 120 runs make an arm below 50 unlikely.
- If an arm still has fewer than 50 runs after 120, the study continues in batches of 12 until both arms have 50. No other reason to stop early or to continue.
- The verdict is read once, after the runs finish.

## Decision rule (the agent applies it, a person approves)

For each study, using Flagsmith's own numbers:

1. **NOT ENOUGH RUNS** if either arm has fewer than 50 runs.
2. **DATA MISMATCH** if Flagsmith's count of runs per arm differs from the harness log. Never ship on numbers we cannot reconcile.
3. **SHIP CANDIDATE** if Flagsmith gives the candidate at least a **95% chance** to pass more tickets **and** tokens rise by no more than **20%**.
4. **KEEP CURRENT** if that chance is 5% or less.
5. **INCONCLUSIVE** otherwise. Nothing ships.

SHIP CANDIDATE only makes the agent ask. It completes the experiment and opens a pull request only after a person types `ship`.

## Runs that go wrong

A run that hits an infrastructure error after its exposure (the model API failing after all retries) is recorded as a failed run (`tests_passed` 0) with the turns and tokens it used. It is not retried, so no arm can quietly drop its bad runs. Each such run is marked in the harness log.

## Pilot, disclosed

Before this registration, 18 completed pilot runs (three tickets, both arms, each model), plus one that crashed on the bug below, checked that the agent and grader work and set the turn budget. They were not sent to Flagsmith and are not part of any result. The pilot found one harness bug (reading a directory crashed a run), fixed before this registration.
