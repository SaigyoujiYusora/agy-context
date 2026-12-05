/*
 * AGY Model Inspector page overlay.
 *
 * This file is evaluated in the Antigravity conversation renderer through the
 * local Chrome DevTools Protocol. It deliberately uses DOM APIs only: the
 * installed Antigravity app and its app.asar remain untouched.
 */
(function installAgyModelInspectorOverlay() {
  'use strict';

  const VERSION = 'runtime-overlay-v44';
  const BUILD = '20261205-quota-clean-v2';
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
  const NATIVE_BADGE_RE = /\/api\/(?:badge|fork-badge)\.svg(?:[?#]|$)/i;

  const previousOverlay = globalThis.__AGY_MODEL_INSPECTOR_OVERLAY__;
  if (previousOverlay && (previousOverlay.version !== VERSION || previousOverlay.build !== BUILD)) {
    previousOverlay.stop?.();
    document.getElementById(HOST_ID)?.remove();
    document.getElementById(SIDE_HOST_ID)?.remove();
    for (const badge of document.querySelectorAll('[data-agy-runtime-reply-badge-bar], [data-agy-runtime-reply-badge], [data-agy-runtime-turn-usage], [data-agy-runtime-fork]')) badge.remove();
  }
  if (previousOverlay?.version === VERSION && previousOverlay?.build === BUILD) {
    previousOverlay.refresh?.();
    return;
  }

  function createPaneState(kind, hostId, opts) {
    return {
      kind,
      hostId,
      showQuota: Boolean(opts.showQuota),
      allowFork: Boolean(opts.allowFork),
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
    main: createPaneState('main', HOST_ID, { showQuota: true, allowFork: true }),
    side: createPaneState('side', SIDE_HOST_ID, { showQuota: false, allowFork: false }),
    forkRequests: [],
    forkPending: null,
    localQuota: null,
    localQuotaBar: null,
    quotaRefreshing: false,
    quotaRefreshNote: '',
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
    .runtime-pill-wrap[data-key="context"] {
      flex: 0 0 auto;
    }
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
    .runtime-icon > svg {
      display: block;
      width: 14px;
      height: 14px;
      flex: none;
    }
    .runtime-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1;
    }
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
    .runtime-progress-used {
      display: flex;
      height: 100%;
      overflow: hidden;
      border-radius: inherit;
    }
    .runtime-progress-used > i {
      display: block;
      flex-shrink: 0;
      height: 100%;
    }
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
    .runtime-error { color: #f0a8a8; }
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
    .runtime-quota-bar > i {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: #4ade80;
    }
    .runtime-quota-bar > i.is-warn { background: #f59e0b; }
    .runtime-quota-bar > i.is-crit { background: #ef4444; }
    .runtime-quota-rows {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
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
    .runtime-quota-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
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
    .runtime-quota-cell-val.is-dim {
      color: var(--muted-foreground, #969aa6);
      font-weight: 400;
    }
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
    .runtime-quota-inline-l {
      display: inline-flex;
      align-items: baseline;
      gap: 3px;
      min-width: 0;
      overflow: hidden;
    }
    .runtime-quota-inline-r {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 3px;
      min-width: 0;
      overflow: hidden;
    }
    .runtime-quota-inline b {
      color: var(--foreground, #e6e8ef);
      font-weight: 500;
    }
    .runtime-quota-inline .dim {
      font-size: 10.5px;
      color: var(--muted-foreground, #8c91a0);
    }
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
    .runtime-quota-conf.is-low {
      color: #fbbf24;
      background: rgba(245, 158, 11, 0.15);
    }
    .runtime-quota-conf.is-mid {
      color: #f3f4f6;
      background: rgba(255, 255, 255, 0.11);
    }
    .runtime-quota-conf.is-high {
      color: #4ade80;
      background: rgba(74, 222, 128, 0.14);
    }
    .runtime-quota-conf.is-crit {
      color: #f87171;
      background: rgba(239, 68, 68, 0.16);
    }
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
    .runtime-quota-refresh:disabled {
      opacity: 0.6;
      cursor: wait;
    }
    .runtime-quota-refresh.is-spinning svg {
      animation: agy-quota-spin 0.85s linear infinite;
    }
    @keyframes agy-quota-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    :host([data-pane="side"]) .runtime-root {
      gap: 5px;
    }
    :host([data-pane="side"]) .runtime-pill {
      padding: 0 8px;
      gap: 5px;
    }
    :host([data-pane="side"]) .runtime-pill-wrap[data-key="quota"] {
      display: none !important;
    }
    @media (max-width: 560px) {
      .runtime-pill { padding: 0 7px; }
    }
    @media (max-width: 420px) {
      .runtime-pill-wrap[data-key="tokens"] { display: none; }
    }
  `;

  function esc(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function number(...values) {
    for (const value of values) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  function formatInteger(value) {
    const n = Math.max(0, Math.round(number(value)));
    return n.toLocaleString('en-US');
  }

  function formatCompact(value) {
    const n = Math.max(0, number(value));
    if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
    return formatInteger(n);
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.round(number(ms) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours) return `${hours}时 ${minutes}分`;
    if (minutes) return `${minutes}分 ${seconds}秒`;
    return `${seconds}秒`;
  }

  function formatUsd(value, detailed = false) {
    const n = number(value);
    if (!(n > 0)) return '';
    if (n < 0.0001) return '≈<$0.0001';
    if (n < 0.01) return `≈$${n.toFixed(detailed ? 4 : 3)}`;
    return `≈$${n.toFixed(2)}`;
  }

  function percent(value) {
    const n = Math.max(0, Math.min(100, number(value)));
    return `${n.toFixed(n >= 10 ? 0 : 1)}%`;
  }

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
      input + cacheRead > 0 ? cacheRead / (input + cacheRead) * 100 : 0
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
    const teamInput = hasChildren
      ? number(sessionStats.teamUncachedInputTokens, fleet?.team?.inputTokens, input)
      : input;
    const teamCacheRead = hasChildren
      ? number(sessionStats.teamCacheReadTokens, fleet?.team?.cacheReadTokens, cacheRead)
      : cacheRead;
    const teamOutput = hasChildren
      ? number(sessionStats.teamOutputTokens, fleet?.team?.outputTokens, output)
      : output;
    const teamCacheHit = hasChildren
      ? number(
          sessionStats.teamCacheHitPct,
          fleet?.team?.cacheHitPct,
          teamInput + teamCacheRead > 0 ? teamCacheRead / (teamInput + teamCacheRead) * 100 : cacheHit
        )
      : cacheHit;
    return {
      __normalized: true,
      conversationId: String(payload.conversationId || summary.conversationId || ''),
      payload,
      summary,
      totals,
      latest,
      analytics,
      head,
      counts,
      timing,
      sessionStats,
      fleet,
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
      usd: teamUsd,
      quota: payload.quota || state.localQuota || null,
      quotaBar: payload.quotaBar || state.localQuotaBar || null,
      revision: String(payload.revision || [summary.invocationCount, teamTotalTokens, subagentCount, sideQuestionCount, contextUsed].join(':'))
    };
  }

  function rows(entries) {
    return entries
      .filter((entry) => entry && entry[1] !== '' && entry[1] !== undefined && entry[1] !== null)
      .map(([label, value]) => `<div class="runtime-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`)
      .join('') || '<div class="runtime-empty">暂无统计数据</div>';
  }

  const CONTEXT_CATEGORIES = {
    system: {label:'系统提示词',color:'#b8bec8'},
    tools: {label:'工具定义',color:'#aa8cff'},
    user: {label:'用户消息',color:'#56c88d'},
    inject: {label:'注入内容',color:'#edb866'},
    skill: {label:'技能注入',color:'#ed8bb6'},
    assistant: {label:'对话消息',color:'#6ba6f2'},
    messages: {label:'对话消息',color:'#6ba6f2'},
    tool: {label:'工具结果',color:'#56c4cc'}
  };

  function contextBuckets(model) {
    return model.buckets.map(item => {
      const key = String(item.key || item.name || 'unknown');
      const definition = CONTEXT_CATEGORIES[key] || {label:item.label || key,color:'#9ca3af'};
      return {key,...definition,tokens:Math.max(0,number(item.tokens,item.value))};
    }).filter(item => item.tokens > 0);
  }

  function bucketRows(model) {
    return contextBuckets(model).map(item =>
      `<div class="runtime-dot-row"><i style="background:${item.color}"></i><span>${esc(item.label)}</span><strong>~${esc(formatCompact(item.tokens))}</strong></div>`
    ).join('') || '<div class="runtime-empty">暂无上下文构成数据</div>';
  }

  function contextBar(model, pct) {
    const buckets = contextBuckets(model);
    const total = buckets.reduce((sum,item) => sum + item.tokens,0);
    const segments = buckets.map(item => `<i data-context-category="${esc(item.key)}" style="width:${item.tokens / total * 100}%;background:${item.color}" title="${esc(item.label)}：${formatInteger(item.tokens)} tok"></i>`).join('');
    return `<div class="runtime-progress" role="img" aria-label="上下文已用 ${esc(percent(pct))}，按分类显示"><div class="runtime-progress-used" style="width:${Math.max(0,Math.min(100,pct))}%">${segments}</div></div>`;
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
      .map(el => ({ el, rect: el.getBoundingClientRect() }))
      .filter(item => item.rect.width > 40 && item.rect.height > 10)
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
        const rightResp = [...document.querySelectorAll('[data-testid="agent-response"]')]
          .find(el => {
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
    // Match the pill's lower gap to the upper gap measured from the composer's outer ring.
    pane.spacingContainer?.style.setProperty('padding-bottom', '7px');
    document.getElementById(`${pane.hostId}-page-style`)?.remove();
    // Keep one node per pane across React parent replacements.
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
    // AGY's outer CSS reset overrides normal :host margins across the shadow boundary.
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
      shadow.innerHTML = `<style>${STYLE}</style><div class="runtime-root" role="status" aria-label="${pane.kind === 'side' ? '侧栏会话状态栏' : 'DSH 会话状态栏'}">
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
    button.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    button?.addEventListener('click', () => {
      if (popover.matches(':popover-open') && wrap.dataset.clicked === 'true') { close(); wrap.dataset.clicked = 'false'; }
      else { open(); wrap.dataset.clicked = 'true'; }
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
        const turns = model.turns;
        const steps = model.steps;
        const toolMs = model.toolMs;
        const llmMs = model.llmMs;
        const ttft = model.ttft;
        const hasChildren = model.hasChildren;
        const totalTokens = hasChildren ? model.teamTotalTokens : model.ownTotalTokens;
        const contextPct = model.contextWindow > 0 ? model.contextUsed / model.contextWindow * 100 : 0;
        const latestName = model.latest.modelDisplayName || model.latest.responseModel || model.latest.sentModel || '未识别模型';
        const q = host.shadowRoot;
        const sessionLabel = `${formatInteger(turns)} 轮 ${formatInteger(steps)} 步 · ${formatInteger(model.decodeTps)} tok/s`;
        const compactUsd = formatUsd(model.teamUsd, false);
        const detailedUsd = formatUsd(model.teamUsd, true);
        const shownCacheHit = hasChildren ? model.teamCacheHit : model.cacheHit;
        const tokenLabel = `${formatCompact(totalTokens)} tok · 缓存命中 ${percent(shownCacheHit)}${compactUsd ? ` · ${compactUsd}` : ''}`;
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
        const ownDetailedUsd = formatUsd(model.ownUsd, true);
        const subDetailedUsd = formatUsd(model.subagentUsd, true);
        const sqDetailedUsd = formatUsd(model.sideQuestionUsd, true);
        const tokenHeaderTitle = hasChildren
          ? (model.subagentCount > 0 && model.sideQuestionCount > 0
              ? 'Token 用量 (含子代理/侧边提问)'
              : model.sideQuestionCount > 0
                ? 'Token 用量 (含侧边提问)'
                : 'Token 用量 (含子代理)')
          : 'Token 用量';
        const tokenRows = hasChildren
          ? [
              ['当前会话', `${formatCompact(model.ownTotalTokens)} tok${ownDetailedUsd ? ` · ${ownDetailedUsd}` : ''}`],
              ...(model.subagentCount > 0
                ? [[`子 Agent × ${formatInteger(model.subagentCount)}`, `${formatCompact(model.subagentTokens)} tok${subDetailedUsd ? ` · ${subDetailedUsd}` : ''}`]]
                : []),
              ...(model.sideQuestionCount > 0
                ? [[`Side Question × ${formatInteger(model.sideQuestionCount)}`, `${formatCompact(model.sideQuestionTokens)} tok${sqDetailedUsd ? ` · ${sqDetailedUsd}` : ''}`]]
                : []),
              ['缓存命中 (合计)', `${percent(model.teamCacheHit)}（主会话 ${percent(model.cacheHit)}）`],
              ['未缓存输入 (合计)', `${formatInteger(model.teamInput)} tok`],
              ['缓存读取 (合计)', `${formatInteger(model.teamCacheRead)} tok`],
              ['输出 (合计)', `${formatInteger(model.teamOutput)} tok`],
              ['估算总费用', detailedUsd || '暂不可用']
            ]
          : [
              ['缓存命中', percent(model.cacheHit)],
              ['未缓存输入', `${formatInteger(model.input)} tok`],
              ['缓存读取', `${formatInteger(model.cacheRead)} tok`],
              ['输出', `${formatInteger(model.output)} tok`],
              ['估算费用', detailedUsd || '暂不可用']
            ];
        q.querySelector('[data-popover="tokens"]').innerHTML = `<div class="runtime-popover-header"><span>${esc(tokenHeaderTitle)}</span><strong>${esc(formatInteger(totalTokens))} tok</strong></div>${rows(tokenRows)}`;
        q.querySelector('[data-popover="context"]').innerHTML = `<div class="runtime-popover-header"><span>上下文用量</span><strong>${esc(percent(contextPct))} · ~${esc(formatCompact(model.contextUsed))} / ${esc(formatCompact(model.contextWindow))}</strong></div>${contextBar(model, contextPct)}${bucketRows(model)}${model.contextEstimateNote ? '<div class="runtime-empty" style="font-size:11px">'+esc(model.contextEstimateNote)+'</div>' : ''}`;
        if (pane.showQuota) renderQuota(q, model);
        for (const popover of q.querySelectorAll('.runtime-popover:popover-open')) positionPopover(popover, popover.parentElement.querySelector('button'));
        for (const wrap of q.querySelectorAll('.runtime-pill-wrap')) {
          const button = wrap.querySelector('button');
          const k = wrap.dataset.key;
          button?.setAttribute('title', k === 'session' ? '会话统计' : k === 'tokens' ? 'Token 用量' : k === 'quota' ? '5h / 周额度反推' : '上下文用量');
        }
      }
    }

    if (pane.kind === 'main') hideNativeBadges();
    if (paneRoot) injectReplyBadges(pane, model, paneRoot);
  }

  function hideNativeBadges() {
    for (const widget of document.querySelectorAll('[data-testid="agent-response"] button[title="对话分支 (Conversation Fork)"]')) {
      if (widget.dataset.agyNativeWidgetHidden === '1') continue;
      if (/^(?:🌿\s*)?(?:分支|AGY Conversation Fork)$/.test(widget.textContent.trim())) {
        widget.dataset.agyNativeWidgetHidden = '1';
        widget.style.setProperty('display', 'none', 'important');
      }
    }

    for (const img of document.querySelectorAll('img')) {
      const src = String(img.currentSrc || img.src || '');
      if (img.dataset.agyCheckedSrc === src) continue;
      img.dataset.agyCheckedSrc = src;
      if (!NATIVE_BADGE_RE.test(src) && !/AGY (?:Model Inspector|Conversation Fork)/i.test(img.alt || '')) continue;
      if (img.closest('[data-agy-runtime-reply-badge]')) continue;
      // AGY wraps markdown sidecar links in a button with its own purple icon.
      // Hide that entire native widget; the independent bar is appended below.
      const wrapper = img.closest('button') || img.closest('a') || img.closest('span.inline-flex') || img;
      if (wrapper.getAttribute('data-agy-native-badge-hidden') !== 'true') {
        wrapper.setAttribute('data-agy-native-badge-hidden', 'true');
        wrapper.style.setProperty('display', 'none', 'important');
      }
    }
  }

  // Original DSH ICON_SYMBOLS: branch-outline, database-outline, gauge-outline.
  // @deepseek-ai/dsh-web-frontend 0.2.2-rc.2, MIT, Copyright (c) 2026 DeepSeek.
  // See vendor/LICENSE.dsh-icons. Regular icons use a 16px viewBox and 1px stroke.
  const svgIcon = content => '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke-width="1" aria-hidden="true">' + content + '</svg>';
  const BRANCH_ICON = svgIcon('<path d="M1.01503 8.0001L5.6964 8.0001C6.41913 8.0001 6.78049 8.0001 7.12115 7.91951C7.4232 7.84804 7.71233 7.73014 7.97821 7.57C8.27809 7.38939 8.5364 7.13669 9.05303 6.63129L11.3281 4.40564" stroke="currentColor"/><path d="M1.01221 7.9999L5.6964 7.9999C6.41913 7.9999 6.78049 7.9999 7.12115 8.08049C7.4232 8.15196 7.71233 8.26986 7.97821 8.43C8.27809 8.61061 8.5364 8.86331 9.05303 9.36871L11.3281 11.5944" stroke="currentColor"/><circle cx="12.4502" cy="3.3079" r="1.56962" stroke="currentColor"/><circle cx="12.4502" cy="12.6921" r="1.56962" stroke="currentColor"/>');
  const DATABASE_ICON = svgIcon('<path d="M13.1967 5.1869C13.7232 4.77378 14.0003 4.30517 14.0001 3.82819C14.0003 3.3512 13.7232 2.88259 13.1967 2.46947C12.6702 2.05635 11.9128 1.71328 11.0006 1.47475C10.0885 1.23621 9.05371 1.11062 8.00039 1.1106C6.94707 1.11057 5.9123 1.23612 5.00009 1.47461C4.08742 1.71301 3.32948 2.05604 2.80249 2.46919C2.2755 2.88235 1.99805 3.35106 1.99805 3.82819C1.99805 4.30531 2.2755 4.77402 2.80249 5.18718C3.32948 5.60033 4.08742 5.94336 5.00009 6.18176C5.9123 6.42025 6.94707 6.5458 8.00039 6.54578C9.05371 6.54575 10.0885 6.42016 11.0006 6.18163C11.9128 5.94309 12.6702 5.60002 13.1967 5.1869Z" stroke="currentColor"/><path d="M2 3.80371V11.7848M14 3.80371V11.7848" stroke="currentColor"/><path d="M2 7.81396C2 8.60524 2.63214 9.36411 3.75736 9.92363C4.88258 10.4832 6.4087 10.7975 8 10.7975C9.5913 10.7975 11.1174 10.4832 12.2426 9.92363C13.3679 9.36411 14 8.60524 14 7.81396" stroke="currentColor"/><path d="M2 11.7847C2 12.6081 2.63214 13.3977 3.75736 13.98C4.88258 14.5622 6.4087 14.8893 8 14.8893C9.5913 14.8893 11.1174 14.5622 12.2426 13.98C13.3679 13.3977 14 12.6081 14 11.7847" stroke="currentColor"/>');
  const GAUGE_ICON = svgIcon('<path d="M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096" stroke="currentColor"/><path d="M8 8.49994L11.6114 4.88855" stroke="currentColor"/><path d="M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z" fill="currentColor"/>');
  const QUOTA_ICON = svgIcon('<circle cx="8" cy="8" r="6" stroke="currentColor"/><path d="M8 4.4V8L10.6 9.6" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>');
  const REFRESH_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.73"/><path d="M13.5 2.5v2.75h-2.75"/></svg>';

  function formatShortUsd(value) {
    const n = number(value);
    if (!(n > 0)) return '$0';
    if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
    if (n >= 100) return `$${Math.round(n)}`;
    if (n >= 10) return `$${n.toFixed(1)}`;
    return `$${n.toFixed(2)}`;
  }

  function formatCompactUsd(value) {
    const n = number(value);
    if (!(n > 0)) return '$0';
    if (n >= 10000) return `$${(n / 1000).toFixed(1)}k`;
    if (n >= 1000) return `$${(n / 1000).toFixed(n >= 9950 ? 0 : 1)}k`;
    return formatShortUsd(n);
  }

  function formatCompactCalls(value) {
    const n = Math.max(0, Math.round(number(value)));
    if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k`;
    return formatInteger(n);
  }

  function formatShortDuration(ms) {
    const totalMin = Math.max(0, Math.round(number(ms) / 60000));
    if (totalMin < 1) return '<1m';
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
    return `${m}m`;
  }

  function formatCountdown(ms) {
    const totalMin = Math.max(0, Math.round(number(ms) / 60000));
    if (totalMin < 1) return '即将重置';
    return `${formatShortDuration(ms)} 后重置`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatFullDateTime(ms) {
    const n = number(ms);
    if (!(n > 0)) return '--';
    const d = new Date(n);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function formatShortAtTime(ms, windowType) {
    const n = number(ms);
    if (!(n > 0)) return '';
    const d = new Date(n);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (sameDay) return windowType === 'weekly' ? `今天 ${hm}` : hm;
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`;
  }

  function formatNextRefresh(nextMs) {
    const n = number(nextMs);
    if (!(n > 0)) return '自动刷新中';
    const remMs = n - Date.now();
    if (remMs <= 15000) return '即将自动刷新';
    if (remMs < 60000) return `${Math.ceil(remMs / 1000)}s 后自动刷新`;
    return `${formatShortDuration(remMs)} 后自动刷新`;
  }

  function detectActiveQuotaPool(model) {
    const probe = [
      model?.latest?.sentModel,
      model?.latest?.responseModel,
      model?.latest?.modelDisplayName,
      model?.latest?.apiProvider
    ].filter(Boolean).join(' ').toLowerCase();
    return /claude|anthropic|gpt|openai/.test(probe) ? 'claude_gpt' : 'gemini';
  }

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

  function formatLeftPct(win, expiredText = '已重置') {
    if (!win?.sampled) return '--';
    if (win.expired) return expiredText;
    const v = number(win.latest?.leftPct, 100);
    if (v >= 99.95) return '100%';
    return win.latest?.exactFraction ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
  }

  function buildDepletionRowHtml(win) {
    const dep = win?.depletion;
    if (!dep || dep.status === 'unstarted' || dep.status === 'expired') {
      return '<div class="runtime-quota-sub"><span>预计用完</span><strong>暂无速率</strong></div>';
    }
    if (dep.status === 'insufficient') {
      return `<div class="runtime-quota-sub" title="${esc(`当前已消耗 ${dep.usedPct ?? 0}%，满 1% 后推算耗尽时间`)}"><span>预计用完</span><strong>待消耗 ≥1%</strong></div>`;
    }
    if (dep.status === 'exhausted') {
      return '<div class="runtime-quota-sub"><span>预计用完</span><strong><span class="runtime-quota-conf is-crit">已用完</span></strong></div>';
    }
    if (dep.status === 'predicted') {
      const ratePart = `本周期均速 ${dep.pctPerHour}%/h${dep.usdPerHour > 0 ? `（~${formatShortUsd(dep.usdPerHour)}/h）` : ''}`;
      const fullAt = formatFullDateTime(dep.exhaustAtMs);
      const tip = dep.beforeReset
        ? `${ratePart}，预计 ${fullAt} 用完，早于重置 ${formatShortDuration(dep.marginBeforeResetMs)}`
        : `${ratePart}，按当前节奏预计 ${fullAt} 用完，晚于重置`;
      if (dep.beforeReset) {
        const atStr = formatShortAtTime(dep.exhaustAtMs, win.windowType);
        const badgeCls = dep.urgency === 'critical' ? 'is-crit' : 'is-low';
        const badgeTxt = dep.urgency === 'critical' ? '即将耗尽' : '早于重置';
        const val = `约 ${formatShortDuration(dep.etaMs)}${atStr ? ` (${atStr})` : ''}`;
        return `<div class="runtime-quota-sub" title="${esc(tip)}"><span>预计用完</span><strong>${esc(val)}<span class="runtime-quota-conf ${badgeCls}">${badgeTxt}</span></strong></div>`;
      }
      const val = dep.etaMs > 30 * 86400000 ? '' : `约 ${formatShortDuration(dep.etaMs)}`;
      return `<div class="runtime-quota-sub" title="${esc(tip)}"><span>预计用完</span><strong>${esc(val)}<span class="runtime-quota-conf is-high">重置前够用</span></strong></div>`;
    }
    return '<div class="runtime-quota-sub"><span>预计用完</span><strong>暂无速率</strong></div>';
  }

  function renderQuotaWindowBlock(title, win, popoverStyle = 'grid') {
    if (!win || !win.sampled) {
      return `<div class="runtime-row"><span>${esc(title)}</span><strong>未采样</strong></div>`;
    }
    const leftPct = win.expired ? 100 : number(win.latest?.leftPct, 100);
    const leftPctLabel = formatLeftPct(win, '100%');
    const barClass = leftPct <= 15 ? 'is-crit' : leftPct <= 40 ? 'is-warn' : '';
    const resetText = win.expired
      ? '已重置'
      : win.latest?.remainingMs
        ? formatCountdown(win.latest.remainingMs)
        : '尚未计费';
    const usage = win.liveUsage || { usd: 0, totalTokens: 0, calls: 0 };
    const est = win.estimate;
    const isIdleWindow = !win.expired && !win.latest?.resetAtMs && !(usage.calls > 0) && !est;
    if (isIdleWindow) {
      return `
        <div class="runtime-row"><span>${esc(title)}</span><strong>剩 ${esc(leftPctLabel)} (${esc(resetText)})</strong></div>
        <div class="runtime-quota-bar"><i class="${barClass}" style="width:${Math.max(0, Math.min(100, leftPct))}%"></i></div>
        <div class="runtime-quota-rows">
          <div class="runtime-quota-inline">
            <span class="runtime-quota-inline-l">本周期暂无调用</span>
            <span class="runtime-quota-inline-sep" aria-hidden="true"></span>
            <span class="runtime-quota-inline-r">待消耗 ≥1%</span>
          </div>
        </div>
      `;
    }

    const estTierInfo = (e) => {
      const fallbackTier = e.maxUsedPctObserved >= 10 ? 'high' : e.maxUsedPctObserved >= 3 ? 'mid' : 'low';
      const tier = e.confidenceTier === 'high' || e.confidenceTier === 'mid' || e.confidenceTier === 'low'
        ? e.confidenceTier
        : fallbackTier;
      const confLabel = tier === 'high' ? '高置信' : tier === 'mid' ? '收敛中' : '样本偏少';
      const confTip = `已观测最高消耗 ${e.maxUsedPctObserved ?? '?'}%，估算误差约 ±${e.relErrPct ?? '?'}%`;
      return { tier, confLabel, confTip };
    };

    const spendTip = usage.calls > 0
      ? `本周期实耗 ~${formatShortUsd(usage.usd)} · ${formatCompact(usage.totalTokens)} tok (${formatInteger(usage.calls)}次)`
      : '本周期暂无调用';
    const depRowHtml = buildDepletionRowHtml(win);

    let metricsHtml = '';
    if (popoverStyle === 'inline') {
      const leftInner = usage.calls > 0
        ? `耗 <b>~${esc(formatCompactUsd(usage.usd))}</b><span class="dim">${esc(formatCompact(usage.totalTokens))}·${esc(formatCompactCalls(usage.calls))}次</span>`
        : '本周期暂无调用';
      let rightInner = '待消耗 ≥1%';
      let rightTip = '';
      if (est?.status === 'estimated') {
        const { tier, confLabel, confTip } = estTierInfo(est);
        rightTip = `推算总额度 ~${formatShortUsd(est.estTotalUsd)} (${formatShortUsd(est.lowUsd)}–${formatShortUsd(est.highUsd)}) · ${confTip}`;
        rightInner = `额 <b>~${esc(formatCompactUsd(est.estTotalUsd))}</b><span class="dim">±${esc(est.relErrPct ?? '?')}%</span><span class="runtime-quota-conf is-${tier}">${esc(confLabel)}</span>`;
      } else if (est?.status === 'lower_bound') {
        rightTip = '当前仍为 100% 满额，仅能确定总额下界';
        rightInner = `额 <b>&gt;${esc(formatCompactUsd(est.minBoundUsd))}</b><span class="runtime-quota-conf is-low">仅下界</span>`;
      }
      metricsHtml = `
        <div class="runtime-quota-inline">
          <span class="runtime-quota-inline-l" title="${esc(spendTip)}">${leftInner}</span>
          <span class="runtime-quota-inline-sep" aria-hidden="true"></span>
          <span class="runtime-quota-inline-r" title="${esc(rightTip)}">${rightInner}</span>
        </div>
      `;
    } else {
      const gridCls = popoverStyle === 'grid_box' ? 'runtime-quota-grid is-boxed' : 'runtime-quota-grid';
      const leftTopVal = usage.calls > 0 ? `~${formatShortUsd(usage.usd)}` : '$0';
      const leftBot = usage.calls > 0
        ? `${formatCompact(usage.totalTokens)} tok · ${formatInteger(usage.calls)}次`
        : '本周期暂无调用';
      let rightTopHtml = '<span class="runtime-quota-cell-val is-dim">待消耗 ≥1%</span>';
      let rightBotText = '样本积累中';
      let rightTip = '';
      if (est?.status === 'estimated') {
        const { tier, confLabel, confTip } = estTierInfo(est);
        rightTip = confTip;
        rightTopHtml = `<span class="runtime-quota-cell-val">~${esc(formatShortUsd(est.estTotalUsd))}<span class="runtime-quota-conf is-${tier}">${esc(confLabel)}</span></span>`;
        rightBotText = `${formatShortUsd(est.lowUsd)}–${formatShortUsd(est.highUsd)}`;
      } else if (est?.status === 'lower_bound') {
        rightTip = '当前仍为 100% 满额，仅能确定总额下界';
        rightTopHtml = `<span class="runtime-quota-cell-val">&gt; ${esc(formatShortUsd(est.minBoundUsd))}<span class="runtime-quota-conf is-low">仅下界</span></span>`;
        rightBotText = '满额推算下界';
      }
      metricsHtml = `
        <div class="${gridCls}">
          <div class="runtime-quota-cell" title="${esc(spendTip)}">
            <div class="runtime-quota-cell-top"><span>消耗</span><span class="runtime-quota-cell-val">${esc(leftTopVal)}</span></div>
            <div class="runtime-quota-cell-bot">${esc(leftBot)}</div>
          </div>
          <span class="runtime-quota-grid-sep" aria-hidden="true"></span>
          <div class="runtime-quota-cell" title="${esc(rightTip)}">
            <div class="runtime-quota-cell-top"><span>预估</span>${rightTopHtml}</div>
            <div class="runtime-quota-cell-bot">${esc(rightBotText)}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="runtime-row"><span>${esc(title)}</span><strong>剩 ${esc(leftPctLabel)} (${esc(resetText)})</strong></div>
      <div class="runtime-quota-bar"><i class="${barClass}" style="width:${Math.max(0, Math.min(100, leftPct))}%"></i></div>
      <div class="runtime-quota-rows">
        ${metricsHtml}
        ${depRowHtml}
      </div>
    `;
  }

  function formatQuotaPillLabel(quota, quotaBar, activePoolKey) {
    const qb = {
      enabled: quotaBar?.enabled !== false,
      gemini5h: quotaBar?.gemini5h !== undefined ? Boolean(quotaBar.gemini5h) : true,
      geminiWeekly: Boolean(quotaBar?.geminiWeekly),
      claude5h: Boolean(quotaBar?.claude5h),
      claudeWeekly: Boolean(quotaBar?.claudeWeekly)
    };
    const gPool = quota?.pools?.gemini;
    const cPool = quota?.pools?.claude_gpt;
    const pctStr = (win) => formatLeftPct(win, '重置');
    const singleWinStr = (prefix, tag, win) => {
      if (!win?.sampled) return `${prefix}${tag} --`;
      const left = formatLeftPct(win, '已重置');
      const usd = win.estimate?.status === 'estimated' ? ` · ~${formatShortUsd(win.estimate.estTotalUsd)}` : '';
      return `${prefix}${tag} ${left}${usd}`;
    };

    const gSel = [qb.gemini5h ? '5h' : '', qb.geminiWeekly ? 'wk' : ''].filter(Boolean);
    const cSel = [qb.claude5h ? '5h' : '', qb.claudeWeekly ? 'wk' : ''].filter(Boolean);
    const totalSel = gSel.length + cSel.length;

    if (totalSel === 0) {
      const pool = quota?.pools?.[activePoolKey] || gPool;
      const prefix = activePoolKey === 'claude_gpt' ? 'C/G ' : '';
      return singleWinStr(prefix, '5h', pool?.fiveHour);
    }
    if (totalSel === 1) {
      if (qb.gemini5h) return singleWinStr('', '5h', gPool?.fiveHour);
      if (qb.geminiWeekly) return singleWinStr('', '周', gPool?.weekly);
      if (qb.claude5h) return singleWinStr('C/G ', '5h', cPool?.fiveHour);
      return singleWinStr('C/G ', '周', cPool?.weekly);
    }
    if (gSel.length === 2 && cSel.length === 0) {
      return `5h ${pctStr(gPool?.fiveHour)} · 周 ${pctStr(gPool?.weekly)}`;
    }
    if (cSel.length === 2 && gSel.length === 0) {
      return `C/G 5h ${pctStr(cPool?.fiveHour)} · 周 ${pctStr(cPool?.weekly)}`;
    }
    const fmtPoolCompact = (tag, pool, has5h, hasWk) => {
      if (has5h && hasWk) return `${tag} ${pctStr(pool?.fiveHour)}/${pctStr(pool?.weekly)}`;
      if (has5h) return `${tag} 5h ${pctStr(pool?.fiveHour)}`;
      return `${tag} 周 ${pctStr(pool?.weekly)}`;
    };
    const parts = [];
    if (gSel.length) parts.push(fmtPoolCompact('G', gPool, qb.gemini5h, qb.geminiWeekly));
    if (cSel.length) parts.push(fmtPoolCompact('C/G', cPool, qb.claude5h, qb.claudeWeekly));
    return parts.join(' · ');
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
    if (!quota || !quota.hasSamples) {
      labelEl.textContent = state.quotaRefreshing ? '刷新中…' : '额度推算';
      const emptyFoot = state.quotaRefreshing ? '正在刷新…' : '上次更新 -- · 等待首次刷新';
      popEl.innerHTML = `<div class="runtime-empty" style="padding-top:0">正在等待首次额度读取，结合本地调用记录自动反推 5h 与周总额度。</div><div class="runtime-quota-foot"><span>${esc(emptyFoot)}</span>${refreshBtn}</div>`;
      return;
    }

    const activePoolKey = detectActiveQuotaPool(model);
    const activePool = quota.pools?.[activePoolKey] || quota.pools?.gemini;
    const otherPoolKey = activePoolKey === 'gemini' ? 'claude_gpt' : 'gemini';
    const otherPool = quota.pools?.[otherPoolKey];

    labelEl.textContent = formatQuotaPillLabel(quota, quotaBar, activePoolKey);

    const popoverStyle = ['grid', 'grid_box', 'inline'].includes(quotaBar?.popoverStyle) ? quotaBar.popoverStyle : 'grid';
    const renderPoolSection = (pool, isActive) => {
      if (!pool || (!pool.fiveHour?.sampled && !pool.weekly?.sampled)) return '';
      return `<div class="runtime-quota-section">
        <div class="runtime-quota-pool-title"><span>${esc(pool.label || 'Pool')}</span>${isActive ? '<span class="runtime-quota-badge">当前模型池</span>' : ''}</div>
        ${renderQuotaWindowBlock('5h 额度', pool.fiveHour, popoverStyle)}
        ${renderQuotaWindowBlock('周额度', pool.weekly, popoverStyle)}
      </div>`;
    };

    const lastAtMs = quota.lastCheckedAtMs || quota.lastSampledAtMs;
    const footNote = state.quotaRefreshing
      ? '正在刷新…'
      : state.quotaRefreshNote
        ? `刷新提示：${state.quotaRefreshNote}`
        : `上次更新 ${formatFullDateTime(lastAtMs)} · ${formatNextRefresh(quota.nextRefreshAtMs)}`;
    popEl.innerHTML =
      renderPoolSection(activePool, true) +
      renderPoolSection(otherPool, false) +
      `<div class="runtime-quota-foot"><span title="${esc(footNote)}">${esc(footNote)}</span>${refreshBtn}</div>`;
  }

  // DSH ContextMeter.tsx: r=5.5, 14px viewBox, a round-capped 2px arc.
  function contextRing(pct) {
    const circumference = 2 * Math.PI * 5.5;
    const dash = circumference * Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
    return '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5.5" stroke="var(--border,#444)" stroke-width="2"/><circle data-progress-arc cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + circumference + '" transform="rotate(-90 7 7)"/></svg>';
  }

  function findActionRow(response) {
    const footer = response.nextElementSibling;
    if (!footer) return null;
    const copy = footer.querySelector('button[aria-label="Copy"]');
    const good = footer.querySelector('button[aria-label="Good response"]');
    const bad = footer.querySelector('button[aria-label="Bad response"]');
    if (!copy || !good || !bad) return null;
    // The closest shared row is AGY's native icon group; its outer row also
    // contains the timestamp and must not receive extra standalone controls.
    for (let row = copy.parentElement; row && footer.contains(row); row = row.parentElement) {
      const css = getComputedStyle(row);
      if (row.contains(good) && row.contains(bad) && css.display.includes('flex') && css.flexDirection === 'row') return row;
    }
    return null;
  }

  function injectReplyBadges(pane, model, paneRoot) {
    if (!paneRoot || typeof paneRoot.querySelectorAll !== 'function') return;
    const responses = [...paneRoot.querySelectorAll('[data-testid="agent-response"]')];
    const trends = model.analytics.trends || [];
    const totalTurns = Number(model.analytics.sessionStats?.turns || 0);
    const byIndex = new Map(trends.map(t => [Number(t.idx) - 1, t]));
    for (const [responseIndex, target] of responses.entries()) {
      let row = target._agyActionRow;
      if (!row || !row.isConnected) {
        row = findActionRow(target);
        if (row) target._agyActionRow = row;
      }
      if (!row) continue;
      if (!pane.allowFork) {
        for (const strayFork of row.querySelectorAll('[data-agy-runtime-fork]')) strayFork.remove();
      }
      const legacy = [...target.querySelectorAll('img')].find(img => /\/api\/badge\.svg/.test(img.src));
      const legacyIndex = legacy ? new URL(legacy.src).searchParams.get('idx') : null;
      let turn = legacyIndex !== null ? byIndex.get(Number(legacyIndex))?.turn : null;
      if (!turn && target.parentElement?.dataset?.turnContent === 'latest') turn = totalTurns;
      if (!turn && responses.length === totalTurns) turn = responseIndex + 1;
      // Avoid assigning a guessed total to a virtualized historical reply.
      if (!turn) continue;
      const records = model.invocations.filter(inv => byIndex.get(Number(inv.idx))?.turn === turn);
      if (!records.length) continue;
      const sum = key => records.reduce((n, inv) => n + Number(inv[key] || 0), 0);
      const input = sum('inputTokens'), cache = sum('cacheReadTokens');
      const output = sum('outputTokens'), thinking = sum('thinkingOutputTokens');
      const total = input + cache + output;
      const hit = input + cache ? cache / (input + cache) * 100 : 0;
      let host = row.querySelector('[data-agy-runtime-turn-usage]');
      if (!host) {
        host = document.createElement('span');
        host.setAttribute('data-agy-runtime-turn-usage', String(turn));
        host.dataset.agyPane = pane.kind;
        row.appendChild(host);
        const shadow = host.attachShadow({mode:'open'});
        shadow.innerHTML = '<style>' + STYLE + ':host{display:inline-flex;width:auto;flex:0 0 auto;height:24px;margin-left:2px;contain:none;font-size:12px}.runtime-pill{border:0;background:transparent;padding:0 5px;height:24px;gap:5px;max-width:none;color:var(--secondary-foreground,var(--muted-foreground,#aaa))}.runtime-pill:hover,.runtime-pill[aria-expanded=true]{background:var(--muted,rgba(128,128,128,.13))}.runtime-popover{width:min(520px,calc(100vw - 24px));padding:18px 20px;border-radius:14px}.runtime-row{font-size:14px;align-items:baseline}.runtime-row strong{max-width:74%;overflow-wrap:anywhere;white-space:normal}.runtime-popover-header{font-size:15px}.runtime-popover-header>span{display:flex;align-items:center;gap:8px}</style><span class="runtime-pill-wrap"><button type="button" class="runtime-pill" aria-label="本轮用量" aria-expanded="false">' + DATABASE_ICON + '<span class="runtime-label"></span></button><div popover="manual" class="runtime-popover"></div></span>';
        bindPopover(shadow.querySelector('.runtime-pill-wrap'));
      } else {
        host.dataset.agyPane = pane.kind;
      }
      const boundKey = `${pane.kind}:${pane.conversationId || ''}:${model.revision || ''}:${turn}:${total}:${records.length}`;
      if (host.dataset.agyBoundKey !== boundKey) {
        host.dataset.agyBoundKey = boundKey;
        const providerLabel = value => value === 'API_PROVIDER_GOOGLE_GEMINI' ? 'Google Gemini' : String(value || '').replace(/^API_PROVIDER_/, '').replaceAll('_', ' ');
        const providers = [...new Set(records.map(inv => providerLabel(inv.apiProvider)).filter(Boolean))].join(' / ');
        const models = [...new Set(records.map(inv => inv.responseModelFull || inv.sentModel || inv.responseModel || inv.modelDisplayName).filter(Boolean))].join(' / ');
        const q = host.shadowRoot;
        q.querySelector('.runtime-label').textContent = '用量 ' + formatCompact(total) + ' tok';
        q.querySelector('.runtime-popover').innerHTML = '<div class="runtime-popover-header"><span>' + DATABASE_ICON + '本轮用量</span><strong>' + esc(formatInteger(total)) + ' tok</strong></div>' + rows([
          ['提供方 / 模型', (providers ? providers + ' / ' : '') + models],
          ['缓存命中', hit.toFixed(1) + '%'],
          ['未缓存输入', formatInteger(input) + ' tok'],
          ['缓存读取', formatInteger(cache) + ' tok'],
          ['输出', formatInteger(output) + ' tok' + (thinking ? '（其中推理 ' + formatInteger(thinking) + ' tok）' : '')]
        ]);
        const popup = q.querySelector('.runtime-popover');
        if (popup.matches(':popover-open')) positionPopover(popup, q.querySelector('button'));
      }
      if (pane.allowFork) {
        ensureForkButton(row, turn);
      }
    }
  }

  function ensureForkButton(row, turn) {
    let host = row.querySelector('[data-agy-runtime-fork]');
    if (!host) {
      host = document.createElement('span');
      host.setAttribute('data-agy-runtime-fork', String(turn));
      row.insertBefore(host, row.querySelector('[data-agy-runtime-turn-usage]') || row.firstChild);
      const shadow = host.attachShadow({mode:'open'});
      shadow.innerHTML = '<style>' + STYLE + ':host{display:inline-flex;flex:0 0 auto;width:24px;height:24px;contain:none}.runtime-pill{border:0;background:transparent;width:24px;height:24px;padding:4px;justify-content:center;border-radius:6px;color:var(--secondary-foreground,var(--muted-foreground,#aaa))}.runtime-pill:hover{background:var(--muted,rgba(128,128,128,.12))}.runtime-pill:disabled{opacity:.45;cursor:wait}.runtime-popover{width:max-content;max-width:320px;padding:6px 9px;font-size:12px;white-space:normal;border-radius:6px}</style><span class="runtime-pill-wrap"><button type="button" class="runtime-pill" aria-label="在新对话中分支" aria-expanded="false">' + BRANCH_ICON + '</button><div class="runtime-popover" popover="manual" role="tooltip" data-placement="bottom">在新对话中分支</div></span>';
      bindPopover(shadow.querySelector('.runtime-pill-wrap'));
      shadow.querySelector('button').addEventListener('click', () => {
        if (state.forkPending) return;
        const request = {id:crypto.randomUUID(),conversationId:conversationId(),turnNumber:turn,project:new URL(location.href).searchParams.get('project') || ''};
        state.forkPending = request;
        state.forkRequests.push({id:request.id,conversationId:request.conversationId,turnNumber:turn});
        delete host.dataset.error;
        shadow.querySelector('.runtime-popover').textContent = '正在创建分支…';
        for (const item of document.querySelectorAll('[data-agy-runtime-fork]')) item.shadowRoot.querySelector('button').disabled = true;
      });
    }
    // Keep both injected controls within the native copy/feedback icon group.
    const usage = row.querySelector('[data-agy-runtime-turn-usage]');
    if (usage && host.nextElementSibling !== usage) row.insertBefore(host, usage);
    host.shadowRoot.querySelector('button').disabled = Boolean(state.forkPending);
    host.shadowRoot.querySelector('.runtime-popover').textContent = state.forkPending?.turnNumber === turn ? '正在创建分支…' : host.dataset.error || '在新对话中分支';
  }

  function resolveFork(id, reply) {
    const request = state.forkPending;
    if (!request || request.id !== id) return;
    state.forkPending = null;
    for (const host of document.querySelectorAll('[data-agy-runtime-fork]')) host.shadowRoot.querySelector('button').disabled = false;
    const child = reply?.result?.newCascadeId;
    if (reply?.error || !/^[0-9a-f-]{36}$/i.test(child || '')) {
      const host = document.querySelector('[data-agy-runtime-fork="' + request.turnNumber + '"]');
      if (host) {
        host.dataset.error = '分支创建失败：' + String(reply?.error || '未返回新对话').slice(0, 300);
        const popup = host.shadowRoot.querySelector('.runtime-popover');
        popup.textContent = host.dataset.error;
        if (!popup.matches(':popover-open')) popup.showPopover();
        positionPopover(popup, host.shadowRoot.querySelector('button'));
      }
      return;
    }
    if (conversationId() !== request.conversationId) return;
    const destination = new URL('/c/' + child, location.origin);
    const project = reply.result.newProjectId || request.project;
    if (project) destination.searchParams.set('project', project);
    location.assign(destination.href);
  }

  function refresh() {
    const layout = resolveSplitPanes(Boolean(state.side.conversationId || sideTabFromLocation()));
    ensurePaneHost(state.main, layout.mainInput);
    if (state.side.conversationId) {
      ensurePaneHost(state.side, layout.sideInput);
    }
    hideNativeBadges();
  }

  function update(payload) {
    if (state.stopped) return;
    if (payload?.quota) state.localQuota = payload.quota;
    if (payload?.quotaBar) state.localQuotaBar = payload.quotaBar;
    renderPane(state.main, payload);
  }

  function tick(expectedRevision) {
    if (state.stopped) return { needUpdate: false };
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
    restoreFooterSpacing(state.main);
    restoreFooterSpacing(state.side);
    for (const host of [state.main.host, state.side.host, ...document.querySelectorAll('[data-agy-runtime-turn-usage], [data-agy-runtime-fork]')]) {
      for (const popover of host?.shadowRoot?.querySelectorAll('.runtime-popover:popover-open') || []) popover.hidePopover();
    }
  }

  // The external injector refreshes on its bounded polling interval. Observing
  // our own DOM insertions is unnecessary and can create a feedback loop.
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
    drainForkRequests: () => state.forkRequests.splice(0),
    drainQuotaSamples: () => [],
    resolveFork
  };
  refresh();
})();
