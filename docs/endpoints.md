# Jinwookie Golf API reference

Open `/docs` on your API deployment to run requests against that deployment. Select a private endpoint and choose Sign in with Clerk. The explorer fetches a session token for each request. Sign out to clear private results. Writes affect the configured database.

Production base URL `https://jinwookie-golf-api.vercel.app/api`  
Local base URL `http://127.0.0.1:3000/api`

Append the paths below to the base URL. Send JSON with `Content-Type: application/json`. Successful responses are JSON except for HTTP 204.

| Method and path | Access | Success |
| --- | --- | --- |
| [GET /health](https://jinwookie-golf-api.vercel.app/api/health) | Public | 200 · configured data source |
| [GET /courses](https://jinwookie-golf-api.vercel.app/api/courses) | Public | 200 · course array |
| [GET /courses/{courseId}](https://jinwookie-golf-api.vercel.app/api/courses/overpeck) | Public | 200 · one course |
| [GET /courses/{courseId}/tees](https://jinwookie-golf-api.vercel.app/api/courses/overpeck/tees) | Public | 200 · tee array |
| [GET /courses/{courseId}/scorecard](https://jinwookie-golf-api.vercel.app/api/courses/overpeck/scorecard?tee=white) | Public | 200 · holes and tees, optional `?tee=white` |
| GET /courses/catalog | Public | 200 · playable courses with tees |
| PUT /rounds/{roundId} | Clerk | 200 · create or replace a round |
| PATCH /rounds/{roundId} | Clerk | 200 · edit a score or finish a round |
| DELETE /rounds/{roundId} | Clerk | 204 · conditional deletion |
| GET or PUT /rounds/{roundId}/holes/{number}/shots | Clerk | 200 · shot track with revision |
| GET or PUT /bag | Clerk | 200 · club list |
| GET /rounds/{roundId} | Clerk | 200 · one round with scores |
| GET /rounds | Clerk | 200 · round summaries, optional `?before=…` |

## Explore the catalog

```sh
API=https://jinwookie-golf-api.vercel.app/api
curl -fsS "$API/health"
curl -fsS "$API/courses"
curl -fsS "$API/courses/overpeck/tees"
curl -fsS "$API/courses/overpeck/scorecard?tee=white"
```

**Health** returns `{"status":"ok","source":"postgres"}` when a database URL is configured. It does not query the database. Check /courses to verify reads. Without a URL, the catalog uses sample data and health reports `sample`.

**Courses** lists Bergen County NJ 18-hole layouts by name. Pass a returned ID such as `overpeck` or `rockleigh-red-white` to the detail route. Example detail response

```json
{
  "id": "overpeck",
  "name": "Overpeck Golf Course",
  "municipality": "Teaneck",
  "state": "NJ",
  "operator": "Bergen County",
  "holes": 18,
  "address": "273 East Cedar Lane",
  "zip": "07666",
  "phone": "+1-201-336-7298",
  "website": "https://golfbergencounty.com/our-courses#overpeck"
}
```

**Tees** are ordered longest first. Each entry includes color, rating, slope, total yards and hole pars. Unpublished ratings and slopes are null. Example array element

```json
{
  "color": "white",
  "rating": 70.7,
  "slope": 121,
  "pars": [
    5,
    4,
    3,
    4,
    4,
    4,
    5,
    3,
    4,
    4,
    4,
    5,
    4,
    3,
    4,
    4,
    5,
    3
  ],
  "total": 6195
}
```

**Scorecard** adds the individual yardages. The optional tee filter ignores case. Index the arrays with `hole.number - 1`. Without a filter, hole par defaults to the longest tee. Use the selected tee's `pars` array for scoring. Rockleigh White tee hole 17, for example, plays as par 5.

`strokeIndexSource` is `scorecard` or `calculated`. Rockleigh preserves each nine's printed rank in `nineStrokeIndex` and assigns odd indexes to Red and even indexes to White. The combined ranks are unofficial. Example response abbreviated to the first hole

```json
{
  "id": "overpeck",
  "strokeIndexSource": "scorecard",
  "holes": [
    {
      "courseId": "overpeck",
      "number": 1,
      "par": 5,
      "nineStrokeIndex": null,
      "strokeIndex": 7
    }
  ],
  "tees": [
    {
      "color": "white",
      "rating": 70.7,
      "slope": 121,
      "yards": [
        486
      ],
      "pars": [
        5
      ],
      "total": 6195
    }
  ]
}
```

## Record a round

For every /rounds request, send `Authorization: Bearer <Clerk session JWT>`. Obtain the token with Clerk's `getToken()` on the signed-in frontend. The API verifies the session and authorized origin, then derives ownership from the token. Never send a user ID or Clerk secret key. Keep private responses out of shared caches. Request bodies are limited to 8 KiB.

### 1. Start a round

Generate a time-ordered UUID once and reuse it when retrying. Send PUT /rounds/{roundId} with the tee color and calendar date played.

```json
{"courseId":"overpeck","color":"white","playedOn":"2026-06-01","expected":null,"finished":false,"scores":[],"tracks":[]}
```

The 200 response includes the round ID, version and scoreVersion. Use version for whole-round replacements and deletes. Use scoreVersion for scorecard edits.

### 2. Save or edit a hole

Send PATCH /rounds/{roundId} with the latest scoreVersion in expected. Each change replaces one hole’s score. Choose a hole from 1 through 18 and include all stats to retain. Omitted stats become null. Zero and false count as tracked values.

```json
{"expected":"<scoreVersion>","change":{"number":1,"score":{"strokes":6,"putts":2,"drive":"right","gir":false,"chips":1,"greensideBunkerShots":0,"penalties":1}}}
```

To finish, send the same PATCH with `{"finished":true}` as change. Use the new scoreVersion returned after the last hole edit.

| Field | Input | Meaning |
| --- | --- | --- |
| strokes | Required integer 1–99 | Gross score including penalties |
| putts | Integer 0–99 | Putts taken |
| drive | hit, left, right, short, long or miss | Fairway result. Omit or use null on par 3s |
| gir | Boolean | Green in regulation, recorded explicitly |
| girMiss | String | Optional left, right, short or long when gir is false |
| chips | Integer 0–99 | Chip shots |
| greensideBunkerShots | Integer 0–99 | Shots from greenside bunkers |
| penalties | Integer 0–99 | Penalty strokes |

Count putts, chips, greenside bunker shots and penalties separately. Their sum must leave at least one stroke for the tee shot. For minimal entry send only `{"strokes":5}`.

The 200 response contains the `scores` and `summary` properties shown below for the entire round.

### 3. Resume a round

GET /rounds/{roundId} returns all saved holes in numerical order. Treat playedOn as a calendar date even though the API serializes it at UTC midnight. The example below shows selected fields.

```json
{
  "id": "019e8000-1234-7000-8000-000000000001",
  "courseId": "overpeck",
  "color": "white",
  "playedOn": "2026-06-01T00:00:00.000Z",
  "scores": [
    {
      "roundId": "019e8000-1234-7000-8000-000000000001",
      "number": 1,
      "par": 5,
      "strokes": 6,
      "putts": 2,
      "drive": "right",
      "gir": false,
      "chips": 1,
      "greensideBunkerShots": 0,
      "penalties": 1
    }
  ],
  "summary": {
    "holesPlayed": 1,
    "strokes": 6,
    "par": 5,
    "toPar": 1,
    "putts": {
      "holes": 1,
      "total": 2
    },
    "chips": {
      "holes": 1,
      "total": 1
    },
    "greensideBunkerShots": {
      "holes": 1,
      "total": 0
    },
    "penalties": {
      "holes": 1,
      "total": 1
    },
    "drivingAccuracy": {
      "hits": 0,
      "attempts": 1,
      "percent": 0
    },
    "gir": {
      "hits": 0,
      "attempts": 1,
      "percent": 0
    }
  }
}
```

Only saved holes contribute to strokes, par and toPar. Each count reports the number of holes tracked and a nullable total. Driving accuracy counts hits among recorded drives on par 4s and longer. GIR counts true among recorded GIR values. Percentages use a 0–100 scale rounded to one decimal place and are null with no attempts.

### 4. Browse history

GET /rounds returns `{"rounds":[],"before":null}` for a new player. Each entry contains id, courseId, color, playedOn, finished, version and summary. Pages contain up to 50 rounds in descending ID order, independent of playedOn. For another page, pass the returned cursor as `GET /rounds?before={cursor}`. Stop when before is null.

## Errors

Check the HTTP status first. Application errors typically return JSON such as `{"error":"Round not found"}`. Framework errors may return plain text.

| Status | What to do |
| --- | --- |
| 400 | Check the date, hole number, field names, score counts and drive eligibility. |
| 401 | Sign in or refresh the Clerk session and check the authorized origin. |
| 404 | Check the course, tee, scorecard, round or hole. Other players' rounds also return 404. |
| 409 | Reload the resource and reconcile conflicting edits. |
| 413 | Limit full round uploads to 512 KiB, bag writes to 1 MiB and other round requests to 8 KiB. |
| 428 | Include the quoted version in If-Match when deleting a round. |
| 503 | Configure DATABASE_URL for private scoring. |

### DELETE /api/rounds/{id}

Confirm deletion first. Send the quoted version in If-Match. The operation removes the round, scores and shot tracks. A stale version returns 409. Success and a missing round for this owner both return 204.

## My Bag

GET /api/bag returns clubs and exists. Send PUT /api/bag with expected set to the previously read clubs array or null when exists is false. The response contains the saved clubs. Missing expected returns 400. Stale data returns 409.

Use unique UUIDs and unique names (1–40 characters). Carry is whole yards (1–600), loft is degrees (0–90). Use null for unknown values. Preserve IDs across edits.

    {"expected":null,"clubs":[{"id":"ed6f1479-9c1a-48d7-9084-ecaa57515287","name":"Driver","carry":235,"loft":10.5}]}

## Offline round sync

Use a Clerk bearer token. If supplied, X-Golf-Account must match the signed subject. The API uses the signed subject for ownership.

- `GET /rounds` returns up to 50 summaries with IDs and versions plus the next before cursor. Compare versions to avoid downloading unchanged rounds.
- `GET /rounds/{id}` includes version, scoreVersion, course, tee and data. Full versions change with shot revisions, scores or completion. Shot edits leave scoreVersion unchanged.
- `PUT /rounds/{id}` accepts the full data object plus `expected`. Create with a persistent client UUID and null expected version. Update with the last version read. Scores and tracks are sorted by ascending hole number with no duplicates. An omitted hole in either array clears that score or track. A finished round can receive corrections but cannot reopen. Walks and steps are never accepted. The request limit is 512 KiB. Success returns the same shape as the sync detail read.
- `DELETE /rounds/{id}` with `If-Match: "<version>"` removes the round only if it still matches. Repeating a successful conditional delete returns 204.
- A 409 means the client must fetch the current version and compare before retrying. If a response was lost, matching data confirms the write. Keep the local copy for user review when both changed.

Example first save

```json
{
  "expected": null,
  "courseId": "overpeck",
  "color": "white",
  "playedOn": "2026-06-01",
  "finished": false,
  "scores": [{"number": 1, "score": {"strokes": 5, "putts": 2}}],
  "tracks": []
}
```

### Offline hole geometry
GET /api/courses/catalog?maps=1 adds an optional maps array to mapped courses only.
Each entry contains the hole number, green center, green outline, playing path,
tees keyed by color (point, verified, method), and arrays of polygon rings for
boxes, fairways, water and sand. Coordinates use WGS84 [longitude, latitude].
The default catalog and private round payloads are unchanged. Apply migrations
and seed with npm run db:populate before enabling the new query.

Overpeck map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
available under ODbL 1.0. Source data is in prisma/data/nj/bergen/overpeck-map.json.
Numbered greens use projected polygon centroids (UTM 18N), not pins.
Tee colors are estimates from the [county scorecard](https://golfbergencounty.com/images/Overpeck%20Scorecard1.png)
along OSM playing paths. Black and red on 2 and red on 10 and 11 are path-only
estimates. Other points use nearby tee polygons. Surrounding terrain includes
nearby holes. No tee has been field verified.

Rockleigh Red/White includes maps for holes 1–9 (Red) only. Red has nine
numbered OSM paths matching county pars, each ending on a distinct green.
Tee colors are unverified estimates based on [scorecard](https://golfbergencounty.com/images/Rockleigh%20Scorecard1.png)
yardages and nearby tee polygons. Path-only estimates are flagged per tee.
The White nine remains playable without maps. Geometry in
prisma/data/nj/bergen/rockleigh-red-white-map.json © OpenStreetMap contributors,
[ODbL 1.0](https://www.openstreetmap.org/copyright).

Valley Brook includes 18 paths and green centroids. All green, gold and
burgundy tees are path-only estimates using the [county scorecard](https://golfbergencounty.com/images/Valley%20Brook%20Scorecard1.png).
No tee polygons were explicitly tagged. Geometry in prisma/data/nj/bergen/valley-brook-map.json
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
