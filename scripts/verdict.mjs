// Terminal version of the AgentLab agent. It prints Flagsmith's verdict and
// STOPS: nothing ships until a person types "ship".
//   node scripts/verdict.mjs
import { createInterface } from 'node:readline/promises'
import { refresh, readout, toMarkdown, ship } from './agent.mjs'

await refresh()
const r = await readout()
console.log(toMarkdown(r))
if (String(r.experiment.status).toLowerCase() === 'completed') { console.log('This experiment is already completed in Flagsmith. Nothing more to ship.'); process.exit(0) }
if (r.verdict !== 'SHIP CANDIDATE') process.exit(0)

console.log('The agent will now complete the Flagsmith experiment (rolling out the candidate) and open a pull request with the new CLAUDE.md.')
const rl = createInterface({ input: process.stdin, output: process.stdout })
const answer = (await rl.question('Type "ship" to approve, anything else to stop: ')).trim().toLowerCase()
rl.close()
if (answer !== 'ship') { console.log('Stopped. Nothing was changed.'); process.exit(0) }
for (const s of (await ship(r)).steps) console.log(`- ${s}`)
