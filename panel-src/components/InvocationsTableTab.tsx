import React, { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';

const h = React.createElement;
const AGENT_HUES = ['#4d6bfe', '#ef4444', '#10b981', '#a855f7', '#f59e0b', '#06b6d4', '#ec4899', '#84cc16', '#6366f1'];

function readPref(key: string, fallback: string): string {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch { return fallback; }
}
function writePref(key: string, value: string | number): void {
  try { localStorage.setItem(key, String(value)); } catch {}
}

function formatStepRange(stepIndices: any, lastStepIndex: any): { text: string; title: string } {
  const nums = Array.isArray(stepIndices)
    ? [...new Set(stepIndices.map(Number).filter(Number.isFinite))].sort((a, b) => a - b)
    : [];
  if (nums.length === 0) return { text: String(lastStepIndex ?? '-'), title: String(lastStepIndex ?? '-') };
  if (nums.length === 1) return { text: String(nums[0]), title: String(nums[0]) };
  return { text: `${nums[0]}-${nums[nums.length - 1]}`, title: nums.join(',') };
}

function parseRouteEffort(sentModel: any, responseModel: any): { base: string; effort: string } {
  const rawSent = String(sentModel || '').trim();
  const rawResp = String(responseModel || '').trim();
  const effortRe = /-(xhigh|high|medium|med|low|minimal|thinking|none)$/i;
  const mSent = rawSent.match(effortRe);
  const mResp = rawResp.match(effortRe);
  const effort = (mSent?.[1] || mResp?.[1] || '').toLowerCase();
  const primary = rawResp && rawResp !== 'N/A' ? rawResp : rawSent;
  const base = primary.replace(effortRe, '') || rawSent || 'N/A';
  return { base, effort };
}

function buildPagerItems(page: number, totalPages: number): (number | '...')[] {
  const total = Math.max(1, Number(totalPages || 1));
  const cur = Math.min(total, Math.max(1, Number(page || 1)));
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, cur - 1, cur, cur + 1]);
  if (cur <= 3) { pages.add(2); pages.add(3); pages.add(4); }
  if (cur >= total - 2) { pages.add(total - 1); pages.add(total - 2); pages.add(total - 3); }
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: (number | '...')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev > 0 && p - prev > 1) out.push('...');
    out.push(p);
    prev = p;
  }
  return out;
}

function DualToken({ value, unit = '', badge = null }: { value: number; unit?: string; badge?: ReactElement | null }): ReactElement {
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;
  const v = Number(value || 0);
  return h('div', { className: 'agy-dual-tok' },
    h('div', { className: 'agy-dual-head' },
      h('span', { className: 'agy-dual-main' }, `${QV.fmtCompact(v)}${unit ? ` ${unit}` : ''}`),
      badge
    ),
    h('span', { className: 'agy-dual-sub' }, `${QV.fmtInt(v)}${unit ? ` ${unit}` : ''}`)
  );
}

