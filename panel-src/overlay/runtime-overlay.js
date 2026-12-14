/*
 * AGY Context page overlay (chatbox bottom pill bar + reply usage actions).
 *
 * Evaluated in Antigravity conversation WebContents by electron-overlay-loader.cjs.
 * Uses DOM APIs only; app.asar remains completely untouched.
 */
(function installAgyModelInspectorOverlay() {
  'use strict';

  const VERSION = 'runtime-overlay-v62';
  const BUILD = '20261214-mini-panel-v13';
  const QV = globalThis.__AGY_QUOTA_VIEW__ || null;

  function loopbackApiBase(value) {
    try {
      const parsed = new URL(String(value || 'http://127.0.0.1:18922'));
      const host = parsed.hostname.toLowerCase();
      if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) return 'http://127.0.0.1:18922';
      if (!['http:', 'https:'].includes(parsed.protocol)) return 'http://127.0.0.1:18922';
      return parsed.origin.replace(/\/$/, '');
    } catch {
      return 'http://127.0.0.1:18922';
    }
  }
  const API_BASE = loopbackApiBase(globalThis.__AGY_MODEL_INSPECTOR_RUNTIME_CONFIG__?.apiBase);
  const HOST_ID = 'agy-model-inspector-runtime-overlay';
  const SIDE_HOST_ID = 'agy-model-inspector-runtime-overlay-side';
  const TOPBAR_BTN_ID = 'agy-context-topbar-btn';
  const TOPBAR_TIP_ID = 'agy-context-topbar-tip';
  const MINI_PANEL_ID = 'agy-context-floating-panel';
  const AGY_AUX_TAB_VALUE = 'sidecar__agy-model-inspector/panel__/';

  const previousOverlay = globalThis.__AGY_MODEL_INSPECTOR_OVERLAY__;
  if (previousOverlay && (previousOverlay.version !== VERSION || previousOverlay.build !== BUILD)) {
    previousOverlay.stop?.();
    document.getElementById(HOST_ID)?.remove();
    document.getElementById(SIDE_HOST_ID)?.remove();
    document.getElementById(TOPBAR_BTN_ID)?.remove();
    document.getElementById(TOPBAR_TIP_ID)?.remove();
    document.getElementById(MINI_PANEL_ID)?.remove();
    for (const badge of document.querySelectorAll('[data-agy-runtime-reply-badge-bar], [data-agy-runtime-reply-badge], [data-agy-runtime-turn-usage], [data-agy-runtime-fork]')) badge.remove();
  }
  if (previousOverlay?.version === VERSION && previousOverlay?.build === BUILD) {
    previousOverlay.refresh?.();
    return;
  }

  // Fallback helpers only used temporarily if user upgrades files before restarting Antigravity.
  const esc = QV?.escHtml || ((v) => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'));
  const number = QV?.num || ((...vals) => { for (const v of vals) { const n = Number(v); if (Number.isFinite(n)) return n; } return 0; });
  const formatInteger = QV?.fmtInt || ((v) => Math.max(0, Math.round(number(v))).toLocaleString('en-US'));
  const formatCompact = QV?.fmtCompact || ((v) => { const n = Math.max(0, number(v)); return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : formatInteger(n); });
  const formatDuration = (ms) => (QV ? QV.fmtDur(ms, 'zh') : `${Math.round(number(ms) / 1000)}秒`);
  const formatMoneyApprox = (usd, currency, detailed = false) => (
    QV
      ? QV.fmtApproxMoney(usd, currency, detailed)
      : (number(usd) > 0 ? `≈$${number(usd).toFixed(detailed ? 3 : 2)}` : '')
  );
  const percent = QV?.fmtPct || ((v) => `${Math.max(0, Math.min(100, number(v))).toFixed(1)}%`);

  function createPaneState(kind, hostId, opts) {
    return {
      kind,
      hostId,
      showQuota: Boolean(opts.showQuota),
      host: null,
      shadow: null,
      footer: null,
      spacingContainer: null,
      previousPaddingBottom: '',
      previousPaddingPriority: '',
      conversationId: '',
      tabKind: '',
      lastRevision: '',
      lastRenderedRevision: '',
      lastPayload: null
    };
  }

  const state = {
    version: VERSION,
    main: createPaneState('main', HOST_ID, { showQuota: true }),
    side: createPaneState('side', SIDE_HOST_ID, { showQuota: false }),
    localQuota: null,
    localQuotaBar: null,
    localCurrency: 'USD',
    quotaRefreshing: false,
    quotaRefreshNote: '',
    miniOpen: false,
    miniOpenedAt: 0,
    miniFolded: (() => { try { return localStorage.getItem('agy_mini_panel_folded') === '1'; } catch { return false; } })(),
    miniData: null,
    miniRenderedSig: '',
    miniBtnHost: null,
    miniPanelHost: null,
    miniListenersBound: false,
    miniOnDocClick: null,
    miniOnKeyDown: null,
    miniOnResize: null,
    stopped: false
  };

  const STYLE = `
    :host {
      display: block;
      flex: 0 0 28px;
      min-width: 0;
      width: 100%;
      height: 28px;
      margin: 8px auto 0;
      align-self: center;
      color: var(--foreground, #e7e8eb);
      font-family: var(--font-sans, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      font-size: 12px;
      line-height: 1.2;
      contain: layout style;
    }
    .runtime-root {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      height: 100%;
      min-width: 0;
    }
    .runtime-pill-wrap {
      position: relative;
      display: inline-flex;
      flex: 0 1 auto;
      min-width: 0;
      height: 24px;
    }
    .runtime-pill-wrap[data-key="context"] { flex: 0 0 auto; }
    .runtime-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-sizing: border-box;
      height: 24px;
      max-width: 100%;
      min-width: 0;
      padding: 0 10px;
      border: 1px solid color-mix(in srgb, var(--border, #34353b) 78%, transparent);
      border-radius: 7px;
      background: var(--card, #242424);
      color: var(--muted-foreground, #c2c4ca);
      cursor: pointer;
      font: inherit;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .runtime-pill:hover, .runtime-pill:focus-visible, .runtime-pill[aria-expanded="true"] {
      border-color: var(--card-border, var(--border, #444));
      background: color-mix(in srgb, var(--foreground, #fff) 9%, var(--background, #101010));
      color: var(--foreground, #f1f2f6);
      outline: none;
    }
    .runtime-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      flex: 0 0 14px;
      color: var(--muted-foreground, #a6a6a6);
      font-size: 13px;
      line-height: 1;
    }
    .runtime-icon > svg { display: block; width: 14px; height: 14px; flex: none; }
    .runtime-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; line-height: 1; }
    .runtime-popover {
      position: fixed;
      inset: auto;
      margin: 0;
      z-index: 2147483647;
      display: none;
      box-sizing: border-box;
      width: min(308px, calc(100vw - 24px));
      padding: 13px 14px 12px;
      border: 1px solid var(--card-border, var(--border, #3a3a3a));
      border-radius: 14px;
      background: var(--card, #242424);
      box-shadow: 0 12px 34px rgba(0, 0, 0, .44);
      color: var(--foreground, #eee);
      pointer-events: auto;
    }
    .runtime-popover:popover-open { display: block; }
    .runtime-popover-header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 9px;
      border-bottom: 1px solid var(--border, #3a3a3a);
      font-size: 14px;
      color: var(--foreground, #eee);
    }
    .runtime-popover-header strong { font-weight: 650; white-space: nowrap; }
    .runtime-row {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding-top: 9px;
      color: var(--muted-foreground, #a6a6a6);
      font-size: 13px;
    }
    .runtime-row strong { color: var(--foreground, #eee); font-weight: 500; text-align: right; }
    .runtime-progress {
      height: 5px;
      margin: 10px 0 12px;
      overflow: hidden;
      border-radius: 4px;
      background: var(--border, #3a3a3a);
    }
    .runtime-progress-used { display: flex; height: 100%; overflow: hidden; border-radius: inherit; }
    .runtime-progress-used > i { display: block; flex-shrink: 0; height: 100%; }
    .runtime-dot-row {
      display: grid;
      grid-template-columns: 10px minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px;
      padding-top: 7px;
      color: var(--muted-foreground, #aaa);
      font-size: 13px;
    }
    .runtime-dot-row i { width: 10px; height: 10px; border-radius: 2px; }
    .runtime-dot-row strong { color: var(--foreground, #eee); font-weight: 500; }
    .runtime-empty { padding-top: 9px; color: #969aa6; }
    .runtime-popover-quota { width: min(352px, calc(100vw - 24px)); }
    .runtime-quota-section { padding-top: 0; }
    .runtime-quota-section + .runtime-quota-section {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid color-mix(in srgb, var(--border, #3a3a3a) 72%, transparent);
    }
    .runtime-quota-pool-title {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--foreground, #eee);
      margin-bottom: 4px;
    }
    .runtime-quota-badge {
      font-size: 11px;
      font-weight: 500;
      padding: 1px 6px;
      border-radius: 5px;
      background: color-mix(in srgb, var(--foreground, #fff) 8%, transparent);
      color: var(--muted-foreground, #b8bec8);
    }
    .runtime-quota-bar {
      height: 4px;
      margin: 5px 0 6px;
      border-radius: 3px;
      background: var(--border, #3a3a3a);
      overflow: hidden;
    }
    .runtime-quota-bar > i { display: block; height: 100%; border-radius: inherit; background: #4ade80; }
    .runtime-quota-bar > i.is-warn { background: #f59e0b; }
    .runtime-quota-bar > i.is-crit { background: #ef4444; }
    .runtime-quota-rows { display: flex; flex-direction: column; gap: 4px; }
    .runtime-quota-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
      align-items: center;
      column-gap: 10px;
      padding: 1px 0;
    }
    .runtime-quota-grid.is-boxed {
      padding: 4px 8px;
      border-radius: 7px;
      background: color-mix(in srgb, var(--foreground, #fff) 3.5%, transparent);
      border: 1px solid color-mix(in srgb, var(--border, #3a3a3a) 68%, transparent);
    }
    .runtime-quota-grid-sep {
      width: 1px;
      height: 24px;
      background: color-mix(in srgb, var(--foreground, #fff) 16%, transparent);
    }
    .runtime-quota-cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .runtime-quota-cell-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      font-size: 11.5px;
      line-height: 16px;
      color: var(--muted-foreground, #969aa6);
      white-space: nowrap;
    }
    .runtime-quota-cell-val {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: var(--foreground, #e6e8ef);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .runtime-quota-cell-val.is-dim { color: var(--muted-foreground, #969aa6); font-weight: 400; }
    .runtime-quota-cell-bot {
      font-size: 10.5px;
      line-height: 14px;
      color: var(--muted-foreground, #848998);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .runtime-quota-inline {
      height: 18px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
      align-items: center;
      column-gap: 8px;
      font-size: 11px;
      color: var(--muted-foreground, #969aa6);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .runtime-quota-inline-sep {
      width: 1px;
      height: 11px;
      background: color-mix(in srgb, var(--foreground, #fff) 22%, transparent);
    }
    .runtime-quota-inline-l { display: inline-flex; align-items: baseline; gap: 3px; min-width: 0; overflow: hidden; }
    .runtime-quota-inline-r { display: inline-flex; align-items: center; justify-content: flex-end; gap: 3px; min-width: 0; overflow: hidden; }
    .runtime-quota-inline b { color: var(--foreground, #e6e8ef); font-weight: 500; }
    .runtime-quota-inline .dim { font-size: 10.5px; color: var(--muted-foreground, #8c91a0); }
    .runtime-quota-sub {
      height: 18px;
      line-height: 18px;
      font-size: 11.5px;
      color: var(--muted-foreground, #969aa6);
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .runtime-quota-sub strong {
      color: var(--foreground, #e4e6ec);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      text-align: right;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .runtime-quota-conf {
      display: inline-flex;
      align-items: center;
      padding: 0 5px;
      height: 15px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
    }
    .runtime-quota-conf.is-low { color: #fbbf24; background: rgba(245, 158, 11, 0.15); }
    .runtime-quota-conf.is-mid { color: #f3f4f6; background: rgba(255, 255, 255, 0.11); }
    .runtime-quota-conf.is-high { color: #4ade80; background: rgba(74, 222, 128, 0.14); }
    .runtime-quota-conf.is-crit { color: #f87171; background: rgba(239, 68, 68, 0.16); }
    .runtime-quota-foot {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid color-mix(in srgb, var(--border, #3a3a3a) 72%, transparent);
      font-size: 11px;
      color: var(--muted-foreground, #8e929f);
      line-height: 1.4;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .runtime-quota-foot > span {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }
    .runtime-quota-refresh {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border-radius: 6px;
      border: 1px solid color-mix(in srgb, var(--border, #444) 85%, transparent);
      background: color-mix(in srgb, var(--foreground, #fff) 6%, transparent);
      color: var(--muted-foreground, #c2c4ca);
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .runtime-quota-refresh:hover {
      background: color-mix(in srgb, var(--foreground, #fff) 14%, transparent);
      color: var(--foreground, #f1f2f6);
    }
    .runtime-quota-refresh:disabled { opacity: 0.6; cursor: wait; }
    .runtime-quota-refresh.is-spinning svg { animation: agy-quota-spin 0.85s linear infinite; }
    @keyframes agy-quota-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    :host([data-pane="side"]) .runtime-root { gap: 5px; }
    :host([data-pane="side"]) .runtime-pill { padding: 0 8px; gap: 5px; }
    :host([data-pane="side"]) .runtime-pill-wrap[data-key="quota"] { display: none !important; }
    @media (max-width: 560px) { .runtime-pill { padding: 0 7px; } }
    @media (max-width: 420px) { .runtime-pill-wrap[data-key="tokens"] { display: none; } }
  `;

  function conversationId() {
    const match = String(location.pathname || '').match(/^\/c\/([^/]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  function sideTabFromLocation() {
    try {
      const tab = new URL(location.href).searchParams.get('tab') || '';
      const match = tab.match(/^(side_question|subagent_convo)__([a-zA-Z0-9_-]{1,100})$/);
      if (!match) return null;
      const cid = match[2];
      if (!cid || cid === conversationId()) return null;
      return { kind: match[1], conversationId: cid };
    } catch {
      return null;
    }
  }

  function normalize(raw) {
    if (raw && raw.__normalized) return raw;
    const payload = raw && typeof raw === 'object' ? raw : {};
    const summary = payload.summary || payload.selectedConversation || {};
    const totals = summary.totals || payload.totals || {};
    const latest = payload.latestModel || summary.latestModel || {};
    const analytics = payload.analytics || {};
    const sessionStats = analytics.sessionStats || analytics.session || {};
    const head = payload.head || analytics.head || analytics.sessionStats?.head || {};
    const counts = analytics.counts || sessionStats.counts || head.counts || {};
    const timing = analytics.timing || sessionStats.timing || head.timing || {};
    const composition = analytics.composition || analytics.contextComposition || {};
    const buckets = Array.isArray(composition.buckets)
      ? composition.buckets
      : (Array.isArray(analytics.buckets) ? analytics.buckets : []);
    const invocations = Array.isArray(payload.invocations)
      ? payload.invocations
      : (Array.isArray(summary.invocations) ? summary.invocations : []);
    const current = head.current || analytics.current || {};
    const contextWindow = number(
      composition.maxTokens,
      head.contextWindow,
      analytics.contextWindow,
      sessionStats.contextWindow,
      latest.maxContextTokens,
      payload.contextWindow,
      1048576
    );
    const contextUsed = number(
      composition.totalTokens,
      current.total,
      analytics.contextUsed,
      sessionStats.contextUsed,
      latest.estimatedContextTokens,
      latest.inputTokens + latest.cacheReadTokens
    );
    const cacheRead = number(totals.cacheReadTokens, latest.cacheReadTokens);
    const input = number(totals.inputTokens, latest.inputTokens);
    const cacheHit = number(
      totals.cacheHitPct,
      input + cacheRead > 0 ? (cacheRead / (input + cacheRead)) * 100 : 0
    );
    const last = invocations.length ? invocations[invocations.length - 1] : latest;
    const output = number(totals.outputTokens, latest.outputTokens);
    const decodeTps = number(
      totals.avgTps,
      totals.avgDecodeTps,
      sessionStats.avgTps,
      sessionStats.avgDecodeTps,
      last?.stepDecodeTps,
      last?.tps,
      latest.tps
    );
    const ownTotalTokens = number(totals.totalSessionTokens, totals.totalTokens, sessionStats.totalTokens, contextUsed + output);
    const ownUsd = number(totals.totalUsd, totals.usd, payload.costUsd, analytics.costUsd, sessionStats.estimatedCostUsd);
    const fleet = analytics.fleetUsage || payload.fleetUsage || null;
    const subagentCount = Math.max(0, Math.round(number(sessionStats.subagentCount, fleet?.subagentCount, 0)));
    const subagentSteps = Math.max(0, Math.round(number(sessionStats.subagentSteps, fleet?.subagents?.invocationCount, 0)));
    const subagentTokens = Math.max(0, number(sessionStats.subagentTokens, fleet?.subagents?.totalTokens, 0));
    const subagentUsd = Math.max(0, number(sessionStats.subagentCostUsd, fleet?.subagents?.estimatedCostUsd, 0));
    const sideQuestionCount = Math.max(0, Math.round(number(sessionStats.sideQuestionCount, fleet?.sideQuestionCount, 0)));
    const sideQuestionSteps = Math.max(0, Math.round(number(sessionStats.sideQuestionSteps, fleet?.sideQuestions?.invocationCount, 0)));
    const sideQuestionTokens = Math.max(0, number(sessionStats.sideQuestionTokens, fleet?.sideQuestions?.totalTokens, 0));
    const sideQuestionUsd = Math.max(0, number(sessionStats.sideQuestionCostUsd, fleet?.sideQuestions?.estimatedCostUsd, 0));
    const hasChildren = (subagentCount + sideQuestionCount) > 0;
    const teamTotalTokens = hasChildren
      ? number(sessionStats.teamTotalTokens, fleet?.team?.totalTokens, ownTotalTokens + subagentTokens + sideQuestionTokens)
      : ownTotalTokens;
    const teamUsd = hasChildren
      ? number(sessionStats.teamEstimatedCostUsd, fleet?.team?.estimatedCostUsd, ownUsd + subagentUsd + sideQuestionUsd)
      : ownUsd;
    const teamInput = hasChildren ? number(sessionStats.teamUncachedInputTokens, fleet?.team?.inputTokens, input) : input;
    const teamCacheRead = hasChildren ? number(sessionStats.teamCacheReadTokens, fleet?.team?.cacheReadTokens, cacheRead) : cacheRead;
    const teamOutput = hasChildren ? number(sessionStats.teamOutputTokens, fleet?.team?.outputTokens, output) : output;
    const teamCacheHit = hasChildren
      ? number(
          sessionStats.teamCacheHitPct,
          fleet?.team?.cacheHitPct,
          teamInput + teamCacheRead > 0 ? (teamCacheRead / (teamInput + teamCacheRead)) * 100 : cacheHit
        )
      : cacheHit;
    const currency = String(payload.currency || state.localCurrency || 'USD').toUpperCase() === 'CNY' ? 'CNY' : 'USD';
    return {
      __normalized: true,
      conversationId: String(payload.conversationId || summary.conversationId || ''),
      payload,
      summary,
      totals,
      latest,
      analytics,
      sessionStats,
      fleet,
      currency,
      turns: number(sessionStats.turns, sessionStats.rounds, analytics.turns, counts.turns, counts.rounds, summary.turns),
      steps: number(sessionStats.steps, analytics.steps, counts.steps, summary.steps),
      toolMs: number(timing.toolsMs, timing.toolMs, analytics.toolMs, sessionStats.toolMs),
      llmMs: number(timing.wallMs, timing.llmMs, sessionStats.llmMs, totals.llmMs),
      ttft: number(totals.avgTtftSeconds, analytics.avgTtftSeconds, sessionStats.avgTtftSeconds, latest.ttftSeconds),
      buckets,
      contextEstimateNote: composition.estimateNote || '',
      invocations,
      contextWindow,
      contextUsed,
      cacheRead,
      input,
      cacheHit,
      output,
      decodeTps,
      ownTotalTokens,
      ownUsd,
      subagentCount,
      subagentSteps,
      subagentTokens,
      subagentUsd,
      sideQuestionCount,
      sideQuestionSteps,
      sideQuestionTokens,
      sideQuestionUsd,
      hasChildren,
      teamTotalTokens,
      teamUsd,
      teamInput,
      teamCacheRead,
      teamOutput,
      teamCacheHit,
      quota: payload.quota || state.localQuota || null,
      quotaBar: payload.quotaBar || state.localQuotaBar || null,
      revision: String(payload.revision || [summary.invocationCount, teamTotalTokens, subagentCount, sideQuestionCount, contextUsed, currency].join(':'))
    };
  }

  function rows(entries) {
    return entries
      .filter((entry) => entry && entry[1] !== '' && entry[1] !== undefined && entry[1] !== null)
      .map(([label, value]) => `<div class="runtime-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`)
      .join('') || '<div class="runtime-empty">暂无统计数据</div>';
  }

  const CONTEXT_CATEGORIES = QV?.CONTEXT_CATEGORIES || {
    system: { label: '系统提示词', color: '#9aa4b2' },
    tools: { label: '工具定义', color: '#a78bfa' },
    user: { label: '用户消息', color: '#4ade80' },
    inject: { label: '注入内容', color: '#f5b95a' },
    skill: { label: '技能注入', color: '#f472b6' },
    assistant: { label: '模型回复', color: '#60a5fa' },
    messages: { label: '对话消息', color: '#60a5fa' },
    tool: { label: '工具结果', color: '#38bdf8' }
  };

  function contextBuckets(model) {
    return model.buckets
      .map((item) => {
        const key = String(item.key || item.name || 'unknown');
        const def = CONTEXT_CATEGORIES[key] || { label: item.label || key, color: '#9ca3af' };
        return { key, label: def.label, color: def.color, tokens: Math.max(0, number(item.tokens, item.value)) };
      })
      .filter((item) => item.tokens > 0);
  }

  function bucketRows(model) {
    return contextBuckets(model)
      .map((item) => `<div class="runtime-dot-row"><i style="background:${item.color}"></i><span>${esc(item.label)}</span><strong>~${esc(formatCompact(item.tokens))}</strong></div>`)
      .join('') || '<div class="runtime-empty">暂无上下文构成数据</div>';
  }

  function contextBar(model, pct) {
    const buckets = contextBuckets(model);
    const total = buckets.reduce((sum, item) => sum + item.tokens, 0) || 1;
    const segments = buckets
      .map((item) => `<i data-context-category="${esc(item.key)}" style="width:${(item.tokens / total) * 100}%;background:${item.color}" title="${esc(item.label)}：${formatInteger(item.tokens)} tok"></i>`)
      .join('');
    return `<div class="runtime-progress" role="img" aria-label="上下文已用 ${esc(percent(pct))}，按分类显示"><div class="runtime-progress-used" style="width:${Math.max(0, Math.min(100, pct))}%">${segments}</div></div>`;
  }

  function splitContainers(leftEl, rightEl) {
    if (!leftEl || !rightEl || leftEl === rightEl) return { leftRoot: document, rightRoot: null };
    const leftChain = [];
    for (let n = leftEl; n && n !== document.body; n = n.parentElement) leftChain.push(n);
    const leftSet = new Set(leftChain);
    let rightNode = rightEl;
    while (rightNode && rightNode.parentElement && !leftSet.has(rightNode.parentElement)) {
      rightNode = rightNode.parentElement;
    }
    const lca = rightNode?.parentElement;
    if (!lca || !leftSet.has(lca)) return { leftRoot: document, rightRoot: null };
    let leftNode = leftEl;
    while (leftNode && leftNode.parentElement !== lca) leftNode = leftNode.parentElement;
    return { leftRoot: leftNode || document, rightRoot: rightNode || null };
  }

  function getVisibleInputBoxes() {
    return [...document.querySelectorAll('[data-testid="agent-input-box"]')]
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter((item) => item.rect.width > 40 && item.rect.height > 10)
      .sort((a, b) => a.rect.left - b.rect.left);
  }

  function resolveSplitPanes(expectSide) {
    const boxes = getVisibleInputBoxes();
    if (boxes.length >= 2) {
      const mainInput = boxes[0].el;
      const sideInput = boxes[boxes.length - 1].el;
      const { leftRoot, rightRoot } = splitContainers(mainInput, sideInput);
      return {
        mainInput,
        sideInput: expectSide ? sideInput : null,
        mainPaneRoot: leftRoot,
        sidePaneRoot: expectSide ? rightRoot : null
      };
    }
    if (boxes.length === 1) {
      const mainInput = boxes[0].el;
      const mainRect = boxes[0].rect;
      if (expectSide && mainRect.right < innerWidth * 0.78) {
        const rightResp = [...document.querySelectorAll('[data-testid="agent-response"]')].find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 8 && r.left >= mainRect.right - 20;
        });
        if (rightResp) {
          const { leftRoot, rightRoot } = splitContainers(mainInput, rightResp);
          return { mainInput, sideInput: null, mainPaneRoot: leftRoot, sidePaneRoot: rightRoot };
        }
      }
      return { mainInput, sideInput: null, mainPaneRoot: document, sidePaneRoot: null };
    }
    return { mainInput: null, sideInput: null, mainPaneRoot: document, sidePaneRoot: null };
  }

  function ensurePaneHost(pane, input) {
    const anchor = input?.parentElement;
    const mountParent = anchor?.parentElement;
    if (!input || !anchor || !mountParent) {
      if (pane.kind === 'side' && pane.host) {
        for (const popover of pane.host.shadowRoot?.querySelectorAll('.runtime-popover:popover-open') || []) {
          try { popover.hidePopover(); } catch {}
        }
        pane.host.remove();
        restoreFooterSpacing(pane);
        pane.host = null;
        pane.shadow = null;
        pane.footer = null;
        pane.lastRenderedRevision = '';
      }
      return null;
    }
    if (!pane.spacingContainer?.contains(input)) {
      restoreFooterSpacing(pane);
      let container = mountParent;
      for (let depth = 0; container && container !== document.body && depth < 8; depth++, container = container.parentElement) {
        const padding = parseFloat(getComputedStyle(container).paddingBottom);
        if (padding >= 12 && padding <= 32) {
          pane.spacingContainer = container;
          pane.previousPaddingBottom = container.style.getPropertyValue('padding-bottom');
          pane.previousPaddingPriority = container.style.getPropertyPriority('padding-bottom');
          break;
        }
      }
    }
    pane.spacingContainer?.style.setProperty('padding-bottom', '7px');
    document.getElementById(`${pane.hostId}-page-style`)?.remove();
    let host = pane.host || document.getElementById(pane.hostId);
    for (const duplicate of document.querySelectorAll(`#${pane.hostId}`)) {
      if (duplicate !== host) duplicate.remove();
    }
    if (!host) {
      host = document.createElement('div');
      host.id = pane.hostId;
      host.dataset.pane = pane.kind;
      host.setAttribute('data-agy-runtime-overlay', VERSION);
    } else if (host.dataset.pane !== pane.kind) {
      host.dataset.pane = pane.kind;
    }
    host.style.margin = '8px auto 0';
    host.style.alignSelf = 'center';
    if (host.parentElement !== mountParent || host.previousElementSibling !== anchor) {
      mountParent.insertBefore(host, anchor.nextSibling);
    }
    if (!host.shadowRoot) {
      const shadow = host.attachShadow({ mode: 'open' });
      const quotaPillHtml = pane.showQuota
        ? `<div class="runtime-pill-wrap" data-key="quota"><button class="runtime-pill" type="button" aria-expanded="false"><span class="runtime-icon">${QUOTA_ICON}</span><span class="runtime-label" data-field="quota-label">额度推算</span></button><div class="runtime-popover runtime-popover-quota" data-popover="quota"></div></div>`
        : '';
      shadow.innerHTML = `<style>${STYLE}</style><div class="runtime-root" role="status" aria-label="${pane.kind === 'side' ? '侧栏会话状态栏' : 'AGY 会话状态栏'}">
        <div class="runtime-pill-wrap" data-key="session"><button class="runtime-pill" type="button" aria-expanded="false"><span class="runtime-icon">${GAUGE_ICON}</span><span class="runtime-label" data-field="session-label">会话统计</span></button><div class="runtime-popover" data-popover="session"></div></div>
        <div class="runtime-pill-wrap" data-key="tokens"><button class="runtime-pill" type="button" aria-expanded="false"><span class="runtime-icon">${DATABASE_ICON}</span><span class="runtime-label" data-field="tokens-label">Token 用量</span></button><div class="runtime-popover" data-popover="tokens"></div></div>
        <div class="runtime-pill-wrap" data-key="context"><button class="runtime-pill" type="button" aria-expanded="false"><span class="runtime-icon" data-field="context-ring">${contextRing(0)}</span><span class="runtime-label" data-field="context-label">上下文</span></button><div class="runtime-popover" data-popover="context"></div></div>
        ${quotaPillHtml}
      </div>`;
      for (const wrap of shadow.querySelectorAll('.runtime-pill-wrap')) bindPopover(wrap);
      if (pane.showQuota) {
        shadow.addEventListener('click', (ev) => {
          const btn = ev.target?.closest?.('[data-action="quota-refresh"]');
          if (!btn) return;
          ev.preventDefault();
          ev.stopPropagation();
          triggerRpcQuotaRefresh();
        });
      }
      pane.shadow = shadow;
    } else {
      const style = host.shadowRoot.querySelector('style');
      if (style && style.textContent !== STYLE) style.textContent = STYLE;
      pane.shadow = host.shadowRoot;
    }
    pane.host = host;
    pane.footer = mountParent;
    return host;
  }

  function closeOtherPopovers(exceptPopover) {
    for (const root of [state.main.shadow, state.side.shadow]) {
      if (!root) continue;
      for (const other of root.querySelectorAll('.runtime-popover:popover-open')) {
        if (other !== exceptPopover) {
          try { other.hidePopover(); } catch {}
          other.parentElement?.querySelector('button')?.setAttribute('aria-expanded', 'false');
        }
      }
    }
  }

  function bindPopover(wrap) {
    const button = wrap.querySelector('button');
    const popover = wrap.querySelector('.runtime-popover');
    popover.setAttribute('popover', 'manual');
    let closeTimer;
    const close = () => {
      if (popover.matches(':popover-open')) popover.hidePopover();
      button.setAttribute('aria-expanded', 'false');
    };
    const open = () => {
      clearTimeout(closeTimer);
      for (const other of wrap.getRootNode().querySelectorAll('.runtime-popover:popover-open')) {
        if (other !== popover) other.hidePopover();
      }
      closeOtherPopovers(popover);
      if (!popover.matches(':popover-open')) popover.showPopover();
      positionPopover(popover, button);
      button.setAttribute('aria-expanded', 'true');
    };
    button.addEventListener('mouseenter', open);
    button.addEventListener('focus', open);
    button.addEventListener('mouseleave', () => { closeTimer = setTimeout(close, 160); });
    popover.addEventListener('mouseenter', () => clearTimeout(closeTimer));
    popover.addEventListener('mouseleave', close);
    button.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    button?.addEventListener('click', () => {
      if (popover.matches(':popover-open') && wrap.dataset.clicked === 'true') {
        close();
        wrap.dataset.clicked = 'false';
      } else {
        open();
        wrap.dataset.clicked = 'true';
      }
    });
  }

  function positionPopover(popover, button) {
    const anchor = button.getBoundingClientRect();
    const size = popover.getBoundingClientRect();
    popover.style.left = Math.max(8, Math.min(innerWidth - size.width - 8, anchor.left + anchor.width / 2 - size.width / 2)) + 'px';
    const below = popover.dataset.placement === 'bottom' && anchor.bottom + size.height + 8 < innerHeight;
    popover.style.top = (below ? anchor.bottom + 8 : Math.max(8, anchor.top - size.height - 10)) + 'px';
  }

  function renderPane(pane, payload) {
    const expectSide = Boolean(state.side.conversationId || sideTabFromLocation());
    const layout = resolveSplitPanes(expectSide);
    const targetInput = pane.kind === 'main' ? layout.mainInput : layout.sideInput;
    const paneRoot = pane.kind === 'main' ? layout.mainPaneRoot : layout.sidePaneRoot;
    const hadHost = Boolean(pane.shadow && pane.shadow.host && pane.shadow.host.isConnected);
    const host = ensurePaneHost(pane, targetInput);
    const model = normalize(payload);
    if (model.conversationId) pane.conversationId = model.conversationId;
    pane.lastPayload = model;
    pane.lastRevision = model.revision;

    if (host?.shadowRoot) {
      if (!hadHost) pane.lastRenderedRevision = '';
      if (!model.revision || pane.lastRenderedRevision !== model.revision) {
        pane.lastRenderedRevision = model.revision || '';
        const { turns, steps, toolMs, llmMs, ttft, hasChildren, currency } = model;
        const totalTokens = hasChildren ? model.teamTotalTokens : model.ownTotalTokens;
        const contextPct = model.contextWindow > 0 ? (model.contextUsed / model.contextWindow) * 100 : 0;
        const latestName = model.latest.modelDisplayName || model.latest.responseModel || model.latest.sentModel || '未识别模型';
        const q = host.shadowRoot;
        const sessionLabel = `${formatInteger(turns)} 轮 ${formatInteger(steps)} 步 · ${formatInteger(model.decodeTps)} tok/s`;
        const compactMoney = formatMoneyApprox(model.teamUsd, currency, false);
        const detailedMoney = formatMoneyApprox(model.teamUsd, currency, true);
        const shownCacheHit = hasChildren ? model.teamCacheHit : model.cacheHit;
        const tokenLabel = `${formatCompact(totalTokens)} tok · 缓存命中 ${percent(shownCacheHit)}${compactMoney ? ` · ${compactMoney}` : ''}`;
        const contextLabel = `${percent(contextPct)}`;
        q.querySelector('[data-field="session-label"]').textContent = sessionLabel;
        q.querySelector('[data-field="tokens-label"]').textContent = tokenLabel;
        q.querySelector('[data-field="context-label"]').textContent = contextLabel;
        q.querySelector('[data-field="context-ring"]').innerHTML = contextRing(contextPct);
        const sessionRows = [
          ['模型用时', formatDuration(llmMs)],
          ['工具调用用时', formatDuration(toolMs)],
          ['首 token 平均 (TTFT)', `${ttft.toFixed(2)} 秒`],
          ['输出速度', `${formatInteger(model.decodeTps)} tok/s`],
          ...(model.subagentCount > 0 ? [['子代理调用', `${formatInteger(model.subagentCount)} 个 (${formatInteger(model.subagentSteps)} 步)`]] : []),
          ...(model.sideQuestionCount > 0 ? [['侧边提问 (Side Q)', `${formatInteger(model.sideQuestionCount)} 个 (${formatInteger(model.sideQuestionSteps)} 步)`]] : []),
          ['当前模型', latestName]
        ];
        q.querySelector('[data-popover="session"]').innerHTML = `<div class="runtime-popover-header"><span>会话统计</span><strong>${esc(formatInteger(turns))} 轮 ${esc(formatInteger(steps))} 步</strong></div>${rows(sessionRows)}`;
        const ownDetailed = formatMoneyApprox(model.ownUsd, currency, true);
        const subDetailed = formatMoneyApprox(model.subagentUsd, currency, true);
        const sqDetailed = formatMoneyApprox(model.sideQuestionUsd, currency, true);
        const tokenHeaderTitle = hasChildren
          ? (model.subagentCount > 0 && model.sideQuestionCount > 0
              ? 'Token 用量 (含子代理/侧边提问)'
              : model.sideQuestionCount > 0
                ? 'Token 用量 (含侧边提问)'
                : 'Token 用量 (含子代理)')
          : 'Token 用量';
        const tokenRows = hasChildren
          ? [
              ['当前会话', `${formatCompact(model.ownTotalTokens)} tok${ownDetailed ? ` · ${ownDetailed}` : ''}`],
              ...(model.subagentCount > 0
                ? [[`子 Agent × ${formatInteger(model.subagentCount)}`, `${formatCompact(model.subagentTokens)} tok${subDetailed ? ` · ${subDetailed}` : ''}`]]
                : []),
              ...(model.sideQuestionCount > 0
                ? [[`Side Question × ${formatInteger(model.sideQuestionCount)}`, `${formatCompact(model.sideQuestionTokens)} tok${sqDetailed ? ` · ${sqDetailed}` : ''}`]]
                : []),
              ['缓存命中 (合计)', `${percent(model.teamCacheHit)}（主会话 ${percent(model.cacheHit)}）`],
              ['未缓存输入 (合计)', `${formatInteger(model.teamInput)} tok`],
              ['缓存读取 (合计)', `${formatInteger(model.teamCacheRead)} tok`],
              ['输出 (合计)', `${formatInteger(model.teamOutput)} tok`],
              ['估算总费用', detailedMoney || '暂不可用']
            ]
          : [
              ['缓存命中', percent(model.cacheHit)],
              ['未缓存输入', `${formatInteger(model.input)} tok`],
              ['缓存读取', `${formatInteger(model.cacheRead)} tok`],
              ['输出', `${formatInteger(model.output)} tok`],
              ['估算费用', detailedMoney || '暂不可用']
            ];
        q.querySelector('[data-popover="tokens"]').innerHTML = `<div class="runtime-popover-header"><span>${esc(tokenHeaderTitle)}</span><strong>${esc(formatInteger(totalTokens))} tok</strong></div>${rows(tokenRows)}`;
        q.querySelector('[data-popover="context"]').innerHTML = `<div class="runtime-popover-header"><span>上下文用量</span><strong>${esc(percent(contextPct))} · ~${esc(formatCompact(model.contextUsed))} / ${esc(formatCompact(model.contextWindow))}</strong></div>${contextBar(model, contextPct)}${bucketRows(model)}${model.contextEstimateNote ? '<div class="runtime-empty" style="font-size:11px">' + esc(model.contextEstimateNote) + '</div>' : ''}`;
        if (pane.showQuota) renderQuota(q, model);
        for (const popover of q.querySelectorAll('.runtime-popover:popover-open')) positionPopover(popover, popover.parentElement.querySelector('button'));
        for (const wrap of q.querySelectorAll('.runtime-pill-wrap')) {
          const button = wrap.querySelector('button');
          const k = wrap.dataset.key;
          button?.setAttribute('title', k === 'session' ? '会话统计' : k === 'tokens' ? 'Token 用量' : k === 'quota' ? '5h / 周额度反推' : '上下文用量');
        }
      }
    }

    if (paneRoot) injectReplyBadges(pane, model, paneRoot);
  }

  // MIT icons (database, gauge) — see vendor/LICENSE.dsh-icons.
  const svgIcon = (content) => '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke-width="1" aria-hidden="true">' + content + '</svg>';
  const DATABASE_ICON = svgIcon('<path d="M13.1967 5.1869C13.7232 4.77378 14.0003 4.30517 14.0001 3.82819C14.0003 3.3512 13.7232 2.88259 13.1967 2.46947C12.6702 2.05635 11.9128 1.71328 11.0006 1.47475C10.0885 1.23621 9.05371 1.11062 8.00039 1.1106C6.94707 1.11057 5.9123 1.23612 5.00009 1.47461C4.08742 1.71301 3.32948 2.05604 2.80249 2.46919C2.2755 2.88235 1.99805 3.35106 1.99805 3.82819C1.99805 4.30531 2.2755 4.77402 2.80249 5.18718C3.32948 5.60033 4.08742 5.94336 5.00009 6.18176C5.9123 6.42025 6.94707 6.5458 8.00039 6.54578C9.05371 6.54575 10.0885 6.42016 11.0006 6.18163C11.9128 5.94309 12.6702 5.60002 13.1967 5.1869Z" stroke="currentColor"/><path d="M2 3.80371V11.7848M14 3.80371V11.7848" stroke="currentColor"/><path d="M2 7.81396C2 8.60524 2.63214 9.36411 3.75736 9.92363C4.88258 10.4832 6.4087 10.7975 8 10.7975C9.5913 10.7975 11.1174 10.4832 12.2426 9.92363C13.3679 9.36411 14 8.60524 14 7.81396" stroke="currentColor"/><path d="M2 11.7847C2 12.6081 2.63214 13.3977 3.75736 13.98C4.88258 14.5622 6.4087 14.8893 8 14.8893C9.5913 14.8893 11.1174 14.5622 12.2426 13.98C13.3679 13.3977 14 12.6081 14 11.7847" stroke="currentColor"/>');
  const GAUGE_ICON = svgIcon('<path d="M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096" stroke="currentColor"/><path d="M8 8.49994L11.6114 4.88855" stroke="currentColor"/><path d="M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z" fill="currentColor"/>');
  const QUOTA_ICON = svgIcon('<circle cx="8" cy="8" r="6" stroke="currentColor"/><path d="M8 4.4V8L10.6 9.6" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>');
  const REFRESH_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.73"/><path d="M13.5 2.5v2.75h-2.75"/></svg>';

  async function triggerRpcQuotaRefresh() {
    if (state.stopped || state.quotaRefreshing) return;
    state.quotaRefreshing = true;
    state.quotaRefreshNote = '';
    if (state.main.shadow && state.main.lastPayload) renderQuota(state.main.shadow, state.main.lastPayload);
    try {
      const res = await fetch(`${API_BASE}/api/quota-refresh`, { method: 'POST' });
      const data = res.ok ? await res.json() : null;
      if (data?.quota) {
        state.localQuota = data.quota;
        if (state.main.lastPayload) state.main.lastPayload.quota = data.quota;
      }
      if (data && !data.ok) {
        state.quotaRefreshNote = data.fetched?.error || data.error || '刷新失败';
      }
    } catch {
      state.quotaRefreshNote = '连接侧栏服务失败';
    } finally {
      state.quotaRefreshing = false;
      if (state.main.shadow && state.main.lastPayload) renderQuota(state.main.shadow, state.main.lastPayload);
    }
  }

  function renderQuotaWindowHtml(title, win, popoverStyle, currency) {
    const vm = QV.buildQuotaWindowModel(title, win, { popoverStyle, currency, lang: 'zh' });
    if (!vm.sampled) {
      return `<div class="runtime-row"><span>${esc(vm.title)}</span><strong>${esc(vm.unsampledText)}</strong></div>`;
    }
    if (vm.isIdle) {
      return `
        <div class="runtime-row"><span>${esc(vm.title)}</span><strong>${esc(vm.headerRight)}</strong></div>
        <div class="runtime-quota-bar"><i class="${vm.barClass}" style="width:${vm.leftPct}%"></i></div>
        <div class="runtime-quota-rows">
          <div class="runtime-quota-inline">
            <span class="runtime-quota-inline-l">${esc(vm.idleLeft)}</span>
            <span class="runtime-quota-inline-sep" aria-hidden="true"></span>
            <span class="runtime-quota-inline-r">${esc(vm.idleRight)}</span>
          </div>
        </div>
      `;
    }
    let metricsHtml = '';
    if (vm.popoverStyle === 'inline') {
      const leftInner = vm.hasCalls
        ? `${esc(vm.spendShortTag)} <b>${esc(vm.spendCompactVal)}</b><span class="dim">${esc(vm.spendCompactMeta)}</span>`
        : esc(vm.idleLeft);
      let rightInner = esc(vm.idleRight);
      if (vm.estMode === 'estimated') {
        rightInner = `${esc(vm.estShortTag)} <b>${esc(vm.estCompactVal)}</b><span class="dim">${esc(vm.estRelErr)}</span><span class="runtime-quota-conf ${vm.estBadgeCls}">${esc(vm.estBadgeText)}</span>`;
      } else if (vm.estMode === 'lower_bound') {
        rightInner = `${esc(vm.estShortTag)} <b>${esc(vm.estCompactVal)}</b><span class="runtime-quota-conf ${vm.estBadgeCls}">${esc(vm.estBadgeText)}</span>`;
      }
      metricsHtml = `
        <div class="runtime-quota-inline">
          <span class="runtime-quota-inline-l" title="${esc(vm.spendTip)}">${leftInner}</span>
          <span class="runtime-quota-inline-sep" aria-hidden="true"></span>
          <span class="runtime-quota-inline-r" title="${esc(vm.estTip)}">${rightInner}</span>
        </div>
      `;
    } else {
      const gridCls = vm.popoverStyle === 'grid_box' ? 'runtime-quota-grid is-boxed' : 'runtime-quota-grid';
      const rightTopHtml = vm.estMode === 'pending'
        ? `<span class="runtime-quota-cell-val is-dim">${esc(vm.estTopVal)}</span>`
        : `<span class="runtime-quota-cell-val">${esc(vm.estTopVal)}<span class="runtime-quota-conf ${vm.estBadgeCls}">${esc(vm.estBadgeText)}</span></span>`;
      metricsHtml = `
        <div class="${gridCls}">
          <div class="runtime-quota-cell" title="${esc(vm.spendTip)}">
            <div class="runtime-quota-cell-top"><span>${esc(vm.spendLabel)}</span><span class="runtime-quota-cell-val">${esc(vm.spendTopVal)}</span></div>
            <div class="runtime-quota-cell-bot">${esc(vm.spendBot)}</div>
          </div>
          <span class="runtime-quota-grid-sep" aria-hidden="true"></span>
          <div class="runtime-quota-cell" title="${esc(vm.estTip)}">
            <div class="runtime-quota-cell-top"><span>${esc(vm.estLabel)}</span>${rightTopHtml}</div>
            <div class="runtime-quota-cell-bot">${esc(vm.estBot)}</div>
          </div>
        </div>
      `;
    }
    const dep = vm.depletion;
    const depHtml = `<div class="runtime-quota-sub"${dep.tooltip ? ` title="${esc(dep.tooltip)}"` : ''}><span>${esc(dep.label)}</span><strong>${dep.text ? esc(dep.text) : ''}${dep.badgeText ? `<span class="runtime-quota-conf ${dep.badgeCls}">${esc(dep.badgeText)}</span>` : ''}</strong></div>`;
    return `
      <div class="runtime-row"><span>${esc(vm.title)}</span><strong>${esc(vm.headerRight)}</strong></div>
      <div class="runtime-quota-bar"><i class="${vm.barClass}" style="width:${vm.leftPct}%"></i></div>
      <div class="runtime-quota-rows">${metricsHtml}${depHtml}</div>
    `;
  }

  function renderQuota(q, model) {
    const wrapEl = q.querySelector('.runtime-pill-wrap[data-key="quota"]');
    const labelEl = q.querySelector('[data-field="quota-label"]');
    const popEl = q.querySelector('[data-popover="quota"]');
    if (!labelEl || !popEl) return;

    const quotaBar = model.quotaBar || state.localQuotaBar || null;
    const isEnabled = quotaBar?.enabled !== false;
    if (wrapEl) {
      wrapEl.style.display = isEnabled ? '' : 'none';
      if (!isEnabled && popEl.matches(':popover-open')) {
        try { popEl.hidePopover(); } catch {}
      }
    }

    const quota = model.quota || state.localQuota || null;
    const refreshBtn = `<button type="button" class="runtime-quota-refresh${state.quotaRefreshing ? ' is-spinning' : ''}" data-action="quota-refresh" title="${state.quotaRefreshing ? '正在刷新…' : '立即刷新'}" aria-label="立即刷新"${state.quotaRefreshing ? ' disabled' : ''}>${REFRESH_ICON}</button>`;

    if (!QV) {
      const g5 = quota?.pools?.gemini?.fiveHour;
      labelEl.textContent = g5?.sampled ? `5h ${Math.round(number(g5.latest?.leftPct, 100))}%` : '额度推算';
      popEl.innerHTML = `<div class="runtime-empty" style="padding-top:0">插件已更新，请重启一次 Antigravity 启用完整额度浮层。</div><div class="runtime-quota-foot"><span>等待重启加载器</span>${refreshBtn}</div>`;
      return;
    }

    if (!quota || !quota.hasSamples) {
      labelEl.textContent = state.quotaRefreshing ? '刷新中…' : '额度推算';
      const emptyFoot = QV.buildQuotaFooterText(null, { refreshing: state.quotaRefreshing, refreshNote: state.quotaRefreshNote, lang: 'zh' });
      popEl.innerHTML = `<div class="runtime-empty" style="padding-top:0">正在等待首次额度读取，结合本地调用记录自动反推 5h 与周总额度。</div><div class="runtime-quota-foot"><span>${esc(emptyFoot)}</span>${refreshBtn}</div>`;
      return;
    }

    const activePoolKey = QV.detectActiveQuotaPool(model.latest);
    const activePool = quota.pools?.[activePoolKey] || quota.pools?.gemini;
    const otherPoolKey = activePoolKey === 'gemini' ? 'claude_gpt' : 'gemini';
    const otherPool = quota.pools?.[otherPoolKey];

    labelEl.textContent = QV.formatQuotaPillLabel(quota, quotaBar, activePoolKey, model.currency, 'zh');

    const popoverStyle = QV.normalizeQuotaBar(quotaBar).popoverStyle;
    const renderPoolSection = (pool, isActive) => {
      if (!pool || (!pool.fiveHour?.sampled && !pool.weekly?.sampled)) return '';
      return `<div class="runtime-quota-section">
        <div class="runtime-quota-pool-title"><span>${esc(pool.label || 'Pool')}</span>${isActive ? '<span class="runtime-quota-badge">当前模型池</span>' : ''}</div>
        ${renderQuotaWindowHtml('5h 额度', pool.fiveHour, popoverStyle, model.currency)}
        ${renderQuotaWindowHtml('周额度', pool.weekly, popoverStyle, model.currency)}
      </div>`;
    };

    const footNote = QV.buildQuotaFooterText(quota, {
      refreshing: state.quotaRefreshing,
      refreshNote: state.quotaRefreshNote,
      lang: 'zh'
    });
    popEl.innerHTML =
      renderPoolSection(activePool, true) +
      renderPoolSection(otherPool, false) +
      `<div class="runtime-quota-foot"><span title="${esc(footNote)}">${esc(footNote)}</span>${refreshBtn}</div>`;
  }

  function contextRing(pct) {
    const circumference = 2 * Math.PI * 5.5;
    const dash = (circumference * Math.max(0, Math.min(100, Number(pct) || 0))) / 100;
    return '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5.5" stroke="var(--border,#444)" stroke-width="2"/><circle data-progress-arc cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + circumference + '" transform="rotate(-90 7 7)"/></svg>';
  }

  function findActionRow(response) {
    const matchIn = (container) => {
      if (!container) return null;
      const good = container.querySelector('button[aria-label="Good response"]');
      const bad = container.querySelector('button[aria-label="Bad response"]');
      const copy = container.querySelector('button[aria-label="Copy"]');
      if (!copy || !good || !bad) return null;
      if (response.contains(good) || !(response.compareDocumentPosition(good) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
      for (let row = good.parentElement; row && container.contains(row); row = row.parentElement) {
        const css = getComputedStyle(row);
        if (row.contains(bad) && row.contains(copy) && css.display.includes('flex') && css.flexDirection === 'row') {
          return row;
        }
      }
      return null;
    };
    // 1. Following siblings of response (stop at next agent-response)
    for (let sib = response.nextElementSibling; sib; sib = sib.nextElementSibling) {
      if (sib.matches?.('[data-testid="agent-response"]') || sib.querySelector?.('[data-testid="agent-response"]')) break;
      const hit = matchIn(sib);
      if (hit) return hit;
    }
    // 2. Following siblings of parent wrapper (if response is inside a wrapper div)
    let cur = response.parentElement;
    for (let depth = 0; depth < 3 && cur; depth++, cur = cur.parentElement) {
      for (let sib = cur.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (sib.matches?.('[data-testid="agent-response"]') || sib.querySelector?.('[data-testid="agent-response"]')) break;
        const hit = matchIn(sib);
        if (hit) return hit;
      }
      // Also check within cur itself only if cur owns strictly this single agent-response
      const owned = cur.querySelectorAll('[data-testid="agent-response"]');
      if (owned.length === 1 && owned[0] === response) {
        const hit = matchIn(cur);
        if (hit) return hit;
      } else if (owned.length > 1) {
        break;
      }
    }
    return null;
  }

  function normalizeAnswerKey(text) {
    return String(text || '').replace(/[`*_#>~()[\]\s]+/g, '').slice(0, 64);
  }

  function answerKeysMatch(domKey, ansKey) {
    if (!domKey || !ansKey) return false;
    if (domKey === ansKey) return true;
    const minLen = Math.min(domKey.length, ansKey.length);
    if (minLen >= 12 && (domKey.startsWith(ansKey.slice(0, minLen)) || ansKey.startsWith(domKey.slice(0, minLen)))) return true;
    if (minLen >= 20 && (domKey.includes(ansKey.slice(0, 20)) || ansKey.includes(domKey.slice(0, 20)))) return true;
    return false;
  }

  function resolveResponseTurns(responses, turnAnswers, totalTurns) {
    const resolved = new Array(responses.length).fill(null);
    const ansList = Array.isArray(turnAnswers) ? turnAnswers : [];
    const domKeys = responses.map((el) => normalizeAnswerKey(el.textContent));

    if (ansList.length > 0) {
      let cursor = 0;
      for (let i = 0; i < responses.length; i++) {
        const dk = domKeys[i];
        if (!dk) continue;
        let hit = -1;
        for (let j = cursor; j < ansList.length; j++) {
          if (answerKeysMatch(dk, ansList[j]?.key)) { hit = j; break; }
        }
        if (hit < 0 && cursor > 0) {
          for (let j = 0; j < cursor; j++) {
            if (answerKeysMatch(dk, ansList[j]?.key)) { hit = j; break; }
          }
        }
        if (hit >= 0) {
          resolved[i] = Number(ansList[hit].turn) || null;
          cursor = Math.max(cursor, hit + 1);
        }
      }
    }

    for (let i = 0; i < responses.length; i++) {
      if (responses[i].parentElement?.dataset?.turnContent === 'latest' && totalTurns > 0) {
        resolved[i] = totalTurns;
      }
    }

    if (ansList.length === responses.length && ansList.length > 0) {
      for (let i = 0; i < responses.length; i++) {
        if (!resolved[i]) resolved[i] = Number(ansList[i]?.turn) || null;
      }
    } else if (responses.length === totalTurns && totalTurns > 0) {
      for (let i = 0; i < responses.length; i++) {
        if (!resolved[i]) resolved[i] = i + 1;
      }
    } else if (totalTurns > 0) {
      // Fill any unmatched slots using nearest matched neighbor or tail alignment
      for (let i = 0; i < responses.length; i++) {
        if (resolved[i]) continue;
        let guess = null;
        for (let l = i - 1; l >= 0; l--) {
          if (resolved[l]) { guess = Math.min(totalTurns, resolved[l] + (i - l)); break; }
        }
        if (!guess) {
          for (let r = i + 1; r < responses.length; r++) {
            if (resolved[r]) { guess = Math.max(1, resolved[r] - (r - i)); break; }
          }
        }
        if (!guess) guess = Math.max(1, Math.min(totalTurns, totalTurns - (responses.length - 1 - i)));
        resolved[i] = guess;
      }
    }
    return resolved;
  }

  function injectReplyBadges(pane, model, paneRoot) {
    if (!paneRoot || typeof paneRoot.querySelectorAll !== 'function') return;
    const responses = [...paneRoot.querySelectorAll('[data-testid="agent-response"]')];
    if (!responses.length) return;
    const trends = model.analytics.trends || [];
    const totalTurns = Number(model.analytics.sessionStats?.turns || 0);
    const byIndex = new Map(trends.map((t) => [Number(t.idx) - 1, t]));
    const recordsByTurn = new Map();
    for (const inv of (model.invocations || [])) {
      const t = byIndex.get(Number(inv.idx))?.turn;
      if (!t) continue;
      let list = recordsByTurn.get(t);
      if (!list) { list = []; recordsByTurn.set(t, list); }
      list.push(inv);
    }
    const resolvedTurns = resolveResponseTurns(responses, model.analytics.turnAnswers, totalTurns);
    for (const [responseIndex, target] of responses.entries()) {
      let row = target._agyActionRow;
      if (!row || !row.isConnected) {
        row = findActionRow(target);
        if (row) target._agyActionRow = row;
      }
      if (!row) continue;
      for (const strayFork of row.querySelectorAll('[data-agy-runtime-fork]')) strayFork.remove();
      const turn = resolvedTurns[responseIndex];
      if (!turn) continue;
      const records = recordsByTurn.get(turn) || [];
      if (!records.length) continue;
      const sum = (key) => records.reduce((n, inv) => n + Number(inv[key] || 0), 0);
      const input = sum('inputTokens'), cache = sum('cacheReadTokens');
      const output = sum('outputTokens'), thinking = sum('thinkingOutputTokens');
      const total = input + cache + output;
      const hit = input + cache ? (cache / (input + cache)) * 100 : 0;
      let host = row.querySelector('[data-agy-runtime-turn-usage]');
      if (!host) {
        host = document.createElement('span');
        host.setAttribute('data-agy-runtime-turn-usage', String(turn));
        host.dataset.agyPane = pane.kind;
        row.appendChild(host);
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = '<style>' + STYLE + ':host{display:inline-flex;width:auto;flex:0 0 auto;height:24px;margin-left:2px;contain:none;font-size:12px}.runtime-pill{border:0;background:transparent;padding:0 5px;height:24px;gap:5px;max-width:none;color:var(--secondary-foreground,var(--muted-foreground,#aaa))}.runtime-pill:hover,.runtime-pill[aria-expanded=true]{background:var(--muted,rgba(128,128,128,.13))}.runtime-popover{width:min(520px,calc(100vw - 24px));padding:18px 20px;border-radius:14px}.runtime-row{font-size:14px;align-items:baseline}.runtime-row strong{max-width:74%;overflow-wrap:anywhere;white-space:normal}.runtime-popover-header{font-size:15px}.runtime-popover-header>span{display:flex;align-items:center;gap:8px}</style><span class="runtime-pill-wrap"><button type="button" class="runtime-pill" aria-label="本轮用量" aria-expanded="false">' + DATABASE_ICON + '<span class="runtime-label"></span></button><div popover="manual" class="runtime-popover"></div></span>';
        bindPopover(shadow.querySelector('.runtime-pill-wrap'));
      } else {
        host.dataset.agyPane = pane.kind;
      }
      const boundKey = `${pane.kind}:${pane.conversationId || ''}:${model.revision || ''}:${turn}:${total}:${records.length}`;
      if (host.dataset.agyBoundKey !== boundKey) {
        host.dataset.agyBoundKey = boundKey;
        const providerLabel = (value) => value === 'API_PROVIDER_GOOGLE_GEMINI' ? 'Google Gemini' : String(value || '').replace(/^API_PROVIDER_/, '').replaceAll('_', ' ');
        const providers = [...new Set(records.map((inv) => providerLabel(inv.apiProvider)).filter(Boolean))].join(' / ');
        const models = [...new Set(records.map((inv) => inv.responseModelFull || inv.sentModel || inv.responseModel || inv.modelDisplayName).filter(Boolean))].join(' / ');
        const q = host.shadowRoot;
        q.querySelector('.runtime-label').textContent = '用量 ' + formatCompact(total) + ' tok';
        q.querySelector('.runtime-popover').innerHTML = '<div class="runtime-popover-header"><span>' + DATABASE_ICON + '第 ' + esc(turn) + ' 轮 · 本轮用量</span><strong>' + esc(formatInteger(total)) + ' tok</strong></div>' + rows([
          ['提供方 / 模型', (providers ? providers + ' / ' : '') + models],
          ['缓存命中', hit.toFixed(1) + '%'],
          ['未缓存输入', formatInteger(input) + ' tok'],
          ['缓存读取', formatInteger(cache) + ' tok'],
          ['输出', formatInteger(output) + ' tok' + (thinking ? '（其中推理 ' + formatInteger(thinking) + ' tok）' : '')]
        ]);
        const popup = q.querySelector('.runtime-popover');
        if (popup.matches(':popover-open')) positionPopover(popup, q.querySelector('button'));
      }
    }
  }

  // ── Top-Right Mutually-Exclusive Mini Context Panel (dsh-context ContextSection + Antigravity native theme) ──
  const MINI_PANEL_STYLE = `
    :host {
      all: initial;
      position: fixed;
      z-index: 35;
      font-family: var(--font-sans, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif);
      color: var(--foreground, #ececec);
      font-size: 12.5px;
      line-height: 1.4;
      pointer-events: auto;
    }
    * { box-sizing: border-box; }
    .mp-card {
      position: relative;
      width: 320px;
      max-width: calc(100vw - 24px);
      border-radius: 14px;
      border: 1px solid var(--card-border, var(--border, rgba(255, 255, 255, 0.10)));
      background: var(--popover, var(--card, #1e1e1e));
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.46), 0 1px 3px rgba(0, 0, 0, 0.28);
      padding: 15px 16px 13px;
      display: flex;
      flex-direction: column;
      user-select: none;
      animation: mp-in 120ms cubic-bezier(0.2, 0, 0, 1);
    }
    :host([data-theme="light"]) .mp-card {
      background: var(--popover, var(--card, #ffffff));
      border-color: var(--card-border, var(--border, rgba(15, 23, 42, 0.12)));
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.08);
    }
    @keyframes mp-in {
      from { opacity: 0; transform: translateY(-4px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .mp-sec-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--muted-foreground, #9a9a9a);
      margin-bottom: 8px;
      line-height: 1.25;
    }
    .mp-env-row {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      font-size: 13px;
      line-height: 1.35;
    }
    .mp-env-ico {
      flex: none;
      color: var(--muted-foreground, #9a9a9a);
      display: inline-flex;
      align-items: center;
    }
    .mp-env-name {
      font-weight: 600;
      color: var(--foreground, #ececec);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 0 1 auto;
    }
    .mp-env-parent {
      color: var(--muted-foreground, #9a9a9a);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1 1 auto;
      min-width: 0;
      font-size: 12.5px;
    }
    .mp-divider {
      height: 1px;
      background: var(--border, rgba(255, 255, 255, 0.08));
      margin: 13px -16px 12px;
    }
    .mp-ctx-wrap {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .mp-head-btn {
      display: flex;
      align-items: baseline;
      gap: 5px;
      width: calc(100% + 8px);
      margin: 0 -4px 8px;
      padding: 2px 4px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 140ms ease;
    }
    .mp-head-btn:hover { background: var(--muted, rgba(255, 255, 255, 0.07)); }
    .mp-fig {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--muted-foreground, #9a9a9a);
      font-size: 12.5px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mp-fig b {
      color: var(--foreground, #ececec);
      font-size: 13.5px;
      font-weight: 650;
    }
    .mp-pct {
      flex: none;
      color: var(--foreground, #ececec);
      font-size: 13px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
    .mp-arrow {
      flex: none;
      align-self: center;
      color: var(--muted-foreground, #8e8e8e);
      display: inline-flex;
    }
    .mp-head-btn:hover .mp-arrow, .mp-sub-btn:hover .mp-arrow { color: var(--foreground, #ececec); }
    .mp-body {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .mp-body[data-folded="true"] { display: none; }
    .mp-bar-wrap { position: relative; }
    .mp-bar {
      position: relative;
      display: flex;
      align-items: stretch;
      width: 100%;
      height: 10px;
      border-radius: 5px;
      overflow: hidden;
      background: color-mix(in srgb, #737373 30%, transparent);
    }
    :host([data-theme="light"]) .mp-bar {
      background: color-mix(in srgb, #737373 18%, transparent);
    }
    .mp-bar-seg {
      height: 100%;
      min-width: 1px;
      transition: filter 120ms ease;
      cursor: default;
    }
    .mp-bar-seg:hover { filter: brightness(1.16); }
    .mp-bar-reserve {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      pointer-events: none;
      background: repeating-linear-gradient(
        45deg,
        rgba(245, 158, 11, 0.24) 0px,
        rgba(245, 158, 11, 0.24) 5px,
        transparent 5px,
        transparent 10px
      );
    }
    .mp-sub-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      width: calc(100% + 8px);
      margin: 10px -4px 6px;
      padding: 2px 4px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted-foreground, #9a9a9a);
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .mp-sub-btn:hover { background: var(--muted, rgba(255, 255, 255, 0.07)); color: var(--foreground, #ececec); }
    .mp-sub-right {
      margin-left: auto;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      color: var(--muted-foreground, #9a9a9a);
    }
    .mp-chart-wrap {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .mp-flags {
      position: relative;
      height: 16px;
      margin-bottom: 1px;
    }
    .mp-flag {
      position: absolute;
      top: 0;
      left: clamp(8px, var(--mp-fx, 50%), calc(100% - 8px));
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 15px;
      height: 15px;
      border-radius: 4px;
      border: 1px solid var(--mp-fc, #f97316);
      background: color-mix(in srgb, var(--mp-fc, #f97316) 15%, transparent);
      color: var(--mp-fc, #f97316);
      padding: 0;
      cursor: pointer;
    }
    .mp-flag:hover { filter: brightness(1.18); }
    .mp-plot {
      display: grid;
      grid-template-columns: repeat(20, minmax(0, 1fr));
      gap: 1px;
      height: 52px;
      border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.09));
    }
    .mp-lane {
      grid-row: 1;
      background: color-mix(in srgb, var(--muted-foreground, #9a9a9a) 10%, transparent);
      border-radius: 3px 3px 1px 1px;
      pointer-events: none;
    }
    .mp-col {
      grid-row: 1;
      position: relative;
      display: flex;
      align-items: flex-end;
      width: 100%;
      height: 100%;
      padding: 0;
      border: 0;
      border-radius: 3px 3px 1px 1px;
      background: transparent;
      cursor: pointer;
    }
    .mp-col:hover, .mp-col.is-active {
      background: var(--muted, rgba(255, 255, 255, 0.10));
    }
    .mp-stack {
      display: flex;
      flex-direction: column-reverse;
      width: 100%;
      min-height: 2px;
      overflow: hidden;
      border-radius: 2px 2px 0 0;
    }
    .mp-seg {
      flex: 1 1 0;
      min-height: 0;
    }
    .mp-down {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      border-radius: 1px;
      background: #ef4444;
    }
    .mp-side-tip {
      display: none;
      position: absolute;
      right: calc(100% + 10px);
      top: 0;
      width: 292px;
      max-width: calc(100vw - 360px);
      z-index: 20;
      padding: 12px 14px 11px;
      border-radius: 12px;
      border: 1px solid var(--card-border, var(--border, rgba(255, 255, 255, 0.12)));
      background: var(--popover, var(--card, #1e1e1e));
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52), 0 1px 3px rgba(0, 0, 0, 0.28);
      font-size: 12px;
      line-height: 1.45;
      pointer-events: none;
    }
    :host([data-theme="light"]) .mp-side-tip {
      background: var(--popover, #ffffff);
      border-color: var(--card-border, var(--border, rgba(15, 23, 42, 0.14)));
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
    }
    .mp-side-tip.is-shown { display: block; }
    .mp-tip-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      font-size: 13px;
      font-weight: 650;
      color: var(--foreground, #ececec);
    }
    .mp-tip-sub-count {
      font-size: 12px;
      font-weight: 500;
      color: var(--muted-foreground, #9a9a9a);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .mp-tip-sub-count b { color: var(--foreground, #ececec); font-weight: 650; }
    .mp-tip-delta { font-size: 12.5px; font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mp-tip-delta.up { color: #22c55e; }
    .mp-tip-delta.down { color: #ef4444; }
    .mp-tip-sep {
      height: 1px;
      background: var(--border, rgba(255, 255, 255, 0.08));
      margin: 8px 0;
    }
    .mp-tip-rows {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .mp-tip-row {
      display: flex;
      align-items: center;
      gap: 7px;
      color: var(--muted-foreground, #b0b0b0);
      font-size: 12px;
      line-height: 1.45;
      min-width: 0;
    }
    .mp-tip-dot {
      width: 7px;
      height: 7px;
      border-radius: 2px;
      flex: none;
    }
    .mp-tip-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--foreground, #e5e5e5);
    }
    .mp-tip-val {
      margin-left: auto;
      flex: none;
      font-variant-numeric: tabular-nums;
      color: var(--foreground, #ececec);
      font-weight: 600;
      white-space: nowrap;
    }
    .mp-tip-brief-row {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      font-size: 11.5px;
      line-height: 1.45;
      min-width: 0;
    }
    .mp-tip-brief-row .mp-tip-dot { margin-top: 5px; }
    .mp-tip-brief-tag {
      flex: none;
      min-width: 34px;
      color: var(--foreground, #dcdcdc);
      font-weight: 600;
    }
    .mp-tip-brief-txt {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--muted-foreground, #9e9e9e);
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      word-break: break-word;
    }
    .mp-tip-foot {
      margin-top: 9px;
      padding-top: 8px;
      border-top: 1px solid var(--border, rgba(255, 255, 255, 0.08));
      text-align: right;
      font-size: 11.5px;
      color: var(--muted-foreground, #9a9a9a);
    }
    .mp-foot-link {
      appearance: none;
      border: 0;
      padding: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .mp-foot-link:hover, .mp-foot-link.is-active {
      color: var(--foreground, #ececec);
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .mp-foot {
      position: relative;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 2px 0;
      margin-top: 9px;
      padding-right: 26px;
      min-height: 20px;
      font-size: 11.5px;
      color: var(--muted-foreground, #9a9a9a);
    }
    .mp-foot b {
      color: var(--foreground, #ececec);
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .mp-sep { padding: 0 4px; opacity: 0.7; }
    .mp-fold {
      position: absolute;
      right: -2px;
      top: 50%;
      transform: translateY(-50%);
      width: 24px;
      height: 24px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted-foreground, #9a9a9a);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .mp-fold:hover { background: var(--muted, rgba(255, 255, 255, 0.08)); color: var(--foreground, #ececec); }
    .mp-fold svg { transition: transform 160ms ease; }
    .mp-fold[aria-expanded="false"] svg { transform: rotate(180deg); }
    .mp-empty {
      color: var(--muted-foreground, #9a9a9a);
      font-size: 12px;
      padding: 6px 0;
    }
  `;

  const TOPBAR_BTN_STYLE = `
    :host {
      all: initial;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      flex: 0 0 auto;
      margin: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      font-family: var(--font-sans, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
    }
    .tb-btn {
      width: var(--agy-tb-size, 28px);
      height: var(--agy-tb-size, 28px);
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--muted-foreground, #b0b0b0);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      position: relative;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      transition: background-color 140ms ease, color 140ms ease;
    }
    .tb-btn:hover {
      background: var(--muted, rgba(255, 255, 255, 0.09));
      color: var(--foreground, #ececec);
    }
    .tb-btn[data-open="true"] {
      background: var(--muted, rgba(255, 255, 255, 0.14));
      color: var(--foreground, #ffffff);
    }
    :host([data-theme="light"]) .tb-btn[data-open="true"] {
      background: var(--muted, rgba(15, 23, 42, 0.10));
      color: var(--foreground, #111827);
    }
    .tb-tip {
      position: fixed;
      z-index: 2147483645;
      pointer-events: none;
      opacity: 0;
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid var(--card-border, var(--border, rgba(255, 255, 255, 0.12)));
      background: var(--popover, var(--card, #242424));
      color: var(--foreground, #ececec);
      font-size: 12px;
      white-space: nowrap;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
      transition: opacity 110ms ease;
    }
    .tb-tip.show { opacity: 1; }
  `;

  function detectPageLightTheme() {
    try {
      const bg = getComputedStyle(document.body).backgroundColor || '';
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum > 140;
      }
    } catch {}
    return document.documentElement.classList.contains('light');
  }

  function findNativeOverviewButton() {
    const isTopRight = (el) => {
      if (!el || !el.isConnected) return false;
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.width <= 48 && r.height >= 16 && r.height <= 48 && r.top >= 0 && r.top <= 72 && r.right > window.innerWidth * 0.45;
    };
    const direct = document.querySelectorAll('button[aria-label*="Overview" i], button[title*="Overview" i], button[data-testid*="overview" i]');
    for (const btn of direct) {
      if (isTopRight(btn)) return btn;
    }
    // Fallback: locate the "Open IDE" button in the top-right titlebar and pick the first icon button right after it
    let openIdeBtn = null;
    for (const btn of document.querySelectorAll('button')) {
      const txt = (btn.textContent || '').trim();
      if (/^Open\s+IDE\b/i.test(txt)) {
        const r = btn.getBoundingClientRect();
        if (r.top >= 0 && r.top <= 72 && r.width > 40) { openIdeBtn = btn; break; }
      }
    }
    if (openIdeBtn) {
      const r0 = openIdeBtn.getBoundingClientRect();
      let header = openIdeBtn.parentElement;
      for (let d = 0; d < 4 && header; d++, header = header.parentElement) {
        const cands = [...header.querySelectorAll('button')]
          .filter(b => b !== openIdeBtn && isTopRight(b) && b.getBoundingClientRect().left >= r0.right - 2)
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        if (cands.length > 0) return cands[0];
      }
    }
    return null;
  }

  function findOverviewCard(ignoreOpacity = false) {
    const vw = window.innerWidth;
    let best = null;
    let bestArea = Infinity;
    for (const el of document.querySelectorAll('div, section, aside')) {
      if (el.id === MINI_PANEL_ID || el.id === TOPBAR_BTN_ID) continue;
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) continue;
      if (el.childElementCount < 2 || el.childElementCount > 14) continue;
      if (!isElementVisible(el, ignoreOpacity)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 190 || r.width > 440 || r.height < 120 || r.height > 780) continue;
      if (r.top < 24 || r.top > 120 || r.right < vw - 90) continue;
      const txt = el.textContent || '';
      const isOverviewRoot = txt.includes('Overview') && (txt.includes('Review') || txt.includes('Files')) && (txt.includes('Terminal') || txt.includes('Plugins'));
      const isPluginsView = txt.includes('Plugins') && /AGY\s*Context/i.test(txt);
      if (isOverviewRoot || isPluginsView) {
        const area = r.width * r.height;
        if (area < bestArea) {
          bestArea = area;
          best = el;
        }
      }
    }
    return best;
  }

  function isNativeOverviewOpen(overviewBtn) {
    if (overviewBtn && overviewBtn.isConnected) {
      if (
        overviewBtn.getAttribute('aria-pressed') === 'true' ||
        overviewBtn.getAttribute('aria-expanded') === 'true' ||
        overviewBtn.getAttribute('data-state') === 'open' ||
        overviewBtn.dataset?.active === 'true'
      ) {
        return true;
      }
    }
    return Boolean(findOverviewCard());
  }

  function milestoneIconSvg(kind) {
    if (kind === 'skill') {
      return '<svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.5l1.6 4.9L14.5 8l-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6L8 1.5z"/></svg>';
    }
    if (kind === 'compaction' || kind === 'prune') {
      return '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 4h10M5 8h6M7 12h2"/></svg>';
    }
    if (kind === 'agent') {
      return '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="4.5" width="10" height="8" rx="2"/><path d="M8 2v2.5M6 8.5h.01M10 8.5h.01"/></svg>';
    }
    return '<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3 5h10M10 2.5L13 5l-3 2.5M13 11H3M6 8.5L3 11l3 2.5"/></svg>';
  }

  function fmtMiniTok(n) {
    const v = Math.abs(Number(n) || 0);
    if (v >= 1e6) return (v / 1e6).toFixed(1) + 'm';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k';
    return String(Math.round(v));
  }

  function fmtSignedMiniTok(n) {
    const num = Number(n) || 0;
    if (num > 0) return '+' + fmtMiniTok(num);
    if (num < 0) return '-' + fmtMiniTok(num);
    return '0';
  }

  function isElementVisible(el, ignoreOpacity = false) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[data-state="closed"], [aria-hidden="true"], [inert]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (ignoreOpacity && cs.pointerEvents === 'none') return false;
      if (!ignoreOpacity && !state.cloakingOverview && Number(cs.opacity) <= 0.05) return false;
    } catch {}
    return true;
  }

  function resolveClickableRow(el) {
    if (!el) return null;
    const interactive = el.closest('button, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="button"], [role="tab"], a, [tabindex]');
    if (interactive && !interactive.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) {
      const ir = interactive.getBoundingClientRect();
      if (ir.width >= 36 && ir.height >= 16 && ir.height <= 68) return interactive;
    }
    let cur = el;
    for (let d = 0; d < 4 && cur && cur !== document.body; d++, cur = cur.parentElement) {
      if (cur.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) return null;
      const r = cur.getBoundingClientRect();
      if (r.height > 68) break;
      try {
        if (getComputedStyle(cur).cursor === 'pointer' && r.width >= 40 && r.height >= 20) return cur;
      } catch {}
    }
    return el;
  }

  function findMenuItemByMatcher(root, matcher, opts = {}) {
    const scope = root || document;
    const minRight = opts.minRight ?? 0;
    const maxHeight = opts.maxHeight ?? 68;
    const selector = opts.selector || 'button, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="button"], a, [tabindex], span, div';
    const candidates = [];
    const seen = new Set();
    const nodes = scope.querySelectorAll(selector);
    for (const el of nodes) {
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}, #${HOST_ID}, #${SIDE_HOST_ID}`)) continue;
      if (!isElementVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 36 || r.height < 14 || r.height > maxHeight || r.top < 20 || r.right < minRight) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const aria = (el.getAttribute('aria-label') || '').trim();
      if (!matcher(txt, aria, el)) continue;
      const target = resolveClickableRow(el);
      if (!target || seen.has(target)) continue;
      const tr = target.getBoundingClientRect();
      if (tr.height > maxHeight || tr.width < 36) continue;
      seen.add(target);
      const isNativeInteractive = target.matches('button, [role="menuitem"], [role="menuitemcheckbox"], [role="option"], [role="button"], a');
      candidates.push({ el: target, score: (isNativeInteractive ? 1000 : 0) - tr.width * tr.height / 1000 });
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.el || null;
  }

  function findOverviewPluginsItem() {
    const card = findOverviewCard();
    const matcher = (txt, aria) => {
      const s = txt || aria;
      if (!s || s.length > 36) return false;
      if (/Review|Files|Terminal/i.test(s)) return false;
      return /^Plugins(?:\s*\d+)?\s*[>›]?$/i.test(s) || /^插件(?:\s*\d+)?\s*[>›]?$/.test(s);
    };
    const sel = 'button, [role="menuitem"], [role="option"], [role="button"]';
    if (card) {
      const inCard = findMenuItemByMatcher(card, matcher, { minRight: window.innerWidth * 0.35, selector: sel });
      if (inCard) return inCard;
    }
    return findMenuItemByMatcher(document, matcher, { minRight: window.innerWidth * 0.4, selector: sel });
  }

  function findPluginsSubmenuAgyItem() {
    const card = findOverviewCard();
    const matcher = (txt, aria, el) => {
      const s = txt || aria;
      if (!s || s.length > 48) return false;
      if (/Toggle Context Panel|Overview|Review|Terminal/i.test(s)) return false;
      // Must start with AGY Context (or agy-model-inspector) so chat prose can never match
      if (!(/^AGY\s*Context(?:\s*面板)?\b/i.test(s) || /^agy-model-inspector\b/i.test(s))) return false;
      const r = el.getBoundingClientRect();
      const inCard = Boolean(card && card.contains(el));
      const inFloatingMenu = Boolean(el.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper], [data-state="open"]'));
      if (!inCard && !inFloatingMenu) {
        if (r.right < window.innerWidth - 560 || r.top > 720) return false;
        if (r.left < 240 && r.right < window.innerWidth * 0.45) return false;
      }
      return true;
    };
    const sel = 'button, [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="button"]';
    if (card) {
      const inCard = findMenuItemByMatcher(card, matcher, { minRight: 0, selector: sel });
      if (inCard) return inCard;
    }
    return findMenuItemByMatcher(document, matcher, { minRight: 0, selector: sel });
  }

  function getReactFiberFromDom(el) {
    if (!el || typeof el !== 'object') return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        return el[k] || null;
      }
    }
    return null;
  }

  function findRootReactFiber() {
    const probes = [
      findNativeOverviewButton(),
      state.main.host?.parentElement,
      document.getElementById('root'),
      document.getElementById('app'),
      document.body?.firstElementChild
    ].filter(Boolean);
    for (const el of probes) {
      let cur = el;
      for (let d = 0; d < 6 && cur; d++, cur = cur.parentElement) {
        const f = getReactFiberFromDom(cur);
        if (f) {
          let root = f;
          let guard = 0;
          while (root.return && guard++ < 400) root = root.return;
          return { start: f, root };
        }
      }
    }
    return null;
  }

  function scanReactContexts() {
    const found = findRootReactFiber();
    if (!found) return { ok: false, reason: 'no_fiber', contexts: [], targets: [] };
    const seenVals = new Set();
    const contexts = [];
    const targets = [];

    const inspectValue = (val) => {
      if (!val || typeof val !== 'object' || seenVals.has(val)) return;
      seenVals.add(val);
      // 1. TanStack Router (@tanstack/react-router) — Antigravity's native router!
      if (
        typeof val.navigate === 'function' &&
        typeof val.buildLocation === 'function' &&
        typeof val.commitLocation === 'function'
      ) {
        targets.push({
          kind: 'tanstack_router_navigate',
          invoke: async () => {
            await val.navigate({
              search: (prev) => ({
                ...(prev && typeof prev === 'object' ? prev : {}),
                tab: AGY_AUX_TAB_VALUE
              })
            });
          }
        });
        targets.push({
          kind: 'tanstack_router_navigate_with_to',
          invoke: async () => {
            await val.navigate({
              to: location.pathname,
              search: (prev) => ({
                ...(prev && typeof prev === 'object' ? prev : {}),
                tab: AGY_AUX_TAB_VALUE
              })
            });
          }
        });
      }
      // 2. React Router v6/v7 DataRouterContext
      if (val.router && typeof val.router.navigate === 'function') {
        targets.push({ kind: 'data_router_navigate', invoke: (url) => val.router.navigate(url) });
      }
      // 3. React Router NavigationContext
      if (val.navigator && typeof val.navigator.push === 'function' && typeof val.navigator.replace === 'function') {
        targets.push({ kind: 'navigator_push', invoke: (url) => val.navigator.push(url) });
      }
    };

    // Walk ancestors of overviewBtn first (closest to app shell / router / overview state)
    let cur = found.start;
    let steps = 0;
    while (cur && steps++ < 220) {
      if (cur.memoizedProps && cur.memoizedProps.value !== undefined) {
        inspectValue(cur.memoizedProps.value);
      }
      cur = cur.return;
    }

    // BFS top levels of the React tree (first 350 fibers) if not yet found
    if (targets.length === 0) {
      const queue = [found.root];
      let visited = 0;
      while (queue.length > 0 && visited < 350 && targets.length === 0) {
        const node = queue.shift();
        if (!node) continue;
        visited++;
        if (node.memoizedProps && node.memoizedProps.value !== undefined) {
          inspectValue(node.memoizedProps.value);
        }
        if (node.child) {
          let ch = node.child;
          let sibCount = 0;
          while (ch && sibCount++ < 30) {
            queue.push(ch);
            ch = ch.sibling;
          }
        }
      }
    }
    return { ok: true, targets };
  }

  function findNativeSidePaneToggleButton(overviewBtn) {
    const ov = overviewBtn || findNativeOverviewButton();
    const isTopRightBtn = (el) => {
      if (!el || !el.isConnected || el.tagName !== 'BUTTON') return false;
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.width <= 48 && r.height >= 16 && r.height <= 48 && r.top >= 0 && r.top <= 72 && r.right > window.innerWidth * 0.45;
    };
    for (const btn of document.querySelectorAll('button[aria-label], button[title]')) {
      if (btn === ov || !isTopRightBtn(btn)) continue;
      const label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('title') || '')).toLowerCase();
      if (/(side|aux|right|pane|panel)/.test(label) && !/overview|minimize|maximize|close/.test(label)) {
        return btn;
      }
    }
    if (ov && ov.isConnected) {
      const ovR = ov.getBoundingClientRect();
      let header = ov.parentElement;
      for (let d = 0; d < 3 && header; d++, header = header.parentElement) {
        const rightBtns = [...header.querySelectorAll('button')]
          .filter(b => b !== ov && isTopRightBtn(b) && b.getBoundingClientRect().left >= ovR.right - 2)
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        if (rightBtns.length > 0) {
          const cand = rightBtns[0];
          const lbl = ((cand.getAttribute('aria-label') || '') + ' ' + (cand.getAttribute('title') || '')).toLowerCase();
          if (!/minimize|maximize|close/.test(lbl)) return cand;
        }
      }
    }
    return null;
  }

  function hasVisibleAgyPane() {
    const isAgyTab = (() => {
      try { return new URL(location.href).searchParams.get('tab') === AGY_AUX_TAB_VALUE; } catch { return false; }
    })();
    for (const frame of document.querySelectorAll('iframe, webview')) {
      const src = frame.getAttribute('src') || '';
      const title = frame.getAttribute('title') || '';
      const matchesAgy = /agy-model-inspector|AGY\s*Context|127\.0\.0\.1:18922|localhost:18922/i.test(src) || /AGY\s*Context/i.test(title);
      if (!matchesAgy && !isAgyTab) continue;
      if (!isElementVisible(frame)) continue;
      const r = frame.getBoundingClientRect();
      if (r.width > 120 && r.height > 120 && r.left > window.innerWidth * 0.2) return true;
    }
    const ovCard = findOverviewCard();
    for (const el of document.querySelectorAll('button, [role="tab"], span, div, h1, h2, h3')) {
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}, #${HOST_ID}, #${SIDE_HOST_ID}`)) continue;
      if (ovCard && ovCard.contains(el)) continue;
      if (!isElementVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.4 || r.top > 120 || r.height > 44 || r.width < 36) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^AGY\s*Context(?:\s*面板)?$/i.test(txt)) return true;
    }
    return false;
  }

  function findTanStackRouterInstance() {
    const found = findRootReactFiber();
    if (!found) return null;
    let cur = found.start;
    let steps = 0;
    while (cur && steps++ < 220) {
      const v = cur.memoizedProps?.value;
      if (v && typeof v === 'object' && typeof v.navigate === 'function' && typeof v.buildLocation === 'function' && typeof v.commitLocation === 'function') {
        return v;
      }
      cur = cur.return;
    }
    return null;
  }

  async function tryOpenViaReactRouter(trace) {
    const scan = scanReactContexts();
    trace.fiberOk = scan.ok;
    trace.fiberTargetKinds = scan.targets.map(t => t.kind);
    if (!scan.ok || scan.targets.length === 0) return false;

    const curTab = (() => {
      try { return new URL(location.href).searchParams.get('tab') || ''; } catch { return ''; }
    })();
    trace.beforeTabParam = curTab;

    // Case A: ?tab= is ALREADY AGY_AUX_TAB_VALUE, but the right sidebar is collapsed/hidden!
    if (curTab === AGY_AUX_TAB_VALUE) {
      const sideToggle = findNativeSidePaneToggleButton();
      trace.sideToggleFound = Boolean(sideToggle);
      if (sideToggle) {
        try { sideToggle.click(); } catch {}
        const deadline = Date.now() + 260;
        while (Date.now() < deadline) {
          await sleepMs(25);
          if (hasVisibleAgyPane()) {
            trace.routerUsed = 'side_pane_expand';
            return true;
          }
        }
      }
      // Fallback: clear tab -> re-set tab via TanStack Router to force Antigravity to auto-expand the side pane
      const routerObj = findTanStackRouterInstance();
      if (routerObj) {
        try {
          await routerObj.navigate({
            search: (prev) => {
              const next = { ...(prev && typeof prev === 'object' ? prev : {}) };
              delete next.tab;
              return next;
            }
          });
          await sleepMs(45);
          await routerObj.navigate({
            search: (prev) => ({ ...(prev && typeof prev === 'object' ? prev : {}), tab: AGY_AUX_TAB_VALUE })
          });
          await sleepMs(120);
          if (hasVisibleAgyPane()) {
            trace.routerUsed = 'tanstack_reopen_same_tab';
            return true;
          }
        } catch (err) {
          trace.reopenErr = String(err?.message || err);
        }
      }
    }

    // Case B: Navigate directly to ?tab=sidecar__agy-model-inspector/panel__/ via TanStack Router (ZERO Overview!)
    const u = new URL(location.href);
    u.searchParams.set('tab', AGY_AUX_TAB_VALUE);
    const relUrl = u.pathname + u.search + u.hash;

    for (const target of scan.targets) {
      try {
        await Promise.resolve(target.invoke(relUrl));
      } catch (err) {
        trace.routerErr = String(err?.message || err);
        continue;
      }
      await sleepMs(80);
      const nowTab = (() => {
        try { return new URL(location.href).searchParams.get('tab') || ''; } catch { return ''; }
      })();
      if (nowTab === AGY_AUX_TAB_VALUE) {
        if (!hasVisibleAgyPane()) {
          await sleepMs(90);
        }
        if (!hasVisibleAgyPane()) {
          const sideToggle = findNativeSidePaneToggleButton();
          trace.sideToggleAfterNav = Boolean(sideToggle);
          if (sideToggle) {
            try { sideToggle.click(); } catch {}
            await sleepMs(120);
          }
        }
        trace.routerUsed = target.kind;
        trace.visibleAfterNav = hasVisibleAgyPane();
        return true;
      }
    }
    return false;
  }

  function isAgyContextPaneAlreadyOpen() {
    return hasVisibleAgyPane();
  }

  function hasAgyAuxPaneDom() {
    for (const frame of document.querySelectorAll('iframe, webview')) {
      const src = frame.getAttribute('src') || '';
      const title = frame.getAttribute('title') || '';
      if (/agy-model-inspector|AGY\s*Context/i.test(src) || /AGY\s*Context/i.test(title)) {
        const r = frame.getBoundingClientRect();
        if (r.width > 120 && r.height > 120 && r.left > window.innerWidth * 0.25) return true;
      }
    }
    const ovCard = findOverviewCard();
    for (const el of document.querySelectorAll('button, [role="tab"], span, div, h1, h2, h3')) {
      if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}, #${HOST_ID}, #${SIDE_HOST_ID}`)) continue;
      if (ovCard && ovCard.contains(el)) continue;
      if (!isElementVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.4 || r.top > 120 || r.height > 44 || r.width < 36) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^AGY\s*Context(?:\s*面板)?$/i.test(txt)) return true;
    }
    return false;
  }

  function getMainComposerCenterX() {
    const el = state.main.host || resolveSplitPanes(false).mainInput;
    if (!el || !el.isConnected) return 0;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? r.left + r.width / 2 : 0;
  }

  function armAutoOverviewSuppressor() {
    disarmAutoOverviewSuppressor();
    state.suppressNextAutoOverview = true;
    const dismissIfAutoReopened = () => {
      if (state.stopped || !state.suppressNextAutoOverview || state.openingFullPanel) return;
      // Ignore opacity so we catch Overview on microtask 0 BEFORE CSS fade-in paints a single visible frame!
      const card = findOverviewCard(true);
      if (!card) return;
      // Immediately hide this node before the browser paints frame 1
      card.setAttribute('data-agy-cloak-ov', '1');
      disarmAutoOverviewSuppressor();
      const stopCloak = startOverviewCloak();
      const ovBtn = findNativeOverviewButton();
      try {
        if (ovBtn) ovBtn.click();
        else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      } catch {}
      // Keep cloak until Overview card has completely unmounted (max 280ms)
      const deadline = Date.now() + 280;
      const waitGone = setInterval(() => {
        if (state.stopped || !findOverviewCard(true) || Date.now() >= deadline) {
          clearInterval(waitGone);
          stopCloak();
        }
      }, 16);
    };
    const obs = new MutationObserver(() => dismissIfAutoReopened());
    try {
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'data-state'] });
    } catch {}
    state.autoOverviewObs = obs;
  }

  function disarmAutoOverviewSuppressor() {
    state.suppressNextAutoOverview = false;
    if (state.autoOverviewObs) {
      try { state.autoOverviewObs.disconnect(); } catch {}
      state.autoOverviewObs = null;
    }
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function waitForDom(finder, timeoutMs = 700, intervalMs = 35) {
    return new Promise((resolve) => {
      const immediate = finder();
      if (immediate) { resolve(immediate); return; }
      const deadline = Date.now() + timeoutMs;
      const timer = setInterval(() => {
        if (state.stopped) { clearInterval(timer); resolve(null); return; }
        const hit = finder();
        if (hit || Date.now() >= deadline) {
          clearInterval(timer);
          resolve(hit || null);
        }
      }, intervalMs);
    });
  }

  function dispatchHover(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const clientX = Math.round(r.left + Math.min(r.width * 0.5, 40));
    const clientY = Math.round(r.top + r.height * 0.5);
    try { el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse', clientX, clientY })); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX, clientY })); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX, clientY })); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX, clientY })); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY })); } catch {}
  }

  function dispatchPointerClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      clientX: Math.round(r.left + r.width / 2),
      clientY: Math.round(r.top + r.height / 2)
    };
    try { el.dispatchEvent(new PointerEvent('pointerdown', opts)); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', opts)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 })); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 })); } catch {}
    try { el.click(); } catch {}
  }

  function dispatchOverviewShortcut() {
    const evInit = {
      key: 'o',
      code: 'KeyO',
      keyCode: 79,
      which: 79,
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true
    };
    try { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', evInit)); } catch {}
    try { window.dispatchEvent(new KeyboardEvent('keydown', evInit)); } catch {}
  }

  function sendNavTrace(trace) {
    try {
      fetch(`${API_BASE}/api/panel-nav`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ traceOnly: true, trace })
      }).catch(() => {});
    } catch {}
  }

  const OVERVIEW_CLOAK_STYLE_ID = 'agy-overview-silent-cloak';

  function startOverviewCloak() {
    state.cloakingOverview = true;
    let styleEl = document.getElementById(OVERVIEW_CLOAK_STYLE_ID);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = OVERVIEW_CLOAK_STYLE_ID;
      styleEl.textContent = `
        [data-agy-cloak-ov="1"],
        [data-radix-popper-content-wrapper],
        [role="menu"][data-state="open"],
        [role="listbox"][data-state="open"] {
          opacity: 0 !important;
          transition: none !important;
          animation: none !important;
        }
      `;
      (document.head || document.documentElement).appendChild(styleEl);
    }

    const stampOverviewNodes = () => {
      if (!state.cloakingOverview) return;
      const card = findOverviewCard(true);
      if (card) card.setAttribute('data-agy-cloak-ov', '1');
      // Also stamp any small floating top-right menu/submenu container (e.g. Plugins list)
      const vw = window.innerWidth;
      for (const el of document.querySelectorAll('div, section, aside')) {
        if (el.id === MINI_PANEL_ID || el.id === TOPBAR_BTN_ID || el.hasAttribute('data-agy-cloak-ov')) continue;
        if (el.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) continue;
        let cs;
        try { cs = getComputedStyle(el); } catch { continue; }
        if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 120 || r.width > 440 || r.height < 40 || r.height > 760) continue;
        if (r.top < 24 || r.top > 520 || r.right < vw - 560) continue;
        const txt = el.textContent || '';
        if (
          (txt.includes('Overview') && (txt.includes('Plugins') || txt.includes('Review'))) ||
          (txt.length <= 400 && /AGY\s*Context/i.test(txt))
        ) {
          el.setAttribute('data-agy-cloak-ov', '1');
        }
      }
    };

    stampOverviewNodes();
    const obs = new MutationObserver(() => stampOverviewNodes());
    try {
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'data-state'] });
    } catch {}

    let cleaned = false;
    const stop = () => {
      if (cleaned) return;
      cleaned = true;
      state.cloakingOverview = false;
      try { obs.disconnect(); } catch {}
      for (const el of document.querySelectorAll('[data-agy-cloak-ov="1"]')) {
        el.removeAttribute('data-agy-cloak-ov');
      }
      document.getElementById(OVERVIEW_CLOAK_STYLE_ID)?.remove();
    };
    const safetyTimer = setTimeout(stop, 900);
    return () => {
      clearTimeout(safetyTimer);
      stop();
    };
  }

  async function openFullAgyContextPanel(targetTab = 'context') {
    const tab = String(targetTab || 'context');
    const startedAt = Date.now();
    const trace = { version: VERSION, tab, step: 'start' };
    // Notify sidecar so AGY Context panel lands directly on the requested tab
    try {
      fetch(`${API_BASE}/api/panel-nav`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tab,
          conversationId: state.main.conversationId || ''
        })
      }).catch(() => {});
    } catch {}

    setMiniOpen(false);
    // Wait one tick for the triggering click event to finish bubbling
    await sleepMs(20);

    // 1. Check if an AGY Context tab/button is already visible in the RIGHT Aux Pane header
    const overviewCardNow = findOverviewCard();
    for (const btn of document.querySelectorAll('button, [role="tab"]')) {
      if (btn.closest(`#${TOPBAR_BTN_ID}, #${MINI_PANEL_ID}`)) continue;
      if (overviewCardNow && overviewCardNow.contains(btn)) continue;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      const aria = btn.getAttribute('aria-label') || '';
      if (/^AGY\s*Context\b/i.test(txt) || /AGY\s*Context/i.test(aria)) {
        if (!isElementVisible(btn)) continue;
        const r = btn.getBoundingClientRect();
        if (r.left < window.innerWidth * 0.35 || r.top > 140) continue;
        const alreadyActive =
          btn.getAttribute('aria-selected') === 'true' ||
          btn.getAttribute('aria-pressed') === 'true' ||
          btn.getAttribute('data-state') === 'active';
        if (!alreadyActive) {
          try { btn.click(); } catch {}
        }
        trace.step = 'already_visible_tab';
        trace.ok = true;
        trace.elapsedMs = Date.now() - startedAt;
        sendNavTrace(trace);
        return true;
      }
    }

    // 2. If AGY Context is already open (URL tab param or mounted iframe/webview), keep it open
    if (isAgyContextPaneAlreadyOpen()) {
      trace.step = 'already_open';
      trace.ok = true;
      trace.elapsedMs = Date.now() - startedAt;
      sendNavTrace(trace);
      return true;
    }

    // 3. Primary path: invoke Antigravity's own React Router / NavigationContext directly (ZERO Overview ever touched!)
    if (state.openingFullPanel) return false;
    state.openingFullPanel = true;
    try {
      const directOk = await tryOpenViaReactRouter(trace);
      if (directOk) {
        trace.step = 'react_router_direct';
        trace.ok = true;
        trace.elapsedMs = Date.now() - startedAt;
        try { trace.afterTabParam = new URL(location.href).searchParams.get('tab') || ''; } catch {}
        sendNavTrace(trace);
        return true;
      }

      // 4. Fallback: silently open via Overview -> Plugins -> AGY Context (cloaked + frame-0 auto-Overview suppressor)
      const stopCloak = startOverviewCloak();
      try {
        const overviewBtn = findNativeOverviewButton();
        trace.overviewBtnFound = Boolean(overviewBtn);
        if (!overviewBtn) {
          trace.step = 'no_overview_btn';
          trace.ok = false;
          sendNavTrace(trace);
          stopCloak();
          return false;
        }

        const wasOverviewOpen = isNativeOverviewOpen(overviewBtn);
        if (!wasOverviewOpen) {
          try { overviewBtn.click(); } catch {}
        }
        let pluginsRow = await waitForDom(() => findOverviewPluginsItem(), 140, 16);
        if (!pluginsRow && !isNativeOverviewOpen(overviewBtn)) {
          dispatchPointerClick(overviewBtn);
          pluginsRow = await waitForDom(() => findOverviewPluginsItem(), 160, 16);
        }
        if (!pluginsRow && !isNativeOverviewOpen(overviewBtn)) {
          dispatchOverviewShortcut();
          pluginsRow = await waitForDom(() => findOverviewPluginsItem(), 220, 16);
        }
        trace.overviewOpened = isNativeOverviewOpen(overviewBtn);
        trace.pluginsFound = Boolean(pluginsRow);
        if (pluginsRow) {
          trace.pluginsTag = pluginsRow.tagName;
          trace.pluginsText = (pluginsRow.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        }
        if (!pluginsRow) {
          const card = findOverviewCard(true);
          trace.overviewCardText = card ? (card.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140) : '';
          trace.step = 'no_plugins_row';
          trace.ok = false;
          trace.elapsedMs = Date.now() - startedAt;
          sendNavTrace(trace);
          stopCloak();
          return false;
        }

        // Hover first (Radix hover submenu), then click, then pointerClick
        let agyItem = findPluginsSubmenuAgyItem();
        if (!agyItem) {
          dispatchHover(pluginsRow);
          agyItem = await waitForDom(() => findPluginsSubmenuAgyItem(), 80, 16);
        }
        if (!agyItem) {
          try { pluginsRow.click(); } catch {}
          agyItem = await waitForDom(() => findPluginsSubmenuAgyItem(), 240, 16);
        }
        if (!agyItem) {
          dispatchPointerClick(pluginsRow);
          agyItem = await waitForDom(() => findPluginsSubmenuAgyItem(), 320, 16);
        }
        trace.agyFound = Boolean(agyItem);
        if (agyItem) {
          trace.agyTag = agyItem.tagName;
          trace.agyText = (agyItem.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        }
        if (!agyItem) {
          const card = findOverviewCard(true);
          trace.afterPluginsCardText = card ? (card.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 220) : '';
          trace.step = 'no_agy_item';
          trace.ok = false;
          trace.elapsedMs = Date.now() - startedAt;
          sendNavTrace(trace);
          stopCloak();
          return false;
        }

        const isChecked =
          agyItem.getAttribute('aria-checked') === 'true' ||
          agyItem.getAttribute('aria-selected') === 'true' ||
          agyItem.getAttribute('data-state') === 'checked';
        trace.agyWasChecked = isChecked;
        if (!isChecked) {
          dispatchPointerClick(agyItem);
        }

        // Keep Overview cloaked until its DOM card has completely unmounted (prevents any 1-frame flash)
        const unmountDeadline = Date.now() + 180;
        while (Date.now() < unmountDeadline && findOverviewCard(true)) {
          await sleepMs(16);
        }
        if (findOverviewCard(true)) {
          try {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
          } catch {}
          await sleepMs(50);
          if (findOverviewCard(true)) {
            try { overviewBtn.click(); } catch {}
            await sleepMs(50);
          }
        }
        stopCloak();

        // Suppress Antigravity's auto-reopen of Overview when user later closes the Aux Pane
        if (!wasOverviewOpen) {
          armAutoOverviewSuppressor();
        }

        trace.step = 'clicked_agy_item';
        trace.ok = true;
        trace.elapsedMs = Date.now() - startedAt;
        try {
          const u = new URL(location.href);
          trace.afterTabParam = u.searchParams.get('tab') || '';
        } catch {}
        sendNavTrace(trace);
        return true;
      } catch (err) {
        stopCloak();
        throw err;
      }
    } catch (err) {
      trace.step = 'error';
      trace.error = String(err?.message || err);
      sendNavTrace(trace);
      return false;
    } finally {
      state.openingFullPanel = false;
    }
  }

  function loadNativeOverviewMetrics() {
    if (state.nativeOverviewMetrics) return state.nativeOverviewMetrics;
    try {
      const raw = JSON.parse(localStorage.getItem('agy_native_overview_metrics') || 'null');
      if (raw && Number.isFinite(raw.top) && Number.isFinite(raw.right)) {
        state.nativeOverviewMetrics = raw;
        return raw;
      }
    } catch {}
    return null;
  }

  function captureNativeOverviewMetrics() {
    if (state.cloakingOverview) return;
    const card = findOverviewCard();
    if (!card) return;
    const r = card.getBoundingClientRect();
    const top = Math.round(r.top);
    const right = Math.round(window.innerWidth - r.right);
    if (top < 40 || top > 96 || right < 8 || right > 48) return;
    let zIndex = 35;
    try {
      const z = parseInt(getComputedStyle(card).zIndex, 10);
      if (Number.isFinite(z) && z >= 10 && z <= 48) zIndex = z;
    } catch {}
    const prev = state.nativeOverviewMetrics;
    if (!prev || prev.top !== top || prev.right !== right || prev.zIndex !== zIndex) {
      state.nativeOverviewMetrics = { top, right, zIndex };
      try { localStorage.setItem('agy_native_overview_metrics', JSON.stringify(state.nativeOverviewMetrics)); } catch {}
    }
  }

  function positionMiniPanel() {
    const host = state.miniPanelHost;
    if (!host || !state.miniOpen) return;
    const m = loadNativeOverviewMetrics();
    let top = 58;
    let right = 20;
    let zIndex = 35;
    if (m && m.top >= 40 && m.top <= 96 && m.right >= 8 && m.right <= 48) {
      top = m.top;
      right = m.right;
      if (Number.isFinite(m.zIndex) && m.zIndex >= 10 && m.zIndex <= 48) zIndex = m.zIndex;
    } else {
      const anchor = state.miniBtnHost || findNativeOverviewButton();
      if (anchor && anchor.isConnected) {
        const r = anchor.getBoundingClientRect();
        if (r.bottom > 16 && r.bottom < 100) top = Math.round(r.bottom + 19);
      }
    }
    host.style.top = top + 'px';
    host.style.right = right + 'px';
    host.style.zIndex = String(zIndex);
  }

  function syncTopbarButtonState() {
    const btnHost = state.miniBtnHost;
    if (!btnHost || !btnHost.shadowRoot) return;
    const isLight = detectPageLightTheme();
    btnHost.setAttribute('data-theme', isLight ? 'light' : 'dark');
    const btn = btnHost.shadowRoot.querySelector('.tb-btn');
    if (btn) {
      btn.setAttribute('data-open', state.miniOpen ? 'true' : 'false');
      btn.setAttribute('aria-pressed', state.miniOpen ? 'true' : 'false');
    }
  }

  function setMiniOpen(nextOpen) {
    const open = Boolean(nextOpen);
    if (state.miniOpen === open) return;
    if (open) {
      const nativeBtn = findNativeOverviewButton();
      if (nativeBtn && isNativeOverviewOpen(nativeBtn)) {
        try { nativeBtn.click(); } catch {}
      }
      state.miniOpenedAt = Date.now();
    }
    state.miniOpen = open;
    syncTopbarButtonState();
    if (open) {
      ensureMiniPanelHost();
      renderMiniPanel(true);
      positionMiniPanel();
    } else if (state.miniPanelHost) {
      state.miniPanelHost.style.display = 'none';
    }
  }

  function ensureMiniPanelHost() {
    let host = state.miniPanelHost;
    if (host && host.isConnected) return host;
    document.getElementById(MINI_PANEL_ID)?.remove();
    host = document.createElement('div');
    host.id = MINI_PANEL_ID;
    host.style.display = state.miniOpen ? 'block' : 'none';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + MINI_PANEL_STYLE + '</style><div class="mp-card"></div>';
    document.body.appendChild(host);
    state.miniPanelHost = host;
    state.miniRenderedSig = '';
    return host;
  }

  function renderMiniPanel(force = false) {
    if (!state.miniOpen) return;
    const host = ensureMiniPanelHost();
    host.style.display = 'block';
    const isLight = detectPageLightTheme();
    host.setAttribute('data-theme', isLight ? 'light' : 'dark');

    const mp = state.miniData;
    const sig = JSON.stringify([state.miniFolded, isLight, mp]);
    if (!force && state.miniRenderedSig === sig) return;
    state.miniRenderedSig = sig;

    const card = host.shadowRoot.querySelector('.mp-card');
    if (!card) return;
    if (!mp || (mp.tokens <= 0 && (!mp.steps || mp.steps.length === 0))) {
      card.innerHTML = '<div class="mp-sec-label">上下文</div><div class="mp-empty">等待会话上下文数据…</div>';
      return;
    }

    const folderIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
    const arrowIcon = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 3.5L10.7 8l-4.5 4.5"/></svg>';
    const chevronUpIcon = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>';

    const envHtml = mp.workspace
      ? `<div>
          <div class="mp-sec-label">环境</div>
          <div class="mp-env-row" title="${esc(mp.workspace.full)}">
            <span class="mp-env-ico">${folderIcon}</span>
            <span class="mp-env-name">${esc(mp.workspace.name)}</span>
            ${mp.workspace.parent ? `<span class="mp-env-parent">· ${esc(mp.workspace.parent)}</span>` : ''}
          </div>
        </div>
        <div class="mp-divider"></div>`
      : '';

    const winDenom = Math.max(1, mp.window || mp.tokens);
    const barSegs = (mp.parts || []).map((p, idx) => {
      const wPct = Math.max(0.4, (p.value / winDenom) * 100);
      return `<span class="mp-bar-seg" data-bar-idx="${idx}" style="width:${wPct.toFixed(3)}%;background:${esc(p.color)}"></span>`;
    }).join('');

    let reservePct = 0;
    if (mp.window > 0 && mp.reserve) {
      const resTot = Math.max(0, Number(mp.reserve.outputTokens || 0) + Number(mp.reserve.headroomTokens || 0));
      if (resTot > 0 && resTot < mp.window) {
        reservePct = Math.min(45, (resTot / mp.window) * 100);
      }
    }
    const reserveHtml = reservePct > 0
      ? `<span class="mp-bar-reserve" style="width:${reservePct.toFixed(2)}%"></span>`
      : '';

    const steps = Array.isArray(mp.steps) ? mp.steps : [];
    const flags = Array.isArray(mp.flags) ? mp.flags : [];
    let maxGross = 1;
    for (const s of steps) if (s.gross > maxGross) maxGross = s.gross;

    const lanesHtml = Array.from({ length: 20 }, (_, i) =>
      `<span class="mp-lane" style="grid-column:${i + 1}"></span>`
    ).join('');

    const colsHtml = steps.map((s, i) => {
      const hPct = s.gross > 0 ? Math.max(6, (s.gross / maxGross) * 100) : 0;
      const segs = s.gross > 0
        ? `<span class="mp-stack" style="height:${hPct.toFixed(2)}%">${(s.up || []).map(u =>
            `<span class="mp-seg" style="flex-grow:${Math.max(1, u.value)};background:${esc(u.color)}"></span>`
          ).join('')}</span>`
        : (s.net < 0 ? '<span class="mp-down"></span>' : '');
      return `<button type="button" class="mp-col" data-step-idx="${i}" style="grid-column:${i + 1}" aria-label="第 ${s.turn} 轮 第 ${s.step} 步 ${fmtSignedMiniTok(s.net)}">${segs}</button>`;
    }).join('');

    const flagsHtml = flags.length > 0
      ? `<div class="mp-flags">${flags.map((f, fi) => {
          const xPct = ((f.idx + 0.5) / 20) * 100;
          return `<button type="button" class="mp-flag" data-flag-idx="${fi}" style="--mp-fx:${xPct.toFixed(2)}%;--mp-fc:${esc(f.color)}" aria-label="${esc(f.label)}">${milestoneIconSvg(f.kind)}</button>`;
        }).join('')}</div>`
      : '';

    const counts = mp.counts || { tools: 0, commands: 0, skills: 0, subagents: 0 };

    card.innerHTML = `
      <div class="mp-side-tip" data-role="side-tip"></div>
      ${envHtml}
      <div class="mp-ctx-wrap">
        <div class="mp-sec-label">上下文</div>
        <button type="button" class="mp-head-btn" data-action="open-panel" title="在 AGY Context 面板中查看详情">
          <span class="mp-fig"><b>${esc(fmtMiniTok(mp.tokens))}</b>${mp.window > 0 ? ` / ${esc(fmtMiniTok(mp.window))} tokens` : ' tokens'}</span>
          ${mp.window > 0 ? `<span class="mp-pct">${esc(Number(mp.pct || 0).toFixed(1))}%</span>` : ''}
          <span class="mp-arrow">${arrowIcon}</span>
        </button>
        <div class="mp-body" data-folded="${state.miniFolded ? 'true' : 'false'}">
          <div class="mp-bar-wrap">
            <div class="mp-bar">${barSegs}${reserveHtml}</div>
          </div>
          <button type="button" class="mp-sub-btn" data-action="open-panel" title="查看上下文时间线">
            <span>增量</span>
            <span class="mp-sub-right">时间线<span class="mp-arrow">${arrowIcon}</span></span>
          </button>
          <div class="mp-chart-wrap">
            ${flagsHtml}
            <div class="mp-plot">${lanesHtml}${colsHtml}</div>
          </div>
        </div>
        <div class="mp-foot">
          ${state.miniFolded ? '' : `
            <button type="button" class="mp-foot-link" data-foot-kind="tools"><b>${esc(formatInteger(counts.tools))}</b> 工具</button>
            <span class="mp-sep">·</span>
            <button type="button" class="mp-foot-link" data-foot-kind="commands"><b>${esc(formatInteger(counts.commands))}</b> 命令</button>
            <span class="mp-sep">·</span>
            <button type="button" class="mp-foot-link" data-foot-kind="skills"><b>${esc(formatInteger(counts.skills))}</b> 技能</button>
            <span class="mp-sep">·</span>
            <button type="button" class="mp-foot-link" data-foot-kind="subagents"><b>${esc(formatInteger(counts.subagents))}</b> 子 Agent</button>
          `}
          <button type="button" class="mp-fold" data-action="fold" aria-expanded="${state.miniFolded ? 'false' : 'true'}" title="${state.miniFolded ? '展开' : '折叠'}">
            ${chevronUpIcon}
          </button>
        </div>
      </div>
    `;

    // Unified left-floating popover (never obscures the main card!)
    const sideTip = card.querySelector('[data-role="side-tip"]');
    const hideSideTip = () => {
      if (!sideTip) return;
      sideTip.classList.remove('is-shown');
    };
    const showSideTip = (anchorEl, html) => {
      if (!sideTip) return;
      sideTip.innerHTML = html;
      sideTip.classList.add('is-shown');
      const cardRect = card.getBoundingClientRect();
      const ancRect = anchorEl ? anchorEl.getBoundingClientRect() : cardRect;
      const tipH = sideTip.offsetHeight || 120;
      let relTop = Math.round(ancRect.top - cardRect.top + ancRect.height / 2 - tipH / 2);
      const minTop = Math.round(10 - cardRect.top);
      const maxTop = Math.round(window.innerHeight - 12 - cardRect.top - tipH);
      relTop = Math.max(minTop, Math.min(maxTop, relTop));
      sideTip.style.top = relTop + 'px';
    };

    for (const seg of card.querySelectorAll('.mp-bar-seg')) {
      seg.addEventListener('mouseenter', () => {
        const p = mp.parts?.[Number(seg.dataset.barIdx)];
        if (!p) return;
        const share = mp.tokens > 0 ? ((p.value / mp.tokens) * 100).toFixed(1) : '0.0';
        showSideTip(seg, `
          <div class="mp-tip-head">
            <span style="display:inline-flex;align-items:center;gap:7px"><span class="mp-tip-dot" style="background:${esc(p.color)}"></span>${esc(p.label)}</span>
            <span class="mp-tip-val">${esc(fmtMiniTok(p.value))}</span>
          </div>
          <div class="mp-tip-sep"></div>
          <div class="mp-tip-row"><span>占当前上下文</span><span class="mp-tip-val">${share}%</span></div>
        `);
      });
      seg.addEventListener('mouseleave', hideSideTip);
    }

    for (const col of card.querySelectorAll('.mp-col')) {
      col.addEventListener('mouseenter', () => {
        col.classList.add('is-active');
        const s = steps[Number(col.dataset.stepIdx)];
        if (!s) return;
        const cls = s.net < 0 ? 'down' : 'up';
        const rowsHtml = (s.up || []).map(u =>
          `<div class="mp-tip-row"><span class="mp-tip-dot" style="background:${esc(u.color)}"></span><span>${esc(u.label)}</span><span class="mp-tip-val">+${esc(fmtMiniTok(u.value))}</span></div>`
        ).join('');
        const briefList = Array.isArray(s.brief) ? s.brief : [];
        const briefHtml = briefList.length > 0
          ? `<div class="mp-tip-sep"></div><div class="mp-tip-rows">${briefList.map(b =>
              `<div class="mp-tip-brief-row"><span class="mp-tip-dot" style="background:${esc(b.color)}"></span><span class="mp-tip-brief-tag">${esc(b.tag)}</span><span class="mp-tip-brief-txt">${esc(b.text)}</span></div>`
            ).join('')}</div>`
          : '';
        showSideTip(col, `
          <div class="mp-tip-head">
            <span>第 ${esc(s.turn)} 轮 · 第 ${esc(s.step)} 步</span>
            <span class="mp-tip-delta ${cls}">Δ ${esc(fmtSignedMiniTok(s.net))}</span>
          </div>
          <div class="mp-tip-sep"></div>
          <div class="mp-tip-rows">${rowsHtml || '<div class="mp-tip-row"><span>无新增分类</span></div>'}</div>
          ${briefHtml}
        `);
      });
      col.addEventListener('mouseleave', () => {
        col.classList.remove('is-active');
        hideSideTip();
      });
      col.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void openFullAgyContextPanel('context');
      });
    }

    for (const fl of card.querySelectorAll('.mp-flag')) {
      fl.addEventListener('mouseenter', () => {
        const f = flags[Number(fl.dataset.flagIdx)];
        if (!f) return;
        const s = steps[f.idx];
        const head = s ? `第 ${s.turn} 轮 · 第 ${s.step} 步` : '';
        const itemsHtml = (f.items || []).map(it =>
          `<div class="mp-tip-row"><span class="mp-tip-dot" style="background:${esc(f.color)}"></span><span class="mp-tip-name">${esc(it)}</span></div>`
        ).join('');
        showSideTip(fl, `
          <div class="mp-tip-head">
            <span style="color:${esc(f.color)}">${esc(f.label)}</span>
            <span class="mp-tip-sub-count">${esc(head)}</span>
          </div>
          <div class="mp-tip-sep"></div>
          <div class="mp-tip-rows">${itemsHtml}</div>
          <div class="mp-tip-foot">点击查看完整详情</div>
        `);
      });
      fl.addEventListener('mouseleave', hideSideTip);
      fl.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void openFullAgyContextPanel('context');
      });
    }

    const details = mp.details || {};
    const skillBadgeSvg = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="#f97316" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" style="flex:none" aria-hidden="true"><rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.5"/><path d="M5.5 6h5M5.5 9.5h3.2"/></svg>';
    for (const link of card.querySelectorAll('.mp-foot-link')) {
      link.addEventListener('mouseenter', () => {
        link.classList.add('is-active');
        const kind = link.dataset.footKind;
        let title = '';
        let badge = '';
        let bodyHtml = '';
        if (kind === 'tools') {
          title = '工具调用';
          badge = `<b>${esc(formatInteger(counts.tools))}</b> 次`;
          const list = Array.isArray(details.tools) ? details.tools : [];
          bodyHtml = list.length > 0
            ? list.map(it => `<div class="mp-tip-row"><span class="mp-tip-dot" style="background:#14b8a6"></span><span class="mp-tip-name">${esc(it.name)}</span><span class="mp-tip-val">${esc(formatInteger(it.count))}</span></div>`).join('')
            : '<div class="mp-tip-row"><span>暂无工具调用记录</span></div>';
        } else if (kind === 'commands') {
          title = '命令执行';
          badge = `<b>${esc(formatInteger(counts.commands))}</b> 次`;
          const list = Array.isArray(details.commands) ? details.commands : [];
          bodyHtml = list.length > 0
            ? list.map(it => `<div class="mp-tip-row"><span class="mp-tip-dot" style="background:#3b82f6"></span><span class="mp-tip-name">${esc(it.name)}</span><span class="mp-tip-val">${esc(formatInteger(it.count))}</span></div>`).join('')
            : '<div class="mp-tip-row"><span>暂无命令执行记录</span></div>';
        } else if (kind === 'skills') {
          title = '技能加载';
          badge = `<b>${esc(formatInteger(counts.skills))}</b> 项`;
          const list = Array.isArray(details.skills) ? details.skills : [];
          bodyHtml = list.length > 0
            ? list.map(it => `<div class="mp-tip-row">${skillBadgeSvg}<span class="mp-tip-name">${esc(it.name)}</span>${it.count > 1 ? `<span class="mp-tip-val">×${esc(it.count)}</span>` : ''}</div>`).join('')
            : '<div class="mp-tip-row"><span>本次会话尚未加载技能</span></div>';
        } else if (kind === 'subagents') {
          title = '子 Agent';
          badge = `<b>${esc(formatInteger(counts.subagents))}</b> 个`;
          const list = Array.isArray(details.subagents) ? details.subagents : [];
          bodyHtml = list.length > 0
            ? list.map(it => `<div class="mp-tip-row"><span class="mp-tip-dot" style="background:${it.running ? '#22c55e' : '#8b5cf6'}"></span><span class="mp-tip-name">${esc(it.name)}</span><span class="mp-tip-val">${it.tokens > 0 ? esc(fmtMiniTok(it.tokens)) : ''}</span></div>`).join('')
            : '<div class="mp-tip-row"><span>当前会话暂无子 Agent</span></div>';
        }
        showSideTip(link, `
          <div class="mp-tip-head">
            <span>${title}</span>
            <span class="mp-tip-sub-count">${badge}</span>
          </div>
          <div class="mp-tip-sep"></div>
          <div class="mp-tip-rows">${bodyHtml}</div>
          <div class="mp-tip-foot">点击查看完整详情</div>
        `);
      });
      link.addEventListener('mouseleave', () => {
        link.classList.remove('is-active');
        hideSideTip();
      });
      link.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const kind = link.dataset.footKind;
        void openFullAgyContextPanel(kind === 'subagents' ? 'fleet' : 'context');
      });
    }

    for (const btn of card.querySelectorAll('[data-action="open-panel"]')) {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void openFullAgyContextPanel('context');
      });
    }
    const foldBtn = card.querySelector('[data-action="fold"]');
    if (foldBtn) {
      foldBtn.addEventListener('click', () => {
        state.miniFolded = !state.miniFolded;
        try { localStorage.setItem('agy_mini_panel_folded', state.miniFolded ? '1' : '0'); } catch {}
        renderMiniPanel(true);
      });
    }
  }

  function ensureTopbarTip() {
    let tipHost = state.miniTipHost;
    if (tipHost && tipHost.isConnected) return tipHost;
    document.getElementById(TOPBAR_TIP_ID)?.remove();
    tipHost = document.createElement('div');
    tipHost.id = TOPBAR_TIP_ID;
    tipHost.style.position = 'fixed';
    tipHost.style.zIndex = '60';
    tipHost.style.pointerEvents = 'none';
    tipHost.style.top = '0';
    tipHost.style.left = '0';
    const shadow = tipHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>
      .tb-tip {
        position: fixed;
        pointer-events: none;
        opacity: 0;
        padding: 5px 10px;
        border-radius: 8px;
        border: 1px solid var(--card-border, var(--border, rgba(255, 255, 255, 0.12)));
        background: var(--popover, var(--card, #242424));
        color: var(--foreground, #ececec);
        font-family: var(--font-sans, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        font-size: 12px;
        white-space: nowrap;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
        transition: opacity 110ms ease;
      }
      .tb-tip.show { opacity: 1; }
    </style><div class="tb-tip">Toggle Context Panel <span style="opacity:.65;margin-left:4px">AGY</span></div>`;
    document.body.appendChild(tipHost);
    state.miniTipHost = tipHost;
    return tipHost;
  }

  function ensureTopbarButton() {
    if (state.stopped) return;
    const overviewBtn = findNativeOverviewButton();
    let host = state.miniBtnHost;
    if (!host || !host.isConnected) {
      document.getElementById(TOPBAR_BTN_ID)?.remove();
      host = document.createElement('span');
      host.id = TOPBAR_BTN_ID;
      const shadow = host.attachShadow({ mode: 'open' });
      const btnIcon = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6"/><path d="M5.2 10.6V8.2M8 10.6V5.4M10.8 10.6V6.8"/></svg>';
      shadow.innerHTML = '<style>' + TOPBAR_BTN_STYLE + '</style><button type="button" class="tb-btn" aria-label="Toggle Context Panel" aria-pressed="false" data-open="false">' + btnIcon + '</button>';
      const btn = shadow.querySelector('.tb-btn');
      const getTip = () => ensureTopbarTip().shadowRoot.querySelector('.tb-tip');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        getTip()?.classList.remove('show');
        setMiniOpen(!state.miniOpen);
      });
      btn.addEventListener('mouseenter', () => {
        const tip = getTip();
        if (!tip) return;
        const r = btn.getBoundingClientRect();
        tip.style.top = Math.round(r.bottom + 8) + 'px';
        tip.style.left = Math.max(8, Math.min(window.innerWidth - 210, Math.round(r.left + r.width / 2 - 96))) + 'px';
        tip.classList.add('show');
      });
      btn.addEventListener('mouseleave', () => getTip()?.classList.remove('show'));
      state.miniBtnHost = host;
    }

    if (overviewBtn && overviewBtn.parentElement) {
      host.style.position = '';
      host.style.top = '';
      host.style.right = '';
      host.style.zIndex = '';
      const ovRect = overviewBtn.getBoundingClientRect();
      const sz = Math.max(26, Math.min(32, Math.round(ovRect.height || 28)));
      host.style.setProperty('--agy-tb-size', sz + 'px');
      if (host.nextElementSibling !== overviewBtn) {
        overviewBtn.parentElement.insertBefore(host, overviewBtn);
      }
    } else if (!host.isConnected) {
      host.style.position = 'fixed';
      host.style.top = '8px';
      host.style.right = '168px';
      host.style.zIndex = '2147483640';
      document.body.appendChild(host);
    }

    syncTopbarButtonState();
    bindMiniExclusionListeners();
  }

  function bindMiniExclusionListeners() {
    if (state.miniListenersBound) return;
    state.miniListenersBound = true;

    state.miniOnDocClick = (ev) => {
      const nativeBtn = findNativeOverviewButton();
      if (nativeBtn && (ev.target === nativeBtn || nativeBtn.contains(ev.target))) {
        // User explicitly interacted with native Overview button -> allow Overview & close our panel
        disarmAutoOverviewSuppressor();
        if (state.miniOpen) setMiniOpen(false);
      }
    };
    state.miniOnDocPointerDown = (ev) => {
      const nativeBtn = findNativeOverviewButton();
      if (nativeBtn && (ev.target === nativeBtn || nativeBtn.contains(ev.target))) {
        disarmAutoOverviewSuppressor();
      }
    };
    state.miniOnKeyDown = (ev) => {
      if (ev.key === 'Escape' && state.miniOpen) {
        setMiniOpen(false);
        return;
      }
      // Antigravity shortcut Ctrl+Alt+O toggles native Overview Panel -> allow Overview & close ours
      if (ev.ctrlKey && ev.altKey && (ev.key === 'o' || ev.key === 'O')) {
        disarmAutoOverviewSuppressor();
        if (state.miniOpen) setMiniOpen(false);
      }
    };
    state.miniOnResize = () => {
      if (state.miniOpen) positionMiniPanel();
    };
    document.addEventListener('pointerdown', state.miniOnDocPointerDown, true);
    document.addEventListener('click', state.miniOnDocClick, true);
    document.addEventListener('keydown', state.miniOnKeyDown, true);
    window.addEventListener('resize', state.miniOnResize, { passive: true });
  }

  function checkNativeOverviewExclusion() {
    captureNativeOverviewMetrics();
    if (!state.miniOpen) return;
    // Allow 300ms grace period after we programmatically clicked native Overview to close it
    if (Date.now() - state.miniOpenedAt < 300) return;
    const nativeBtn = findNativeOverviewButton();
    if (isNativeOverviewOpen(nativeBtn)) {
      setMiniOpen(false);
    }
  }

  function refresh() {
    const layout = resolveSplitPanes(Boolean(state.side.conversationId || sideTabFromLocation()));
    ensurePaneHost(state.main, layout.mainInput);
    if (state.side.conversationId) {
      ensurePaneHost(state.side, layout.sideInput);
    }
    ensureTopbarButton();
    checkNativeOverviewExclusion();
    if (state.miniOpen) positionMiniPanel();
  }

  function update(payload) {
    if (state.stopped) return;
    if (payload?.quota) state.localQuota = payload.quota;
    if (payload?.quotaBar) state.localQuotaBar = payload.quotaBar;
    if (payload?.currency) state.localCurrency = payload.currency;
    if (payload?.miniPanel) state.miniData = payload.miniPanel;
    renderPane(state.main, payload);
    ensureTopbarButton();
    checkNativeOverviewExclusion();
    if (state.miniOpen) {
      renderMiniPanel(false);
      positionMiniPanel();
    }
  }

  function tick(expectedRevision) {
    if (state.stopped) return { needUpdate: false };
    ensureTopbarButton();
    checkNativeOverviewExclusion();
    if (!state.main.lastPayload || (expectedRevision && state.main.lastRevision !== expectedRevision)) {
      return { needUpdate: true };
    }
    renderPane(state.main, state.main.lastPayload);
    return { needUpdate: false };
  }

  function updateSide(payload, meta = {}) {
    if (state.stopped) return;
    const nextCid = String(meta?.conversationId || payload?.conversationId || '');
    const nextKind = String(meta?.kind || '');
    if (!nextCid) {
      clearSide();
      return;
    }
    if (state.side.conversationId && state.side.conversationId !== nextCid) {
      state.side.lastRenderedRevision = '';
    }
    state.side.conversationId = nextCid;
    state.side.tabKind = nextKind;
    if (payload?.currency) state.localCurrency = payload.currency;
    renderPane(state.side, payload);
  }

  function tickSide(sideCid, expectedRevision, kind = '') {
    if (state.stopped) return { needUpdate: false };
    const cid = String(sideCid || '');
    if (!cid) {
      clearSide();
      return { needUpdate: false };
    }
    if (
      !state.side.lastPayload ||
      state.side.conversationId !== cid ||
      (expectedRevision && state.side.lastRevision !== expectedRevision)
    ) {
      return { needUpdate: true };
    }
    state.side.tabKind = String(kind || state.side.tabKind || '');
    renderPane(state.side, state.side.lastPayload);
    return { needUpdate: false };
  }

  function clearSide() {
    const host = state.side.host || document.getElementById(SIDE_HOST_ID);
    if (host) {
      for (const popover of host.shadowRoot?.querySelectorAll('.runtime-popover:popover-open') || []) {
        try { popover.hidePopover(); } catch {}
      }
      host.remove();
    }
    restoreFooterSpacing(state.side);
    for (const badge of document.querySelectorAll('[data-agy-runtime-turn-usage][data-agy-pane="side"]')) {
      for (const popover of badge.shadowRoot?.querySelectorAll('.runtime-popover:popover-open') || []) {
        try { popover.hidePopover(); } catch {}
      }
      badge.remove();
    }
    state.side.host = null;
    state.side.shadow = null;
    state.side.footer = null;
    state.side.conversationId = '';
    state.side.tabKind = '';
    state.side.lastRevision = '';
    state.side.lastRenderedRevision = '';
    state.side.lastPayload = null;
  }

  function restoreFooterSpacing(pane) {
    const target = pane || state.main;
    const container = target.spacingContainer;
    if (container && container.style.paddingBottom === '7px') {
      if (target.previousPaddingBottom) container.style.setProperty('padding-bottom', target.previousPaddingBottom, target.previousPaddingPriority);
      else container.style.removeProperty('padding-bottom');
    }
    target.spacingContainer = null;
  }

  function stop() {
    state.stopped = true;
    document.getElementById('agy-quota-autoscan-cloak')?.remove();
    document.getElementById(OVERVIEW_CLOAK_STYLE_ID)?.remove();
    for (const el of document.querySelectorAll('[data-agy-cloak-ov="1"]')) el.removeAttribute('data-agy-cloak-ov');
    disarmAutoOverviewSuppressor();
    if (state.miniOnDocPointerDown) document.removeEventListener('pointerdown', state.miniOnDocPointerDown, true);
    if (state.miniOnDocClick) document.removeEventListener('click', state.miniOnDocClick, true);
    if (state.miniOnKeyDown) document.removeEventListener('keydown', state.miniOnKeyDown, true);
    if (state.miniOnResize) window.removeEventListener('resize', state.miniOnResize);
    state.miniBtnHost?.remove();
    state.miniTipHost?.remove();
    state.miniPanelHost?.remove();
    restoreFooterSpacing(state.main);
    restoreFooterSpacing(state.side);
    for (const host of [state.main.host, state.side.host, ...document.querySelectorAll('[data-agy-runtime-turn-usage], [data-agy-runtime-fork]')]) {
      for (const popover of host?.shadowRoot?.querySelectorAll('.runtime-popover:popover-open') || []) popover.hidePopover();
    }
  }

  globalThis.__AGY_MODEL_INSPECTOR_OVERLAY__ = {
    version: VERSION,
    build: BUILD,
    refresh,
    update,
    tick,
    updateSide,
    tickSide,
    clearSide,
    stop,
    drainForkRequests: () => [],
    drainQuotaSamples: () => [],
    resolveFork: () => {}
  };
  refresh();
})();
