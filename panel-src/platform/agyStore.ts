import { useSyncExternalStore } from 'react';
import { sidecarConversationId, sidecarSearchParams } from './sidecarAuth';
import { DICTS } from '../client/i18n';
import { setDisplayCurrencyOverride } from '../client/cost';
import { createContextSettings, type SettingsField } from '../client/settings';
import { makeAgentHeads } from '../client/agentHeads';
import { makeViewKit } from '../client/viewkit';
import { modalStoreOf } from '../client/modalStore';
import type { ClientCtx, LocaleService } from '../client/dshFaces';

export interface AgyState {
  bootstrap: any;
  activeTab: 'context' | 'fleet' | 'insights' | 'invocations' | 'settings';
  selectedCid: string;
  theme: 'dark' | 'light';
  locale: 'zh' | 'en';
  popover: string | null;
  loading: boolean;
  error: string | null;
  tpsSwitching: boolean;
  quotaRefreshing: boolean;
  quotaRefreshNote: string;
  updateChecking: boolean;
  updateCmdCopied: boolean;
  dllBannerDismissed: boolean;
  version: number;
}

const EMPTY_OBJ = Object.freeze({});
const EMPTY_ARR = Object.freeze([]);
const EMPTY_CHAT = Object.freeze({ legacy: Object.freeze({ nodes: EMPTY_ARR }) });

function readPref(primary: string, legacy: string, fallback: string): string {
  try {
    const v = localStorage.getItem(primary);
    if (v !== null) return v;
    const old = localStorage.getItem(legacy);
    if (old !== null) {
      localStorage.setItem(primary, old);
      return old;
    }
  } catch {}
  return fallback;
}

function writePref(key: string, val: string): void {
  try { localStorage.setItem(key, val); } catch {}
}

export function applyDomTheme(mode: 'dark' | 'light'): void {
  if (mode === 'dark') {
    document.body.setAttribute('data-ds-dark-theme', '');
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  } else {
    document.body.removeAttribute('data-ds-dark-theme');
    document.body.classList.remove('dark');
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = 'light';
  }
}

const initTheme = readPref('agy_theme', 'agy_dsh_theme', 'dark') === 'light' ? 'light' : 'dark';
const initLocale = readPref('agy_lang', 'agy_dsh_lang', 'zh') === 'en' ? 'en' : 'zh';
const urlParams = sidecarSearchParams();
const initTabRaw = urlParams.get('tab') || '';
const initTab = (['context', 'fleet', 'insights', 'invocations', 'settings'].includes(initTabRaw) ? initTabRaw : 'context') as AgyState['activeTab'];
const initCid = urlParams.get('conversationId') || sidecarConversationId || '';

export const appState: AgyState = {
  bootstrap: null,
  activeTab: initTab,
  selectedCid: initCid,
  theme: initTheme,
  locale: initLocale,
  popover: null,
  loading: true,
  error: null,
  tpsSwitching: false,
  quotaRefreshing: false,
  quotaRefreshNote: '',
  updateChecking: false,
  updateCmdCopied: false,
  dllBannerDismissed: false,
  version: 0
};

applyDomTheme(initTheme);

const listeners = new Set<() => void>();
const localeListeners = new Set<() => void>();
const settingsListeners = new Set<() => void>();

let sessionsSnapshot: { byId: Record<string, any>; order: string[] } = { byId: {}, order: [] };
let lastRevision = '';
let lastAppliedNavSeq = 0;
let fetchController: AbortController | null = null;
let lastPollAt = 0;

function rebuildSessionsSnapshot(): void {
  const byId = appState.bootstrap?.byId || {};
  sessionsSnapshot = { byId, order: Object.keys(byId) };
}

export function notify(): void {
  appState.version++;
  for (const fn of Array.from(listeners)) {
    try { fn(); } catch {}
  }
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getVersion(): number {
  return appState.version;
}

// Settings store integrated directly with dsh-context's createContextSettings()
const DEFAULT_SETTINGS: Record<string, string> = {
  defaultPlacement: 'tab',
  defaultGranularity: 'step',
  defaultTimelineMode: 'total',
  defaultDeltaBase: 'step',
  defaultToolSort: 'count',
  defaultFileSort: 'lines',
  insightsEntry: 'show',
  overviewAutoSteps: '100',
  defaultOverviewRange: '30d',
  fleetTab: 'show',
  sessionPanelCard: 'hide',
  balanceSource: 'account',
  promptPrefix: '',
  promptSuffix: '',
  currency: 'USD'
};

let currentSettings: Record<string, string> = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem('agy_dsh_settings') || '{}');
    return { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
})();

