# Jinwookie Golf API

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

The catalog allows public cross-origin reads. Add Clerk session verification and per-user authorization before introducing any personal data.

## Reproduce the county import

Run npm run db:populate after npm ci with DATABASE_URL set in .env. This runs the versioned SQL migrations in prisma/migrations and then prisma/seed.ts using prisma/data/nj/bergen/overpeck.json. The script updates both courses by stable ID and leaves other courses alone. Use Git history to track data corrections. Never commit .env.

The contact details come from Bergen County Golf's published structured data. See overpeck-card.json for the county scorecard source. Gold rating and slope are unknown. GET /api/courses/overpeck/tees lists tee totals. GET /api/courses/overpeck/scorecard returns yards in hole order. Add ?tee=white to filter.

## Manual database workflows

In GitHub Settings → Secrets and variables → Actions, add a repository secret named DIRECT_URL. Use the raw connection string from Neon project jinwookie, branch main, database golf with pooling disabled. Keep the SSL parameters. The workflows supply it to Prisma as DATABASE_URL only during database operations. Configure the pooled DATABASE_URL separately in Vercel.

In Actions, select Database Migration → Run workflow on main. Wait for success, then run Database Seed on main. The migration applies pending SQL only. The seed upserts both scorecards. Rerun Seed after data changes. Both jobs share a concurrency group and run only on manual dispatch. Pushes do not trigger database changes.

Rockleigh Red/White uses local stroke indexes 1–9 on each nine. The county card prints 4/5 on hole 17. We interpret that as 4 for Black and 5 for White, Gold and Red based on tee order and the lower par row. Use each tee's pars array for multi-tee scorecards. Hole par defaults to the longest tee unless ?tee= is supplied.
Rockleigh strokeIndex is calculated using twice the printed nineStrokeIndex minus one on Red and twice the printed value on White. These are unofficial. The scorecard endpoint reports strokeIndexSource.
