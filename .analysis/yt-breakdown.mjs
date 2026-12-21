// Pull per-channel 2026 view breakdown by format via YouTube Data API v3 system playlists.
// Usage: node yt-breakdown.mjs <UCchannelId> [UCchannelId2 ...]
// Key read from env YT_API_KEY. Writes/updates ytviews/<UCid>.json
import fs from "node:fs";
const KEY = process.env.YT_API_KEY;
if (!KEY) { console.error("NO YT_API_KEY in env"); process.exit(1); }
const OUTDIR = "/tmp/claude-0/s/208505707854/scratchpad/ytviews";
fs.mkdirSync(OUTDIR, { recursive: true });
const BASE = "https://youtube.googleapis.com/youtube/v3";
const YEAR_START = new Date("2026-01-01T00:00:00Z");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let a = 0; a < 4; a++) {
    const r = await fetch(url, { headers: { "accept": "application/json" } });
    if (r.ok) return r.json();
    const t = await r.text();
    if (r.status === 403 && /quota/i.test(t)) throw new Error("QUOTA_EXCEEDED");
    if (r.status >= 500 || r.status === 429) { await sleep(800 * (a + 1)); continue; }
    throw new Error(`HTTP ${r.status}: ${t.slice(0, 200)}`);
  }
  throw new Error("retries exhausted");
}

// Enumerate a system playlist, return videoIds published in 2026 (stop when older).
async function listPlaylist2026(plId) {
  const ids = [];
  let page = "";
  let stop = false;
  while (!stop) {
    const u = `${BASE}/playlistItems?part=contentDetails&playlistId=${plId}&maxResults=50${page ? "&pageToken=" + page : ""}&key=${KEY}`;
    let j;
    try { j = await get(u); }
    catch (e) { if (/HTTP 404/.test(e.message)) return { ids, missing: true }; throw e; }
    for (const it of j.items || []) {
      const d = it.contentDetails?.videoPublishedAt;
      if (!d) continue;
      if (new Date(d) >= YEAR_START) ids.push(it.contentDetails.videoId);
      else { stop = true; } // items are newest-first; once we hit pre-2026 we can stop
    }
    if (!stop && j.nextPageToken) page = j.nextPageToken; else break;
  }
  return { ids, missing: false };
}

// Sum viewCounts (and count) for a list of videoIds, in batches of 50.
async function sumViews(ids) {
  let views = 0, n = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50).join(",");
    const u = `${BASE}/videos?part=statistics&id=${batch}&maxResults=50&key=${KEY}`;
    const j = await get(u);
    for (const v of j.items || []) { views += Number(v.statistics?.viewCount || 0); n++; }
  }
  return { views, n };
}

async function doChannel(uc) {
  const rest = uc.slice(2);
  const buckets = { long: "UULF" + rest, shorts: "UUSH" + rest, live: "UULV" + rest };
  const out = { channelId: uc, long: null, shorts: null, live: null };
  for (const [k, pl] of Object.entries(buckets)) {
    const { ids, missing } = await listPlaylist2026(pl);
    if (missing) { out[k] = { views: 0, n: 0, missing: true }; continue; }
    out[k] = await sumViews(ids);
  }
  out.totalViews = (out.long.views) + (out.shorts.views) + (out.live.views);
  out.totalVideos = out.long.n + out.shorts.n + out.live.n;
  fs.writeFileSync(`${OUTDIR}/${uc}.json`, JSON.stringify(out, null, 2));
  const M = (x) => (x / 1e6).toFixed(1) + "M";
  console.log(uc.padEnd(26), "LONG", M(out.long.views), `(${out.long.n})`, "| SHORTS", M(out.shorts.views), `(${out.shorts.n})`, "| LIVE", M(out.live.views), `(${out.live.n})`, "| TOTAL", M(out.totalViews));
  return out;
}

const args = process.argv.slice(2);
for (const uc of args) {
  try { await doChannel(uc); }
  catch (e) { console.error(uc, "ERROR", e.message); if (e.message === "QUOTA_EXCEEDED") break; }
  await sleep(120);
}
