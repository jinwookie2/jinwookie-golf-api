# Jinwookie Golf API

[API endpoint reference](docs/endpoints.md) · Public courses and private scoring

Public, read-only course catalog for jinwookie-golf-web. Uses Node 24, TypeScript, Hono and Prisma. The Vercel Hono entry point is src/index.ts.

## Run locally

When running alongside jinwookie-golf-web, set PORT=3001 in .env and use http://127.0.0.1:3001. Without PORT the local server defaults to 3000.

Run npm ci, npm test and npm start. Open http://127.0.0.1:3000/api/courses or /api/courses/overpeck. GET /api/health reports whether the configured source is sample or postgres. It does not check database connectivity.

Without DATABASE_URL the API serves the five provisional records in src/catalog.ts. Overpeck and Rockleigh Red/White are seeded into PostgreSQL. Check course details with [Bergen County Golf](https://golfbergencounty.com/) before seeding. Only the Red/White layout at Rockleigh is included. No tee or scorecard values have been inferred.

## Connect Neon

1. Copy .env.example to .env and set DATABASE_URL to a direct Neon PostgreSQL connection string for a development branch. Keep credentials out of Git.
2. Run npm run migrate and npm run seed. Rerunning the seed updates the same stable IDs.
3. Restart the server and check the course list.
4. Import this repository as a separate Vercel Hono project, use npm run build and set DATABASE_URL to the pooled connection string for the migrated branch. Use separate branches for preview and production.

The catalog allows public cross-origin reads. Round endpoints require a verified Clerk session.

## Reproduce the county import

Run npm run db:populate after npm ci with DATABASE_URL set in .env. This runs the versioned SQL migrations in prisma/migrations and then prisma/seed.ts using prisma/data/nj/bergen/overpeck.json. The script updates both courses by stable ID and leaves other courses alone. Use Git history to track data corrections. Never commit .env.

The contact details come from Bergen County Golf's published structured data. See overpeck-card.json for the county scorecard source. Gold rating and slope are unknown. GET /api/courses/overpeck/tees lists tee totals. GET /api/courses/overpeck/scorecard returns yards in hole order. Add ?tee=white to filter.

## Manual database workflows

In GitHub Settings → Secrets and variables → Actions, add a repository secret named DIRECT_URL. Use the raw connection string from Neon project jinwookie, branch main, database golf with pooling disabled. Keep the SSL parameters. The workflows supply it to Prisma as DATABASE_URL only during database operations. Configure the pooled DATABASE_URL separately in Vercel.

In Actions, select Database Migration → Run workflow on main. Wait for success, then run Database Seed on main. The migration applies pending SQL only. The seed upserts both scorecards. Rerun Seed after data changes. Both jobs share a concurrency group and run only on manual dispatch. Pushes do not trigger database changes.

Rockleigh Red/White uses local stroke indexes 1–9 on each nine. The county card prints 4/5 on hole 17. We interpret that as 4 for Black and 5 for White, Gold and Red based on tee order and the lower par row. Use each tee's pars array for multi-tee scorecards. Hole par defaults to the longest tee unless ?tee= is supplied.
Rockleigh strokeIndex is calculated using twice the printed nineStrokeIndex minus one on Red and twice the printed value on White. These are unofficial. The scorecard endpoint reports strokeIndexSource.

## Private rounds

Send Authorization: Bearer <Clerk session JWT> on all /api/rounds requests. The API verifies the Clerk signature, issuer, expiry, session and authorized party. Ownership comes from sub. The defaults use the current web deployment and its public Clerk development issuer. Before public rollout, switch both apps to a production Clerk instance and set CLERK_ISSUER and GOLF_WEB_ORIGIN on the API. Use exact origins without trailing slashes.

1. POST /api/rounds with {"courseId":"overpeck","color":"white","playedOn":"2026-06-01"}. Keep the returned id.
2. PUT /api/rounds/{id}/holes/1 with a full replacement for that hole.
3. GET /api/rounds/{id} for ordered scores and summary. GET /api/rounds lists the latest 50 by creation time. Pass ?before=<returned before> for older rounds.

Example hole
```json
{"strokes":6,"putts":2,"drive":"right","gir":false,"chips":1,"greensideBunkerShots":0,"penalties":1}
```

Strokes include penalty strokes. The other counts are separate, non-overlapping components. All stats except strokes are optional. Omitting a stat on PUT clears it. Enter zero to record none. Drive accepts hit, left, right, short, long or miss on par 4 and longer holes. Omit it on par 3s. Record GIR explicitly. Only reported outcomes count toward each percentage. Totals include tracked holes only and report their count. Save in any order and resume partial rounds. Par uses the selected tee at first save.

For the signed session integration test set TEST_DATABASE_URL to a migrated, seeded disposable PostgreSQL database on 127.0.0.1 and run npm test. The test creates and cleans up its own round.

### Explorer sign-in

Select a private route at /docs and sign in with Clerk. Set GOLF_DOCS_ORIGIN to the exact API origin for custom domains or local development (e.g. http://localhost:3001). GOLF_WEB_ORIGIN remains the web frontend origin. Vercel previews also accept their own deployment and branch URLs. Keep CLERK_PUBLISHABLE_KEY and CLERK_ISSUER paired when switching Clerk instances. Only the publishable key belongs in the browser.

### Trust a frontend preview for private rounds

On the **API deployment used by the frontend** (see the web project's
`GOLF_API_URL`), set `GOLF_WEB_PREVIEW_ORIGINS` and redeploy the API.
For the round screen branch, use the following value if you trust that preview.

```env
GOLF_WEB_PREVIEW_ORIGINS=https://jinwookie-golf-web-git-codex-round-screen-jinwookie2.vercel.app
```

Use the exact HTTPS origin in the browser during sign-in. Branch aliases
and individual deployment URLs are different origins. Separate multiple
trusted Vercel origins with commas. Paths, trailing slashes and wildcards
are ignored as invalid entries. Leave the variable empty to trust no extra
previews. Keep `GOLF_WEB_ORIGIN` set to the primary site.

Only allow previews running reviewed code. A branch alias follows new
deployments. Remove stale entries and redeploy. The preview must use the
same Clerk issuer as the API. Check API logs for "untrusted authorized
party" if a signed-in request returns 401.
