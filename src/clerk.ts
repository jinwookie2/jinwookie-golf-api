// Public Clerk configuration shared by the explorer and JWT verifier.
export const issuer = process.env.CLERK_ISSUER || 'https://desired-crawdad-97.clerk.accounts.dev'
export const publishableKey = process.env.CLERK_PUBLISHABLE_KEY ||
  'pk_test_ZGVzaXJlZC1jcmF3ZGFkLTk3LmNsZXJrLmFjY291bnRzLmRldiQ'
export const webOrigins = new Set([
  process.env.GOLF_WEB_ORIGIN || 'https://jinwookie-golf-web.vercel.app',
])
// The API's own Vercel URLs do not identify deployments of the frontend.
for (const entry of (process.env.GOLF_WEB_PREVIEW_ORIGINS ?? '').split(',')) {
  const origin = entry.trim()
  if (!origin) continue
  if (!/^https:\/\/[a-z0-9][a-z0-9-]*\.vercel\.app$/.test(origin)) {
    console.warn('Ignoring invalid GOLF_WEB_PREVIEW_ORIGINS entry')
    continue
  }
  webOrigins.add(origin)
}
export const parties = new Set([
  ...webOrigins,
  process.env.GOLF_DOCS_ORIGIN || 'https://jinwookie-golf-api.vercel.app',
])
if (process.env.VERCEL_ENV === 'preview') {
  for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
    if (host) parties.add('https://' + host)
  }
}
