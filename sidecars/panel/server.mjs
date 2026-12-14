import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import {
  recordQuotaSample,
  getQuotaAnalytics,
  fetchQuotaFromLanguageServer,
  startQuotaAutoRefreshScheduler
} from '../../scripts/quota_estimator.mjs';
import {
  getCachedUpdateStatus,
  checkForPluginUpdate,
  startUpdateCheckScheduler
} from '../../scripts/update_checker.mjs';
import { ensureDirectDllSynced } from '../../scripts/dll_auto_sync.mjs';
import {
  PLUGIN_DATA_DIR,
  BADGE_PORT,
  getConversationModelsFromDb,
  listRecentConversations,
  getPluginConfig,
  savePluginConfig,
  saveLsEndpoint,
  loadLsEndpoint,
  readInflightState,
  getSessionTranscriptAnalytics,
  getFleetHierarchy,
  getFleetUsageRollup,
  getGlobalInsights,
  queryConversationInvocations
} from '../../scripts/model_core.mjs';
import {
  buildDshBootstrap as buildPanelBootstrap,
  handleDshDetail as handleContextDetail,
  handleDshHeads as handleContextHeads,
  handleDshCommands as handleContextCommands,
  handleDshFleet as handleContextFleet,
  handleDshOverview as handleContextOverview,
  handleDshSkills as handleContextSkills,
  handleDshPage as handleContextPage,
  buildMiniContextPanel
} from '../../scripts/panel_data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_HTML_FILE = path.join(__dirname, 'ui.html');
const PANEL_JS_FILE = path.join(__dirname, 'panel.bundle.js');
const PANEL_CSS_FILE = path.join(__dirname, 'panel.bundle.css');
const SHARED_DIR = path.join(__dirname, 'shared');
const VENDOR_DIR = path.join(__dirname, 'vendor');

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= 2 * 1024 * 1024) chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

const VALID_CID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const ALLOWED_CORS_ORIGIN_RE = /^(plugin:\/\/agy-model-inspector--panel-\d+|https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?)$/i;

function resolveAllowedCorsOrigin(req) {
  const origin = String(req?.headers?.origin || '').trim();
  return origin && ALLOWED_CORS_ORIGIN_RE.test(origin) ? origin : '';
}

function sanitizeConversationId(raw) {
  const s = String(raw || '').trim();
  return s && VALID_CID_RE.test(s) ? s : '';
}

function isDisallowedCrossSiteMutation(req, corsOrigin) {
  const origin = String(req?.headers?.origin || '').trim();
  if (origin && !corsOrigin) return true;
  if (!corsOrigin && req?.headers?.['sec-fetch-site'] === 'cross-site') return true;
  return false;
}

function sendJson(res, status, obj) {
  const corsOrigin = res._agyCorsOrigin || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    ...(corsOrigin ? { 'Access-Control-Allow-Origin': corsOrigin, Vary: 'Origin' } : {})
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(obj));
}

function readUiHtml() {
  try {
    return fs.readFileSync(UI_HTML_FILE, 'utf8');
  } catch (err) {
    return `<!doctype html><html><body style="background:#151517;color:#f4f4f6;font-family:sans-serif;padding:24px;">Failed to load ui.html: ${String(err?.message || err)}</body></html>`;
  }
}

const port = parseInt(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || '18922', 10);
const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS || '';
const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
let dllSyncStatus = null;
let pendingPanelNav = null;
let pendingPanelNavSeq = 0;
let lastNavTrace = null;
const VALID_PANEL_TABS = new Set(['context', 'fleet', 'insights', 'invocations', 'settings']);

if (lsAddr && csrf && port !== BADGE_PORT) {
  saveLsEndpoint(lsAddr, csrf, port);
}

function getActiveConversationId() {
  try {
    const activeFile = path.join(PLUGIN_DATA_DIR, 'active_conversation.json');
    if (fs.existsSync(activeFile)) {
      const parsed = JSON.parse(fs.readFileSync(activeFile, 'utf8'));
      if (parsed?.conversationId) return String(parsed.conversationId);
    }
  } catch {}
  return '';
}

function resolveTargetConversation(url, recent = null) {
  const requestedId = sanitizeConversationId(url.searchParams.get('conversationId'));
  const activeId = sanitizeConversationId(getActiveConversationId());
  const list = recent || listRecentConversations(1);
  return requestedId || activeId || sanitizeConversationId(list[0]?.conversationId) || sanitizeConversationId(process.env.ANTIGRAVITY_CONVERSATION_ID) || '';
}

