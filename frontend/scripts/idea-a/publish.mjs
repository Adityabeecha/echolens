import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { gallery, hash, manifest, portSize, project, referenceDir } from './capture.mjs';
import { describeReference, FEATURE_GROUPS, GLOBAL_LIMITATIONS } from './catalog.mjs';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const TOKEN_PATTERNS = [
  /token=(?!\[local\])[A-Za-z0-9._~+/=-]{8,}/,
  /\/share\/(?!\[local\]|expired-demo-token)[A-Za-z0-9._~+/=-]{8,}/,
  /Bearer\s+[A-Za-z0-9._-]{12,}/,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /sk-[A-Za-z0-9]{16,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /IDEA_A_PASSWORD/,
];

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readPngDimensions(buf, label) {
  assert(buf.length >= 24, `PNG too small: ${label}`);
  assert(buf.subarray(0, 8).equals(PNG_SIG), `Invalid PNG signature: ${label}`);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `Missing IHDR chunk: ${label}`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function assertNoTokens(text, label) {
  for (const pattern of TOKEN_PATTERNS) {
    const match = pattern.exec(text);
    assert(!match, `Potential secret/token leak in ${label}: ${match?.[0]?.slice(0, 24)}`);
  }
}

function makeRunId(now = new Date()) {
  const base = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const runsRoot = path.join(gallery, 'runs');
  let id = base;
  let n = 1;
  while (fs.existsSync(path.join(runsRoot, id))) {
    id = `${base}-${n++}`;
  }
  return id;
}

function validateStaging(run, { requireComplete = true } = {}) {
  const { dir, rows, failures } = run;
  assert(fs.existsSync(dir), `Staging directory missing: ${dir}`);
  assert(Array.isArray(rows), 'Missing capture rows');
  assert(Array.isArray(failures), 'Missing failures array');
  if (requireComplete) {
    assert.equal(failures.length, 0, `Capture failures present: ${failures.map((f) => f.label).join(', ')}`);
  }

  const seenFiles = new Set();
  const canonicalHashes = new Set();
  const byKeyTheme = new Map();
  let totalSupplements = 0;

  for (const row of rows) {
    const [expW, expH] = portSize(row.key);
    assert.equal(row.width, expW, `Row width mismatch for ${row.key}`);
    assert.equal(row.height, expH, `Row height mismatch for ${row.key}`);
    const kt = `${row.key}:${row.theme}`;
    assert(!byKeyTheme.has(kt), `Duplicate capture entry for ${kt}`);
    byKeyTheme.set(kt, row);

    assert(!seenFiles.has(row.file), `Duplicate staged filename ${row.file}`);
    seenFiles.add(row.file);

    const filePath = path.join(dir, row.file);
    assert(fs.existsSync(filePath), `Missing staged PNG ${row.file}`);
    const buf = fs.readFileSync(filePath);
    const dims = readPngDimensions(buf, row.file);
    assert.equal(dims.width, expW, `PNG width mismatch for ${row.file}: ${dims.width} !== ${expW}`);
    assert.equal(dims.height, expH, `PNG height mismatch for ${row.file}: ${dims.height} !== ${expH}`);
    const digest = hash(buf);
    assert.equal(digest, row.hash, `SHA-256 mismatch for ${row.file}`);
    assert(!canonicalHashes.has(digest), `Duplicate canonical PNG hash for ${row.file}`);
    canonicalHashes.add(digest);

    for (const extra of row.extra || []) {
      totalSupplements++;
      assert(!seenFiles.has(extra.file), `Duplicate supplemental filename ${extra.file}`);
      seenFiles.add(extra.file);
      const exPath = path.join(dir, extra.file);
      assert(fs.existsSync(exPath), `Missing supplemental PNG ${extra.file}`);
      const exBuf = fs.readFileSync(exPath);
      const exDims = readPngDimensions(exBuf, extra.file);
      assert.equal(exDims.width, expW, `Supplemental width mismatch for ${extra.file}`);
      assert.equal(exDims.height, expH, `Supplemental height mismatch for ${extra.file}`);
      const exDigest = hash(exBuf);
      assert.equal(exDigest, extra.hash, `Supplemental SHA-256 mismatch for ${extra.file}`);
    }
  }

  for (const ref of manifest) {
    const origPath = path.join(project, referenceDir, ref.file);
    assert(fs.existsSync(origPath), `Missing original reference ${ref.file}`);
    readPngDimensions(fs.readFileSync(origPath), ref.file);
  }

  if (requireComplete) {
    assert.equal(manifest.length, 102, 'Manifest must contain 102 references');
    assert.equal(rows.length, 204, `Expected 204 canonical captures (102 x 2 themes), got ${rows.length}`);
    for (const ref of manifest) {
      assert(byKeyTheme.has(`${ref.key}:light`), `Missing light capture for ${ref.key}`);
      assert(byKeyTheme.has(`${ref.key}:dark`), `Missing dark capture for ${ref.key}`);
    }
  }

  return { byKeyTheme, seenFiles, totalSupplements };
}

function buildEntries(byKeyTheme, failures, runId) {
  const failedKeys = new Set();
  for (const f of failures || []) {
    const m = /\b([DM]\d\d)\b/.exec(f.label || '');
    if (m) failedKeys.add(m[1]);
  }

  return manifest.map((ref) => {
    const info = describeReference(ref);
    const light = byKeyTheme.get(`${ref.key}:light`) || null;
    const dark = byKeyTheme.get(`${ref.key}:dark`) || null;
    const blocked = failedKeys.has(ref.key);

    let status;
    if (blocked) status = 'blocked';
    else if (light && dark) status = info.visuallyReviewed ? 'visually-reviewed' : 'captured';
    else if (light || dark) status = 'partial';
    else status = 'missing';

    const refRel = `../../../${referenceDir}/${ref.file}`;
    const toRel = (file) => `runs/${runId}/${file}`;
    const supplements = [
      ...(light?.extra || []).map((x, idx) => ({
        theme: 'light',
        label: `Light · Scroll #${idx + 1} (${x.pane} y=${x.y}/${x.end})`,
        src: toRel(x.file),
        hash: x.hash,
        width: light.width,
        height: light.height,
      })),
      ...(dark?.extra || []).map((x, idx) => ({
        theme: 'dark',
        label: `Graphite · Scroll #${idx + 1} (${x.pane} y=${x.y}/${x.end})`,
        src: toRel(x.file),
        hash: x.hash,
        width: dark.width,
        height: dark.height,
      })),
    ];

    const primary = light || dark;
    return {
      ...info,
      status,
      originalSrc: refRel,
      route: primary?.route || 'Not captured',
      flow: primary?.flow || 'Not captured',
      source: primary?.source || 'Unavailable',
      probes: primary?.probes || [],
      expected: primary?.expected || '',
      activeTab: primary?.active || '',
      readoutState: primary?.state || '',
      light: light ? { src: toRel(light.file), hash: light.hash, width: light.width, height: light.height } : null,
      dark: dark ? { src: toRel(dark.file), hash: dark.hash, width: dark.width, height: dark.height } : null,
      supplements,
    };
  });
}

const STATUS_META = {
  'visually-reviewed': { label: 'Visually Reviewed', cls: 'st-reviewed' },
  captured: { label: 'Captured · Auto Only', cls: 'st-captured' },
  partial: { label: 'Partial', cls: 'st-partial' },
  missing: { label: 'Missing', cls: 'st-missing' },
  blocked: { label: 'Blocked', cls: 'st-blocked' },
};

function renderHtml(entries, meta) {
  const counts = {
    total: entries.length,
    desktop: entries.filter((e) => e.device === 'desktop').length,
    mobile: entries.filter((e) => e.device === 'mobile').length,
    reviewed: entries.filter((e) => e.status === 'visually-reviewed').length,
    captured: entries.filter((e) => e.status === 'captured').length,
    partial: entries.filter((e) => e.status === 'partial').length,
    missing: entries.filter((e) => e.status === 'missing').length,
    blocked: entries.filter((e) => e.status === 'blocked').length,
  };

  const renderShot = (entry, theme, caption, src, dims, hashHex, extraClass = '') => {
    const fullCaption = `${entry.key} · ${entry.title} — ${caption}`;
    return `<figure class="shot ${extraClass}" data-theme-pane="${esc(theme)}">
      <figcaption><span>${esc(caption)}</span><span class="dims">${esc(dims)}</span></figcaption>
      <button type="button" class="shot-btn" data-key="${esc(entry.key)}" data-device="${esc(entry.device)}" data-theme="${esc(theme)}" data-src="${esc(src)}" data-caption="${esc(fullCaption)}" data-route="${esc(entry.route)}" data-hash="${esc(hashHex ? hashHex.slice(0, 12) : 'reference')}">
        <img src="${esc(src)}" alt="${esc(fullCaption)}" loading="lazy" />
      </button>
    </figure>`;
  };

  const cardsHtml = entries.map((entry) => {
    const st = STATUS_META[entry.status];
    const searchHaystack = [
      entry.key, entry.title, entry.file, entry.feature, entry.route,
      entry.flow, entry.source, entry.note, entry.expected, entry.activeTab, entry.readoutState,
    ].join(' ').toLowerCase();

    const evidenceParts = [
      `Route: ${entry.route}`,
      `Flow: ${entry.flow}`,
      `Source: ${entry.source}`,
      entry.activeTab ? `Tab: ${entry.activeTab}` : '',
      entry.readoutState ? `Readout: ${entry.readoutState}` : '',
      entry.probes.length ? `Selectors: ${entry.probes.join(', ')}` : '',
      entry.expected ? `Expected: /${entry.expected}/` : '',
    ].filter(Boolean);

    const missingTile = (label, theme) => `<figure class="shot shot-missing" data-theme-pane="${esc(theme)}">
      <figcaption><span>${esc(label)}</span><span class="dims">Unavailable</span></figcaption>
      <div class="missing-box">Not captured in this run (${esc(st.label)})</div>
    </figure>`;

    const lightTile = entry.light
      ? renderShot(entry, 'light', 'Implemented Light', entry.light.src, `${entry.light.width}×${entry.light.height}`, entry.light.hash)
      : missingTile('Implemented Light', 'light');

    const darkTile = entry.dark
      ? renderShot(entry, 'dark', 'Implemented Graphite', entry.dark.src, `${entry.dark.width}×${entry.dark.height}`, entry.dark.hash)
      : missingTile('Implemented Graphite', 'dark');

    const suppHtml = entry.supplements.length
      ? `<details class="supp-block">
          <summary>Supplemental scroll views (${entry.supplements.length})</summary>
          <div class="supp-grid ${entry.device === 'mobile' ? 'is-mobile' : ''}">
            ${entry.supplements.map((s) => renderShot(entry, s.theme, s.label, s.src, `${s.width}×${s.height}`, s.hash, 'is-supp')).join('')}
          </div>
        </details>`
      : '';

    return `<section class="card" data-key="${esc(entry.key)}" data-device="${esc(entry.device)}" data-feature="${esc(entry.feature)}" data-status="${esc(entry.status)}" data-search="${esc(searchHaystack)}">
      <header class="card-head">
        <div class="card-title">
          <span class="key-tag">[ ${esc(entry.key)} ]</span>
          <h2>${esc(entry.title)}</h2>
          <code class="route-tag">${esc(entry.route)}</code>
        </div>
        <div class="card-badges">
          <span class="feat-badge">${esc(entry.feature)}</span>
          <span class="status-badge ${st.cls}">[ ${esc(st.label)} ]</span>
        </div>
      </header>
      <div class="evidence-row">${evidenceParts.map((p) => `<span>${esc(p)}</span>`).join('')}</div>
      ${entry.note ? `<p class="state-note"><strong>Note:</strong> ${esc(entry.note)}</p>` : ''}
      <div class="compare-grid ${entry.device === 'mobile' ? 'is-mobile' : ''}">
        ${renderShot(entry, 'reference', `Original (${entry.file})`, entry.originalSrc, entry.device === 'mobile' ? 'Mobile ref' : 'Desktop ref', '')}
        ${lightTile}
        ${darkTile}
      </div>
      ${suppHtml}
    </section>`;
  }).join('\n');

  const featureButtons = FEATURE_GROUPS.map((f) =>
    `<button type="button" data-filter-group="feature" data-value="${esc(f)}">${esc(f)}</button>`
  ).join('');

  const limitationsHtml = GLOBAL_LIMITATIONS.map((item) =>
    `<li><strong>${esc(item.id)}:</strong> ${esc(item.text)}</li>`
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>EchoLens Idea A — Comparison Gallery (${esc(meta.runId)})</title>
<style>
  * { box-sizing: border-box; }
  :root {
    --bg: #141516; --panel: #1a1c1e; --paper: #101214; --ink: #f4f3ee; --muted: #a9adb2;
    --line: #34383c; --orange: #ff681f; --green: #5ad49a; --amber: #f2b84b; --red: #f06d5b; --blue: #7ab3e6;
  }
  body { margin: 0; padding: 20px 24px 64px; background: var(--bg); color: var(--ink); font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  h1 { margin: 0 0 6px; font-size: 22px; text-transform: uppercase; letter-spacing: -.02em; }
  .meta-bar { display: flex; flex-wrap: wrap; gap: 8px 16px; color: var(--muted); margin-bottom: 14px; font-size: 12px; }
  .meta-bar strong { color: var(--ink); }
  .limitations { border: 1px solid var(--line); border-left: 4px solid var(--amber); border-radius: 6px; background: var(--panel); padding: 12px 16px; margin-bottom: 16px; }
  .limitations summary { cursor: pointer; font-weight: 700; text-transform: uppercase; color: var(--amber); }
  .limitations ul { margin: 8px 0 0; padding-left: 18px; display: grid; gap: 4px; color: var(--muted); font-family: system-ui, sans-serif; font-size: 13px; }
  .limitations strong { color: var(--ink); }
  .controls { position: sticky; top: 0; z-index: 20; background: var(--bg); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 12px 0; margin-bottom: 20px; display: flex; flex-direction: column; gap: 10px; }
  .ctrl-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .ctrl-label { color: var(--muted); font-size: 11px; text-transform: uppercase; margin-right: 4px; }
  .controls button { background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 4px; padding: 5px 10px; font: 600 11px ui-monospace, monospace; text-transform: uppercase; cursor: pointer; }
  .controls button:hover { border-color: var(--ink); }
  .controls button[aria-pressed="true"] { background: var(--orange); color: #111; border-color: var(--orange); }
  .controls input[type="search"] { flex: 1 1 240px; max-width: 420px; background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 4px; padding: 6px 10px; font: 12px ui-monospace, monospace; }
  .controls input[type="search"]:focus-visible, .controls button:focus-visible, .shot-btn:focus-visible, .lb button:focus-visible { outline: 2px solid var(--orange); outline-offset: 2px; }
  .result-count { margin-left: auto; color: var(--muted); font-size: 12px; }
  .card { border: 1px solid var(--line); border-radius: 8px; background: var(--panel); padding: 16px; margin-bottom: 18px; }
  .card.is-hidden { display: none; }
  .card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
  .card-title { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .key-tag { color: var(--orange); font-weight: 700; }
  .card h2 { margin: 0; font-size: 14px; }
  .route-tag { color: var(--blue); background: var(--paper); border: 1px solid var(--line); border-radius: 4px; padding: 2px 6px; font-size: 11px; }
  .card-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .feat-badge { border: 1px solid var(--line); border-radius: 4px; padding: 2px 7px; font-size: 11px; color: var(--muted); text-transform: uppercase; }
  .status-badge { border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
  .st-reviewed { background: rgba(90,212,154,.15); color: var(--green); border: 1px solid var(--green); }
  .st-captured { background: rgba(122,179,230,.15); color: var(--blue); border: 1px solid var(--blue); }
  .st-partial { background: rgba(242,184,75,.15); color: var(--amber); border: 1px solid var(--amber); }
  .st-missing, .st-blocked { background: rgba(240,109,91,.15); color: var(--red); border: 1px solid var(--red); }
  .evidence-row { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--muted); font-size: 11px; margin-bottom: 8px; }
  .state-note { margin: 0 0 10px; padding: 8px 10px; border-left: 3px solid var(--amber); background: var(--paper); color: var(--ink); font-family: system-ui, sans-serif; font-size: 13px; }
  .compare-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
  .compare-grid.is-mobile { grid-template-columns: repeat(3, minmax(180px, 280px)); }
  .shot { margin: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--paper); }
  .shot.is-hidden { display: none; }
  .shot figcaption { display: flex; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--line); font-size: 11px; color: var(--muted); text-transform: uppercase; }
  .shot-btn { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; text-align: left; }
  .shot-btn img { display: block; width: 100%; height: auto; }
  .missing-box { padding: 36px 14px; text-align: center; color: var(--red); font-size: 12px; }
  .supp-block { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
  .supp-block summary { cursor: pointer; color: var(--muted); font-size: 12px; text-transform: uppercase; }
  .supp-grid { margin-top: 10px; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
  .supp-grid.is-mobile { grid-template-columns: repeat(auto-fill, minmax(160px, 220px)); }
  .empty-results { display: none; padding: 32px; text-align: center; border: 1px dashed var(--line); border-radius: 8px; color: var(--muted); }
  .empty-results.is-visible { display: block; }
  .lb { position: fixed; inset: 0; z-index: 100; background: rgba(8, 10, 12, .94); display: none; flex-direction: column; padding: 16px; }
  .lb.open { display: flex; }
  .lb-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
  .lb-caption { font-size: 13px; color: var(--ink); }
  .lb-meta { font-size: 11px; color: var(--muted); }
  .lb-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .lb button { background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 4px; padding: 6px 12px; font: 600 12px ui-monospace, monospace; text-transform: uppercase; cursor: pointer; }
  .lb button:hover { border-color: var(--orange); }
  .lb-stage { flex: 1; min-height: 0; overflow: auto; display: flex; align-items: center; justify-content: center; padding: 12px 0; }
  .lb[data-zoom="fit"] .lb-stage img { max-width: 94vw; max-height: 80vh; width: auto; height: auto; border: 2px solid var(--orange); border-radius: 4px; }
  .lb[data-zoom="actual"] .lb-stage { align-items: flex-start; justify-content: flex-start; }
  .lb[data-zoom="actual"] .lb-stage img { max-width: none; max-height: none; width: auto; height: auto; border: 2px solid var(--orange); border-radius: 4px; }
  @media (max-width: 900px) {
    .compare-grid, .compare-grid.is-mobile { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
  <header>
    <h1>EchoLens Idea A — Trustworthy Comparison Gallery</h1>
    <div class="meta-bar">
      <span>Run: <strong>${esc(meta.runId)}</strong></span>
      <span>Generated: <strong>${esc(meta.generatedAt)}</strong></span>
      <span>References: <strong>${counts.total}</strong> (${counts.desktop} Desktop · ${counts.mobile} Mobile)</span>
      <span>Canonical captures: <strong>${meta.canonicalCount}</strong> · Supplements: <strong>${meta.supplementCount}</strong></span>
      <span>Visually reviewed: <strong>${counts.reviewed}</strong> · Captured (auto only): <strong>${counts.captured}</strong> · Partial: <strong>${counts.partial}</strong> · Missing: <strong>${counts.missing}</strong> · Blocked: <strong>${counts.blocked}</strong></span>
    </div>
    <details class="limitations" open>
      <summary>Honest Scope &amp; Known Limitations (No False Verification)</summary>
      <ul>${limitationsHtml}</ul>
    </details>
  </header>

  <nav class="controls" aria-label="Gallery filters">
    <div class="ctrl-row">
      <span class="ctrl-label">Device</span>
      <button type="button" data-filter-group="device" data-value="all" aria-pressed="true">All (${counts.total})</button>
      <button type="button" data-filter-group="device" data-value="desktop" aria-pressed="false">Desktop (${counts.desktop})</button>
      <button type="button" data-filter-group="device" data-value="mobile" aria-pressed="false">Mobile (${counts.mobile})</button>
      <span class="ctrl-label" style="margin-left:10px">Theme</span>
      <button type="button" data-filter-group="theme" data-value="both" aria-pressed="true">Both Themes</button>
      <button type="button" data-filter-group="theme" data-value="light" aria-pressed="false">Light Only</button>
      <button type="button" data-filter-group="theme" data-value="dark" aria-pressed="false">Graphite Only</button>
      <span class="ctrl-label" style="margin-left:10px">Status</span>
      <button type="button" data-filter-group="status" data-value="all" aria-pressed="true">All</button>
      <button type="button" data-filter-group="status" data-value="visually-reviewed" aria-pressed="false">Visually Reviewed (${counts.reviewed})</button>
      <button type="button" data-filter-group="status" data-value="captured" aria-pressed="false">Captured Auto Only (${counts.captured})</button>
      <button type="button" data-filter-group="status" data-value="partial" aria-pressed="false">Partial (${counts.partial})</button>
      <button type="button" data-filter-group="status" data-value="missing" aria-pressed="false">Missing (${counts.missing})</button>
      <button type="button" data-filter-group="status" data-value="blocked" aria-pressed="false">Blocked (${counts.blocked})</button>
    </div>
    <div class="ctrl-row">
      <span class="ctrl-label">Feature</span>
      <button type="button" data-filter-group="feature" data-value="all" aria-pressed="true">All</button>
      ${featureButtons}
    </div>
    <div class="ctrl-row">
      <input type="search" id="gallery-search" aria-label="Search references" placeholder="Search by key (D79, M80), title, route, feature, or note…" />
      <button type="button" id="reset-filters">Reset Filters</button>
      <span class="result-count" id="result-count" role="status" aria-live="polite">Showing ${counts.total} of ${counts.total} references</span>
    </div>
  </nav>

  <main id="gallery-list">
    ${cardsHtml}
    <div class="empty-results" id="empty-results">No references match the active filters.</div>
  </main>

  <div class="lb" id="lightbox" role="dialog" aria-modal="true" aria-label="Image comparison lightbox" data-zoom="fit" data-device="" data-key="" data-theme="">
    <div class="lb-head">
      <div>
        <div class="lb-caption" id="lb-caption"></div>
        <div class="lb-meta" id="lb-meta"></div>
      </div>
      <div class="lb-actions">
        <button type="button" id="lb-prev">← Prev</button>
        <button type="button" id="lb-next">Next →</button>
        <button type="button" id="lb-zoom">Zoom 100%</button>
        <button type="button" id="lb-close">Close (Esc)</button>
      </div>
    </div>
    <div class="lb-stage" id="lb-stage">
      <img id="lb-img" src="" alt="" />
    </div>
  </div>

  <script>
    (() => {
      const state = { device: 'all', feature: 'all', theme: 'both', status: 'all', q: '' };
      const cards = Array.from(document.querySelectorAll('.card'));
      const searchInput = document.getElementById('gallery-search');
      const resultCount = document.getElementById('result-count');
      const emptyBox = document.getElementById('empty-results');
      const lb = document.getElementById('lightbox');
      const lbImg = document.getElementById('lb-img');
      const lbCaption = document.getElementById('lb-caption');
      const lbMeta = document.getElementById('lb-meta');
      const lbZoom = document.getElementById('lb-zoom');
      const lbClose = document.getElementById('lb-close');
      let lbItems = [];
      let lbIndex = 0;
      let lastTrigger = null;

      function applyFilters() {
        const q = state.q.trim().toLowerCase();
        let shown = 0;
        for (const card of cards) {
          const matchDevice = state.device === 'all' || card.dataset.device === state.device;
          const matchFeature = state.feature === 'all' || card.dataset.feature === state.feature;
          const matchStatus = state.status === 'all' || card.dataset.status === state.status;
          const matchQuery = !q || (card.dataset.search || '').includes(q);
          const visible = matchDevice && matchFeature && matchStatus && matchQuery;
          card.classList.toggle('is-hidden', !visible);
          if (visible) {
            shown++;
            for (const shot of card.querySelectorAll('.shot')) {
              const pane = shot.dataset.themePane;
              const showPane = pane === 'reference' || state.theme === 'both' || pane === state.theme;
              shot.classList.toggle('is-hidden', !showPane);
            }
          }
        }
        resultCount.textContent = 'Showing ' + shown + ' of ' + cards.length + ' references';
        emptyBox.classList.toggle('is-visible', shown === 0);
      }

      document.querySelectorAll('[data-filter-group]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const group = btn.dataset.filterGroup;
          state[group] = btn.dataset.value;
          document.querySelectorAll('[data-filter-group="' + group + '"]').forEach((b) => {
            b.setAttribute('aria-pressed', String(b === btn));
          });
          applyFilters();
        });
      });

      searchInput.addEventListener('input', () => {
        state.q = searchInput.value;
        applyFilters();
      });

      document.getElementById('reset-filters').addEventListener('click', () => {
        state.device = 'all'; state.feature = 'all'; state.theme = 'both'; state.status = 'all'; state.q = '';
        searchInput.value = '';
        document.querySelectorAll('[data-filter-group]').forEach((b) => {
          const isDefault = (b.dataset.filterGroup === 'theme' && b.dataset.value === 'both') || b.dataset.value === 'all';
          b.setAttribute('aria-pressed', String(isDefault));
        });
        applyFilters();
      });

      function visibleButtons() {
        const list = [];
        for (const card of cards) {
          if (card.classList.contains('is-hidden')) continue;
          for (const btn of card.querySelectorAll('.shot-btn')) {
            const shot = btn.closest('.shot');
            if (shot && shot.classList.contains('is-hidden')) continue;
            const details = btn.closest('details.supp-block');
            if (details && !details.open) continue;
            list.push(btn);
          }
        }
        return list;
      }

      function renderLightbox() {
        const item = lbItems[lbIndex];
        if (!item) return;
        lbImg.src = item.dataset.src || '';
        lbImg.alt = item.dataset.caption || '';
        lbCaption.textContent = item.dataset.caption || '';
        lbMeta.textContent = (lbIndex + 1) + ' / ' + lbItems.length + ' · Route: ' + (item.dataset.route || '') + ' · SHA: ' + (item.dataset.hash || '');
        lb.dataset.device = item.dataset.device || '';
        lb.dataset.key = item.dataset.key || '';
        lb.dataset.theme = item.dataset.theme || '';
        lb.dataset.index = String(lbIndex);
        lb.dataset.total = String(lbItems.length);
      }

      function openLightbox(trigger) {
        lbItems = visibleButtons();
        const idx = lbItems.indexOf(trigger);
        if (idx < 0) return;
        lastTrigger = trigger;
        lbIndex = idx;
        lb.dataset.zoom = 'fit';
        lbZoom.textContent = 'Zoom 100%';
        renderLightbox();
        lb.classList.add('open');
        lbClose.focus();
      }

      function closeLightbox() {
        if (!lb.classList.contains('open')) return;
        lb.classList.remove('open');
        if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus();
      }

      function stepLightbox(delta) {
        if (!lbItems.length) return;
        lbIndex = (lbIndex + delta + lbItems.length) % lbItems.length;
        renderLightbox();
      }

      function toggleZoom() {
        const next = lb.dataset.zoom === 'fit' ? 'actual' : 'fit';
        lb.dataset.zoom = next;
        lbZoom.textContent = next === 'fit' ? 'Zoom 100%' : 'Fit to Screen';
      }

      document.getElementById('gallery-list').addEventListener('click', (e) => {
        const btn = e.target.closest('.shot-btn');
        if (btn) openLightbox(btn);
      });

      document.getElementById('lb-prev').addEventListener('click', () => stepLightbox(-1));
      document.getElementById('lb-next').addEventListener('click', () => stepLightbox(1));
      lbZoom.addEventListener('click', toggleZoom);
      lbClose.addEventListener('click', closeLightbox);
      document.getElementById('lb-stage').addEventListener('click', (e) => {
        if (e.target === e.currentTarget) closeLightbox();
      });

      window.addEventListener('keydown', (e) => {
        if (!lb.classList.contains('open')) return;
        if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
        else if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); toggleZoom(); }
      });

      applyFilters();
    })();
  </script>
</body>
</html>`;
}

async function verifyGalleryInBrowser(browser, html, runId) {
  const mime = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (reqPath === '/frontend/artifacts/idea-a/index.html') {
      res.writeHead(200, { 'Content-Type': mime['.html'] });
      return res.end(html);
    }
    const target = path.resolve(project, '.' + reqPath);
    const allowedGallery = path.resolve(gallery) + path.sep;
    const allowedRef = path.resolve(project, referenceDir) + path.sep;
    if (!target.startsWith(allowedGallery) && !target.startsWith(allowedRef)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream' });
    fs.createReadStream(target).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/frontend/artifacts/idea-a/index.html`;

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  try {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.card').count(), 102, 'Gallery must render 102 cards');
    assert.equal(await page.locator('.card[data-device="desktop"]').count(), 84);
    assert.equal(await page.locator('.card[data-device="mobile"]').count(), 18);

    // Filter to Mobile -> open first visible mobile image -> ArrowLeft must stay mobile!
    await page.locator('[data-filter-group="device"][data-value="mobile"]').click();
    assert.equal(await page.locator('.card:not(.is-hidden)').count(), 18);
    assert.equal(await page.locator('.card:not(.is-hidden)[data-device="desktop"]').count(), 0);

    const firstMobileBtn = page.locator('.card:not(.is-hidden) .shot-btn').first();
    await firstMobileBtn.click();
    const lb = page.locator('#lightbox.open');
    await lb.waitFor();
    assert.equal(await lb.getAttribute('data-device'), 'mobile');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await lb.getAttribute('data-device'), 'mobile', 'ArrowLeft from first mobile image leaked outside mobile');
    await page.keyboard.press('ArrowRight');
    assert.equal(await lb.getAttribute('data-device'), 'mobile');

    // Zoom/Fit toggle
    assert.equal(await lb.getAttribute('data-zoom'), 'fit');
    await page.locator('#lb-zoom').click();
    assert.equal(await lb.getAttribute('data-zoom'), 'actual');
    await page.locator('#lb-zoom').click();
    assert.equal(await lb.getAttribute('data-zoom'), 'fit');

    // Escape closes lightbox and returns focus to opener
    await page.keyboard.press('Escape');
    await page.locator('#lightbox.open').waitFor({ state: 'detached' });
    assert(await firstMobileBtn.evaluate((el) => el === document.activeElement), 'Focus did not return to lightbox opener');

    // Combined filters: Desktop + Case Detail + Light Only + Search "reply"
    await page.locator('#reset-filters').click();
    await page.locator('[data-filter-group="device"][data-value="desktop"]').click();
    await page.locator('[data-filter-group="feature"][data-value="Case Detail"]').click();
    await page.locator('[data-filter-group="theme"][data-value="light"]').click();
    await page.locator('#gallery-search').fill('reply');
    assert(await page.locator('.card[data-key="D79"]:not(.is-hidden)').count() === 1, 'D79 not found via combined filter');
    assert.equal(await page.locator('.card[data-key="D79"] .shot[data-theme-pane="dark"]:not(.is-hidden)').count(), 0, 'Dark pane not hidden in Light Only mode');

    // Verify D79 images actually loaded cleanly (handle lazy-loaded images)
    const loaded = await page.locator('.card[data-key="D79"] .shot:not(.is-hidden) img').evaluateAll(
      async (imgs) => {
        await Promise.all(imgs.map((img) => {
          img.scrollIntoView({ block: 'center', behavior: 'instant' });
          if (img.complete) return Promise.resolve();
          return new Promise((res) => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); });
        }));
        return imgs.every((img) => img.complete && img.naturalWidth > 0);
      }
    );
    assert(loaded, 'Visible D79 comparison images failed to load');

    // Reset back to all 102
    await page.locator('#reset-filters').click();
    assert.equal(await page.locator('.card:not(.is-hidden)').count(), 102);

    assert.deepEqual(errors, [], `Gallery browser errors (${runId}): ${errors.join('; ')}`);
  } finally {
    await ctx.close();
    server.close();
  }
}

