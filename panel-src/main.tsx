import './platform/sidecarAuth';
import React, { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';

import './client/styles/tailwind.css';
import './client/styles/base.css';
import './client/styles/stats.css';
import './client/styles/jump.css';
import './client/styles/settings.css';
import './client/styles/stackedBar.css';
import './client/styles/timelineChart.css';
import './client/styles/timelineMilestone.css';
import './client/styles/requestDetail.css';
import './client/styles/events.css';
import './client/styles/fileCard.css';
import './client/styles/commandPanel.css';
import './client/styles/modal.css';
import './client/styles/browser.css';
import './client/styles/detailSections.css';
import './client/styles/attachments.css';
import './client/styles/agentGraph.css';
import './client/styles/fleet.css';
import './client/styles/pulse.css';
import './client/styles/overview.css';
import './client/styles/contextPanel.css';
import './client/styles/dateRange.css';
import './client/styles/recom.css';
import './styles/agy-shell.css';

import { makeContextView } from './client/components/contextView';
import { makeFleetView } from './client/components/fleetView';
import { makeOverviewPanel } from './client/components/overviewPanel';
import { makePluginConfigCard } from './client/components/settingsCard';
import { makeContextModal } from './client/components/contextModal';

import { IconChevronDownOutlineMedium, StateDot } from './platform/primitives';
import {
  agyCtx,
  agentHeads,
  appState,
  contextSettings,
  dismissDllBanner,
  getCurrentCurrency,
  getVersion,
  setActiveTab,
  setLocale,
  setPopover,
  setSettingField,
  startPolling,
  subscribe,
  switchConversation,
  toggleTheme,
  updateSetting,
  useChatHook,
  useContextModalHook,
  useContextSettingsHook,
  useProjectionHook,
  useSessionsHook,
  viewKit
} from './platform/agyStore';
import { InvocationsTableTab } from './components/InvocationsTableTab';
import { ComposerDock } from './components/ComposerDock';
import { UpdateCard } from './components/UpdateCard';

const h = React.createElement;

const ContextView = makeContextView(agyCtx, viewKit, contextSettings, agentHeads);
const FleetView = makeFleetView(agyCtx, viewKit, agentHeads);
const OverviewPanel = makeOverviewPanel(agyCtx, viewKit, contextSettings);
const PluginConfigCard = makePluginConfigCard(viewKit);
const ContextModal = makeContextModal(agyCtx, viewKit, contextSettings);

class SlotErrorBoundary extends React.Component<{ resetKey: string; children?: ReactNode }, { error: any }> {
  constructor(props: { resetKey: string; children?: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: any) { return { error }; }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (this.state.error) {
      return h('div', { className: 'agy-slot-error' },
        h('b', null, '视图渲染遇到异常'),
        h('div', { className: 'mono', style: { fontSize: 11.5 } }, String(this.state.error?.message || this.state.error)),
        h('button', { type: 'button', className: 'agy-btn', onClick: () => this.setState({ error: null }) }, '重试渲染')
      );
    }
    return this.props.children;
  }
}

function App(): ReactElement {
  useSyncExternalStore(subscribe, getVersion);
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;

  useEffect(() => {
    const closePop = () => { if (appState.popover) setPopover(null); };
    document.addEventListener('click', closePop);
    return () => document.removeEventListener('click', closePop);
  }, []);

  const bs = appState.bootstrap;
  const curCid = appState.selectedCid || bs?.targetId || '';
  const recent = Array.isArray(bs?.recent) ? bs.recent : [];
  const fleetUsage = bs?.fleetUsage || null;
  const subagentCount = Number(fleetUsage?.subagentCount || 0) + Number(fleetUsage?.sideQuestionCount || 0);
  const invTotal = Number(fleetUsage?.team?.invocationCount ?? bs?.summary?.invocationCount ?? 0);
  const isEn = appState.locale === 'en';
  const curCurrency = QV.normalizeCurrency(getCurrentCurrency() || bs?.config?.currency || 'USD');

  const navTabs: { id: typeof appState.activeTab; label: string; count?: number }[] = [
    { id: 'context', label: isEn ? 'Context' : '上下文' },
    { id: 'fleet', label: isEn ? 'Fleet' : '编队', count: subagentCount > 0 ? subagentCount : undefined },
    { id: 'insights', label: isEn ? 'Context Insights' : '上下文洞察' },
    { id: 'invocations', label: isEn ? 'Invocations' : '调用全表', count: invTotal > 0 ? invTotal : undefined },
    { id: 'settings', label: isEn ? 'Settings' : '插件设置' }
  ];

  const commonProps: any = {
    sessionId: curCid,
    useProjection: useProjectionHook,
    useChat: useChatHook,
    useSessions: useSessionsHook
  };

  const dllSync = bs?.dllSync || null;
  const showDllBanner = Boolean(dllSync?.needsRestart && !appState.dllBannerDismissed);
  const dllBannerText = (() => {
    if (!dllSync) return '';
    const verTag = dllSync.agVersion ? ` (AGY ${dllSync.agVersion})` : '';
    const revTag = dllSync.dllRev ? ` [${dllSync.dllRev}]` : '';
    if (dllSync.status === 'installed') {
      return isEn
        ? `Auto-installed DWrite.dll${revTag}${verTag}. Fully quit and reopen Antigravity once to activate the bottom status bar.`
        : `已自动安装/补装 DWrite.dll${revTag}${verTag} — 请完全退出并重启一次 Antigravity 以启用底部状态栏。`;
    }
    if (dllSync.status === 'updated') {
      return isEn
        ? `Auto-updated DWrite.dll${revTag}${verTag}. Reopen Antigravity once to switch to the new loader.`
        : `已自动更新 DWrite.dll${revTag}${verTag} — 重启一次 Antigravity 即可切换新版加载器。`;
    }
    return isEn
      ? `Detected Antigravity update${verTag} and repaired loader bootstrap files. Reopen Antigravity once.`
      : `检测到 Antigravity 更新${verTag}，已自动修复引导文件 — 重启一次 Antigravity 即可恢复底部状态栏。`;
  })();

  const useModalHook = useContextModalHook(curCid);

  return h('div', { className: 'agy-shell' },
    h('header', { className: 'dsh-chrome-head' },
      h('div', { className: 'dsh-session-row' },
        h('div', { className: 'dsh-session-left' },
          h('div', { className: 'dsh-session-select-wrap' },
            h('select', {
              value: curCid,
              onChange: (e: any) => switchConversation(e.target.value),
              className: 'dsh-session-select',
              'aria-label': '切换对话'
            },
              recent.length > 0
                ? recent.map((r: any) => h('option', { key: r.conversationId, value: r.conversationId },
                    `${r.title} (${r.invocationCount} calls · ${QV.fmtCompact(r.totalSessionTokens)})`
                  ))
                : h('option', { value: curCid }, bs?.summary?.title || curCid || '等待对话数据…')
            ),
            h('span', { className: 'dsh-select-caret', 'aria-hidden': true },
              h(IconChevronDownOutlineMedium, { size: 13 })
            )
          ),
          h('span', { className: 'dsh-meta-chip' },
            h(StateDot, { state: bs?.inflight && !bs.inflight.completed ? 'running' : 'done', size: 7 }),
            h('span', null, bs?.inflight && !bs.inflight.completed ? (isEn ? 'Running' : '运行中') : 'Standard mode')
          ),
          subagentCount > 0
            ? h('button', {
                type: 'button',
                className: 'dsh-meta-chip is-clickable',
                onClick: () => setActiveTab('fleet')
              }, `${subagentCount} subagents`)
            : null
        ),
        h('div', { className: 'dsh-session-right' },
          h('button', {
            type: 'button',
            className: 'dsh-chrome-btn',
            onClick: () => updateSetting('currency', curCurrency === 'USD' ? 'CNY' : 'USD'),
            title: isEn ? 'Switch Currency (USD / CNY)' : '切换费用币种 (USD / CNY)'
          }, curCurrency === 'CNY' ? '¥ CNY' : '$ USD'),
          h('button', {
            type: 'button',
            className: 'dsh-chrome-btn',
            onClick: () => setLocale(appState.locale === 'zh' ? 'en' : 'zh')
          }, appState.locale === 'zh' ? '中文 / EN' : 'EN / 中文'),
          h('button', {
            type: 'button',
            className: 'dsh-chrome-btn agy-theme-btn',
            onClick: toggleTheme
          }, appState.theme === 'dark' ? (isEn ? '🌙 Dark' : '🌙 深色') : (isEn ? '☀ Light' : '☀ 浅色'))
        )
      ),
      h('nav', { className: 'dsh-tab-strip', role: 'tablist' },
        navTabs.map((t) => h('button', {
          key: t.id,
          type: 'button',
          role: 'tab',
          'aria-selected': appState.activeTab === t.id,
          className: `dsh-tab${appState.activeTab === t.id ? ' is-active' : ''}`,
          onClick: () => setActiveTab(t.id)
        },
          h('span', null, t.label),
          t.count != null ? h('span', { className: 'dsh-tab-count' }, t.count) : null
        ))
      )
    ),

    showDllBanner
      ? h('div', { className: 'agy-dll-banner', role: 'status' },
          h('span', { className: 'agy-dll-banner-dot', 'aria-hidden': true }),
          h('span', { className: 'agy-dll-banner-text' }, dllBannerText),
          h('button', { type: 'button', className: 'agy-dll-banner-close', onClick: dismissDllBanner }, '×')
        )
      : null,

    h('main', { className: 'agy-scroll-viewport', 'data-conversation-scroll': '' },
      appState.loading && !bs
        ? h('div', { className: 'agy-empty-box' }, '正在加载 Antigravity SQLite & 会话转录数据…')
        : appState.error && !bs
          ? h('div', { className: 'agy-slot-error' }, `加载失败: ${appState.error}`)
          : h(SlotErrorBoundary, { resetKey: `${appState.activeTab}:${curCid}` },
              appState.activeTab === 'context'
                ? h(ContextView, commonProps)
                : appState.activeTab === 'insights'
                  ? h(OverviewPanel, { useSessions: useSessionsHook } as any)
                  : appState.activeTab === 'fleet'
                    ? h(FleetView, commonProps)
                    : appState.activeTab === 'invocations'
                      ? h(InvocationsTableTab, { conversationId: curCid, summary: bs?.summary, fleetUsage: bs?.fleetUsage, config: bs?.config })
                      : h('div', { className: 'agy-settings-wrap' },
                          h(UpdateCard, { updateStatus: bs?.updateStatus, locale: appState.locale }),
                          h(PluginConfigCard, {
                            useContextSettings: useContextSettingsHook,
                            set: (field: any, value: string) => setSettingField(field, value)
                          } as any)
                        )
            )
    ),

    h(ComposerDock, { bootstrap: bs }),

    h(SlotErrorBoundary, { resetKey: `modal:${curCid}` },
      h(ContextModal, {
        sessionId: curCid,
        warm: false,
        useContextModal: useModalHook,
        useProjection: useProjectionHook,
        useChat: useChatHook
      } as any)
    )
  );
}

startPolling();
const rootEl = document.getElementById('app-root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(h(App));
}
