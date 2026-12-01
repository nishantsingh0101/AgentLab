# What we found in Flagsmith while building AgentLab

Things we hit while running hundreds of agent runs through self-hosted Flagsmith (v2.29x, Docker) with the JavaScript SDK (`@flagsmith/flagsmith` 12.6) and the Flagsmith CLI (`@flagsmith/cli` 2.0.0), with how to reproduce each one and how AgentLab handles it. Written to be filed upstream.

## 1. `npx flagsmith` always exits 0, even when the command failed

The npm package `@flagsmith/cli` is a small wrapper (`index.js`) that spawns the platform binary, but never passes the binary's exit code on. A failed command looks like success to a shell or CI step.

```bash
# the binary: exits 1 for a feature that does not exist
node_modules/@flagsmith/cli_windows_amd64/flagsmith.exe feature get no_such_flag -p 10; echo $?   # 1
# the npm wrapper, same command: exits 0
node node_modules/@flagsmith/cli/index.js feature get no_such_flag -p 10; echo $?                   # 0
```

So `npx flagsmith flag update ... && ./deploy.sh` deploys even when the flag update failed.

- **Suggested fix:** in `index.js`, `child.on('exit', (code, signal) => process.exit(code ?? 1))`.
- **AgentLab:** `scripts/lib.mjs` resolves and runs the platform binary directly, so every failure stops the script.

## 2. No inference at all below 50 identities per variant, and nothing says why

Self-hosted Flagsmith computes no chance to win until each variant has 50 identities (`RESULTS_MIN_IDENTITIES_PER_VARIANT = 50` in `experimentation/constants.py`). Below that, the results API returns `inference: null`, and the dashboard shows no verdict, with no message about the threshold. In our first experiment we spent time debugging a "missing" result that was simply below the minimum.

- **Suggested fix:** return the threshold and the current counts with the results (for example `"inference": null, "reason": "needs 50 identities per variant (31 / 50)"`), and show the same in the dashboard.
- **AgentLab:** the decision rule has an explicit `WAITING FOR FLAGSMITH` state, and the pre-registered sample size (120 runs) is chosen so both arms clear 50.

## 3. `flushEvents()` can stay pending forever in plain Node

With the isomorphic SDK in a Node script (no browser), `await flagsmith.flushEvents()` sometimes never settled, so the script hung after its last run. The events were still delivered: they appeared in Flagsmith's results.

- **AgentLab:** `Promise.race([flagsmith.flushEvents(), wait(2500)])`, plus a final wait before the process exits.

## 4. Several SDK instances in one process sent duplicate events

In experiment #16 we ran three agent runs at a time in one Node process, each with its own `createFlagsmithInstance()`. Flagsmith then counted more events than runs: some batches appear to have been sent by more than one instance. Flagsmith counted 126 identities against our 112 runs (14 were identities from the previous experiment on the same flag, the rest duplicated events). We disclosed this with the results.

- **Suggested fix:** document whether instances share an event buffer, or isolate the buffers per instance.
- **AgentLab v2:** one run at a time and one SDK instance at a time per process; studies run side by side as separate processes. The decision rule refuses to decide (`DATA MISMATCH`) unless Flagsmith's count of runs per arm equals the harness log exactly.

## 5. A running experiment cannot be deleted, only completed

`DELETE .../experiments/{id}/` on a running experiment returns "Cannot delete a running experiment. Pause or complete it first." That is reasonable, but completing it rolls out a decision. When a setup script creates an experiment in the wrong project by mistake, there is no clean way to throw it away without recording a decision.

- **Suggested fix:** allow deleting a running experiment that has no exposures yet.
