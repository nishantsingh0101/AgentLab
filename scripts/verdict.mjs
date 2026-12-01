// Terminal version of the AgentLab agent. It prints Flagsmith's verdict for a
// study and STOPS: nothing ships until a person types "ship".
//   npm run verdict -- --study conventions
//   npm run verdict -- --study pr --report     print the readout only (CI)
import { createInterface } from 'node:readline/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import { currentStudy } from './lib.mjs'
import { refresh, readout, toMarkdown, ship } from './agent.mjs'

const study = currentStudy()
// --report (or CI=true): print the readout and stop. No person is at the keyboard in CI.
const reportOnly = process.argv.includes('--report') || process.env.CI === 'true'
await refresh(study)
const r = await readout(study)
const md = toMarkdown(r)
console.log(md)
mkdirSync('.work', { recursive: true })
writeFileSync(`.work/readout-${study.id}.md`, md)
if (reportOnly) {
  console.log(r.verdict === 'SHIP CANDIDATE' ? 'Report only: the agent stops here. A person approves by merging, or by typing "ship" in `npm run verdict` or the console.' : 'Report only. Nothing was changed.')
  process.exit(0)
}
if (String(r.experiment.status).toLowerCase() === 'completed') { console.log('This experiment is already completed in Flagsmith. Nothing more to ship.'); process.exit(0) }
if (r.verdict !== 'SHIP CANDIDATE') { console.log('The rule does not allow shipping, so the agent stops here. Nothing was changed.'); process.exit(0) }

console.log('The agent will now complete the Flagsmith experiment (rolling out the candidate) and open a pull request with the new CLAUDE.md.')
const rl = createInterface({ input: process.stdin, output: process.stdout })
const answer = (await rl.question('Type "ship" to approve, anything else to stop: ')).trim().toLowerCase()
rl.close()
if (answer !== 'ship') { console.log('Stopped. Nothing was changed.'); process.exit(0) }
for (const s of (await ship(r, study)).steps) console.log(`- ${s}`)
