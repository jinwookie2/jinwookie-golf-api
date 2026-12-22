import { timingSafeEqual } from 'node:crypto'
import { createMiddleware } from 'hono/factory'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { issuer, parties } from './clerk.js'
const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer))

function trustedServer(value?: string) {
  const secret = process.env.GOLF_INTERNAL_API_SECRET
  if (!secret || secret.length < 32 || !value) return false
  const expected = Buffer.from(secret)
  const actual = Buffer.from(value)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

async function authenticate(token: string, native: boolean, serverSecret?: string) {
  const { payload } = await jwtVerify(token, keys, {
    issuer,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'sub', 'sid', 'iat'],
  })
  if (
    (payload.azp === undefined ? !native :
      typeof payload.azp !== 'string' || !payload.azp ||
      (!parties.has(payload.azp) && !trustedServer(serverSecret))) ||
    payload.sts === 'pending' ||
    typeof payload.sid !== 'string' ||
    !payload.sid.startsWith('sess_') ||
    typeof payload.sub !== 'string' ||
    !payload.sub.startsWith('user_')
  )
    return null
  return payload.sub
}

function session(allowNative: boolean) {
  return createMiddleware<{ Variables: { userId: string } }>(async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
    // Native Clerk sessions may lack azp. Never exempt a present, untrusted party.
    const account = c.req.header('X-Golf-Account')
    const native = allowNative && !!account && c.req.header('Origin') === undefined
    const userId = token && await authenticate(token, native, c.req.header('X-Golf-Internal-Secret')).catch(() => null)
    if (!userId || (account !== undefined && account !== userId)) return c.json({ error: 'Sign in required' }, 401)

    c.set('userId', userId)
    await next()
  })
}

export const requireAuth = session(false)
export const requireBagAuth = session(true)
