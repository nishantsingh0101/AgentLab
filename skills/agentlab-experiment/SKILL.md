---
name: agentlab-experiment
description: Test a change to a coding agent's instructions (CLAUDE.md, AGENTS.md) with a Flagsmith experiment before it ships. Use when someone proposes editing the agent instructions, asks whether an instruction change helps, or wants a CLAUDE.md change measured. Sets up the experiment with the Flagsmith CLI, runs the agent on a benchmark, reads Flagsmith's verdict, and stops for a person before anything ships.
---

# AgentLab: measure a CLAUDE.md change with Flagsmith

You help a team decide whether a change to their coding agent's instructions is an improvement, using a Flagsmith experiment instead of opinion. You never ship the change yourself. A person approves it.

## What you need

- This repository (AgentLab) with `npm install` done. It brings the Flagsmith CLI (`@flagsmith/cli`).
- A running self-hosted Flagsmith (`FLAGSMITH_URL`, default `http://127.0.0.1:8000`) and its admin login in `.env` (`FLAGSMITH_EMAIL`, `FLAGSMITH_PASSWORD`).
- `GROQ_API_KEY` in `.env` for the agent under test.

If any of these is missing, stop and ask the person for it. Never invent keys and never print them.

## Steps

1. **Write the candidate.** Save the proposed instructions as `instructions/<name>.md`. Keep `instructions/control.md` as the team's current file. Show the person the diff and confirm it is the change they mean.

2. **Register the study before any run.** Add an entry to `STUDIES` in `scripts/lib.mjs` with a flag name, the candidate file, the model and a one-sentence hypothesis. Add the same to `PREREGISTRATION.md` with the sample size (at least 50 runs per arm; 120 runs in total is a good default). Commit it. The decision rule must exist before the data does.

3. **Set up Flagsmith with the CLI.**
   ```bash
   npm run setup -- --study <id>
   ```
   This creates the flag and its variant with `flagsmith feature create` and `flagsmith feature variant add`, the metrics and the experiment with `flagsmith api`, starts it at 50 / 50, and writes the experiment id to `.env`. Check it worked:
   ```bash
   npx flagsmith feature get <flag> -p <project id> --json
   ```

4. **Run the agent.** One process per study, one run at a time:
   ```bash
   npm run run -- 120 --study <id>
   ```
   Each run is a Flagsmith identity. Flagsmith picks the CLAUDE.md, the agent works one ticket, the tests grade it, and `tests_passed`, `agent_turns` and `tokens_used` go back to Flagsmith as events. Do not start a second process for the same study, and do not stop early because the numbers look good.

5. **Read the verdict.**
   ```bash
   npm run verdict -- --study <id>
   ```
   It asks Flagsmith to recompute, checks that Flagsmith's run counts match the harness log, and applies the rule: SHIP CANDIDATE, KEEP CURRENT, INCONCLUSIVE, NOT ENOUGH RUNS or DATA MISMATCH. Report the readout to the person exactly as printed, including any mismatch.

6. **Stop.** Whatever the verdict, you stop here and hand over to the person.
   - If it is not SHIP CANDIDATE, say so plainly. Nothing ships. Do not rerun, tweak the rule or add runs to change the outcome.
   - If it is SHIP CANDIDATE, explain what approving does: the experiment is completed in Flagsmith (the candidate is rolled out through the flag) and a pull request replaces CLAUDE.md. Only the person types `ship`, in the terminal prompt or in the console (`npm run console`). Never type it for them.

## Rules you never break

- Never complete a Flagsmith experiment, change a flag's rollout or merge a pull request without the person's explicit approval in this conversation.
- Never change `PREREGISTRATION.md`, the decision rule or the benchmark after a study has started.
- Never report numbers you did not get from Flagsmith or the harness log.