setDisplayCurrencyOverride(currentSettings.currency === 'CNY' ? 'cny' : 'usd');

let configFormSnapshot = {
  status: 'ready' as const,
  value: { ...currentSettings },
  writable: true
};

function rebuildSettingsSnapshot(): void {
  setDisplayCurrencyOverride(currentSettings.currency === 'CNY' ? 'cny' : 'usd');
  configFormSnapshot = {
    status: 'ready' as const,
    value: { ...currentSettings },
    writable: true
  };
}

function notifySettings(): void {
  rebuildSettingsSnapshot();
  for (const fn of Array.from(settingsListeners)) {
    try { fn(); } catch {}
  }
  for (const fn of Array.from(localeListeners)) {
    try { fn(); } catch {}
  }
  notify();
}

export function getCurrentCurrency(): 'USD' | 'CNY' {
  return currentSettings.currency === 'CNY' ? 'CNY' : 'USD';
}

export function updateSetting(field: string, value: string): void {
  currentSettings = { ...currentSettings, [field]: value };
  try { localStorage.setItem('agy_dsh_settings', JSON.stringify(currentSettings)); } catch {}
  if (field === 'currency' && (value === 'USD' || value === 'CNY')) {
    void persistBackendConfig({ currency: value });
  }
  notifySettings();
}

export function setLocale(next: 'zh' | 'en'): void {
  const normalized = next === 'en' ? 'en' : 'zh';
  if (appState.locale === normalized) return;
  appState.locale = normalized;
  writePref('agy_lang', normalized);
  document.documentElement.lang = normalized === 'en' ? 'en' : 'zh-CN';
  for (const fn of Array.from(localeListeners)) {
    try { fn(); } catch {}
  }
  notify();
}

export function toggleTheme(): void {
  const next = appState.theme === 'dark' ? 'light' : 'dark';
  appState.theme = next;
  writePref('agy_theme', next);
  applyDomTheme(next);
  notify();
}

export function setActiveTab(tab: AgyState['activeTab']): void {
  appState.activeTab = tab;
  appState.popover = null;
  notify();
}

export function setPopover(name: string | null): void {
  appState.popover = appState.popover === name ? null : name;
  notify();
}

export function dismissDllBanner(): void {
  appState.dllBannerDismissed = true;
  notify();
}

function formatTemplate(str: string, params?: Record<string, string | number>): string {
  if (!params || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
}

const localeService: LocaleService = {
  register: () => () => {},
  bind: () => (key: string, params?: Record<string, string | number>) => {
    const dict = (appState.locale === 'en' ? DICTS.en : DICTS.zh) as Record<string, string>;
    const fb = DICTS.zh as Record<string, string>;
    const raw = dict[key] ?? fb[key] ?? key;
    return formatTemplate(raw, params);
  },
  getLocale: () => ({ active: appState.locale }),
  subscribe: (fn: () => void) => {
    localeListeners.add(fn);
    return () => localeListeners.delete(fn);
  }
};

async function fetchJson(url: string, body?: unknown, signal?: AbortSignal): Promise<any> {
  const res = await fetch(url, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal
  });
  return res.json();
}

const configFormHandle = {
  getSnapshot: () => configFormSnapshot,
  subscribe: (fn: () => void) => {
    settingsListeners.add(fn);
    return () => settingsListeners.delete(fn);
  },
  set: async (field: string, value: unknown) => { updateSetting(field, String(value ?? '')); },
  update: (patch: Record<string, string>) => {
    for (const [k, v] of Object.entries(patch || {})) updateSetting(k, v);
  }
};

