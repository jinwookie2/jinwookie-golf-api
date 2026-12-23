# Jinwookie Golf API

[API endpoint reference](docs/endpoints.md) · Public courses and private scoring

The web and mobile clients share this Node 24, TypeScript, Hono and Prisma API. The Vercel entry point `src/index.ts` mounts each router and configures the database.

| Directory | Responsibility |
| --- | --- |
| `src/routes/` | HTTP paths, request limits, status codes and compatibility routes |
| `src/services/` | Course queries, scorecards, shot distances, bag updates and round transactions |
| `src/schemas/` | Zod schemas for bag, score, round and shot payloads |
| `src/middleware/` | Clerk session verification and account checks |
| `src/data/` | Sample course records and scorecards shared with the database seed |

## Run locally

When running alongside jinwookie-golf-web, set PORT=3001 in .env and use http://127.0.0.1:3001. Without PORT the local server defaults to 3000.

Run npm ci, npm test and npm start. Open http://127.0.0.1:3000/api/courses or /api/courses/overpeck. GET /api/health reports whether the configured source is sample or postgres. It does not check database connectivity.

Without DATABASE_URL the API serves the five provisional records in src/data/catalog.ts. Overpeck and Rockleigh Red/White are seeded into PostgreSQL. Check course details with [Bergen County Golf](https://golfbergencounty.com/) before seeding. Only the Red/White layout at Rockleigh is included. No tee or scorecard values have been inferred.

## Connect Neon

1. Copy .env.example to .env and set DATABASE_URL to a direct Neon PostgreSQL connection string for a development branch. Keep credentials out of Git.
2. Run npm run migrate and npm run seed. Rerunning the seed updates the same stable IDs.
3. Restart the server and check the course list.
4. Import this repository as a separate Vercel Hono project, use npm run build and set DATABASE_URL to the pooled connection string for the migrated branch. Use separate branches for preview and production.

The catalog allows public cross-origin reads. Round endpoints require a verified Clerk session.

## Reproduce the county import

Run npm run db:populate after npm ci with DATABASE_URL set in .env. This runs the versioned SQL migrations in prisma/migrations and then prisma/seed.ts using prisma/data/nj/bergen/overpeck.json. The script updates both courses by stable ID and leaves other courses alone. Use Git history to track data corrections. Never commit .env.

GET /api/courses/catalog returns playable courses with complete 18-hole tees in a single response. Courses without playable tees remain listed in GET /api/courses.

The contact details come from Bergen County Golf's published structured data. See overpeck-card.json for the county scorecard source. Gold rating and slope are unknown. GET /api/courses/overpeck/tees lists tee totals. GET /api/courses/overpeck/scorecard returns yards in hole order. Add ?tee=white to filter.

## Manual database workflows

In GitHub Settings → Secrets and variables → Actions, add a repository secret named DIRECT_URL. Use the raw connection string from Neon project jinwookie, branch main, database golf with pooling disabled. Keep the SSL parameters. The workflows supply it to Prisma as DATABASE_URL only during database operations. Configure the pooled DATABASE_URL separately in Vercel.

In Actions, select Database Migration → Run workflow on main. Wait for success, then run Database Seed on main. The migration applies pending SQL only. The seed upserts both scorecards. Rerun Seed after data changes. Both jobs share a concurrency group and run only on manual dispatch. Pushes do not trigger database changes.

Rockleigh Red/White uses local stroke indexes 1–9 on each nine. The county card prints 4/5 on hole 17. We interpret that as 4 for Black and 5 for White, Gold and Red based on tee order and the lower par row. Use each tee's pars array for multi-tee scorecards. Hole par defaults to the longest tee unless ?tee= is supplied.
Rockleigh strokeIndex is calculated using twice the printed nineStrokeIndex minus one on Red and twice the printed value on White. These are unofficial. The scorecard endpoint reports strokeIndexSource.

## Private rounds

Send Authorization: Bearer <Clerk session JWT> on all /api/rounds requests. The API verifies the Clerk signature, issuer, expiry, session and authorized party. Ownership comes from sub. The defaults use the current web deployment and its public Clerk development issuer. Before public rollout, switch both apps to a production Clerk instance and set CLERK_ISSUER and GOLF_WEB_ORIGIN on the API. Use exact origins without trailing slashes.

### Versioned round requests

Deploy this API before either client. Both clients use the same authenticated resources.

| Request | Contract |
| --- | --- |
| GET /api/rounds | History with summary and version. Pass the returned before cursor for the next page. |
| GET /api/rounds/{id} | Scores, summary, tee, course, full data snapshot, version and scoreVersion. |
| PUT /api/rounds/{id} | Send the complete data object plus expected. Use null with a new UUID for creation. Reuse the same UUID after a lost response and check the stored round on conflict. Use version for replacement. |
| PATCH /api/rounds/{id} | Send `{"expected":"<scoreVersion>","change":{"number":1,"score":{"strokes":4}}}` or use `{"finished":true}` as the change. |
| DELETE /api/rounds/{id} | Send the quoted version in If-Match. Retrying after deletion is safe. |

Use the latest returned versions. Shot edits change the full version and use per-hole revisions. They leave scoreVersion intact. On HTTP 409 reload and reconcile before writing again.

The shared TypeScript client lives in client/golf.ts. Run `sh client/sync.sh ../web ../mobile` to copy it to both checkouts. Prefix with `CHECK=1` to verify the copies without changing them. Each app supplies its own authentication and transport.

### Retiring legacy writes

The default rollout keeps older clients working. Authenticated compatibility requests emit a fixed `golf.legacy` operation label without account IDs, round IDs or payloads. The labels are `create`, `hole`, `finish`, `unconditional-delete`, `bag` and `compact-history`. They count requests, including failed attempts.

After supported builds have migrated, check logs for old writes and test `GOLF_REQUIRE_VERSIONS=true` in preview before enabling it in production. The switch returns HTTP 410 for POST round creation, hole PUT and finish PUT. Round DELETE without If-Match and legacy bag writes without expected return HTTP 428. Account-bound bag requests still require expected in both modes. The read-only compact history query remains available.

Unset the variable and redeploy to restore compatibility. No database migration is needed.

### Score fields

Example hole
```json
{"strokes":6,"putts":2,"drive":"right","gir":false,"chips":1,"greensideBunkerShots":0,"penalties":1}
```

Strokes include penalty strokes. The other counts are separate, non-overlapping components. All stats except strokes are optional. Omitting a stat on PUT clears it. Enter zero to record none. Drive accepts hit, left, right, short, long or miss on par 4 and longer holes. Omit it on par 3s. Record GIR explicitly. Only reported outcomes count toward each percentage. Totals include tracked holes only and report their count. Save in any order and resume partial rounds. Par uses the selected tee at first save.

For the signed session integration test set TEST_DATABASE_URL to a migrated, seeded disposable PostgreSQL database on 127.0.0.1 and run npm test. The test creates and cleans up its own round.

### Explorer sign-in

Select a private route at /docs and sign in with Clerk. Set GOLF_DOCS_ORIGIN to the exact API origin for custom domains or local development (e.g. http://localhost:3001). GOLF_WEB_ORIGIN remains the web frontend origin. Vercel previews also accept their own deployment and branch URLs. Keep CLERK_PUBLISHABLE_KEY and CLERK_ISSUER paired when switching Clerk instances. Only the publishable key belongs in the browser.

## Round tracking from trusted previews

Generate one shared random value with `openssl rand -hex 32`. Set it as
`GOLF_INTERNAL_API_SECRET` on the API and trusted web server deployments
that call it. Redeploy the API first, then the web app. Use HTTPS and the
same Clerk issuer. Keep the value out of client bundles, logs, untrusted
builds and Git. Use separate values for isolated API environments.

The web Server Action checks the session origin before sending the secret.
The API accepts a matching secret in place of its static authorized-party
allowlist for round requests only. Clerk verification and user ownership
still apply. Without the secret the original origin rules apply.

### Protecting another endpoint

Use `requireAuth` from `src/middleware/auth.ts` on an individual route or a private router.

```ts
import { Hono } from 'hono'
import { requireAuth } from './auth.js'

const app = new Hono()
app.get('/me', requireAuth, c => c.json({ id: c.var.userId }))

const privateRoutes = new Hono().use('*', requireAuth)
privateRoutes.get('/settings', c => c.json({ userId: c.var.userId }))
app.route('/api/private', privateRoutes)
```

Register browser CORS before authentication when needed. The middleware
sets private, no-store caching and returns 401 for invalid sessions.
Scope database queries to the verified `c.var.userId` and enforce any
additional permissions inside the handler.

### Shot tracking

Authenticated GET and PUT /api/rounds/:id/holes/:number/shots use the round owner and tee layout. GET starts at revision 0 with empty marks and shots. PUT replaces the ordered marks with the revision from the last response. Reload on 409 (stale revision or finished round).

    {"revision":0,"marks":[{"lat":37.42,"lng":-122.08,"accuracyMeters":4,"at":"2026-06-14T10:00:00Z","club":{"id":"c4d23fb2-1606-49d7-b683-94385f2e184a","name":"Driver"}}]}

Append a mark at each club tap using the bag ID and name snapshot. A mark closes the preceding active shot and starts the selected club. Use club null to finish without starting another shot. Undo removes the last mark. Send UTC timestamps, at most 32 marks and 8192 bytes per request. Responses include revision, marks and shots. Each shot references its zero-based startIndex in marks. The following mark is its endpoint. Straight-line distanceYards is null while active. Keep live location on the device between taps. Scores are separate.

A manually interpolated mark includes estimated=true. Treat its location and timestamp as estimates, and both adjacent distances as estimated. Only GPS marks carry measured accuracy. For interpolated marks the client sends a conservative uncertainty based on the original segment length.

### Bag sync

Shared authentication for bags and rounds accepts a verified Clerk session without azp when Origin is absent and X-Golf-Account matches the signed subject. This header guards account switches. Ownership always comes from the JWT. Present authorized parties follow existing checks.

GET /api/bag returns clubs. Requests with X-Golf-Account also receive exists. Both current clients send a PUT that includes clubs and expected (the previously fetched club array, or null for a missing row). A 409 means the bag changed and the client should reload before resolving conflicts. The default compatibility mode still accepts older writes without the account header. No migration is required.