async function handleRequest(req, res) {
  const hostHeader = String(req.headers.host || '').trim();
  if (hostHeader && !LOOPBACK_HOST_RE.test(hostHeader)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden host');
    return;
  }
  res._agyCorsOrigin = resolveAllowedCorsOrigin(req);
  const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);

  if (['/api/runtime-state', '/api/fork-turn', '/api/quota-sample', '/api/quota-stats', '/api/quota-refresh', '/api/update-check', '/api/panel-nav'].includes(url.pathname)) {
    const origin = req.headers.origin;
    const host = req.headers.host || '';
    const pluginOrigin = /^plugin:\/\/agy-model-inspector--panel-(\d+)$/.exec(origin || '');
    const samePlugin = Boolean(pluginOrigin && Number(pluginOrigin[1]) === Number(host.split(':').at(-1)));
    const isLoopbackOrigin = Boolean(origin && /^https?:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin));
    const allowQuotaLoopback = (url.pathname === '/api/quota-sample' || url.pathname === '/api/quota-refresh' || url.pathname === '/api/panel-nav') && isLoopbackOrigin;
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) || (!samePlugin && !allowQuotaLoopback && (req.headers['sec-fetch-site'] === 'cross-site' ||
        (origin && origin !== `http://${host}`)))) {
      res.writeHead(403); res.end('Forbidden origin'); return;
    }
    if (url.pathname === '/api/panel-nav') {
      if (req.method === 'OPTIONS') {
        const headers = {
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'content-type',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600'
        };
        if (allowQuotaLoopback) headers['Access-Control-Allow-Origin'] = origin;
        res.writeHead(204, headers);
        res.end();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (allowQuotaLoopback) res.setHeader('Access-Control-Allow-Origin', origin);
      if (req.method !== 'POST') {
        res.writeHead(405); res.end(JSON.stringify({ ok: false, error: 'POST required' })); return;
      }
      const body = await readJsonBody(req);
      if (body?.trace && typeof body.trace === 'object') {
        lastNavTrace = { ...body.trace, atMs: Date.now() };
      }
      if (!body?.traceOnly) {
        const rawTab = String(body?.tab || 'context').trim().toLowerCase();
        const tab = VALID_PANEL_TABS.has(rawTab) ? rawTab : 'context';
        const rawCid = String(body?.conversationId || '').trim();
        const conversationId = VALID_CID_RE.test(rawCid) ? rawCid : '';
        pendingPanelNav = {
          tab,
          conversationId,
          seq: ++pendingPanelNavSeq,
          atMs: Date.now()
        };
      }
      res.end(JSON.stringify({ ok: true, pendingNav: pendingPanelNav, lastNavTrace }));
      return;
    }
    if (url.pathname === '/api/update-check') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      try {
        const force = req.method === 'POST' || url.searchParams.get('force') === '1' || url.searchParams.get('force') === 'true';
        const status = force
          ? await checkForPluginUpdate({ force: true })
          : (getCachedUpdateStatus().checkedAtMs ? getCachedUpdateStatus() : await checkForPluginUpdate({ force: false }));
        res.end(JSON.stringify({ ok: Boolean(status?.ok), updateStatus: status }));
      } catch (err) {
        res.writeHead(500);
        res.end(JSON.stringify({ ok: false, error: String(err?.message || err), updateStatus: getCachedUpdateStatus() }));
      }
      return;
    }
    if (url.pathname === '/api/quota-refresh') {
      if (req.method === 'OPTIONS') {
        const headers = {
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'content-type',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600'
        };
        if (allowQuotaLoopback) headers['Access-Control-Allow-Origin'] = origin;
        res.writeHead(204, headers);
        res.end();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (allowQuotaLoopback) res.setHeader('Access-Control-Allow-Origin', origin);
      if (req.method !== 'POST') {
        res.writeHead(405); res.end(JSON.stringify({ error: 'POST required' })); return;
      }
      try {
        const fetched = await fetchQuotaFromLanguageServer({ force: true, source: 'manual_rpc' });
        res.end(JSON.stringify({ ok: Boolean(fetched?.ok), fetched, quota: getQuotaAnalytics({ force: true }) }));
      } catch (err) {
        res.writeHead(500); res.end(JSON.stringify({ ok: false, error: String(err?.message || err), quota: getQuotaAnalytics() }));
      }
      return;
    }
    if (url.pathname === '/api/quota-sample') {
      if (req.method === 'OPTIONS') {
        const headers = {
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'content-type',
          'Access-Control-Allow-Private-Network': 'true',
          'Access-Control-Max-Age': '600'
        };
        if (allowQuotaLoopback) headers['Access-Control-Allow-Origin'] = origin;
        res.writeHead(204, headers);
        res.end();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (allowQuotaLoopback) res.setHeader('Access-Control-Allow-Origin', origin);
      if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json')) {
        res.writeHead(405); res.end(JSON.stringify({ error: 'POST JSON required' })); return;
      }
      try {
        const result = recordQuotaSample(await readJsonBody(req));
        res.end(JSON.stringify({ ...result, quota: getQuotaAnalytics() }));
      } catch (err) {
        res.writeHead(400); res.end(JSON.stringify({ error: String(err?.message || err) }));
      }
      return;
    }
    if (url.pathname === '/api/quota-stats') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      try {
        res.end(JSON.stringify({ ok: true, quota: getQuotaAnalytics() }));
      } catch (err) {
        res.writeHead(500); res.end(JSON.stringify({ error: String(err?.message || err) }));
      }
      return;
    }
    if (url.pathname === '/api/fork-turn') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json')) {
        res.writeHead(405); res.end(JSON.stringify({error:'POST JSON required'})); return;
      }
      const body = await readJsonBody(req);
      if (!/^[0-9a-f-]{36}$/i.test(body.conversationId || '') || !Number.isInteger(body.turnNumber) || body.turnNumber < 1) {
        res.writeHead(400); res.end(JSON.stringify({error:'Invalid conversation or turn'})); return;
      }
      try {
        const core = path.join(os.homedir(), '.gemini/config/plugins/agy-conversation-fork/scripts/fork_core.mjs');
        const { forkConversation } = await import(pathToFileURL(core).href);
        const endpoint = loadLsEndpoint();
        if (!endpoint) throw new Error('请等待 AGY 服务连接后重试');
        const result = await forkConversation({sourceCascadeId:body.conversationId, turnNumber:body.turnNumber, targetMode:'current', followUpPrompt:'', endpoint});
        res.end(JSON.stringify({ok:true,result}));
      } catch (err) { res.writeHead(400); res.end(JSON.stringify({error:err.message})); }
      return;
    }
    const cid = resolveTargetConversation(url);
    if (cid && !/^[a-zA-Z0-9_-]{1,100}$/.test(cid)) { res.writeHead(400); res.end('Invalid conversation ID'); return; }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const summary = cid ? getConversationModelsFromDb(cid) : null;
    const analytics = cid ? getSessionTranscriptAnalytics(cid, summary, { includeBrowser: false }) : null;
    const quota = getQuotaAnalytics();
    const cfg = getPluginConfig();
    const qb = cfg?.quotaBar || {};
    const qbSig = `${qb.enabled !== false ? 1 : 0}${qb.gemini5h ? 1 : 0}${qb.geminiWeekly ? 1 : 0}${qb.claude5h ? 1 : 0}${qb.claudeWeekly ? 1 : 0}:${qb.popoverStyle || 'grid'}`;
    const revision = [
      cid,
      summary?.invocationCount || 0,
      summary?.updatedAtMs || 0,
      summary?.totals?.totalSessionTokens || 0,
      analytics?.sessionStats?.steps || 0,
      analytics?.sessionStats?.turns || 0,
      analytics?.sessionStats?.subagentCount || 0,
      analytics?.sessionStats?.sideQuestionCount || 0,
      analytics?.sessionStats?.teamTotalTokens || 0,
      analytics?.composition?.totalTokens || 0,
      Math.round(((analytics?.sessionStats?.teamEstimatedCostUsd ?? analytics?.sessionStats?.estimatedCostUsd) || 0) * 10000),
      quota?.revision || 'q:0',
      qbSig
    ].join(':');
    const sinceRevision = (url.searchParams.get('sinceRevision') || '').trim();
    if (sinceRevision && sinceRevision === revision) {
      res.end(JSON.stringify({ ok: true, unchanged: true, conversationId: cid, revision }));
      return;
    }
    const lightSummary = summary ? { ...summary, invocations: undefined } : null;
    const miniPanel = buildMiniContextPanel(summary, analytics, cid);
    res.end(JSON.stringify({ ok: true, conversationId: cid, revision, currency: cfg?.currency || 'USD', summary: lightSummary, analytics, miniPanel, quota, quotaBar: qb, invocations: summary?.invocations || [] }));
    return;
  }

  if (req.method === 'OPTIONS') {
    const corsOrigin = res._agyCorsOrigin || '';
    const headers = {
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '86400',
      ...(corsOrigin
        ? {
            'Access-Control-Allow-Origin': corsOrigin,
            'Access-Control-Allow-Private-Network': 'true',
            Vary: 'Origin'
          }
        : {})
    };
    res.writeHead(204, headers);
    res.end();
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/sidebar')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, max-age=0'
    });
    res.end(readUiHtml());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/panel.bundle.js') {
    if (!fs.existsSync(PANEL_JS_FILE)) { res.writeHead(404); res.end('panel.bundle.js missing'); return; }
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache, max-age=0' });
    res.end(fs.readFileSync(PANEL_JS_FILE, 'utf8'));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/panel.bundle.css') {
    if (!fs.existsSync(PANEL_CSS_FILE)) { res.writeHead(404); res.end('panel.bundle.css missing'); return; }
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache, max-age=0' });
    res.end(fs.readFileSync(PANEL_CSS_FILE, 'utf8'));
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/shared/')) {
    const fileName = path.basename(url.pathname.slice('/shared/'.length));
    const fullPath = path.join(SHARED_DIR, fileName);
    if (fileName !== 'quota_view.js' || !fs.existsSync(fullPath)) {
      res.writeHead(404);
      res.end('shared asset missing');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache, max-age=0' });
    res.end(fs.readFileSync(fullPath, 'utf8'));
    return;
  }

  if (req.method === 'GET' && url.pathname.startsWith('/vendor/')) {
    const fileName = path.basename(url.pathname.slice('/vendor/'.length));
    const allowed = new Set(['react.production.min.js', 'react-dom.production.min.js', 'LICENSE.dsh-context', 'LICENSE.dsh-icons']);
    const fullPath = path.join(VENDOR_DIR, fileName);
    if (!allowed.has(fileName) || !fs.existsSync(fullPath)) {
      res.writeHead(404);
      res.end('vendor asset missing');
      return;
    }
    res.writeHead(200, {
      'Content-Type': fileName.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(fs.readFileSync(fullPath));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    const recent = listRecentConversations(60);
    const activeId = getActiveConversationId();
    const targetId = resolveTargetConversation(url, recent);
    const selected = targetId ? getConversationModelsFromDb(targetId) : null;
    const analytics = targetId ? getSessionTranscriptAnalytics(targetId, selected, { includeBrowser: false }) : null;
    const fleet = targetId ? getFleetHierarchy(targetId) : null;

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      config: getPluginConfig(),
      activeConversationId: activeId,
      selectedConversation: selected,
      analytics,
      fleet,
      recentConversations: recent.map(r => ({
        conversationId: r.conversationId,
        title: r.title,
        updatedAt: r.updatedAt,
        invocationCount: r.invocationCount,
        latestModel: r.latestModel,
        totals: r.totals
      }))
    }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/browser') {
    const targetId = resolveTargetConversation(url);
    const selected = targetId ? getConversationModelsFromDb(targetId) : null;
    const analytics = targetId ? getSessionTranscriptAnalytics(targetId, selected, { includeBrowser: true }) : null;

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      conversationId: targetId,
      analytics
    }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/insights') {
    const limit = Math.min(200, Math.max(10, Number(url.searchParams.get('limit') || 60) || 60));
    const insights = getGlobalInsights(limit);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(insights));
    return;
  }

  if (url.pathname === '/api/set-config') {
    if (isDisallowedCrossSiteMutation(req, res._agyCorsOrigin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden origin');
      return;
    }
    const body = req.method === 'POST' ? await readJsonBody(req) : {};
    const tpsMode = url.searchParams.get('tpsMode') || body?.tpsMode;
    const currency = url.searchParams.get('currency') || body?.currency;
    const patch = {};
    if (tpsMode && ['decode', 'e2e'].includes(tpsMode)) {
      patch.tpsMode = tpsMode;
    }
    if (currency && ['USD', 'CNY'].includes(currency)) {
      patch.currency = currency;
    }
    if (body?.quotaBar && typeof body.quotaBar === 'object') {
      patch.quotaBar = body.quotaBar;
    }
    if (Object.keys(patch).length > 0) {
      const updated = savePluginConfig(patch);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, config: updated }));
      return;
    }
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Invalid config parameters' }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/composer-stats') {
    const requestedCid = sanitizeConversationId(url.searchParams.get('conversationId'));
    const targetId = requestedCid || sanitizeConversationId(getActiveConversationId()) || sanitizeConversationId(listRecentConversations(1)[0]?.conversationId) || '';
    const cfg = getPluginConfig();
    const inflight = targetId ? readInflightState(targetId) : null;
    const selected = targetId ? getConversationModelsFromDb(targetId) : null;
    const fleetUsage = targetId ? getFleetUsageRollup(targetId, selected) : null;
    const headsMap = targetId ? handleContextHeads({ ids: [targetId] }, cfg) : null;
    const rawHead = (targetId && headsMap?.[targetId]?.head) || null;
    const head = rawHead
      ? {
          counts: rawHead.counts || null,
          timing: rawHead.timing || null,
          current: rawHead.current ? { total: rawHead.current.total } : null,
          contextWindow: rawHead.contextWindow || null
        }
      : null;
    const revision = [
      targetId,
      selected?.invocationCount || 0,
      selected?.totals?.totalSessionTokens || 0,
      fleetUsage?.subagentCount || 0,
      fleetUsage?.sideQuestionCount || 0,
      fleetUsage?.team?.totalTokens || 0,
      cfg?.tpsMode || 'decode',
      inflight?.inFlight ? 1 : 0
    ].join(':');
    sendJson(res, 200, {
      ok: true,
      targetId,
      revision,
      config: cfg,
      inflight,
      head,
      fleetUsage,
      summary: selected
        ? {
            conversationId: selected.conversationId,
            title: selected.title,
            invocationCount: selected.invocationCount,
            latestModel: selected.latestModel,
            totals: selected.totals
          }
        : null
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/invocations') {
    const targetId = resolveTargetConversation(url);
    const scope = (url.searchParams.get('scope') || 'fleet').trim();
    const search = url.searchParams.get('search') || '';
    const onlyMismatch = url.searchParams.get('onlyMismatch') === '1' || url.searchParams.get('onlyMismatch') === 'true';
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 50);
    const result = targetId
      ? queryConversationInvocations(targetId, { scope, search, onlyMismatch, offset, limit })
      : { ok: true, conversationId: '', scope, offset: 0, limit, total: 0, totalUnfiltered: 0, selfCount: 0, fleetCount: 0, hasSubagents: false, agents: [], items: [], fetchedAtMs: Date.now() };
    sendJson(res, 200, result);
    return;
  }

  if (url.pathname === '/api/panel-bootstrap') {
    const recent = listRecentConversations(100);
    const targetId = resolveTargetConversation(url, recent);
    const cfg = getPluginConfig();
    const sinceRevision = String(url.searchParams.get('sinceRevision') || '');
    const bs = buildPanelBootstrap(targetId, cfg, recent);
    const activeNav = pendingPanelNav && (Date.now() - pendingPanelNav.atMs < 15000) ? pendingPanelNav : null;
    const effectiveRevision = activeNav && bs?.revision ? `${bs.revision}:nav${activeNav.seq}` : bs?.revision;
    if (sinceRevision && effectiveRevision && sinceRevision === effectiveRevision) {
      sendJson(res, 200, { ok: true, unchanged: true, targetId: bs.targetId || targetId, revision: effectiveRevision });
      return;
    }
    const payload = {
      ...bs,
      revision: effectiveRevision,
      ...(dllSyncStatus ? { dllSync: dllSyncStatus } : {}),
      ...(activeNav ? { pendingNav: activeNav } : {})
    };
    sendJson(res, 200, payload);
    return;
  }

  if (url.pathname.startsWith('/api/context/')) {
    const endpoint = url.pathname.slice('/api/context/'.length);
    const body = req.method === 'POST' ? await readJsonBody(req) : {};
    const cfg = getPluginConfig();
    if (endpoint === 'detail' || endpoint === 'facts') {
      sendJson(res, 200, { ok: true, value: handleContextDetail(body, cfg) });
      return;
    }
    if (endpoint === 'heads') {
      sendJson(res, 200, { ok: true, value: handleContextHeads(body, cfg) });
      return;
    }
    if (endpoint === 'commands') {
      sendJson(res, 200, { ok: true, value: handleContextCommands(body, cfg) });
      return;
    }
    if (endpoint === 'fleet') {
      sendJson(res, 200, { ok: true, value: handleContextFleet(body, cfg) });
      return;
    }
    if (endpoint === 'overview') {
      const targetId = resolveTargetConversation(url);
      sendJson(res, 200, { ok: true, value: handleContextOverview(body, targetId) });
      return;
    }
    if (endpoint === 'skills') {
      sendJson(res, 200, { ok: true, value: handleContextSkills(body) });
      return;
    }
    if (endpoint === 'page') {
      sendJson(res, 200, { ok: true, value: handleContextPage(body, cfg) });
      return;
    }
    if (endpoint === 'update-check') {
      const status = await checkForPluginUpdate({ force: Boolean(body?.force) });
      sendJson(res, 200, { ok: true, value: status });
      return;
    }
    if (endpoint === 'version') {
      const cached = getCachedUpdateStatus();
      const status = cached.checkedAtMs > 0 ? cached : await checkForPluginUpdate({ force: false });
      const ready = Boolean(status.checkedAtMs > 0 || status.latestVersion || status.error);
      const failed = Boolean(!status.ok && !status.latestVersion);
      sendJson(res, 200, {
        ok: true,
        value: {
          ready,
          failed,
          checkedAt: Number(status.checkedAtMs || status.lastAttemptAtMs || Date.now()),
          current: status.currentVersion || null,
          ...(status.latestVersion ? { latest: status.latestVersion } : {}),
          updateAvailable: Boolean(status.hasUpdate)
        }
      });
      return;
    }
    if (['recom', 'balance', 'backfill', 'attachment', 'delta', 'snapshot', 'pricing-refresh'].includes(endpoint)) {
      sendJson(res, 200, { ok: true, value: null });
      return;
    }
  }

  if (url.pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      pid: process.pid,
      port,
      lsAddress: lsAddr || '',
      directOverlay: process.env.AGY_DISABLE_RUNTIME_INJECTOR === '1',
      dllSync: dllSyncStatus,
      lastNavTrace
    });
    return;
  }

  if (url.pathname === '/api/shutdown') {
    if (isDisallowedCrossSiteMutation(req, res._agyCorsOrigin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden origin');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, pid: process.pid }));
    setTimeout(() => process.exit(0), 40);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'not found' }));
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(err => {
    try {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: String(err?.message || err) }));
    } catch {}
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port === BADGE_PORT) {
    process.exit(0);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[agy-model-inspector] Sidecar UI listening on http://127.0.0.1:${port}`);
  try {
    dllSyncStatus = ensureDirectDllSynced({ directOverlay: process.env.AGY_DISABLE_RUNTIME_INJECTOR === '1' });
    if (dllSyncStatus?.dllAction && dllSyncStatus.dllAction !== 'up_to_date') {
      console.log(`[agy-model-inspector] Auto-synced DWrite.dll (${dllSyncStatus.status}${dllSyncStatus.agVersion ? `, AGY ${dllSyncStatus.agVersion}` : ''}).`);
    }
  } catch (err) {
    dllSyncStatus = { ok: false, status: 'error', error: String(err?.message || err), needsRestart: false };
  }
  startQuotaAutoRefreshScheduler();
  startUpdateCheckScheduler();
});

