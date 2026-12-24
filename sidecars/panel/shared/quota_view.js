/*
 * AGY Context shared formatters & quota view-model.
 * Single source of truth for both the sidecar panel (ui.html / React)
 * and the Electron main-process chatbox overlay (runtime-overlay.js).
 */
(function initAgyQuotaView() {
  'use strict';

  const USD_TO_CNY = 7.25;

  const CONTEXT_CATEGORIES = {
    system: { label: '系统提示词', labelEn: 'System Prompt', color: '#9aa4b2' },
    tools: { label: '工具定义', labelEn: 'Tool Schemas', color: '#a78bfa' },
    user: { label: '用户消息', labelEn: 'User Messages', color: '#4ade80' },
    inject: { label: '注入内容', labelEn: 'Injected Context', color: '#f5b95a' },
    skill: { label: '技能注入', labelEn: 'Skills', color: '#f472b6' },
    assistant: { label: '模型回复', labelEn: 'Assistant', color: '#60a5fa' },
    messages: { label: '对话消息', labelEn: 'Messages', color: '#60a5fa' },
    tool: { label: '工具结果', labelEn: 'Tool Results', color: '#38bdf8' }
  };

  function num(...values) {
    for (const value of values) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  }

  function escHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function pad2(n) {
    return String(Math.floor(Math.abs(Number(n) || 0))).padStart(2, '0');
  }

  function fmtInt(value) {
    const n = Math.max(0, Math.round(num(value)));
    return n.toLocaleString('en-US');
  }

  function fmtCompact(value) {
    const n = Math.max(0, num(value));
    if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
    return fmtInt(n);
  }

  function fmtPct(value) {
    const n = Math.max(0, Math.min(100, num(value)));
    return `${n.toFixed(n >= 10 ? 0 : 1)}%`;
  }

  function fmtDur(ms, lang = 'zh') {
    const total = Math.max(0, Math.round(num(ms) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (lang === 'en') {
      if (hours) return `${hours}h ${minutes}m`;
      if (minutes) return `${minutes}m ${seconds}s`;
      return `${seconds}s`;
    }
    if (hours) return `${hours}时 ${minutes}分`;
    if (minutes) return `${minutes}分 ${seconds}秒`;
    return `${seconds}秒`;
  }

  function fmtShortDur(ms) {
    const totalMin = Math.max(0, Math.round(num(ms) / 60000));
    if (totalMin < 1) return '<1m';
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
    return `${m}m`;
  }

  function fmtCountdown(ms, lang = 'zh') {
    const totalMin = Math.max(0, Math.round(num(ms) / 60000));
    if (totalMin < 1) return lang === 'en' ? 'Resetting soon' : '即将重置';
    return lang === 'en' ? `Resets in ${fmtShortDur(ms)}` : `${fmtShortDur(ms)} 后重置`;
  }

  function fmtFullDateTime(ms) {
    const n = num(ms);
    if (!(n > 0)) return '--';
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return '--';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function fmtClockHms(ms) {
    const n = num(ms);
    if (!(n > 0)) return '--:--:--';
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return '--:--:--';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function fmtShortAtTime(ms, windowType, lang = 'zh') {
    const n = num(ms);
    if (!(n > 0)) return '';
    const d = new Date(n);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (sameDay) {
      if (windowType === 'weekly') return lang === 'en' ? `Today ${hm}` : `今天 ${hm}`;
      return hm;
    }
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`;
  }

  function fmtNextRefresh(nextMs, lang = 'zh') {
    const n = num(nextMs);
    if (!(n > 0)) return lang === 'en' ? 'Auto-refresh on' : '自动刷新中';
    const remMs = n - Date.now();
    if (remMs <= 15000) return lang === 'en' ? 'Refreshing soon' : '即将自动刷新';
    if (remMs < 60000) {
      const s = Math.ceil(remMs / 1000);
      return lang === 'en' ? `Auto-refresh in ${s}s` : `${s}s 后自动刷新`;
    }
    return lang === 'en'
      ? `Auto-refresh in ${fmtShortDur(remMs)}`
      : `${fmtShortDur(remMs)} 后自动刷新`;
  }

  function normalizeCurrency(currency) {
    return String(currency || 'USD').toUpperCase() === 'CNY' ? 'CNY' : 'USD';
  }

  function convertMoney(usd, currency = 'USD') {
    const cur = normalizeCurrency(currency);
    const val = Math.max(0, num(usd)) * (cur === 'CNY' ? USD_TO_CNY : 1);
    return { cur, sym: cur === 'CNY' ? '¥' : '$', val };
  }

  function fmtShortMoney(usd, currency = 'USD') {
    const { sym, val } = convertMoney(usd, currency);
    if (!(val > 0)) return `${sym}0`;
    if (val >= 1000) return `${sym}${Math.round(val).toLocaleString('en-US')}`;
    if (val >= 100) return `${sym}${Math.round(val)}`;
    if (val >= 10) return `${sym}${val.toFixed(1)}`;
    return `${sym}${val.toFixed(2)}`;
  }

  function fmtCompactMoney(usd, currency = 'USD') {
    const { sym, val } = convertMoney(usd, currency);
    if (!(val > 0)) return `${sym}0`;
    if (val >= 10000) return `${sym}${(val / 1000).toFixed(1)}k`;
    if (val >= 1000) return `${sym}${(val / 1000).toFixed(val >= 9950 ? 0 : 1)}k`;
    return fmtShortMoney(usd, currency);
  }

  function fmtApproxMoney(usd, currency = 'USD', detailed = false) {
    const { sym, val } = convertMoney(usd, currency);
    if (!(val > 0)) return '';
    if (val < 0.0001) return `≈<${sym}0.0001`;
    if (val < 0.01) return `≈${sym}${val.toFixed(detailed ? 4 : 3)}`;
    if (val >= 1000) return `≈${sym}${Math.round(val).toLocaleString('en-US')}`;
    return `≈${sym}${val.toFixed(2)}`;
  }

  function fmtCurrency(usd, currency = 'USD', opts = {}) {
    const n = num(usd);
    if (!(n > 0)) return opts.emptyIfZero ? '' : fmtShortMoney(0, currency);
    if (opts.approx) return fmtApproxMoney(n, currency, Boolean(opts.detailed));
    if (opts.compact) return fmtCompactMoney(n, currency);
    if (opts.short) return fmtShortMoney(n, currency);
    const { sym, val } = convertMoney(n, currency);
    if (val < 0.01) return `${sym}${val.toFixed(opts.detailed ? 4 : 3)}`;
    if (val >= 1000) return `${sym}${Math.round(val).toLocaleString('en-US')}`;
    return `${sym}${val.toFixed(2)}`;
  }

  function fmtCompactCalls(value) {
    const n = Math.max(0, Math.round(num(value)));
    if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k`;
    return fmtInt(n);
  }

  function parseModelAndEffort(raw) {
    const s = String(raw || '').trim();
    if (!s) return { base: 'unknown', effort: '' };
    const m = s.match(/^(.*?)\s*\((XHigh|Low|Medium|High|Minimal|Max|Thinking|Fast)\)\s*$/i);
    if (m) return { base: m[1].trim(), effort: m[2] };
    const m2 = s.match(/^(.*?)[-_ ](xhigh|low|medium|high|minimal|max)$/i);
    if (m2 && m2[1].length > 3) {
      const eff = m2[2].toLowerCase();
      return { base: m2[1].trim(), effort: eff === 'xhigh' ? 'XHigh' : eff[0].toUpperCase() + eff.slice(1) };
    }
    return { base: s, effort: '' };
  }

  function canonicalModelBase(raw) {
    return parseModelAndEffort(String(raw || '').replace(/@.*$/, '')).base
      .toLowerCase()
      .replace(/^models\//, '')
      .replace(/-(?:preview|latest|exp|thinking|vertex)$/g, '')
      .replace(/[\s_]+/g, '-')
      .trim();
  }

  const GEMINI_UNVERSIONED_ALIAS_RE = /^gemini-([a-z][a-z0-9-]*)$/;
  const GEMINI_VERSIONED_MODEL_RE = /^gemini-\d+(?:\.\d+)?-([a-z][a-z0-9-]*)$/;

  function isSameUnversionedGeminiAlias(a, b) {
    const ua = a.match(GEMINI_UNVERSIONED_ALIAS_RE);
    const vb = b.match(GEMINI_VERSIONED_MODEL_RE);
    if (ua && vb && ua[1] === vb[1]) return true;
    const ub = b.match(GEMINI_UNVERSIONED_ALIAS_RE);
    const va = a.match(GEMINI_VERSIONED_MODEL_RE);
    if (ub && va && ub[1] === va[1]) return true;
    return false;
  }

  function isModelRouteMismatch(sentModel, responseModel) {
    if (!sentModel || !responseModel) return false;
    const a = canonicalModelBase(sentModel);
    const b = canonicalModelBase(responseModel);
    if (!a || !b || a === b) return false;
    if (a === 'n/a' || b === 'n/a' || a === 'unknown' || b === 'unknown') return false;
    if (isSameUnversionedGeminiAlias(a, b)) return false;
    if (a.startsWith('gemini-') && b.startsWith('gemini-')) return true;
    if (a.includes(b) || b.includes(a)) return false;
    return true;
  }

  function normalizeQuotaBar(raw) {
    const qb = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: qb.enabled !== false,
      gemini5h: qb.gemini5h !== undefined ? Boolean(qb.gemini5h) : true,
      geminiWeekly: Boolean(qb.geminiWeekly),
      claude5h: Boolean(qb.claude5h),
      claudeWeekly: Boolean(qb.claudeWeekly),
      popoverStyle: ['grid', 'grid_box', 'inline'].includes(qb.popoverStyle) ? qb.popoverStyle : 'grid'
    };
  }

  function detectActiveQuotaPool(latest) {
    const probe = [
      latest?.sentModel,
      latest?.responseModel,
      latest?.modelDisplayName,
      latest?.apiProvider
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return /claude|anthropic|gpt|openai/.test(probe) ? 'claude_gpt' : 'gemini';
  }

  function formatLeftPct(win, expiredText = '已重置') {
    if (!win?.sampled) return '--';
    if (win.expired) return expiredText;
    const v = num(win.latest?.leftPct, 100);
    if (v >= 99.95) return '100%';
    return win.latest?.exactFraction ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
  }

  function formatQuotaPillLabel(quota, quotaBar, activePoolKey, currency = 'USD', lang = 'zh') {
    const qb = normalizeQuotaBar(quotaBar);
    const gPool = quota?.pools?.gemini;
    const cPool = quota?.pools?.claude_gpt;
    const wkTag = lang === 'en' ? 'wk' : '周';
    const resetShort = lang === 'en' ? 'Reset' : '重置';
    const resetLong = lang === 'en' ? 'Reset' : '已重置';
    const pctStr = (win) => formatLeftPct(win, resetShort);
    const singleWinStr = (prefix, tag, win) => {
      if (!win?.sampled) return `${prefix}${tag} --`;
      const left = formatLeftPct(win, resetLong);
      const money =
        win.estimate?.status === 'estimated'
          ? ` · ~${fmtShortMoney(win.estimate.estTotalUsd, currency)}`
          : '';
      return `${prefix}${tag} ${left}${money}`;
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
      if (qb.geminiWeekly) return singleWinStr('', wkTag, gPool?.weekly);
      if (qb.claude5h) return singleWinStr('C/G ', '5h', cPool?.fiveHour);
      return singleWinStr('C/G ', wkTag, cPool?.weekly);
    }
    if (gSel.length === 2 && cSel.length === 0) {
      return `5h ${pctStr(gPool?.fiveHour)} · ${wkTag} ${pctStr(gPool?.weekly)}`;
    }
    if (cSel.length === 2 && gSel.length === 0) {
      return `C/G 5h ${pctStr(cPool?.fiveHour)} · ${wkTag} ${pctStr(cPool?.weekly)}`;
    }
    const fmtPoolCompact = (tag, pool, has5h, hasWk) => {
      if (has5h && hasWk) return `${tag} ${pctStr(pool?.fiveHour)}/${pctStr(pool?.weekly)}`;
      if (has5h) return `${tag} 5h ${pctStr(pool?.fiveHour)}`;
      return `${tag} ${wkTag} ${pctStr(pool?.weekly)}`;
    };
    const parts = [];
    if (gSel.length) parts.push(fmtPoolCompact('G', gPool, qb.gemini5h, qb.geminiWeekly));
    if (cSel.length) parts.push(fmtPoolCompact('C/G', cPool, qb.claude5h, qb.claudeWeekly));
    return parts.join(' · ');
  }

  function buildEstMeta(est, lang = 'zh') {
    const fallbackTier = est.maxUsedPctObserved >= 10 ? 'high' : est.maxUsedPctObserved >= 3 ? 'mid' : 'low';
    const tier =
      est.confidenceTier === 'high' || est.confidenceTier === 'mid' || est.confidenceTier === 'low'
        ? est.confidenceTier
        : fallbackTier;
    const confLabel =
      lang === 'en'
        ? tier === 'high' ? 'High' : tier === 'mid' ? 'Converging' : 'Low'
        : tier === 'high' ? '高置信' : tier === 'mid' ? '收敛中' : '样本偏少';
    const confTip =
      lang === 'en'
        ? `Max observed usage ${est.maxUsedPctObserved ?? '?'}%, margin ±${est.relErrPct ?? '?'}%`
        : `已观测最高消耗 ${est.maxUsedPctObserved ?? '?'}%，估算误差约 ±${est.relErrPct ?? '?'}%`;
    return { tier, confLabel, confTip };
  }

  function buildDepletionModel(win, currency = 'USD', lang = 'zh') {
    const dep = win?.depletion;
    const label = lang === 'en' ? 'Est. Depletion' : '预计用完';
    if (!dep || dep.status === 'unstarted' || dep.status === 'expired') {
      return { label, text: lang === 'en' ? 'No burn rate' : '暂无速率', badgeText: '', badgeCls: '', tooltip: '' };
    }
    if (dep.status === 'insufficient') {
      return {
        label,
        text: lang === 'en' ? 'Needs ≥1% used' : '待消耗 ≥1%',
        badgeText: '',
        badgeCls: '',
        tooltip:
          lang === 'en'
            ? `Used ${dep.usedPct ?? 0}% so far; depletion ETA appears after ≥1%`
            : `当前已消耗 ${dep.usedPct ?? 0}%，满 1% 后推算耗尽时间`
      };
    }
    if (dep.status === 'exhausted') {
      return {
        label,
        text: '',
        badgeText: lang === 'en' ? 'Depleted' : '已用完',
        badgeCls: 'is-crit',
        tooltip: ''
      };
    }
    if (dep.status === 'predicted') {
      const ratePart =
        lang === 'en'
          ? `Avg burn ${dep.pctPerHour}%/h${dep.usdPerHour > 0 ? ` (~${fmtShortMoney(dep.usdPerHour, currency)}/h)` : ''}`
          : `本周期均速 ${dep.pctPerHour}%/h${dep.usdPerHour > 0 ? `（~${fmtShortMoney(dep.usdPerHour, currency)}/h）` : ''}`;
      const fullAt = fmtFullDateTime(dep.exhaustAtMs);
      const tooltip = dep.beforeReset
        ? lang === 'en'
          ? `${ratePart}, projected depletion ${fullAt} (${fmtShortDur(dep.marginBeforeResetMs)} before reset)`
          : `${ratePart}，预计 ${fullAt} 用完，早于重置 ${fmtShortDur(dep.marginBeforeResetMs)}`
        : lang === 'en'
          ? `${ratePart}, projected depletion ${fullAt} (after reset)`
          : `${ratePart}，按当前节奏预计 ${fullAt} 用完，晚于重置`;
      if (dep.beforeReset) {
        const atStr = fmtShortAtTime(dep.exhaustAtMs, win.windowType, lang);
        const badgeCls = dep.urgency === 'critical' ? 'is-crit' : 'is-low';
        const badgeText =
          lang === 'en'
            ? dep.urgency === 'critical' ? 'Almost out' : 'Before reset'
            : dep.urgency === 'critical' ? '即将耗尽' : '早于重置';
        const text =
          lang === 'en'
            ? `~${fmtShortDur(dep.etaMs)}${atStr ? ` (${atStr})` : ''}`
            : `约 ${fmtShortDur(dep.etaMs)}${atStr ? ` (${atStr})` : ''}`;
        return { label, text, badgeText, badgeCls, tooltip };
      }
      const text =
        dep.etaMs > 30 * 86400000
          ? ''
          : lang === 'en'
            ? `~${fmtShortDur(dep.etaMs)}`
            : `约 ${fmtShortDur(dep.etaMs)}`;
      return {
        label,
        text,
        badgeText: lang === 'en' ? 'Safe to reset' : '重置前够用',
        badgeCls: 'is-high',
        tooltip
      };
    }
    return { label, text: lang === 'en' ? 'No burn rate' : '暂无速率', badgeText: '', badgeCls: '', tooltip: '' };
  }

  function buildQuotaWindowModel(title, win, opts = {}) {
    const popoverStyle = ['grid', 'grid_box', 'inline'].includes(opts.popoverStyle) ? opts.popoverStyle : 'grid';
    const currency = normalizeCurrency(opts.currency);
    const lang = opts.lang === 'en' ? 'en' : 'zh';
    if (!win || !win.sampled) {
      return { sampled: false, title, unsampledText: lang === 'en' ? 'Not sampled' : '未采样' };
    }
    const leftPct = win.expired ? 100 : num(win.latest?.leftPct, 100);
    const leftPctLabel = formatLeftPct(win, '100%');
    const barClass = leftPct <= 15 ? 'is-crit' : leftPct <= 40 ? 'is-warn' : '';
    const resetText = win.expired
      ? lang === 'en' ? 'Reset' : '已重置'
      : win.latest?.remainingMs
        ? fmtCountdown(win.latest.remainingMs, lang)
        : lang === 'en' ? 'Idle' : '尚未计费';
    const usage = win.liveUsage || { usd: 0, totalTokens: 0, calls: 0 };
    const est = win.estimate || null;
    const isIdle = !win.expired && !win.latest?.resetAtMs && !(usage.calls > 0) && !est;

    const spendTip =
      usage.calls > 0
        ? lang === 'en'
          ? `Window spend ~${fmtShortMoney(usage.usd, currency)} · ${fmtCompact(usage.totalTokens)} tok (${fmtInt(usage.calls)} calls)`
          : `本周期实耗 ~${fmtShortMoney(usage.usd, currency)} · ${fmtCompact(usage.totalTokens)} tok (${fmtInt(usage.calls)}次)`
        : lang === 'en' ? 'No calls this window' : '本周期暂无调用';

    const leftTopVal = usage.calls > 0 ? `~${fmtShortMoney(usage.usd, currency)}` : fmtShortMoney(0, currency);
    const leftBot =
      usage.calls > 0
        ? lang === 'en'
          ? `${fmtCompact(usage.totalTokens)} tok · ${fmtInt(usage.calls)} calls`
          : `${fmtCompact(usage.totalTokens)} tok · ${fmtInt(usage.calls)}次`
        : lang === 'en' ? 'No calls this window' : '本周期暂无调用';

    let estMode = 'pending';
    let estTopVal = lang === 'en' ? 'Needs ≥1%' : '待消耗 ≥1%';
    let estCompactVal = '';
    let estBot = lang === 'en' ? 'Gathering samples' : '样本积累中';
    let estTip = '';
    let estBadgeText = '';
    let estBadgeCls = '';
    let estRelErr = '';

    if (est?.status === 'estimated') {
      const { tier, confLabel, confTip } = buildEstMeta(est, lang);
      estMode = 'estimated';
      estTopVal = `~${fmtShortMoney(est.estTotalUsd, currency)}`;
      estCompactVal = `~${fmtCompactMoney(est.estTotalUsd, currency)}`;
      estBot = `${fmtShortMoney(est.lowUsd, currency)}–${fmtShortMoney(est.highUsd, currency)}`;
      estTip =
        lang === 'en'
          ? `Est. pool ~${fmtShortMoney(est.estTotalUsd, currency)} (${estBot}) · ${confTip}`
          : `推算总额度 ~${fmtShortMoney(est.estTotalUsd, currency)} (${estBot}) · ${confTip}`;
      estBadgeText = confLabel;
      estBadgeCls = `is-${tier}`;
      estRelErr = `±${est.relErrPct ?? '?'}%`;
    } else if (est?.status === 'lower_bound') {
      estMode = 'lower_bound';
      estTopVal = `> ${fmtShortMoney(est.minBoundUsd, currency)}`;
      estCompactVal = `>${fmtCompactMoney(est.minBoundUsd, currency)}`;
      estBot = lang === 'en' ? 'Lower bound (100%)' : '满额推算下界';
      estTip =
        lang === 'en'
          ? 'Still at 100%, so only a lower bound can be inferred'
          : '当前仍为 100% 满额，仅能确定总额下界';
      estBadgeText = lang === 'en' ? 'Bound' : '仅下界';
      estBadgeCls = 'is-low';
    }

    return {
      sampled: true,
      title,
      popoverStyle,
      leftPct: Math.max(0, Math.min(100, leftPct)),
      leftPctLabel,
      headerRight:
        lang === 'en'
          ? `${leftPctLabel} left (${resetText})`
          : `剩 ${leftPctLabel} (${resetText})`,
      barClass,
      isIdle,
      idleLeft: lang === 'en' ? 'No calls this window' : '本周期暂无调用',
      idleRight: lang === 'en' ? 'Needs ≥1%' : '待消耗 ≥1%',
      spendLabel: lang === 'en' ? 'Spent' : '消耗',
      spendShortTag: lang === 'en' ? 'Used' : '耗',
      spendTopVal: leftTopVal,
      spendCompactVal: usage.calls > 0 ? `~${fmtCompactMoney(usage.usd, currency)}` : '',
      spendCompactMeta:
        usage.calls > 0
          ? lang === 'en'
            ? `${fmtCompact(usage.totalTokens)}·${fmtCompactCalls(usage.calls)}`
            : `${fmtCompact(usage.totalTokens)}·${fmtCompactCalls(usage.calls)}次`
          : '',
      spendBot: leftBot,
      spendTip,
      hasCalls: usage.calls > 0,
      estLabel: lang === 'en' ? 'Est.' : '预估',
      estShortTag: lang === 'en' ? 'Cap' : '额',
      estMode,
      estTopVal,
      estCompactVal,
      estBot,
      estTip,
      estBadgeText,
      estBadgeCls,
      estRelErr,
      depletion: buildDepletionModel(win, currency, lang)
    };
  }

  function buildQuotaFooterText(quota, opts = {}) {
    const lang = opts.lang === 'en' ? 'en' : 'zh';
    if (opts.refreshing) return lang === 'en' ? 'Refreshing…' : '正在刷新…';
    if (opts.refreshNote) {
      return lang === 'en' ? `Notice: ${opts.refreshNote}` : `刷新提示：${opts.refreshNote}`;
    }
    if (!quota || !quota.hasSamples) {
      return lang === 'en'
        ? 'Updated -- · Waiting for first check'
        : '上次更新 -- · 等待首次刷新';
    }
    const lastAtMs = quota.lastCheckedAtMs || quota.lastSampledAtMs;
    const updatedPrefix = lang === 'en' ? 'Updated' : '上次更新';
    return `${updatedPrefix} ${fmtFullDateTime(lastAtMs)} · ${fmtNextRefresh(quota.nextRefreshAtMs, lang)}`;
  }

  globalThis.__AGY_QUOTA_VIEW__ = {
    USD_TO_CNY,
    CONTEXT_CATEGORIES,
    num,
    escHtml,
    pad2,
    fmtInt,
    fmtCompact,
    fmtPct,
    fmtDur,
    fmtShortDur,
    fmtCountdown,
    fmtFullDateTime,
    fmtClockHms,
    fmtShortAtTime,
    fmtNextRefresh,
    normalizeCurrency,
    convertMoney,
    fmtShortMoney,
    fmtCompactMoney,
    fmtApproxMoney,
    fmtCurrency,
    fmtCompactCalls,
    parseModelAndEffort,
    isModelRouteMismatch,
    normalizeQuotaBar,
    detectActiveQuotaPool,
    formatLeftPct,
    formatQuotaPillLabel,
    buildEstMeta,
    buildDepletionModel,
    buildQuotaWindowModel,
    buildQuotaFooterText
  };
})();
