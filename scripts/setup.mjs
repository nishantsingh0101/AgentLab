// Sets up the experiment on self-hosted Flagsmith through the Admin API, then
// writes the keys into .env. Safe to run again: it finds what exists first.
//   node scripts/setup.mjs
import { FLAG, CONTROL, VARIANT, METRICS, ENV, login, api, all, writeEnv } from './lib.mjs'

// Your own organisation and project names, so AgentLab never touches anything else.
const ORG = process.env.AGENTLAB_ORG || ENV.AGENTLAB_ORG || 'AgentLab'
const PROJECT = process.env.AGENTLAB_PROJECT || ENV.AGENTLAB_PROJECT || 'AgentLab'

const step = (m) => console.log(`- ${m}`)
await login()
step('logged in to self-hosted Flagsmith')

const orgs = await all('/api/v1/organisations/')
const org = orgs.find((o) => o.name === ORG) ?? (await api('POST', '/api/v1/organisations/', { name: ORG }))
const project = (await all(`/api/v1/projects/?organisation=${org.id}`)).find((p) => p.name === PROJECT) ??
  (await api('POST', '/api/v1/projects/', { name: PROJECT, organisation: org.id }).catch((e) => {
    // Self-hosted Flagsmith without a licence allows one project per organisation.
    if (/403/.test(e.message)) throw new Error(`Flagsmith would not create project "${PROJECT}" in organisation "${ORG}" (it allows one project per organisation without a licence). Set AGENTLAB_ORG in .env to a new organisation name.`)
    throw e
  }))
const env = (await all(`/api/v1/environments/?project=${project.id}`)).find((e) => e.name === 'Production') ?? (await api('POST', '/api/v1/environments/', { name: 'Production', project: project.id }))
step(`organisation "${ORG}", project "${PROJECT}", environment "Production"`)

const wh = `/api/v1/environments/${env.api_key}/warehouse-connections/`
if (!(await all(wh)).some((c) => c.config?.source === 'flagsmith_database')) {
  const c = await api('POST', wh, { warehouse_type: 'postgres', config: { source: 'flagsmith_database' }, name: 'Flagsmith database' })
  await api('POST', `${wh}${c.id}/test-warehouse-connection/`).catch(() => null)
}
step('event warehouse connected')

let feature = (await all(`/api/v1/projects/${project.id}/features/?search=${FLAG}`)).find((f) => f.name === FLAG)
feature ??= await api('POST', `/api/v1/projects/${project.id}/features/`, {
  name: FLAG,
  description: "Which CLAUDE.md the coding agent runs with: the team's current one (control) or the candidate.",
  type: 'MULTIVARIATE', default_enabled: true, initial_value: CONTROL, is_server_key_only: false,
})
const optPath = `/api/v1/projects/${project.id}/features/${feature.id}/mv-options/`
const option = (await all(optPath)).find((o) => o.key === VARIANT) ??
  (await api('POST', optPath, { type: 'unicode', string_value: VARIANT, default_percentage_allocation: 0, key: VARIANT, feature: feature.id }))
step(`flag "${FLAG}": control "${CONTROL}", variant "${VARIANT}"`)

const metricPath = `/api/v1/environments/${env.api_key}/experiment-metrics/`
const existing = await all(metricPath)
const ids = {}
for (const [event, [name, aggregation, direction]] of Object.entries(METRICS)) {
  ids[event] = (existing.find((m) => m.name === name) ?? (await api('POST', metricPath, { name, aggregation, direction, definition: { version: 1, event } }))).id
}
step(`metrics: ${Object.keys(METRICS).join(', ')}`)

const expPath = `/api/v1/environments/${env.api_key}/experiments/`
let exp = (await all(expPath)).find((e) => e.feature === feature.id && !['completed', 'ended'].includes(String(e.status).toLowerCase()))
exp ??= await api('POST', expPath, {
  feature: feature.id,
  name: 'CLAUDE.md: current vs with team conventions (3 turns)',
  hypothesis: 'Putting the team conventions in CLAUDE.md lets the coding agent pass more tests on the first try, in fewer turns, without a large rise in tokens.',
  metrics: Object.entries(METRICS).map(([event, [, , , expected]]) => ({ metric: String(ids[event]), expected_direction: expected })),
  experiment_rollout: {
    enabled: true, rollout_percentage: 100,
    feature_state_value: { type: 'string', value: CONTROL },
    multivariate_feature_state_values: [{ multivariate_feature_option: option.id, percentage_allocation: 50 }],
    audience: { match: 'any', segment_ids: [] },
  },
})
if (!['running', 'started', 'active'].includes(String(exp.status).toLowerCase())) await api('POST', `${expPath}${exp.id}/start/`).catch(() => null)
step(`experiment #${exp.id} running, 50 / 50`)

writeEnv({ FLAGSMITH_ENVIRONMENT_KEY: env.api_key, FLAGSMITH_EXPERIMENT_ID: String(exp.id), FLAGSMITH_PROJECT_ID: String(project.id) })
step('keys written to .env (not committed)')