export async function publishGallery(browser, run, { requireComplete = true } = {}) {
  const { byKeyTheme, totalSupplements } = validateStaging(run, { requireComplete });
  const runId = makeRunId();
  const runDir = path.join(gallery, 'runs', runId);
  const generatedAt = new Date().toISOString();
  const entries = buildEntries(byKeyTheme, run.failures, runId);

  const meta = {
    runId,
    generatedAt,
    canonicalCount: run.rows.length,
    supplementCount: totalSupplements,
    references: manifest.length,
  };

  const html = renderHtml(entries, meta);
  const manifestJson = JSON.stringify({ meta, limitations: GLOBAL_LIMITATIONS, entries }, null, 2);
  assertNoTokens(html, 'gallery index.html');
  assertNoTokens(manifestJson, 'gallery manifest.json');

  // Stage versioned run files beneath runs/<runId>/ without touching existing index.html yet.
  fs.mkdirSync(runDir, { recursive: true });
  try {
    for (const row of run.rows) {
      fs.copyFileSync(path.join(run.dir, row.file), path.join(runDir, row.file));
      for (const extra of row.extra || []) {
        fs.copyFileSync(path.join(run.dir, extra.file), path.join(runDir, extra.file));
      }
    }
    fs.writeFileSync(path.join(runDir, 'manifest.json'), manifestJson, 'utf8');

    // Verify rendered gallery in Playwright before atomically replacing index.html.
    await verifyGalleryInBrowser(browser, html, runId);

    const indexPath = path.join(gallery, 'index.html');
    fs.writeFileSync(indexPath, html, 'utf8');
    console.log(`Published gallery ${runId} -> ${indexPath} (${run.rows.length} canonical, ${totalSupplements} supplements)`);
    return { runId, runDir, indexPath, meta };
  } catch (err) {
    // Keep previous gallery intact on any validation or browser check failure.
    fs.rmSync(runDir, { recursive: true, force: true });
    throw err;
  }
}
