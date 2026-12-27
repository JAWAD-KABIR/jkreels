/** The page an agent (or you) opens in Chrome. Plain HTML so a browser agent can read and click it easily. */
export const AGENT_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>JKReels Agent</title>
<style>
  :root { color-scheme: dark; --bg:#0a0d14; --card:#121824; --line:#243044; --text:#e2e8f0; --dim:#94a3b8; --accent:#6366f1; --ok:#10b981; --warn:#f59e0b; --bad:#f43f5e }
  * { box-sizing: border-box }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 system-ui, Segoe UI, sans-serif }
  main { max-width: 980px; margin: 0 auto; padding: 24px 16px 60px; display:grid; gap:16px }
  h1 { margin:0; font-size:22px } h2 { margin:0 0 10px; font-size:16px }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px }
  .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center }
  textarea, select, input { width:100%; background:#0a0e17; color:var(--text); border:1px solid var(--line); border-radius:8px; padding:10px; font:inherit }
  textarea#links { min-height:110px }
  button, a.btn { background:var(--accent); color:#fff; border:0; border-radius:8px; padding:9px 16px; font:600 14px system-ui; cursor:pointer; text-decoration:none; display:inline-block }
  button.secondary, a.secondary { background:#1e293b; border:1px solid var(--line) }
  button.danger { background:#7f1d1d }
  button:disabled { opacity:.45; cursor:not-allowed }
  button:focus-visible, a:focus-visible { outline:2px solid #a5b4fc; outline-offset:2px }
  .dim { color:var(--dim) } .ok { color:var(--ok) } .warn { color:var(--warn) } .bad { color:var(--bad) }
  .bar { height:8px; background:#1e293b; border-radius:99px; overflow:hidden } .bar > i { display:block; height:100%; background:var(--accent) }
  .job { display:grid; gap:8px; border-top:1px solid var(--line); padding-top:14px; margin-top:14px }
  .job:first-of-type { border-top:0; margin-top:0; padding-top:0 }
  .pill { font:700 12px system-ui; padding:2px 10px; border-radius:99px; border:1px solid currentColor }
  video { width:180px; border-radius:8px; background:#000 }
  .msg { min-height:20px }
</style>
</head>
<body>
<main>
  <div class="row" style="justify-content:space-between">
    <h1>JKReels Agent</h1>
    <span id="connection" class="dim">Connecting...</span>
  </div>

  <section class="card" aria-labelledby="new-title">
    <h2 id="new-title">New video</h2>
    <label for="links" class="dim">Video links (one per line, up to 10; all links become one video)</label>
    <textarea id="links" name="links" placeholder="https://www.tiktok.com/@user/video/..."></textarea>
    <div class="row" style="margin-top:10px">
      <div style="flex:1; min-width:220px">
        <label for="preset" class="dim">Preset</label>
        <select id="preset" name="preset"></select>
      </div>
      <button id="start" type="button" style="align-self:flex-end">Start</button>
    </div>
    <p id="start-message" class="msg" role="status"></p>
    <p class="dim" id="limit"></p>
  </section>

  <section class="card" aria-labelledby="jobs-title">
    <div class="row" style="justify-content:space-between">
      <h2 id="jobs-title">Videos</h2>
      <button id="stop-all" type="button" class="danger">Stop all</button>
    </div>
    <div id="jobs"><p class="dim">No videos yet.</p></div>
  </section>
</main>
<script>
const KEY = new URLSearchParams(location.search).get('key') || ''
const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const STAGE = { download: 'Downloading', analysis: 'Analyzing', script: 'Writing script', voice: 'Making voice', render: 'Rendering', done: 'Done', error: 'Error', cancelled: 'Cancelled' }
let presetsShown = ''

async function api(path, body) {
  const res = await fetch(path, body === undefined ? { headers: { 'x-jkreels-key': KEY } } : { method: 'POST', headers: { 'x-jkreels-key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')')
  return data
}

function statusOf(j) {
  if (j.stage === 'done' && j.needsReview) return '<span class="pill warn" data-status="needs-review">Needs review</span>'
  if (j.stage === 'done') return '<span class="pill ok" data-status="done">Done</span>'
  if (j.stage === 'error') return '<span class="pill bad" data-status="error">Error</span>'
  if (j.stage === 'cancelled') return '<span class="pill dim" data-status="cancelled">Cancelled</span>'
  return '<span class="pill" data-status="working">' + esc(STAGE[j.stage] || j.stage) + '</span>'
}

function render(data) {
  $('connection').textContent = 'Connected'
  $('connection').className = 'ok'
  const names = data.presets.join('|')
  if (names !== presetsShown) {
    presetsShown = names
    const keep = $('preset').value
    $('preset').innerHTML = data.presets.length ? data.presets.map((p) => '<option>' + esc(p) + '</option>').join('') : '<option value="">No presets saved yet</option>'
    if (data.presets.includes(keep)) $('preset').value = keep
  }
  $('start').disabled = !data.presets.length
  $('limit').textContent = 'Today: ' + data.usedToday + ' of ' + data.dailyLimit + ' videos started.'
  if (!data.jobs.length) { $('jobs').innerHTML = '<p class="dim">No videos yet.</p>'; return }
  // Only rebuild a video card when it changed, so a playing preview or a selected caption is not reset
  const html = new Map(data.jobs.map((j) => [j.projectId, card(j)]))
  const box = $('jobs')
  if (!box.querySelector('.job')) box.innerHTML = ''
  for (const el of [...box.querySelectorAll('.job')]) if (!html.has(el.dataset.id)) el.remove()
  let prev = null
  for (const j of data.jobs) {
    let el = box.querySelector('.job[data-id="' + CSS.escape(j.projectId) + '"]')
    if (!el || el.dataset.html !== html.get(j.projectId)) {
      const tmp = document.createElement('div')
      tmp.innerHTML = html.get(j.projectId)
      const fresh = tmp.firstElementChild
      fresh.dataset.html = html.get(j.projectId)
      if (el) el.replaceWith(fresh)
      el = fresh
    }
    if (prev ? prev.nextElementSibling !== el : box.firstElementChild !== el) prev ? prev.after(el) : box.prepend(el)
    prev = el
  }
}

function card(j) {
    const working = !['done', 'error', 'cancelled'].includes(j.stage)
    return '<article class="job" data-id="' + esc(j.projectId) + '" data-status="' + (j.stage === 'done' ? (j.needsReview ? 'needs-review' : 'done') : esc(j.stage)) + '">' +
      '<div class="row" style="justify-content:space-between"><strong>' + esc(j.projectName) + ' · ' + esc(j.presetName) + '</strong>' + statusOf(j) + '</div>' +
      '<div class="dim" style="word-break:break-all">' + j.links.map(esc).join('<br>') + '</div>' +
      (working ? '<div class="bar" aria-label="Progress"><i style="width:' + Math.max(2, Math.min(100, j.percent)) + '%"></i></div><div class="dim">' + esc(j.percent) + '% · ' + esc(j.message) + '</div>' : '') +
      (j.stage === 'error' ? '<div class="bad">' + esc(j.message) + '</div>' : '') +
      (j.ready ? '<div class="row" style="align-items:flex-start"><video controls preload="metadata" src="' + j.videoUrl + '?play=1&key=' + encodeURIComponent(KEY) + '"></video>' +
        '<div style="flex:1; min-width:240px; display:grid; gap:8px">' +
          '<a class="btn" data-action="download" href="' + j.videoUrl + '?key=' + encodeURIComponent(KEY) + '" download="' + esc(j.fileName) + '">Download MP4</a>' +
          '<label class="dim" for="cap-' + esc(j.projectId) + '">Caption</label><textarea id="cap-' + esc(j.projectId) + '" readonly>' + esc(j.caption) + '</textarea>' +
          '<button type="button" class="secondary" data-action="copy" data-id="' + esc(j.projectId) + '">Copy caption</button>' +
          (j.needsReview ? '<div class="warn">Needs review before posting:<br>' + j.reviewNotes.map(esc).join('<br>') + '</div>' : '') +
        '</div></div>' : '') +
      (working ? '<div><button type="button" class="secondary" data-action="cancel" data-id="' + esc(j.projectId) + '">Cancel</button></div>' : '') +
      '</article>'
}

let busy = false
async function refresh() {
  if (busy) return
  busy = true
  try { render(await api('/api/status')) } catch (err) { $('connection').textContent = 'Not connected: ' + err.message; $('connection').className = 'bad' } finally { busy = false }
}

$('start').addEventListener('click', async () => {
  const links = $('links').value.split(/\\s+/).filter(Boolean)
  $('start').disabled = true
  $('start-message').className = 'msg'
  $('start-message').textContent = 'Starting...'
  try {
    const r = await api('/api/jobs', { links, preset: $('preset').value })
    $('links').value = ''
    $('start-message').className = 'msg ok'
    $('start-message').textContent = 'Started.' + (r.skippedLinks && r.skippedLinks.length ? ' Skipped bad links: ' + r.skippedLinks.join(', ') : '')
  } catch (err) {
    $('start-message').className = 'msg bad'
    $('start-message').textContent = err.message
  } finally {
    $('start').disabled = false
    refresh()
  }
})

$('stop-all').addEventListener('click', async () => {
  if ($('stop-all').dataset.confirm !== 'yes') { $('stop-all').dataset.confirm = 'yes'; $('stop-all').textContent = 'Click again to stop all'; setTimeout(() => { $('stop-all').dataset.confirm = ''; $('stop-all').textContent = 'Stop all' }, 4000); return }
  $('stop-all').dataset.confirm = ''
  $('stop-all').textContent = 'Stop all'
  await api('/api/stop-all', {}).catch(() => {})
  refresh()
})

$('jobs').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-action]')
  if (!b) return
  if (b.dataset.action === 'cancel') { await api('/api/jobs/' + encodeURIComponent(b.dataset.id) + '/cancel', {}).catch(() => {}); refresh() }
  if (b.dataset.action === 'copy') {
    const box = document.getElementById('cap-' + b.dataset.id)
    try { await navigator.clipboard.writeText(box.value); b.textContent = 'Copied' } catch { box.select(); b.textContent = 'Selected, press Ctrl+C' }
    setTimeout(() => { b.textContent = 'Copy caption' }, 2500)
  }
})

refresh()
setInterval(refresh, 3000)
</script>
</body>
</html>
`
