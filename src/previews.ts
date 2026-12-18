// Only query Vercel's control plane. Never send a token to the supplied origin.
type Deployment = {
  projectId?: string
  readyState?: string
  target?: string | null
  url?: string
  alias?: string[]
}

async function verify(host: string, projectId: string, token: string) {
  const signal = AbortSignal.timeout(3000)
  const lookup = (path: string) => {
    const url = new URL(path, 'https://api.vercel.com')
    if (process.env.GOLF_VERCEL_TEAM_ID)
      url.searchParams.set('teamId', process.env.GOLF_VERCEL_TEAM_ID)
    return fetch(url, { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal })
  }
  let response = await lookup('/v13/deployments/' + host)
  if (response.status === 404) {
    // Branch aliases can point to a different deployment after each push.
    const alias = await lookup('/v4/aliases/' + host)
    if (!alias.ok) return false
    const record = await alias.json()
    if (record.alias !== host || record.projectId !== projectId || record.deletedAt ||
        record.redirect || !/^dpl_[a-zA-Z0-9]+$/.test(record.deploymentId)) return false
    response = await lookup('/v13/deployments/' + record.deploymentId)
  }
  if (!response.ok) return false
  const deployment: Deployment = await response.json()
  return deployment.projectId === projectId && deployment.readyState === 'READY' &&
    deployment.target == null && (deployment.url === host ||
      (Array.isArray(deployment.alias) && deployment.alias.includes(host)))
}

// Bound lookups from unauthenticated CORS preflights and coalesce concurrent checks.
const pending = new Map<string, Promise<boolean>>()
const cache = new Map<string, { trusted: boolean; expires: number }>()

export async function isWebPreview(origin: string): Promise<boolean> {
  const projectId = process.env.GOLF_WEB_PROJECT_ID
  const token = process.env.GOLF_VERCEL_TOKEN
  const host = /^https:\/\/([a-z0-9][a-z0-9-]{0,62}\.vercel\.app)$/.exec(origin)?.[1]
  if (!projectId || !token || !host) return false
  const hit = cache.get(host)
  if (hit && hit.expires > Date.now()) return hit.trusted
  const active = pending.get(host)
  if (active) return active
  if (pending.size >= 8) return false
  const check = verify(host, projectId, token).then(trusted => {
    if (cache.size >= 256) cache.delete(cache.keys().next().value!)
    cache.set(host, { trusted, expires: Date.now() + (trusted ? 60000 : 5000) })
    return trusted
  }).catch(() => false).finally(() => pending.delete(host))
  pending.set(host, check)
  return check
}