export function InvocationsTableTab({
  conversationId,
  summary,
  fleetUsage,
  config
}: {
  conversationId: string;
  summary: any;
  fleetUsage: any;
  config: any;
}): ReactElement {
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;
  const [mode, setMode] = useState<'lazy' | 'paged'>(() => (readPref('agy.invTable.mode', 'lazy') === 'paged' ? 'paged' : 'lazy'));
  const [pageSize, setPageSize] = useState<number>(() => {
    const n = Number(readPref('agy.invTable.pageSize', '50'));
    return [20, 50, 100, 200].includes(n) ? n : 50;
  });
  const [manualRefresh, setManualRefresh] = useState<boolean>(() => readPref('agy.invTable.manualRefresh', '1') !== '0');
  const [scope, setScope] = useState('fleet');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [onlyMismatch, setOnlyMismatch] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [hoverTimeTip, setHoverTimeTip] = useState<any>(null);

  const [data, setData] = useState<any>(() => ({
    items: [], total: 0, totalUnfiltered: 0, selfCount: 0, fleetCount: 0,
    hasSubagents: false, agents: [], fetchedAtMs: 0, loadedCid: ''
  }));
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreCtrlRef = useRef<AbortController | null>(null);
  const pendingScrollTopRef = useRef(false);
  const baselineLiveRef = useRef<number | null>(null);

  useEffect(() => { setHoverTimeTip(null); }, [conversationId, page, scope, mode, debouncedSearch, onlyMismatch, pageSize, refreshNonce]);
  useEffect(() => {
    if (!hoverTimeTip) return undefined;
    const clearTip = () => setHoverTimeTip(null);
    window.addEventListener('scroll', clearTip, true);
    window.addEventListener('resize', clearTip);
    return () => { window.removeEventListener('scroll', clearTip, true); window.removeEventListener('resize', clearTip); };
  }, [Boolean(hoverTimeTip)]);

  const isE2e = config?.tpsMode === 'e2e';
  const syncedBootstrap = Boolean(conversationId && (!summary?.conversationId || summary.conversationId === conversationId));
  const liveTotal = syncedBootstrap
    ? (scope === 'self'
        ? Number(summary?.invocationCount || 0)
        : Number(fleetUsage?.team?.invocationCount ?? summary?.invocationCount ?? 0))
    : null;
  const liveStateRef = useRef({ syncedBootstrap, liveTotal });
  liveStateRef.current = { syncedBootstrap, liveTotal };

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 180);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setScope((prev) => (prev.startsWith('agent:') ? 'fleet' : prev));
    setPage(1);
    baselineLiveRef.current = null;
  }, [conversationId]);

  const abortLoadMore = useCallback(() => {
    if (loadMoreCtrlRef.current) {
      try { loadMoreCtrlRef.current.abort(); } catch {}
      loadMoreCtrlRef.current = null;
    }
    setLoadingMore(false);
  }, []);
  useEffect(() => () => abortLoadMore(), [abortLoadMore]);

  useEffect(() => {
    if (!conversationId) {
      setData({ items: [], total: 0, totalUnfiltered: 0, selfCount: 0, fleetCount: 0, hasSubagents: false, agents: [], fetchedAtMs: 0, loadedCid: '' });
      setLoading(false);
      setError('');
      return undefined;
    }
    abortLoadMore();
    const ctrl = new AbortController();
    const offset = mode === 'paged' ? (page - 1) * pageSize : 0;
    const qs = new URLSearchParams({ conversationId, scope, offset: String(offset), limit: String(pageSize) });
    if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
    if (onlyMismatch) qs.set('onlyMismatch', '1');

    setLoading(true);
    setError('');
    fetch(`/api/invocations?${qs.toString()}`, { cache: 'no-store', signal: ctrl.signal })
      .then(async (res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then((res) => {
        if (ctrl.signal.aborted) return;
        const total = Math.max(0, Number(res?.total || 0));
        const nextItems = Array.isArray(res?.items) ? res.items : [];
        if (mode === 'paged' && total > 0 && nextItems.length === 0 && page > 1) {
          setPage(Math.max(1, Math.ceil(total / pageSize)));
          return;
        }
        baselineLiveRef.current = liveStateRef.current.syncedBootstrap ? liveStateRef.current.liveTotal : null;
        setData({
          items: nextItems,
          total,
          totalUnfiltered: Number(res?.totalUnfiltered || 0),
          selfCount: Number(res?.selfCount || 0),
          fleetCount: Number(res?.fleetCount || 0),
          hasSubagents: Boolean(res?.hasSubagents),
          agents: Array.isArray(res?.agents) ? res.agents : [],
          fetchedAtMs: Number(res?.fetchedAtMs || Date.now()),
          loadedCid: conversationId
        });
        setLoading(false);
        if (pendingScrollTopRef.current) {
          pendingScrollTopRef.current = false;
          panelRef.current?.closest('[data-conversation-scroll]')?.scrollTo({ top: 0, behavior: 'smooth' });
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted || err?.name === 'AbortError') return;
        setLoading(false);
        setError(err?.message || String(err));
      });
    return () => ctrl.abort();
  }, [conversationId, scope, debouncedSearch, onlyMismatch, pageSize, mode, page, refreshNonce, abortLoadMore]);

  if (data.loadedCid === conversationId && syncedBootstrap && liveTotal !== null && baselineLiveRef.current === null) {
    baselineLiveRef.current = liveTotal;
  }
  const pendingNew = data.loadedCid === conversationId && syncedBootstrap && liveTotal !== null && baselineLiveRef.current !== null && !loading && !loadingMore
    ? Math.max(0, liveTotal - baselineLiveRef.current)
    : 0;

  useEffect(() => {
    if (!manualRefresh && pendingNew > 0 && !loading && !loadingMore) setRefreshNonce((n) => n + 1);
  }, [manualRefresh, pendingNew, loading, loadingMore]);

  const loadMoreLazy = useCallback(() => {
    if (mode !== 'lazy' || !conversationId || loading || loadingMore || data.items.length >= data.total) return;
    abortLoadMore();
    const ctrl = new AbortController();
    loadMoreCtrlRef.current = ctrl;
    setLoadingMore(true);
    const qs = new URLSearchParams({ conversationId, scope, offset: String(data.items.length), limit: String(pageSize) });
    if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
    if (onlyMismatch) qs.set('onlyMismatch', '1');
    fetch(`/api/invocations?${qs.toString()}`, { cache: 'no-store', signal: ctrl.signal })
      .then(async (res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then((res) => {
        if (ctrl.signal.aborted || loadMoreCtrlRef.current !== ctrl) return;
        loadMoreCtrlRef.current = null;
        const batch = Array.isArray(res?.items) ? res.items : [];
        setData((prev: any) => {
          if (prev.loadedCid !== conversationId) return prev;
          const seen = new Set(prev.items.map((r: any) => `${r.agentId || ''}:${r.seqNum}`));
          const merged = [...prev.items];
          for (const item of batch) {
            const k = `${item.agentId || ''}:${item.seqNum}`;
            if (!seen.has(k)) { seen.add(k); merged.push(item); }
          }
          return { ...prev, items: merged, total: Number(res?.total ?? prev.total), fetchedAtMs: Number(res?.fetchedAtMs || Date.now()) };
        });
        setLoadingMore(false);
      })
      .catch((err) => {
        if (ctrl.signal.aborted || err?.name === 'AbortError') return;
        if (loadMoreCtrlRef.current === ctrl) loadMoreCtrlRef.current = null;
        setLoadingMore(false);
        setError(err?.message || String(err));
      });
  }, [mode, conversationId, loading, loadingMore, data.items.length, data.total, scope, pageSize, debouncedSearch, onlyMismatch, abortLoadMore]);

  useEffect(() => {
    if (mode !== 'lazy' || loading || loadingMore || data.items.length >= data.total || data.items.length === 0) return undefined;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver !== 'function') return undefined;
    const rootEl = el.closest('[data-conversation-scroll]') || null;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMoreLazy();
    }, { root: rootEl, rootMargin: '0px 0px 240px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode, loading, loadingMore, data.items.length, data.total, loadMoreLazy]);

  const totalPages = Math.max(1, Math.ceil(data.total / pageSize));
  const subCountSum = Math.max(0, data.fleetCount - data.selfCount);
  const updatedClock = QV.fmtClockHms(data.fetchedAtMs);
  const summaryText = data.hasSubagents
    ? `真实模型调用全表（编队共 ${QV.fmtInt(data.fleetCount)} 次 · 主会话 ${QV.fmtInt(data.selfCount)} / 子代理 ${QV.fmtInt(subCountSum)}）`
    : `真实模型调用全表（共 ${QV.fmtInt(data.totalUnfiltered || data.fleetCount)} 次 gen_metadata 调用）`;
  const rangeStart = data.total > 0 ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = data.total > 0 ? Math.min(data.total, (page - 1) * pageSize + data.items.length) : 0;
  const hasMoreLazy = mode === 'lazy' && data.items.length < data.total;

  return h('div', { ref: panelRef, className: 'agy-inv-panel' },
    h('div', { className: 'agy-inv-toolbar' },
      h('div', { className: 'agy-inv-title' },
        h('b', null, summaryText),
        h('span', { className: 'agy-inv-sub' },
          `${isE2e ? '端到端 TPS（含首字等待 TTFT）' : '纯解码 TPS（总输出 Token ÷ 流式解码时长）'}${updatedClock && updatedClock !== '--:--:--' ? ` · 更新于 ${updatedClock}` : ''}`
        )
      ),
      h('div', { className: 'agy-inv-controls' },
        (data.hasSubagents || scope !== 'fleet') && h('select', {
          className: 'agy-inv-select',
          value: scope,
          onChange: (e: any) => { abortLoadMore(); setScope(e.target.value); setPage(1); }
        },
          h('option', { value: 'fleet' }, `全部编队 (${QV.fmtInt(data.fleetCount)})`),
          h('option', { value: 'self' }, `仅主会话 (${QV.fmtInt(data.selfCount)})`),
          data.agents.length > 1 && data.agents.map((a: any) =>
            h('option', { key: a.id, value: `agent:${a.id}` }, `[${a.badge}] ${a.label} (${QV.fmtInt(a.count)})`)
          )
        ),
        h('input', {
          type: 'search',
          className: 'agy-search-input',
          placeholder: '按模型 / 枚举 / Agent 过滤…',
          value: search,
          onChange: (e: any) => setSearch(e.target.value)
        }),
        h('button', {
          type: 'button',
          className: `agy-btn${onlyMismatch ? ' is-active' : ''}`,
          onClick: () => { abortLoadMore(); setOnlyMismatch((v) => !v); setPage(1); }
        }, onlyMismatch ? '仅看路由不一致 ✓' : '仅看路由不一致'),
        h('div', { className: 'agy-seg-group' },
          h('button', { type: 'button', className: `agy-seg-btn${mode === 'lazy' ? ' is-on' : ''}`, onClick: () => { writePref('agy.invTable.mode', 'lazy'); setMode('lazy'); setPage(1); } }, '懒加载'),
          h('button', { type: 'button', className: `agy-seg-btn${mode === 'paged' ? ' is-on' : ''}`, onClick: () => { writePref('agy.invTable.mode', 'paged'); setMode('paged'); setPage(1); } }, '分页')
        ),
        h('button', {
          type: 'button',
          className: `agy-btn${manualRefresh ? ' is-active' : ''}`,
          onClick: () => {
            const next = !manualRefresh;
            writePref('agy.invTable.manualRefresh', next ? '1' : '0');
            setManualRefresh(next);
            if (!next && pendingNew > 0) setRefreshNonce((n) => n + 1);
          }
        }, manualRefresh ? '● 手动刷新' : '● 自动刷新'),
        h('button', {
          type: 'button',
          className: `agy-btn${manualRefresh && pendingNew > 0 ? ' has-new' : ''}`,
          disabled: loading,
          onClick: () => { abortLoadMore(); setRefreshNonce((n) => n + 1); }
        }, loading ? '↻ 刷新中…' : (manualRefresh && pendingNew > 0 ? `↻ 刷新 (+${pendingNew})` : '↻ 刷新'))
      )
    ),
    error
      ? h('div', { className: 'agy-slot-error' },
          h('span', null, `加载调用列表失败: ${error}`),
          h('button', { type: 'button', className: 'agy-btn', onClick: () => setRefreshNonce((n) => n + 1) }, '重试')
        )
      : loading && data.items.length === 0
        ? h('div', { className: 'agy-empty-box' }, '正在按需加载模型调用记录…')
        : data.items.length === 0
          ? h('div', { className: 'agy-empty-box' }, '当前会话没有符合条件的模型调用记录')
          : h('div', { className: 'agy-table-wrap' },
              h('table', { className: 'agy-inv-table' },
                h('thead', null,
                  h('tr', null,
                    h('th', null, data.hasSubagents ? '# / Agent' : '#'),
                    h('th', { className: 'agy-col-step' }, 'Step'),
                    h('th', null, '模型'),
                    h('th', null, 'TTFT / 流式'),
                    h('th', null, isE2e ? '端到端 TPS' : '纯Decode TPS'),
                    h('th', null, '输入 (未缓存 / 缓存)'),
                    h('th', null, '输出 (正文 / 思考)'),
                    h('th', null, '上下文估算')
                  )
                ),
                h('tbody', null,
                  data.items.map((inv: any, i: number) => {
                    const sent = inv.sentModel || 'N/A';
                    const resp = inv.responseModelFull || inv.responseModel || 'N/A';
                    const mismatch = QV.isModelRouteMismatch(inv.sentModel, resp);
                    const tpsVal = isE2e ? Number(inv.e2eTps || 0) : Number(inv.tps || 0);
                    const isApprox = !isE2e && Boolean(inv.tpsApprox);
                    const timeStr = QV.fmtClockHms(inv.timestampMs);
                    const fullTimeStr = QV.fmtFullDateTime(inv.timestampMs);
                    const seqLabel = `#${inv.seqNum || (i + 1)}`;
                    const isFocusedAgent = Boolean(inv.agentId && scope === `agent:${inv.agentId}`);
                    const hue = AGENT_HUES[(Number(inv.agentHueIndex) || 0) % AGENT_HUES.length];
                    const stepInfo = formatStepRange(inv.stepIndices, inv.lastStepIndex);
                    const { base, effort } = parseRouteEffort(sent, resp);
                    const totalIn = (inv.inputTokens || 0) + (inv.cacheReadTokens || 0);
                    const hitPct = totalIn > 0 ? ((inv.cacheReadTokens || 0) / totalIn) * 100 : null;
                    const hitCls = hitPct === null ? '' : (hitPct >= 80 ? ' is-high' : hitPct >= 30 ? ' is-mid' : ' is-low');
                    const hitBadge = hitPct !== null
                      ? h('span', { className: `agy-cache-pct${hitCls}`, title: `本步缓存命中率 ${hitPct.toFixed(1)}%` }, `${hitPct.toFixed(1)}%`)
                      : null;

                    return h('tr', { key: `${inv.agentId || 'self'}-${inv.seqNum || i}-${inv.requestId || i}` },
                      h('td', {
                        className: `mono dim agy-col-seq${fullTimeStr !== '--' ? ' has-time' : ''}`,
                        onMouseEnter: fullTimeStr !== '--'
                          ? (e: any) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setHoverTimeTip({
                                seq: seqLabel,
                                fullTime: fullTimeStr,
                                left: Math.max(8, Math.min(window.innerWidth - 220, Math.round(rect.right + 8))),
                                top: Math.max(22, Math.min(window.innerHeight - 22, Math.round(rect.top + rect.height / 2)))
                              });
                            }
                          : undefined,
                        onMouseLeave: () => setHoverTimeTip(null)
                      },
                        data.hasSubagents
                          ? h('div', { className: 'agy-seq-agent-row' },
                              h('button', {
                                type: 'button',
                                className: `agy-agent-mini${isFocusedAgent ? ' is-focused' : ''}`,
                                style: { '--ag-c': hue } as any,
                                title: `[${inv.agentBadge || '主'}] ${inv.agentLabel || '主会话'}`,
                                onClick: () => {
                                  if (!inv.agentId) return;
                                  abortLoadMore();
                                  setScope(isFocusedAgent ? 'fleet' : `agent:${inv.agentId}`);
                                  setPage(1);
                                }
                              }, inv.agentBadge || '主'),
                              h('span', null, seqLabel)
                            )
                          : h('div', null, seqLabel),
                        timeStr && timeStr !== '--:--:--' ? h('div', { className: 'agy-sub-label' }, timeStr) : null,
                        data.hasSubagents && !inv.agentIsRoot && inv.agentLabel
                          ? h('div', { className: 'agy-sub-label', style: { maxWidth: 112, overflow: 'hidden', textOverflow: 'ellipsis' }, title: inv.agentLabel }, inv.agentLabel)
                          : null
                      ),
                      h('td', { className: 'mono agy-col-step' }, h('span', { className: 'agy-step-text', title: stepInfo.title }, stepInfo.text)),
                      h('td', { className: 'mono agy-col-route' },
                        h('div', { className: 'agy-route-stack' },
                          mismatch
                            ? [
                                h('span', { key: 's', className: 'agy-route-sent' }, sent),
                                h('span', { key: 'r', className: 'agy-route-resp-line' },
                                  h('span', { className: 'agy-route-branch', 'aria-hidden': true }, '↳'),
                                  h('span', { className: 'agy-route-resp-chip is-warn', title: `请求: ${sent}\n响应: ${resp}` },
                                    h('span', null, resp),
                                    h('span', { className: 'agy-route-warn-tag' }, '· 不一致')
                                  )
                                )
                              ]
                            : [
                                h('span', { key: 'b', className: 'agy-route-resp-chip is-match', title: resp }, base),
                                effort ? h('span', { key: 'e', className: 'agy-route-resp-line' },
                                  h('span', { className: 'agy-route-branch', 'aria-hidden': true }, '↳'),
                                  h('span', { className: 'agy-route-effort' }, effort)
                                ) : null
                              ]
                        )
                      ),
                      h('td', { className: 'mono' },
                        h('div', null, `${Number(inv.ttftSeconds || 0).toFixed(2)}s TTFT`),
                        h('div', { className: 'agy-sub-label' }, `${Number(inv.streamingSeconds || 0).toFixed(2)}s decode`)
                      ),
                      h('td', { className: 'mono' },
                        isApprox
                          ? h('span', { className: 'agy-tps-approx' }, `~${tpsVal.toFixed(1)} tok/s`)
                          : h('span', { className: 'agy-tps-ok' }, `${tpsVal.toFixed(1)} tok/s`)
                      ),
                      h('td', null,
                        h(DualToken, { value: totalIn, unit: 'in', badge: hitBadge }),
                        h('div', { className: 'agy-sub-label mono' }, `miss ${QV.fmtInt(inv.inputTokens)} · hit ${QV.fmtInt(inv.cacheReadTokens)}`)
                      ),
                      h('td', null,
                        h(DualToken, { value: inv.outputTokens || 0, unit: 'out' }),
                        h('div', { className: 'agy-sub-label mono' }, `正文 ${QV.fmtInt(inv.bodyOutputTokens ?? inv.responseOutputTokens)} · 思考 ${QV.fmtInt(inv.thinkingOutputTokens)}`)
                      ),
                      h('td', null,
                        h(DualToken, { value: inv.estimatedContextTokens || 0 }),
                        inv.maxContextTokens ? h('div', { className: 'agy-sub-label mono' }, `/ ${QV.fmtCompact(inv.maxContextTokens)}`) : null
                      )
                    );
                  })
                )
              )
            ),
    mode === 'lazy' && data.items.length > 0 ? h('div', { ref: sentinelRef, className: 'agy-inv-sentinel', 'aria-hidden': true }) : null,
    h('div', { className: 'agy-inv-footer' },
      h('div', null,
        mode === 'paged'
          ? (data.total > 0 ? `显示第 ${QV.fmtInt(rangeStart)}–${QV.fmtInt(rangeEnd)} 条 · 共 ${QV.fmtInt(data.total)} 条` : '共 0 条记录')
          : `已加载 ${QV.fmtInt(data.items.length)} / 共 ${QV.fmtInt(data.total)} 条`
      ),
      mode === 'paged'
        ? h('div', { className: 'agy-pager' },
            h('button', { type: 'button', className: 'agy-page-btn', disabled: loading || page <= 1, onClick: () => { pendingScrollTopRef.current = true; setPage((p) => Math.max(1, p - 1)); } }, '上一页'),
            buildPagerItems(page, totalPages).map((item, idx) =>
              item === '...'
                ? h('span', { key: `e-${idx}`, className: 'agy-page-ellipsis' }, '…')
                : h('button', {
                    key: `p-${item}`,
                    type: 'button',
                    className: `agy-page-btn${item === page ? ' is-current' : ''}`,
                    disabled: loading,
                    onClick: () => { pendingScrollTopRef.current = true; setPage(item); }
                  }, String(item))
            ),
            h('button', { type: 'button', className: 'agy-page-btn', disabled: loading || page >= totalPages, onClick: () => { pendingScrollTopRef.current = true; setPage((p) => Math.min(totalPages, p + 1)); } }, '下一页'),
            h('select', { className: 'agy-inv-select', value: pageSize, onChange: (e: any) => { const n = Number(e.target.value); writePref('agy.invTable.pageSize', n); setPageSize(n); setPage(1); } },
              [20, 50, 100, 200].map((n) => h('option', { key: n, value: n }, `${n} 条/页`))
            )
          )
        : h('div', { className: 'agy-pager' },
            hasMoreLazy && h('button', { type: 'button', className: 'agy-page-btn', disabled: loadingMore, onClick: loadMoreLazy },
              loadingMore ? '正在加载更多…' : `加载更多（剩余 ${QV.fmtInt(data.total - data.items.length)} 条）`
            ),
            h('select', { className: 'agy-inv-select', value: pageSize, onChange: (e: any) => { const n = Number(e.target.value); writePref('agy.invTable.pageSize', n); setPageSize(n); setPage(1); } },
              [20, 50, 100, 200].map((n) => h('option', { key: n, value: n }, `每次 ${n} 条`))
            )
          )
    ),
    hoverTimeTip && h('div', { className: 'agy-time-float mono', style: { left: hoverTimeTip.left, top: hoverTimeTip.top } },
      h('span', { className: 'agy-time-float-seq' }, hoverTimeTip.seq),
      h('span', { className: 'agy-time-float-val' }, hoverTimeTip.fullTime)
    )
  );
}