if (port !== BADGE_PORT) {
  let evictedStaleOnce = false;
  const tryEvictStaleBadgeHolder = () => {
    if (evictedStaleOnce || !lsAddr) return false;
    evictedStaleOnce = true;
    const probeReq = http.get({ hostname: '127.0.0.1', port: BADGE_PORT, path: '/api/health', timeout: 1000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let info = null;
        try { info = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
        const stale = !info || (Number(info.pid) !== process.pid && info.lsAddress !== lsAddr);
        if (stale) {
          const shutReq = http.get({ hostname: '127.0.0.1', port: BADGE_PORT, path: '/api/shutdown', timeout: 1000 }, () => {});
          shutReq.on('error', () => {});
          const retryFast = setTimeout(tryBindBadgePort, 450);
          retryFast.unref();
        }
      });
    });
    probeReq.on('error', () => {});
    return true;
  };
  const tryBindBadgePort = () => {
    const badgeServer = http.createServer((req, res) => {
      handleRequest(req, res).catch(() => {
        try { res.writeHead(500); res.end(); } catch {}
      });
    });
    badgeServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        tryEvictStaleBadgeHolder();
        const retryTimer = setTimeout(tryBindBadgePort, 10000);
        retryTimer.unref();
      }
    });
    badgeServer.listen(BADGE_PORT, '127.0.0.1', () => {
      console.log(`[agy-model-inspector] Local runtime API listening on http://127.0.0.1:${BADGE_PORT}`);
    });
  };
  tryBindBadgePort();
}