const servicesMap: Record<string, any> = {
  locale: localeService,
  connection: {
    isLoopback: true,
    rpc: {
      call: async (_ch: string, endpoint: string, payload?: any) => {
        if (endpoint === 'session/canOpenWorkspacePath') return { ok: true, value: false };
        if (endpoint === 'session/openWorkspacePath') return { ok: false };
        return fetchJson(`/${endpoint.replace(/^\/+/, '')}`, payload?.args ?? payload ?? {});
      }
    }
  },
  sessions: {
    list: {
      getSnapshot: () => sessionsSnapshot,
      subscribe
    },
    getSnapshot: () => ({ current: appState.selectedCid || appState.bootstrap?.targetId || '' }),
    scope: (id: string) => ({
      bail: () => {
        const heads = appState.bootstrap?.heads || {};
        return heads[id] || null;
      }
    }),
    subagentAddress: (id: string) => {
      const row = sessionsSnapshot.byId[id];
      if (row?.parentId) {
        return { parentSessionId: row.parentId, childSessionId: id, mode: 'continuable' };
      }
      return undefined;
    },
    refresh: () => fetchBootstrap(true),
    refreshProjections: () => fetchBootstrap(true)
  },
  sessionPage: {
    page: async (request: any, signal?: AbortSignal) => {
      const res = await fetchJson('/api/context/page', request, signal);
      return res?.value ?? null;
    }
  },
  uiWorkspace: {
    openSession: (id: string) => switchConversation(id)
  },
  pluginNavigation: {
    openBundle: () => setActiveTab('settings')
  },
  configForms: {
    get: () => configFormHandle,
    whileServed: (_names: string[], fn: () => unknown) => fn()
  }
};

export const agyCtx: ClientCtx = {
  locale: localeService,
  slots: {
    inject: () => () => {},
    register: () => () => {},
    entries: () => []
  },
  get(name: string) {
    return servicesMap[name];
  },
  inject(_deps: string[], fn: (c: unknown) => void) {
    try { fn(agyCtx); } catch {}
    return () => {};
  },
  effect(fn: () => unknown) {
    try { fn(); } catch {}
    return () => {};
  }
};

export const viewKit = makeViewKit(localeService.bind('agy-context'), localeService);
export const contextSettings = createContextSettings();
contextSettings.attach(configFormHandle as any);
export const agentHeads = makeAgentHeads();

export function useProjectionHook(key: string): any {
  useSyncExternalStore(subscribe, getVersion);
  const targetId = appState.selectedCid || appState.bootstrap?.targetId || '';
  const byId = appState.bootstrap?.byId;
  const proj = byId && targetId ? byId[targetId]?.projectionValues : undefined;
  return proj ? proj[key] : undefined;
}

export function useChatHook(selector?: (s: any) => any): any {
  useSyncExternalStore(subscribe, getVersion);
  const chat = appState.bootstrap?.chatState || EMPTY_CHAT;
  return typeof selector === 'function' ? selector(chat) : chat;
}

export function useSessionsHook(selector?: (s: any) => any): any {
  useSyncExternalStore(subscribe, getVersion);
  return typeof selector === 'function' ? selector(sessionsSnapshot) : sessionsSnapshot;
}

export function useContextSettingsHook(selector?: (s: any) => any): any {
  const snap = useSyncExternalStore(
    (cb) => contextSettings.store.subscribe(cb),
    () => contextSettings.store.getSnapshot()
  );
  return typeof selector === 'function' ? selector(snap) : snap;
}

export function useContextModalHook(sessionId: string) {
  const store = modalStoreOf(sessionId);
  return (selector?: (s: any) => any) => {
    const snap = useSyncExternalStore(
      (cb) => store.subscribe(cb),
      () => store.getSnapshot()
    );
    return typeof selector === 'function' ? selector(snap) : snap;
  };
}

