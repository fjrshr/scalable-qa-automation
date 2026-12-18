#!/usr/bin/env node
/**
 * Build a self-contained, ultra-lightweight (<1 MB) Executive QA Evidence Report
 * from Playwright JSON results + screenshots + H.264 compressed videos (ffmpeg).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const RESULTS_JSON = path.join(ROOT, 'test-results', 'results.json');
const RAW_REPORT_DIR = path.join(ROOT, 'playwright-report');
const OUT_DIR = path.join(ROOT, 'executive-report');
const TMP_DIR = path.join(ROOT, 'test-results', '_compressed');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

function findFfmpeg() {
  for (const bin of ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/bin/ffmpeg']) {
    const r = spawnSync(bin, ['-version'], { stdio: 'ignore' });
    if (r.status === 0) return bin;
  }
  return null;
}

const FFMPEG = findFfmpeg();

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMs(ms) {
  if (!Number.isFinite(ms)) return '0.0s';
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;
}

function compressImageDataUri(srcPath, idx) {
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  if (FFMPEG) {
    const outWebp = path.join(TMP_DIR, `img_${idx}.webp`);
    try {
      execFileSync(FFMPEG, [
        '-y', '-i', srcPath,
        '-vf', 'scale=720:-2',
        '-quality', '78',
        outWebp
      ], { stdio: 'ignore', timeout: 20000 });
      if (fs.existsSync(outWebp) && fs.statSync(outWebp).size > 0) {
        return `data:image/webp;base64,${fs.readFileSync(outWebp).toString('base64')}`;
      }
    } catch {}
  }
  return `data:image/png;base64,${fs.readFileSync(srcPath).toString('base64')}`;
}

function compressVideoDataUri(srcPath, idx) {
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  if (FFMPEG) {
    const outMp4 = path.join(TMP_DIR, `vid_${idx}.mp4`);
    try {
      execFileSync(FFMPEG, [
        '-y', '-i', srcPath,
        '-vf', 'scale=640:-2,fps=12,setpts=0.65*PTS',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-preset', 'veryfast',
        '-crf', '30',
        '-movflags', '+faststart',
        '-an',
        outMp4
      ], { stdio: 'ignore', timeout: 45000 });
      if (fs.existsSync(outMp4) && fs.statSync(outMp4).size > 0) {
        return {
          uri: `data:video/mp4;base64,${fs.readFileSync(outMp4).toString('base64')}`,
          bytes: fs.statSync(outMp4).size
        };
      }
    } catch {}
  }
  const buf = fs.readFileSync(srcPath);
  return { uri: `data:video/webm;base64,${buf.toString('base64')}`, bytes: buf.length };
}

function collectSpecs(suite, out = []) {
  for (const spec of suite.specs || []) out.push(spec);
  for (const child of suite.suites || []) collectSpecs(child, out);
  return out;
}

const data = JSON.parse(fs.readFileSync(RESULTS_JSON, 'utf8'));
const specs = [];
for (const s of data.suites || []) collectSpecs(s, specs);

let imgSeq = 0;
let vidSeq = 0;
let totalShots = 0;
let totalVideos = 0;

const cases = specs.map((spec, idx) => {
  const test = (spec.tests || [])[0] || {};
  const res = (test.results || []).at(-1) || {};
  const status = (res.status || (spec.ok ? 'passed' : 'failed')).toLowerCase();
  const duration = res.duration || 0;
  const parts = String(spec.title || '').split('|').map(x => x.trim());
  const code = parts.length > 1 ? parts[0] : `TC-${String(idx + 1).padStart(2, '0')}`;
  const title = parts.length > 1 ? parts.slice(1).join(' | ') : spec.title;

  const steps = (res.steps || [])
    .filter(st => st.title && !st.title.startsWith('Before Hooks') && !st.title.startsWith('After Hooks'))
    .map(st => ({
      title: st.title,
      duration: st.duration || 0,
      error: st.error ? st.error.message : ''
    }));

  const shots = [];
  let video = null;
  for (const att of res.attachments || []) {
    const ct = (att.contentType || '').toLowerCase();
    let filePath = att.path && fs.existsSync(att.path) ? att.path : null;
    if (!filePath && att.body && ct.startsWith('image/')) {
      filePath = path.join(TMP_DIR, `raw_inline_${++imgSeq}.png`);
      fs.writeFileSync(filePath, Buffer.from(att.body, 'base64'));
    }
    if (!filePath) continue;
    if (ct.startsWith('image/')) {
      const isVal = att.name && att.name.startsWith('VAL_');
      if (isVal) {
        const uri = compressImageDataUri(filePath, ++imgSeq);
        if (uri) {
          shots.push({
            label: (att.name || 'Validation Screenshot').replace(/^VAL_\d+_/, '').replace(/\.png$/i, '').replace(/_/g, ' '),
            uri
          });
        }
      }
    } else if (ct.startsWith('video/') && !video) {
      video = compressVideoDataUri(filePath, ++vidSeq);
    }
  }
  if (shots.length === 0) {
    for (const att of res.attachments || []) {
      if ((att.contentType || '').toLowerCase().startsWith('image/') && att.path && fs.existsSync(att.path)) {
        const uri = compressImageDataUri(att.path, ++imgSeq);
        if (uri) { shots.push({ label: 'Final Screenshot', uri }); break; }
      }
    }
  }
  totalShots += shots.length;
  if (video) totalVideos += 1;

  const errMsg = (res.errors || []).map(e => e.message).filter(Boolean).join('\n') || (res.error?.message || '');
  return { code, title, status, duration, steps, shots, video, errMsg };
});

const passed = cases.filter(c => c.status === 'passed').length;
const failed = cases.filter(c => c.status !== 'passed').length;
const totalDur = cases.reduce((acc, c) => acc + c.duration, 0);
const passRate = cases.length ? Math.round((passed / cases.length) * 100) : 0;
const commitSha = (process.env.GITHUB_SHA || '').slice(0, 7) || 'local';
const runDate = new Date().toLocaleString('en-US', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
}) + ' UTC';

const hasRawReport = fs.existsSync(RAW_REPORT_DIR);
if (hasRawReport) {
  const rawDest = path.join(OUT_DIR, 'raw');
  fs.rmSync(rawDest, { recursive: true, force: true });
  fs.cpSync(RAW_REPORT_DIR, rawDest, { recursive: true });
}

function renderHtml(sizeLabel) {
  const cards = cases.map((c, idx) => {
    const ok = c.status === 'passed';
    const stepRows = c.steps.map((st, si) => `
      <div class="step">
        <span class="step-idx">${si + 1}</span>
        <span class="step-txt">${esc(st.title)}</span>
        <span class="step-ms">${fmtMs(st.duration)}</span>
        <span class="step-ok ${st.error ? 'bad' : 'good'}">${st.error ? 'FAIL' : 'PASS'}</span>
      </div>`).join('');

    const shotGrid = c.shots.map(sh => `
      <figure class="shot" onclick="openLb(this)">
        <img src="${sh.uri}" alt="${esc(sh.label)}" loading="lazy">
        <figcaption>${esc(sh.label)}</figcaption>
      </figure>`).join('');

    const vidBlock = c.video ? `
      <div class="vid-box">
        <div class="sub-h">Execution Recording (H.264 · Safari &amp; Mobile Compatible)</div>
        <video controls playsinline preload="metadata" src="${c.video.uri}"></video>
      </div>` : '';

    return `
      <details class="tc-card" ${idx === 0 || !ok ? 'open' : ''}>
        <summary class="tc-head">
          <div class="tc-left">
            <span class="pill ${ok ? 'pass' : 'fail'}">${ok ? 'PASSED' : 'FAILED'}</span>
            <span class="tc-code">${esc(c.code)}</span>
            <span class="tc-title">${esc(c.title)}</span>
          </div>
          <div class="tc-meta">
            <span>${c.steps.length} steps</span>
            <span>${c.shots.length} snaps</span>
            <span class="mono">${fmtMs(c.duration)}</span>
            <span class="chev">&#9662;</span>
          </div>
        </summary>
        <div class="tc-body">
          ${c.errMsg ? `<pre class="err-box">${esc(c.errMsg)}</pre>` : ''}
          <div class="sub-h">Validation Steps</div>
          <div class="steps">${stepRows || '<div class="muted">No sub-steps recorded.</div>'}</div>
          <div class="evidence-grid">
            ${vidBlock}
            ${shotGrid ? `<div><div class="sub-h">Validation Screenshots (Click to Zoom)</div><div class="shots">${shotGrid}</div></div>` : ''}
          </div>
        </div>
      </details>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Live QA Evidence Report — Scalable QA Automation</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%230f7a6b'/%3E%3Ctext x='32' y='44' text-anchor='middle' font-family='Inter,sans-serif' font-weight='700' font-size='28' fill='white'%3EQA%3C/text%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet">
<script>try{var t=localStorage.getItem('qa_rep_theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<style>
  :root{
    --bg:#f6f6f4;--card:#fff;--card2:#f9f9f7;--ink:#131316;--sub:#5e5e64;--dim:#8e8e94;
    --accent:#0f7a6b;--accent-bg:#ebf7f5;--green:#157a48;--green-bg:#eaf7f0;
    --red:#c62828;--red-bg:#fdecec;--border:#e5e5e0;--shadow:0 1px 4px rgba(0,0,0,.04);
  }
  @media(prefers-color-scheme:dark){
    :root:not([data-theme="light"]){
      --bg:#0d0e10;--card:#18191d;--card2:#1f2127;--ink:#eeeef2;--sub:#a1a1aa;--dim:#71717a;
      --accent:#18b89d;--accent-bg:#0d2e29;--green:#34d399;--green-bg:#0d2d22;
      --red:#f87171;--red-bg:#331515;--border:#2a2c34;--shadow:0 1px 4px rgba(0,0,0,.35);
    }
  }
  :root[data-theme="dark"]{
    --bg:#0d0e10;--card:#18191d;--card2:#1f2127;--ink:#eeeef2;--sub:#a1a1aa;--dim:#71717a;
    --accent:#18b89d;--accent-bg:#0d2e29;--green:#34d399;--green-bg:#0d2d22;
    --red:#f87171;--red-bg:#331515;--border:#2a2c34;--shadow:0 1px 4px rgba(0,0,0,.35);
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Inter',system-ui,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5;padding:24px 18px 56px}
  .wrap{max-width:960px;margin:0 auto}
  .top{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;margin-bottom:20px}
  .brand{display:flex;align-items:center;gap:12px}
  .mark{width:40px;height:40px;border-radius:11px;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:800;font-size:15px;flex:none}
  .brand h1{font-size:19px;font-weight:800;letter-spacing:-.02em}
  .brand p{font-size:12.5px;color:var(--sub);margin-top:2px}
  .actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--ink);font-size:12px;font-weight:600;text-decoration:none;cursor:pointer}
  .btn:hover{border-color:var(--accent);color:var(--accent)}
  .btn.accent{background:var(--accent-bg);border-color:var(--accent);color:var(--accent)}
  .theme-btn{width:34px;height:34px;padding:0;justify-content:center}
  .theme-btn svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  .theme-btn .ic-sun{display:none}
  :root[data-theme="dark"] .theme-btn .ic-moon{display:none}
  :root[data-theme="dark"] .theme-btn .ic-sun{display:block}
  @media(prefers-color-scheme:dark){
    :root:not([data-theme="light"]) .theme-btn .ic-moon{display:none}
    :root:not([data-theme="light"]) .theme-btn .ic-sun{display:block}
  }
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
  @media(max-width:720px){.kpis{grid-template-columns:repeat(2,1fr)}}
  .kpi{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:14px 16px;box-shadow:var(--shadow)}
  .kpi .v{font-size:24px;font-weight:800;letter-spacing:-.02em;display:block}
  .kpi .v.good{color:var(--green)}.kpi .v.bad{color:var(--red)}.kpi .v.ac{color:var(--accent)}
  .kpi .l{font-size:11.5px;color:var(--sub);font-weight:500}
  .kpi .d{font-size:11px;color:var(--dim);margin-top:2px;font-family:'JetBrains Mono',monospace}
  .meta-bar{display:flex;flex-wrap:wrap;gap:10px 18px;background:var(--card);border:1px solid var(--border);border-radius:11px;padding:10px 14px;font-size:12px;color:var(--sub);margin-bottom:18px}
  .meta-bar b{color:var(--ink);font-weight:600}
  .mono{font-family:'JetBrains Mono',monospace}
  .list{display:flex;flex-direction:column;gap:12px}
  .tc-card{background:var(--card);border:1px solid var(--border);border-radius:13px;box-shadow:var(--shadow);overflow:hidden}
  .tc-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:13px 16px;cursor:pointer;list-style:none}
  .tc-head::-webkit-details-marker{display:none}
  .tc-left{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}
  .pill{font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:99px;letter-spacing:.04em}
  .pill.pass{background:var(--green-bg);color:var(--green)}
  .pill.fail{background:var(--red-bg);color:var(--red)}
  .tc-code{font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:600;color:var(--accent)}
  .tc-title{font-size:13.5px;font-weight:600;color:var(--ink)}
  .tc-meta{display:flex;align-items:center;gap:12px;font-size:11.5px;color:var(--dim);flex:none}
  .chev{transition:transform .2s}.tc-card[open] .chev{transform:rotate(180deg)}
  .tc-body{border-top:1px solid var(--border);padding:14px 16px 16px;background:var(--card2)}
  .sub-h{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);margin-bottom:8px}
  .steps{display:flex;flex-direction:column;gap:6px;margin-bottom:14px}
  .step{display:flex;align-items:center;gap:10px;background:var(--card);border:1px solid var(--border);border-radius:9px;padding:7px 11px;font-size:12.5px}
  .step-idx{width:20px;height:20px;border-radius:6px;background:var(--accent-bg);color:var(--accent);display:grid;place-items:center;font-size:11px;font-weight:700;flex:none}
  .step-txt{flex:1;color:var(--ink)}
  .step-ms{font-family:'JetBrains Mono',monospace;font-size:11px;color:var(--dim)}
  .step-ok{font-size:10px;font-weight:700;padding:2px 6px;border-radius:5px}
  .step-ok.good{background:var(--green-bg);color:var(--green)}
  .step-ok.bad{background:var(--red-bg);color:var(--red)}
  .evidence-grid{display:grid;grid-template-columns:1.1fr 1fr;gap:14px;align-items:start}
  @media(max-width:760px){.evidence-grid{grid-template-columns:1fr}}
  .vid-box video{width:100%;border-radius:10px;border:1px solid var(--border);background:#000;display:block}
  .shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
  .shot{background:var(--card);border:1px solid var(--border);border-radius:10px;overflow:hidden;cursor:zoom-in;transition:transform .15s}
  .shot:hover{transform:translateY(-2px);border-color:var(--accent)}
  .shot img{width:100%;aspect-ratio:16/10;object-fit:cover;display:block}
  .shot figcaption{padding:6px 8px;font-size:11px;color:var(--sub);text-transform:capitalize;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .err-box{background:var(--red-bg);color:var(--red);border:1px solid var(--red);border-radius:9px;padding:10px;font-size:11.5px;overflow:auto;margin-bottom:12px}
  .foot{margin-top:26px;text-align:center;font-size:12px;color:var(--dim)}
  .foot a{color:var(--accent);text-decoration:none;font-weight:600}
  .lb{position:fixed;inset:0;background:rgba(0,0,0,.82);display:none;align-items:center;justify-content:center;padding:20px;z-index:999;cursor:zoom-out}
  .lb.show{display:flex}
  .lb img{max-width:95vw;max-height:88vh;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.6)}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="brand">
      <div class="mark">QA</div>
      <div>
        <h1>Live Executive QA Evidence Report</h1>
        <p>Scalable QA Automation Hub · Self-Contained Playwright E2E Report (CI/CD Auto-Published)</p>
      </div>
    </div>
    <div class="actions">
      <a class="btn accent" href="https://fjrshr.github.io/qa-portfolio/">← Back to Portfolio</a>
      ${hasRawReport ? '<a class="btn" href="raw/index.html" target="_blank" rel="noopener">Raw Playwright Report</a>' : ''}
      <button class="btn theme-btn" id="thBtn" type="button" onclick="toggleTheme()" aria-label="Toggle dark mode" title="Toggle dark mode">
        <svg class="ic-moon" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        <svg class="ic-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
      </button>
    </div>
  </header>

  <section class="kpis">
    <div class="kpi">
      <span class="v ${failed === 0 ? 'good' : 'bad'}">${passRate}%</span>
      <span class="l">Pass Rate</span>
      <div class="d">${failed === 0 ? 'ALL PASSED' : `${failed} FAILED`}</div>
    </div>
    <div class="kpi">
      <span class="v ac">${passed}/${cases.length}</span>
      <span class="l">Scenarios Verified</span>
      <div class="d">SauceDemo E2E Suite</div>
    </div>
    <div class="kpi">
      <span class="v">${fmtMs(totalDur)}</span>
      <span class="l">Total Execution</span>
      <div class="d">Chromium 1280×800</div>
    </div>
    <div class="kpi">
      <span class="v ac">${sizeLabel}</span>
      <span class="l">Standalone File Size</span>
      <div class="d">${totalShots} WebP · ${totalVideos} H.264 MP4</div>
    </div>
  </section>

  <div class="meta-bar">
    <span><b>Target:</b> https://www.saucedemo.com</span>
    <span><b>Executed:</b> <span class="mono">${esc(runDate)}</span></span>
    <span><b>Commit:</b> <span class="mono">${esc(commitSha)}</span></span>
    <span><b>Delivery:</b> Zero-VPN Self-Contained Single HTML</span>
  </div>

  <main class="list">
    ${cards}
  </main>

  <footer class="foot">
    Generated automatically by GitHub Actions CI · Built by <a href="https://fjrshr.github.io/qa-portfolio/">Fajri Sukma Ashari</a> (Senior SDET) · <a href="https://github.com/fjrshr/scalable-qa-automation" target="_blank" rel="noopener">GitHub Repo</a>
  </footer>
</div>

<div class="lb" id="lb" onclick="this.classList.remove('show')"><img id="lbImg" src="" alt=""></div>
<script>
function openLb(fig){
  const img = fig.querySelector('img');
  if(!img) return;
  document.getElementById('lbImg').src = img.src;
  document.getElementById('lb').classList.add('show');
}
function toggleTheme(){
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('qa_rep_theme', r.dataset.theme); } catch(e){}
}
document.addEventListener('keydown', e => { if(e.key === 'Escape') document.getElementById('lb').classList.remove('show'); });
</script>
</body>
</html>`;
}

// Two-pass render so the displayed standalone file size is exact
const draft = renderHtml('000 KB');
const approxKb = Math.round(Buffer.byteLength(draft, 'utf8') / 1024);
const sizeStr = approxKb >= 1024 ? `${(approxKb / 1024).toFixed(2)} MB` : `${approxKb} KB`;
const finalHtml = renderHtml(sizeStr);
const outFile = path.join(OUT_DIR, 'index.html');
fs.writeFileSync(outFile, finalHtml, 'utf8');
console.log(`Executive report built -> ${outFile} (${sizeStr}, ${passed}/${cases.length} passed, ${totalShots} shots, ${totalVideos} videos)`);
