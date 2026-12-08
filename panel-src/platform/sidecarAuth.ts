// Antigravity 2.39+ serves sidecar UIs through an authenticated per-sidecar gateway.
// The host hands the frame a UI token (URL `?token=` or injected bootstrap config);
// non-GET requests must carry it as `X-Sidecar-Token`, mirroring sidecar_sdk preload.js.

type SidecarConfig = { token?: unknown; conversationId?: unknown };

function readSearch(): URLSearchParams {
  const w = window as unknown as { __ANTIGRAVITY_SIDECAR_SEARCH__?: unknown };
  const injected = typeof w.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' ? w.__ANTIGRAVITY_SIDECAR_SEARCH__ : '';
  const raw = injected || window.location.search || '';
  try { return new URLSearchParams(raw.startsWith('?') ? raw : `?${raw}`); } catch { return new URLSearchParams(); }
}

const injectedConfig = ((window as unknown as { __ANTIGRAVITY_SIDECAR_CONFIG__?: SidecarConfig }).__ANTIGRAVITY_SIDECAR_CONFIG__) || null;
const params = readSearch();

export const sidecarToken: string =
  (injectedConfig && typeof injectedConfig.token === 'string' ? injectedConfig.token : '') || params.get('token') || '';

export const sidecarConversationId: string =
  (injectedConfig && typeof injectedConfig.conversationId === 'string' ? injectedConfig.conversationId : '') ||
  params.get('conversationId') || '';

export function sidecarSearchParams(): URLSearchParams {
  return params;
}

function isSameOriginTarget(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (raw.startsWith('/') && !raw.startsWith('//')) return true;
    const target = new URL(raw, window.location.href);
    return target.origin === window.location.origin;
  } catch {
    return false;
  }
}

if (sidecarToken && typeof window.fetch === 'function') {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!isSameOriginTarget(input)) return nativeFetch(input, init);
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('X-Sidecar-Token')) headers.set('X-Sidecar-Token', sidecarToken);
    return nativeFetch(input, { ...(init || {}), headers });
  }) as typeof window.fetch;
}
