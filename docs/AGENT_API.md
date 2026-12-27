# Local Agent API

JKReels includes an optional local HTTP control page (`src/main/services/agentServer.ts` and `src/main/services/agentPage.ts`) so a browser agent running on the **same PC** can start preset runs, track progress, copy captions, and download finished MP4 files.

## Defaults & Configuration

Settings are stored in `%APPDATA%\jkreels-desktop\agent.json` (`atomic` write via `.tmp` + rename).

| Setting | Default | Valid Range / Notes |
| :--- | :--- | :--- |
| `enabled` | `false` | Off by default. If left on, it resumes automatically when the app starts. |
| `port` | `7788` | Integer `1024`–`65535`. Binds strictly to `127.0.0.1`. |
| `key` | Random 18-byte `base64url` string | Regenerate anytime from **Agent → Make a new key** (old links stop working immediately). |
| `dailyLimit` | `20` | Integer `1`–`500`. Resets automatically when the UTC calendar date (`YYYY-MM-DD`) changes. |
| `usedToday` | `0` | Incremented each time `POST /api/jobs` starts a run. |

Open the control switch in the bottom status bar (**Agent: Off / On**). The full URL format is:

```text
http://127.0.0.1:7788/?key=YOUR_AGENT_KEY
```

---

## Security Controls

- **Loopback only:** Server listens strictly on `127.0.0.1`. Other devices on the network cannot connect.
- **Host header check:** Rejects any request whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>` (`403 Wrong host.`).
- **Constant-time key verification:** Every request (page, API, and video download) must pass the key via `x-jkreels-key` header or `?key=` query parameter. Compared with `crypto.timingSafeEqual`.
- **CSRF protection on writes:** All `POST` requests require `Content-Type: application/json` (`415 Send JSON.` otherwise), preventing plain HTML form posts from external websites.
- **Body size cap:** `POST` request bodies larger than `64 KB` are rejected with `413 Request too large.`.
- **Browser hardening headers:** `GET /` sets `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `Content-Security-Policy: default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self'`.
- **API responses:** Sent with `Cache-Control: no-store`.

---

## Endpoints

All endpoints require the key via `x-jkreels-key: YOUR_AGENT_KEY` or `?key=YOUR_AGENT_KEY`.

### `GET /`
Serves the built-in dark-mode HTML control page (`AGENT_PAGE`). Returns `401` plain text if the key is missing or wrong.

### `GET /api/status`
Returns saved preset names, daily usage, and all tracked background runs (newest first).

Example response (`200 OK`):
```json
{
  "ok": true,
  "app": "JKReels",
  "presets": ["My Grooming Preset"],
  "dailyLimit": 20,
  "usedToday": 1,
  "jobs": [
    {
      "projectId": "proj_1730000000000_abcde",
      "projectName": "Project 1",
      "links": ["https://www.tiktok.com/@creator/video/123"],
      "presetName": "My Grooming Preset",
      "stage": "done",
      "percent": 100,
      "message": "Video ready",
      "ready": true,
      "needsReview": false,
      "reviewNotes": [],
      "caption": "First sentence of script... #doggrooming #dogsoftiktok #groomer #satisfying #fyp",
      "videoUrl": "/video/proj_1730000000000_abcde",
      "fileName": "Example_9x16.mp4"
    }
  ]
}
```

### `POST /api/jobs`
Adds up to `10` video URLs as one project and starts the requested saved preset via `AutoRunner`.

Request (`Content-Type: application/json`):
```json
{
  "links": [
    "https://www.tiktok.com/@creator/video/123",
    "https://www.tiktok.com/@creator/video/456"
  ],
  "preset": "My Grooming Preset"
}
```
`links` also accepts a whitespace-separated string. Preset matching is case-insensitive.

Responses:
- `200 OK`: `{ "ok": true, "projectId": "...", "skippedLinks": [] }`
- `400 Bad Request`: missing/invalid links, more than `10` links, unknown preset, or `AutoRunner.start` validation error (e.g., missing voice or missing BGM file)
- `429 Too Many Requests`: daily limit reached

### `POST /api/jobs/:projectId/cancel`
Cancels one running job.

Response (`200 OK`): `{ "ok": true }`

### `POST /api/stop-all`
Cancels every active job (any stage other than `done`, `error`, or `cancelled`).

Response (`200 OK`): `{ "ok": true }`

### `GET /video/:projectId`
Serves the finished MP4 for a completed job. Supports HTTP `Range` (`bytes=start-end`, returning `206 Partial Content` or `416` on invalid range).
- Default: `Content-Disposition: attachment`
- With `?play=1`: `Content-Disposition: inline` (used by the HTML `<video>` preview)
- Returns `404` if the job is not ready or the output file is missing.

---

## Caption & Hashtag Generation

`buildCaption()` takes the first sentence of `voiceScriptText` (or active `script.fullText`), truncates at 150 characters on a word boundary if needed, and appends niche hashtags mapped by `script.nicheId` (`grooming`, `car_detailing`, `woodcarving`, `leather`, `shoes`, `caps`, `restoration`, `tattoo`, `barber`, or fallback `#satisfying #oddlysatisfying #fyp`).

## Error Codes Summary

| Status | Meaning |
| :--- | :--- |
| `400` | Invalid JSON, missing/invalid links, >10 links, unknown preset, or runner validation error |
| `401` | Missing or incorrect key |
| `403` | `Host` header does not match `127.0.0.1:<port>` or `localhost:<port>` |
| `404` | Unknown path or video not ready |
| `413` | POST body exceeds 64 KB |
| `415` | POST request without `application/json` content type |
| `429` | Daily limit reached |
| `500` | Unexpected server error |
