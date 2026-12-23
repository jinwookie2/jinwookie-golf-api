# Jinwookie Golf API reference

Open `/docs` on your API deployment to run requests against that deployment. Select a private endpoint and choose Sign in with Clerk. The explorer fetches a session token for each request. Sign out to clear private results. Writes affect the configured database.

Production base URL `https://jinwookie-golf-api.vercel.app/api`  
Local base URL `http://127.0.0.1:3000/api`

Append the paths below to the base URL. Send JSON with `Content-Type: application/json`. Successful responses are JSON.

| Method and path | Access | Success |
| --- | --- | --- |
| [GET /health](https://jinwookie-golf-api.vercel.app/api/health) | Public | 200 · configured data source |
| [GET /courses](https://jinwookie-golf-api.vercel.app/api/courses) | Public | 200 · course array |
| [GET /courses/{courseId}](https://jinwookie-golf-api.vercel.app/api/courses/overpeck) | Public | 200 · one course |
| [GET /courses/{courseId}/tees](https://jinwookie-golf-api.vercel.app/api/courses/overpeck/tees) | Public | 200 · tee array |
| [GET /courses/{courseId}/scorecard](https://jinwookie-golf-api.vercel.app/api/courses/overpeck/scorecard?tee=white) | Public | 200 · holes and tees, optional `?tee=white` |
| POST /rounds | Clerk | 201 · new round |
| PUT /rounds/{roundId}/holes/{number} | Clerk | 200 · saved scores and summary |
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

POST /rounds requires all three fields. Use the tee color from /tees and the calendar date played in YYYY-MM-DD format. Each POST creates a new round.

```json
{"courseId":"overpeck","color":"white","playedOn":"2026-06-01"}
```

The 201 response has the round detail shape below with an empty scores array and zero holes played. Save its `id` as `roundId`.

### 2. Save or edit a hole

PUT /rounds/{roundId}/holes/1 saves hole 1. Use an integer from 1 through 18. Save in any order. **Each PUT replaces that hole's stats.** Send every field you want to retain. Omitted optional fields become null. Zero and false count as tracked values. Extra fields are rejected.

```json
{"strokes":6,"putts":2,"drive":"right","gir":false,"chips":1,"greensideBunkerShots":0,"penalties":1}
```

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

GET /rounds/{roundId} returns all saved holes in numerical order. Treat playedOn as a calendar date even though the API serializes it at UTC midnight.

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

GET /rounds returns `{"rounds":[],"before":null}` for a new player. Each entry contains id, courseId, color, playedOn and summary. Pages contain up to 50 rounds in descending ID order, independent of playedOn. For another page, pass the returned cursor as `GET /rounds?before={cursor}`. Stop when before is null.

## Errors

Check the HTTP status first. Application errors typically return JSON such as `{"error":"Round not found"}`. Framework errors may return plain text.

| Status | What to do |
| --- | --- |
| 400 | Check the date, hole number, field names, score counts and drive eligibility. |
| 401 | Sign in or refresh the Clerk session and check the authorized origin. |
| 404 | Check the course, tee, scorecard, round or hole. Other players' rounds also return 404. |
| 413 | Reduce the request body to 8 KiB or less. |
| 503 | Configure DATABASE_URL for private scoring. |

### DELETE /api/rounds/{id}

Requires the owner's Clerk session. Permanently deletes the round and every associated hole score. Clients should confirm before sending this request. Returns 204 with no body on success, 401 for an invalid session, or 404 for a missing round or one belonging to another user.

## My Bag

GET /api/bag returns the signed-in golfer's bag (initially {"clubs":[]}).
PUT /api/bag replaces it and returns the same shape. Use the same Bearer
session as rounds. Send any number of clubs with unique UUID ids and unique names
(1–40 characters). Carry is whole yards (1–600), loft is degrees (0–90).
Use null for unknown values. Preserve ids across edits.

    {"clubs":[{"id":"ed6f1479-9c1a-48d7-9084-ecaa57515287","name":"Driver","carry":235,"loft":10.5}]}

## Offline round sync

Web requests keep their existing shapes. Sync clients send the same Clerk bearer token and an `X-Golf-Account` header matching the current session. The server uses the signed subject for ownership.

- `GET /rounds?sync=1` returns up to 50 `{id, version}` pairs in `rounds`, plus the next `before` cursor or null. Use this index to avoid reloading unchanged locations.
- `GET /rounds/{id}?sync=1` returns `{id, version, course, tee, data}`. The tee contains color, yards and pars. The opaque version changes when scores, shot revisions or completion change.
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