export async function fetchBootstrap(force = false, explicitCid?: string): Promise<void> {
  const cid = explicitCid !== undefined ? explicitCid : appState.selectedCid;
  const qs = new URLSearchParams();
  if (cid) qs.set('conversationId', cid);
  if (!force && lastRevision) qs.set('sinceRevision', lastRevision);

  if (force && fetchController) {
    try { fetchController.abort(); } catch {}
  }
  const ctrl = new AbortController();
  fetchController = ctrl;
  try {
    const res = await fetch(`/api/panel-bootstrap?${qs.toString()}`, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (ctrl.signal.aborted) return;
    lastPollAt = Date.now();
    if (data?.unchanged) {
      if (appState.loading) { appState.loading = false; notify(); }
      return;
    }
    lastRevision = String(data?.revision || '');
    appState.bootstrap = data;
    if (!appState.selectedCid && data?.targetId) appState.selectedCid = String(data.targetId);
    const nav = data?.pendingNav;
    if (nav && Number(nav.seq) > lastAppliedNavSeq) {
      lastAppliedNavSeq = Number(nav.seq);
      const validTabs: AgyState['activeTab'][] = ['context', 'fleet', 'insights', 'invocations', 'settings'];
      if (validTabs.includes(nav.tab)) {
        appState.activeTab = nav.tab;
        appState.popover = null;
      }
      if (nav.conversationId && nav.conversationId !== appState.selectedCid) {
        appState.selectedCid = String(nav.conversationId);
        lastRevision = '';
      }
    }
    // Sync backend currency config into settings store once
    const backendCurrency = data?.config?.currency;
    if ((backendCurrency === 'USD' || backendCurrency === 'CNY') && currentSettings.currency !== backendCurrency) {
      currentSettings = { ...currentSettings, currency: backendCurrency };
      try { localStorage.setItem('agy_dsh_settings', JSON.stringify(currentSettings)); } catch {}
      rebuildSettingsSnapshot();
      for (const fn of Array.from(localeListeners)) {
        try { fn(); } catch {}
      }
    }
    rebuildSessionsSnapshot();
    appState.loading = false;
    appState.error = null;
    notify();
  } catch (err: any) {
    if (ctrl.signal.aborted || err?.name === 'AbortError') return;
    appState.loading = false;
    appState.error = err?.message || String(err);
    notify();
  }
}

export function switchConversation(cid: string): void {
  const next = String(cid || '').trim();
  if (!next) return;
  appState.selectedCid = next;
  appState.popover = null;
  lastRevision = '';
  notify();
  void fetchBootstrap(true, next);
}

export async function persistBackendConfig(patch: Record<string, any>): Promise<void> {
  try {
    const res = await fetchJson('/api/set-config', patch);
    if (res?.ok && res.config && appState.bootstrap) {
      appState.bootstrap = { ...appState.bootstrap, config: res.config };
      lastRevision = '';
      notify();
      void fetchBootstrap(true);
    }
  } catch {}
}

export async function toggleTpsMode(): Promise<void> {
  if (appState.tpsSwitching) return;
  const cur = appState.bootstrap?.config?.tpsMode === 'e2e' ? 'e2e' : 'decode';
  const next = cur === 'e2e' ? 'decode' : 'e2e';
  appState.tpsSwitching = true;
  notify();
  try {
    await persistBackendConfig({ tpsMode: next });
  } finally {
    appState.tpsSwitching = false;
    notify();
  }
}

export async function updateQuotaBarConfig(patch: Record<string, any>): Promise<void> {
  const cur = appState.bootstrap?.config?.quotaBar || {};
  await persistBackendConfig({ quotaBar: { ...cur, ...patch } });
}

export async function triggerQuotaRefresh(): Promise<void> {
  if (appState.quotaRefreshing) return;
  appState.quotaRefreshing = true;
  appState.quotaRefreshNote = '';
  notify();
  try {
    const res = await fetchJson('/api/quota-refresh', {});
    if (res?.quota && appState.bootstrap) {
      appState.bootstrap = { ...appState.bootstrap, quota: res.quota };
    }
    if (res && !res.ok) {
      appState.quotaRefreshNote = res.fetched?.error || res.error || '刷新失败';
    }
  } catch {
    appState.quotaRefreshNote = '请求失败';
  } finally {
    appState.quotaRefreshing = false;
    notify();
  }
}

export async function triggerUpdateCheck(): Promise<void> {
  if (appState.updateChecking) return;
  appState.updateChecking = true;
  notify();
  try {
    const res = await fetchJson('/api/update-check', { force: true });
    if (res?.updateStatus && appState.bootstrap) {
      appState.bootstrap = { ...appState.bootstrap, updateStatus: res.updateStatus };
    }
  } catch {}
  finally {
    appState.updateChecking = false;
    notify();
  }
}

let pollStarted = false;
export function startPolling(): void {
  if (pollStarted) return;
  pollStarted = true;
  void fetchBootstrap(true);
  setInterval(() => {
    if (document.hidden) return;
    if (Date.now() - lastPollAt < 1800) return;
    void fetchBootstrap(false);
  }, 2500);
  const onWake = () => { if (!document.hidden) void fetchBootstrap(false); };
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onWake);
}

export function setSettingField(field: SettingsField, value: string): void {
  updateSetting(field, value);
}

export { EMPTY_OBJ, EMPTY_ARR };
