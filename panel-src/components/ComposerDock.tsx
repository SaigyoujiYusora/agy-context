import React, { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { IconDatabaseOutlineRegular, IconGaugeOutlineRegular } from '../platform/primitives';
import {
  appState,
  setPopover,
  toggleTpsMode,
  triggerQuotaRefresh,
  updateQuotaBarConfig
} from '../platform/agyStore';

const h = React.createElement;

function DualToken({ value, unit = '' }: { value: number; unit?: string }): ReactElement {
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;
  const v = Number(value || 0);
  return h('div', { className: 'agy-dual-tok' },
    h('div', { className: 'agy-dual-head' },
      h('span', { className: 'agy-dual-main' }, `${QV.fmtCompact(v)}${unit ? ` ${unit}` : ''}`)
    ),
    h('span', { className: 'agy-dual-sub' }, `${QV.fmtInt(v)}${unit ? ` ${unit}` : ''}`)
  );
}

export function ComposerDock({ bootstrap }: { bootstrap: any }): ReactElement {
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;
  const lang = appState.locale;
  const sum = bootstrap?.summary;
  const head = bootstrap?.head;
  const cfg = bootstrap?.config || { tpsMode: 'decode', currency: 'USD' };
  const currency = QV.normalizeCurrency(cfg.currency || 'USD');
  const tot = sum?.totals || {};
  const lm = sum?.latestModel || null;
  const isE2e = cfg.tpsMode === 'e2e';
  const quota = bootstrap?.quota || null;

  const sentModel = lm?.sentModel || lm?.actualModelLabel || 'N/A';
  const respModel = lm?.responseModel || 'N/A';
  const mismatch = QV.isModelRouteMismatch(lm?.sentModel, lm?.responseModelFull || lm?.responseModel);

  const shownTps = isE2e ? Number(tot.avgE2eTps || 0) : Number(tot.avgTps || 0);
  const tpsApprox = !isE2e && Boolean(tot.avgTpsApprox);
  const latestTps = isE2e ? Number(lm?.e2eTps || 0) : Number(lm?.tps || 0);
  const ownTokens = Number(tot.totalSessionTokens || 0);
  const fleetUsage = bootstrap?.fleetUsage || null;
  const subCount = Number(fleetUsage?.subagentCount || 0);
  const subTokens = Number(fleetUsage?.subagents?.totalTokens || 0);
  const sqCount = Number(fleetUsage?.sideQuestionCount || 0);
  const sqTokens = Number(fleetUsage?.sideQuestions?.totalTokens || 0);
  const hasChildren = (subCount + sqCount) > 0;
  const totalTokens = hasChildren ? Number(fleetUsage?.team?.totalTokens ?? (ownTokens + subTokens + sqTokens)) : ownTokens;
  const cacheHitPct = Number((hasChildren ? fleetUsage?.team?.cacheHitPct : null) ?? tot.cacheHitPct ?? 0);

  const turns = Number(head?.counts?.turns || 1);
  const steps = Number(head?.counts?.steps || sum?.invocationCount || 0);
  const samples = Number(tot.decodeSamples || sum?.invocationCount || 0);
  const llmMs = (Number(head?.timing?.ttftMs || 0) + Number(head?.timing?.genMs || 0)) || Number(tot.llmMs || 0);
  const toolsMs = Number(head?.timing?.toolsMs || 0);
  const bodyOut = Number(tot.responseOutputTokens || 0);
  const thinkOut = Number(tot.thinkingTokens || 0);
  const inputUncached = Number(tot.inputTokens || 0);
  const cacheRead = Number(tot.cacheReadTokens || 0);
  const totalCtx = Number(head?.current?.total || lm?.estimatedContextTokens || 0);
  const maxCtx = Number(head?.contextWindow || lm?.maxContextTokens || 1048576);

  const openPop = appState.popover;
  const anchorsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    if (!openPop) {
      setPopPos(null);
      return undefined;
    }
    const updatePosition = () => {
      const btn = anchorsRef.current[openPop];
      const pop = popoverRef.current;
      if (!btn || !pop) return;
      const br = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 8;
      const fallbackW = openPop === 'tokens' ? 416 : 344;
      const pw = Math.min(pop.offsetWidth || fallbackW, Math.max(200, vw - pad * 2));
      let idealLeft = br.left;
      if (openPop === 'tokens') idealLeft = br.left + br.width / 2 - pw / 2;
      else if (openPop === 'quota') idealLeft = br.right - pw;
      const left = Math.max(pad, Math.min(vw - pw - pad, Math.round(idealLeft)));
      const bottom = Math.max(pad, Math.round(vh - br.top + 10));
      setPopPos((prev) => (prev && prev.left === left && prev.bottom === bottom ? prev : { left, bottom }));
    };
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
    };
  }, [openPop]);

  const popInlineStyle = popPos
    ? { left: `${popPos.left}px`, bottom: `${popPos.bottom}px` }
    : { visibility: 'hidden' as const };

  const modelProbe = `${sentModel} ${respModel} ${lm?.modelDisplayName || ''} ${lm?.apiProvider || ''}`.toLowerCase();
  const modelBrand = /claude|anthropic/.test(modelProbe) ? 'claude' : /gpt|openai/.test(modelProbe) ? 'openai' : 'gemini';
  const renderModelBrandSvg = () => {
    if (modelBrand === 'claude') {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', 'aria-hidden': true },
        h('path', { d: 'M8 2v12M2.8 5l10.4 6M13.2 5L2.8 11' })
      );
    }
    if (modelBrand === 'openai') {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinejoin: 'round', 'aria-hidden': true },
        h('polygon', { points: '8,1.8 13.4,4.9 13.4,11.1 8,14.2 2.6,11.1 2.6,4.9' }),
        h('circle', { cx: 8, cy: 8, r: 2.1 })
      );
    }
    return h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
      h('path', { d: 'M8 1.2C8.35 5.1 10.9 7.65 14.8 8C10.9 8.35 8.35 10.9 8 14.8C7.65 10.9 5.1 8.35 1.2 8C5.1 7.65 7.65 5.1 8 1.2Z' })
    );
  };

  const modelLogoTitle = [
    `模型: ${sentModel !== 'N/A' ? sentModel : respModel}`,
    mismatch ? `⚠ 路由不一致: ${sentModel} → ${respModel}` : (respModel !== 'N/A' ? `SSE 返回: ${respModel}` : ''),
    lm?.modelDisplayName && lm.modelDisplayName !== 'N/A' ? `显示名: ${lm.modelDisplayName}` : '',
    lm?.modelEnum && lm.modelEnum !== 'N/A' ? `枚举: ${lm.modelEnum}` : ''
  ].filter(Boolean).join('\n');

  const qb = QV.normalizeQuotaBar(cfg?.quotaBar);
  const activePoolKey = QV.detectActiveQuotaPool(lm);
  const otherPoolKey = activePoolKey === 'gemini' ? 'claude_gpt' : 'gemini';
  const activePool = quota?.pools?.[activePoolKey] || quota?.pools?.gemini || null;
  const otherPool = quota?.pools?.[otherPoolKey] || null;
  const pillText = quota?.hasSamples
    ? QV.formatQuotaPillLabel(quota, qb, activePoolKey, currency, lang)
    : (appState.quotaRefreshing ? '刷新中…' : '额度推算');

  const clockSvg = h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, 'aria-hidden': true },
    h('circle', { cx: 8, cy: 8, r: 6 }),
    h('path', { d: 'M8 4.4V8L10.6 9.6', strokeLinecap: 'round', strokeLinejoin: 'round' })
  );
  const refreshSvg = h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
    h('path', { d: 'M13.5 8a5.5 5.5 0 1 1-1.45-3.73' }),
    h('path', { d: 'M13.5 2.5v2.75h-2.75' })
  );

  const renderWindow = (title: string, win: any) => {
    const vm = QV.buildQuotaWindowModel(title, win, { popoverStyle: qb.popoverStyle, currency, lang });
    if (!vm.sampled) {
      return h('div', { className: 'agy-quota-row' }, h('span', null, vm.title), h('strong', null, vm.unsampledText));
    }
    const prevEst = win.previousCycleEstimate;
    const hasPrev = prevEst?.status === 'estimated';
    const prevMeta = hasPrev ? QV.buildEstMeta(prevEst, lang) : null;

    const metricsNode = vm.isIdle
      ? h('div', { className: 'agy-quota-inline' },
          h('span', { className: 'agy-quota-inline-l' }, vm.idleLeft),
          h('span', { className: 'agy-quota-inline-sep', 'aria-hidden': true }),
          h('span', { className: 'agy-quota-inline-r' }, vm.idleRight)
        )
      : vm.popoverStyle === 'inline'
        ? h('div', { className: 'agy-quota-inline' },
            h('span', { className: 'agy-quota-inline-l', title: vm.spendTip },
              vm.hasCalls
                ? [vm.spendShortTag + ' ', h('b', { key: 'u' }, vm.spendCompactVal), h('span', { key: 't', className: 'dim' }, vm.spendCompactMeta)]
                : vm.idleLeft
            ),
            h('span', { className: 'agy-quota-inline-sep', 'aria-hidden': true }),
            h('span', { className: 'agy-quota-inline-r', title: vm.estTip || undefined },
              vm.estMode === 'estimated'
                ? [vm.estShortTag + ' ', h('b', { key: 'u' }, vm.estCompactVal), h('span', { key: 'r', className: 'dim' }, vm.estRelErr), h('span', { key: 'b', className: `agy-quota-conf ${vm.estBadgeCls}` }, vm.estBadgeText)]
                : vm.estMode === 'lower_bound'
                  ? [vm.estShortTag + ' ', h('b', { key: 'u' }, vm.estCompactVal), h('span', { key: 'b', className: `agy-quota-conf ${vm.estBadgeCls}` }, vm.estBadgeText)]
                  : vm.idleRight
            )
          )
        : h('div', { className: vm.popoverStyle === 'grid_box' ? 'agy-quota-grid is-boxed' : 'agy-quota-grid' },
            h('div', { className: 'agy-quota-cell', title: vm.spendTip },
              h('div', { className: 'agy-quota-cell-top' }, h('span', null, vm.spendLabel), h('span', { className: 'agy-quota-cell-val' }, vm.spendTopVal)),
              h('div', { className: 'agy-quota-cell-bot' }, vm.spendBot)
            ),
            h('span', { className: 'agy-quota-grid-sep', 'aria-hidden': true }),
            h('div', { className: 'agy-quota-cell', title: vm.estTip || undefined },
              h('div', { className: 'agy-quota-cell-top' },
                h('span', null, vm.estLabel),
                h('span', { className: `agy-quota-cell-val${vm.estMode === 'pending' ? ' is-dim' : ''}` },
                  vm.estTopVal,
                  vm.estBadgeText ? h('span', { className: `agy-quota-conf ${vm.estBadgeCls}` }, vm.estBadgeText) : null
                )
              ),
              h('div', { className: 'agy-quota-cell-bot' }, vm.estBot)
            )
          );

    const dep = vm.depletion;
    return h(React.Fragment, null,
      h('div', { className: 'agy-quota-row' }, h('span', null, vm.title), h('strong', null, vm.headerRight)),
      h('div', { className: 'agy-quota-bar' }, h('i', { className: vm.barClass, style: { width: `${vm.leftPct}%` } })),
      h('div', { className: 'agy-quota-rows' },
        metricsNode,
        hasPrev && prevMeta
          ? h('div', { className: 'agy-quota-sub' },
              h('span', null, '上周期推算'),
              h('strong', null,
                h('span', { key: 'v' }, `~${QV.fmtShortMoney(prevEst.estTotalUsd, currency)} (${QV.fmtShortMoney(prevEst.lowUsd, currency)}–${QV.fmtShortMoney(prevEst.highUsd, currency)})`),
                h('span', { key: 'b', className: `agy-quota-conf is-${prevMeta.tier}`, title: prevMeta.confTip }, prevMeta.confLabel)
              )
            )
          : null,
        vm.isIdle
          ? null
          : h('div', { className: 'agy-quota-sub', title: dep.tooltip || undefined },
              h('span', null, dep.label),
              h('strong', null,
                dep.text ? h('span', { key: 'v' }, dep.text) : null,
                dep.badgeText ? h('span', { key: 'b', className: `agy-quota-conf ${dep.badgeCls}` }, dep.badgeText) : null
              )
            )
      )
    );
  };

  const renderPool = (pool: any, isActive: boolean) => {
    if (!pool || (!pool.fiveHour?.sampled && !pool.weekly?.sampled)) return null;
    return h('div', { className: 'agy-quota-section', key: pool.label },
      h('div', { className: 'agy-quota-pool-title' },
        h('span', null, pool.label || 'Pool'),
        isActive ? h('span', { className: 'agy-quota-badge' }, '当前模型池') : null
      ),
      renderWindow('5h 额度', pool.fiveHour),
      renderWindow('周额度', pool.weekly)
    );
  };

  const footText = QV.buildQuotaFooterText(quota, {
    refreshing: appState.quotaRefreshing,
    refreshNote: appState.quotaRefreshNote,
    lang
  });

  return h('div', { className: 'dsh-composer-bar', onClick: (e) => e.stopPropagation() },
    h('div', { className: 'dsh-pills-left' },
      h('span', {
        className: `dsh-model-logo is-${modelBrand}${mismatch ? ' is-warn' : ''}`,
        title: modelLogoTitle,
        'aria-label': sentModel !== 'N/A' ? sentModel : respModel
      }, renderModelBrandSvg())
    ),
    h('div', { className: 'dsh-pills-right' },
      // Pill 1: TPS + Session Stats Popover
      h('div', { className: 'dsh-pill-anchor' },
        h('button', {
          ref: (el: HTMLButtonElement | null) => { anchorsRef.current.stats = el; },
          type: 'button',
          className: `dsh-pill dsh-pill-btn${openPop === 'stats' ? ' is-open' : ''}${tpsApprox ? ' is-approx' : ''}`,
          onClick: () => setPopover('stats'),
          title: '点击展开「会话统计」浮层'
        },
          h(IconGaugeOutlineRegular, { size: 13 }),
          h('span', { className: 'dsh-pill-val' }, tpsApprox ? `~${shownTps.toFixed(1)} tok/s` : `${shownTps.toFixed(1)} tok/s`),
          isE2e ? h('span', { className: 'dsh-mode-tag' }, '含TTFT') : null
        ),
        openPop === 'stats' ? h('div', { ref: popoverRef, className: 'dsh-popover', style: popInlineStyle, role: 'dialog', 'aria-label': '会话统计' },
          h('div', { className: 'dsh-pop-head' },
            h('div', { className: 'dsh-pop-title' }, h(IconGaugeOutlineRegular, { size: 15 }), h('span', null, '会话统计')),
            h('span', { className: 'dsh-pop-sub' }, `${turns}轮 ${steps}步 · ${samples} 次采样`)
          ),
          h('div', { className: 'dsh-pop-divider' }),
          h('div', { className: 'dsh-pop-rows' },
            h('div', { className: 'dsh-pop-row' }, h('span', { className: 'k' }, '模型调用用时'), h('span', { className: 'v' }, QV.fmtDur(llmMs, lang))),
            h('div', { className: 'dsh-pop-row' }, h('span', { className: 'k' }, '工具调用用时'), h('span', { className: 'v' }, QV.fmtDur(toolsMs, lang))),
            h('div', { className: 'dsh-pop-row' }, h('span', { className: 'k' }, '首 token 平均（TTFT）'), h('span', { className: 'v' }, `${Number(tot.avgTtftSeconds || 0).toFixed(2)} 秒`)),
            h('div', { className: 'dsh-pop-row' },
              h('span', { className: 'k' }, isE2e ? '会话输出速率（含TTFT）' : '会话输出速率（TPS）'),
              h('span', { className: `v${tpsApprox ? ' is-approx' : ''}` }, tpsApprox ? `~${shownTps.toFixed(1)} tok/s` : `${shownTps.toFixed(1)} tok/s`)
            ),
            h('div', { className: 'dsh-pop-row' }, h('span', { className: 'k' }, '最近一次请求'), h('span', { className: 'v' }, `${latestTps.toFixed(1)} tok/s`)),
            h('div', { className: 'dsh-pop-row' },
              h('span', { className: 'k' }, '正文 / 思考输出'),
              h('div', { className: 'v' },
                h('div', null, `${QV.fmtCompact(bodyOut)} / ${QV.fmtCompact(thinkOut)} tok`),
                h('div', { className: 'agy-pop-exact' }, `${QV.fmtInt(bodyOut)} / ${QV.fmtInt(thinkOut)} tok`)
              )
            )
          ),
          h('div', { className: 'dsh-pop-divider' }),
          h('div', { className: 'dsh-pop-foot' },
            h('div', { className: 'dsh-pop-note' },
              isE2e ? '统计方式：总输出 Token ÷ (TTFT + 流式解码时长)；可一键切回纯 Decode。' : '统计方式：总输出 Token ÷ 流式时长；会话 TPS 按总时长加权。'
            ),
            h('button', {
              type: 'button',
              className: `dsh-pop-toggle${isE2e ? ' is-e2e' : ''}`,
              disabled: appState.tpsSwitching,
              onClick: toggleTpsMode
            }, isE2e ? '⇄ 已计入 TTFT（点击切回 Decode）' : '⇄ 切换为计入 TTFT（E2E）')
          )
        ) : null
      ),

      // One-Click TTFT Toggle
      h('button', {
        type: 'button',
        className: `dsh-pill dsh-pill-toggle${isE2e ? ' is-e2e' : ''}`,
        disabled: appState.tpsSwitching,
        onClick: toggleTpsMode
      }, isE2e ? '⇄ 计入TTFT ✓' : '⇄ 计入TTFT'),

      // Pill 2: Tokens & Cache Hit
      h('div', { className: 'dsh-pill-anchor' },
        h('button', {
          ref: (el: HTMLButtonElement | null) => { anchorsRef.current.tokens = el; },
          type: 'button',
          className: `dsh-pill dsh-pill-btn${openPop === 'tokens' ? ' is-open' : ''}`,
          onClick: () => setPopover('tokens')
        },
          h(IconDatabaseOutlineRegular, { size: 13 }),
          h('span', { className: 'dsh-pill-val' }, `${QV.fmtCompact(totalTokens)} tok`),
          h('span', { className: 'dsh-pill-sep' }, '·'),
          h('span', { className: 'dsh-pill-cache' }, `缓存命中 ${cacheHitPct.toFixed(1)}%`)
        ),
        openPop === 'tokens' ? h('div', { ref: popoverRef, className: 'dsh-popover dsh-popover-wide', style: popInlineStyle, role: 'dialog', 'aria-label': 'Token 用量' },
          h('div', { className: 'dsh-pop-head' },
            h('div', { className: 'dsh-pop-title' }, h(IconDatabaseOutlineRegular, { size: 15 }), h('span', null, 'Token 用量（缩写 + 完整精确值）')),
            h('span', { className: 'dsh-pop-sub' }, `缓存命中率 ${cacheHitPct.toFixed(1)}%`)
          ),
          h('div', { className: 'dsh-pop-divider' }),
          h('div', { className: 'agy-token-grid' },
            h('div', { className: 'agy-token-cell' },
              h('span', { className: 'lbl' }, hasChildren ? '编队总计费 Token' : '会话总计费 Token'),
              h(DualToken, { value: totalTokens, unit: 'tok' })
            ),
            ...(hasChildren ? [
              h('div', { key: 'own', className: 'agy-token-cell' }, h('span', { className: 'lbl' }, '当前会话'), h(DualToken, { value: ownTokens, unit: 'tok' })),
              ...(subCount > 0 ? [h('div', { key: 'sub', className: 'agy-token-cell' }, h('span', { className: 'lbl' }, `子 Agent × ${subCount}`), h(DualToken, { value: subTokens, unit: 'tok' }))] : []),
              ...(sqCount > 0 ? [h('div', { key: 'sq', className: 'agy-token-cell' }, h('span', { className: 'lbl' }, `Side Question × ${sqCount}`), h(DualToken, { value: sqTokens, unit: 'tok' }))] : [])
            ] : []),
            h('div', { className: 'agy-token-cell' },
              h('span', { className: 'lbl' }, '当前上下文占用'),
              h(DualToken, { value: totalCtx, unit: 'tok' }),
              h('span', { className: 'sub' }, `窗口上限 ${QV.fmtCompact(maxCtx)} (${QV.fmtInt(maxCtx)})`)
            ),
            h('div', { className: 'agy-token-cell' }, h('span', { className: 'lbl' }, '缓存读取 (Cache Hit)'), h(DualToken, { value: cacheRead, unit: 'tok' })),
            h('div', { className: 'agy-token-cell' }, h('span', { className: 'lbl' }, '未缓存输入 (Uncached In)'), h(DualToken, { value: inputUncached, unit: 'tok' })),
            h('div', { className: 'agy-token-cell' }, h('span', { className: 'lbl' }, '模型正文输出'), h(DualToken, { value: bodyOut, unit: 'tok' })),
            h('div', { className: 'agy-token-cell' }, h('span', { className: 'lbl' }, '思考推理 (Thinking)'), h(DualToken, { value: thinkOut, unit: 'tok' }))
          )
        ) : null
      ),

      // Pill 3: 5h / Weekly Quota Estimator
      h('div', { className: 'dsh-pill-anchor' },
        h('button', {
          ref: (el: HTMLButtonElement | null) => { anchorsRef.current.quota = el; },
          type: 'button',
          className: `dsh-pill dsh-pill-btn${openPop === 'quota' ? ' is-open' : ''}`,
          onClick: () => setPopover('quota')
        },
          clockSvg,
          h('span', { className: 'dsh-pill-val' }, pillText)
        ),
        openPop === 'quota' ? h('div', { ref: popoverRef, className: 'dsh-popover dsh-popover-quota', style: popInlineStyle, role: 'dialog', 'aria-label': '5h 与周额度反推及底栏设置' },
          quota?.hasSamples
            ? [renderPool(activePool, true), renderPool(otherPool, false)]
            : h('div', { className: 'dsh-pop-note' }, '正在等待首次额度读取，结合本地调用记录自动反推 5h 与周总额度。'),
          h('div', { className: 'agy-quota-settings' },
            h('div', { className: 'agy-quota-set-head' },
              h('span', null, '底栏胶囊显示'),
              h('button', {
                type: 'button',
                className: `agy-quota-switch${qb.enabled ? ' is-on' : ''}`,
                onClick: () => updateQuotaBarConfig({ enabled: !qb.enabled })
              }, h('span', { className: 'dot' }), qb.enabled ? '已显示' : '已隐藏')
            ),
            h('div', { className: `agy-quota-chip-rows${qb.enabled ? '' : ' is-dim'}` },
              h('div', { className: 'agy-quota-chip-row' },
                h('span', { className: 'agy-quota-chip-lbl' }, 'Gemini'),
                h('button', { type: 'button', className: `agy-quota-chip${qb.gemini5h ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ gemini5h: !qb.gemini5h }) }, '5h 额度'),
                h('button', { type: 'button', className: `agy-quota-chip${qb.geminiWeekly ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ geminiWeekly: !qb.geminiWeekly }) }, '周额度')
              ),
              h('div', { className: 'agy-quota-chip-row' },
                h('span', { className: 'agy-quota-chip-lbl' }, 'Claude / GPT'),
                h('button', { type: 'button', className: `agy-quota-chip${qb.claude5h ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ claude5h: !qb.claude5h }) }, '5h 额度'),
                h('button', { type: 'button', className: `agy-quota-chip${qb.claudeWeekly ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ claudeWeekly: !qb.claudeWeekly }) }, '周额度')
              )
            ),
            h('div', { className: 'agy-quota-chip-row is-3col' },
              h('span', { className: 'agy-quota-chip-lbl' }, '浮层排版'),
              h('button', { type: 'button', className: `agy-quota-chip${qb.popoverStyle === 'grid' ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ popoverStyle: 'grid' }) }, '双列无框'),
              h('button', { type: 'button', className: `agy-quota-chip${qb.popoverStyle === 'grid_box' ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ popoverStyle: 'grid_box' }) }, '双列微框'),
              h('button', { type: 'button', className: `agy-quota-chip${qb.popoverStyle === 'inline' ? ' is-on' : ''}`, onClick: () => updateQuotaBarConfig({ popoverStyle: 'inline' }) }, '单行精简')
            )
          ),
          h('div', { className: 'agy-quota-foot' },
            h('span', { title: footText }, footText),
            h('button', {
              type: 'button',
              className: `agy-quota-refresh${appState.quotaRefreshing ? ' is-spinning' : ''}`,
              disabled: appState.quotaRefreshing,
              title: appState.quotaRefreshing ? '正在刷新…' : '立即刷新',
              onClick: triggerQuotaRefresh
            }, refreshSvg)
          )
        ) : null
      )
    )
  );
}
