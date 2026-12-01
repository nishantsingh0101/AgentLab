// Sets up AgentLab on self-hosted Flagsmith with the Flagsmith CLI, then writes
// the keys into .env. Safe to run again: every step finds what exists first.
//   npm run setup                       every study in PREREGISTRATION.md
//   npm run setup -- --study rulebook   one study
//
// The one call outside the CLI is the first admin login, which creates the
// organisation API key that every later CLI call uses.
import { STUDIES, REGISTERED, CONTROL, VARIANT, METRICS, ENV, BASE, adminToken, flagsmith, api, all, writeEnv, readEnv, saveExperimentId } from './lib.mjs'

const ORG = process.env.AGENTLAB_ORG || ENV.AGENTLAB_ORG || 'AgentLab Study'
const PROJECT = process.env.AGENTLAB_PROJECT || ENV.AGENTLAB_PROJECT || 'AgentLab'
const only = process.argv.includes('--study') ? process.argv[process.argv.indexOf('--study') + 1] : null
const studies = Object.entries(STUDIES).filter(([id]) => (only ? id === only : REGISTERED.includes(id)))
if (studies.length === 0) throw new Error(`Unknown study "${only}"`)
const step = (m) => console.log(`- ${m}`)
const json = (args) => JSON.parse(flagsmith([...args, '--json']))

/** Finds or creates the organisation, and an organisation API key for the CLI. */
async function bootstrap() {
  const saved = readEnv()
  if (saved.FLAGSMITH_ADMIN_API_KEY && saved.FLAGSMITH_ORGANISATION_ID) {
    const orgs = await all('/api/v1/organisations/').catch(() => [])
    const org = orgs.find((o) => String(o.id) === saved.FLAGSMITH_ORGANISATION_ID && o.name === ORG)
    if (org) return org
  }
  const token = await adminToken()
  const call = async (method, path, body) => {
    const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Token ${token}` }, body: body && JSON.stringify(body) })
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${(await res.text()).slice(0, 200)}`)
    return res.json()
  }
  const orgs = (await call('GET', '/api/v1/organisations/')).results
  const org = orgs.find((o) => o.name === ORG) ?? (await call('POST', '/api/v1/organisations/', { name: ORG }))
  const created = await call('POST', `/api/v1/organisations/${org.id}/master-api-keys/`, { name: 'AgentLab (Flagsmith CLI)', is_admin: true })
  writeEnv({ FLAGSMITH_ADMIN_API_KEY: created.key, FLAGSMITH_ORGANISATION_ID: String(org.id) })
  process.env.FLAGSMITH_ADMIN_API_KEY = created.key
  return org
}

const org = await bootstrap()
step(`organisation "${ORG}", with an API key for the Flagsmith CLI`)

let project = (await all(`/api/v1/projects/?organisation=${org.id}`)).find((p) => p.name === PROJECT)
if (!project) {
  try {
    project = json(['project', 'create', PROJECT, '--organisation', String(org.id)])
  } catch (e) {
    // Self-hosted Flagsmith without a licence allows one project per organisation.
    throw new Error(`Flagsmith would not create project "${PROJECT}" in "${ORG}" (one project per organisation without a licence). Set AGENTLAB_ORG in .env to a new organisation name. ${e.message}`)
  }
}
const inProject = ['-p', String(project.id)]
const env = (await all(`/api/v1/environments/?project=${project.id}`)).find((e) => e.name === 'Production') ??
  json(['environment', 'create', 'Production', ...inProject])
step(`project "${PROJECT}" (#${project.id}), environment "Production"`)

const wh = `/api/v1/environments/${env.api_key}/warehouse-connections/`
if (!(await all(wh)).some((c) => c.config?.source === 'flagsmith_database')) {
  const c = await api('POST', wh, { warehouse_type: 'postgres', config: { source: 'flagsmith_database' }, name: 'Flagsmith database' })
  await api('POST', `${wh}${c.id}/test-warehouse-connection/`).catch(() => null)
}
step('event warehouse connected')

const metricPath = `/api/v1/environments/${env.api_key}/experiment-metrics/`
const existing = await all(metricPath)
const metricIds = {}
for (const [event, [name, aggregation, direction]] of Object.entries(METRICS)) {
  metricIds[event] = (existing.find((m) => m.name === name) ?? (await api('POST', metricPath, { name, aggregation, direction, definition: { version: 1, event } }))).id
}
step(`metrics: ${Object.keys(METRICS).join(', ')}`)

const expPath = `/api/v1/environments/${env.api_key}/experiments/`
for (const [id, study] of studies) {
  let feature = (await all(`/api/v1/projects/${project.id}/features/?search=${study.flag}`)).find((f) => f.name === study.flag)
  if (!feature) {
    flagsmith(['feature', 'create', study.flag, '--value', CONTROL, '--enabled', '--description', `Which CLAUDE.md the coding agent runs with in the "${id}" study.`, ...inProject])
    flagsmith(['feature', 'variant', 'add', study.flag, '--value', study.candidate, '--key', VARIANT, '--weight', '0', ...inProject])
    feature = (await all(`/api/v1/projects/${project.id}/features/?search=${study.flag}`)).find((f) => f.name === study.flag)
  }
  const option = (await all(`/api/v1/projects/${project.id}/features/${feature.id}/mv-options/`)).find((o) => o.key === VARIANT)
  let exp = (await all(expPath)).find((e) => e.feature === feature.id && !['completed', 'ended'].includes(String(e.status).toLowerCase()))
  exp ??= await api('POST', expPath, {
    feature: feature.id, name: study.name, hypothesis: study.hypothesis,
    metrics: Object.entries(METRICS).map(([event, [, , , expected]]) => ({ metric: String(metricIds[event]), expected_direction: expected })),
    experiment_rollout: {
      enabled: true, rollout_percentage: 100,
      feature_state_value: { type: 'string', value: CONTROL },
      multivariate_feature_state_values: [{ multivariate_feature_option: option.id, percentage_allocation: 50 }],
      audience: { match: 'any', segment_ids: [] },
    },
  })
  if (!['running', 'started', 'active'].includes(String(exp.status).toLowerCase())) await api('POST', `${expPath}${exp.id}/start/`).catch(() => null)
  saveExperimentId(id, exp.id)
  step(`study "${id}": flag ${study.flag} (control vs ${study.candidate}), experiment #${exp.id} running 50 / 50, model ${study.model}`)
}

writeEnv({ FLAGSMITH_ENVIRONMENT_KEY: env.api_key, FLAGSMITH_PROJECT_ID: String(project.id) })
step('keys written to .env (not committed)')
