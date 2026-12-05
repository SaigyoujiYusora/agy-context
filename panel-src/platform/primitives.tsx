import React, { useEffect, useState, type ReactElement, type ReactNode, type RefObject } from 'react';

const h = React.createElement;

export interface IconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export interface HighlightSpan {
  text: string;
  color?: string;
}

export interface CodeHighlighter {
  tokenize(code: string, lang?: string): HighlightSpan[][] | null;
}

export interface JsonTreeLabels {
  [key: string]: string | undefined;
}

function renderIconPaths(kind: string): ReactNode {
  switch (kind) {
    case 'branch':
      return [
        h('circle', { key: '1', cx: 6, cy: 5, r: 2 }),
        h('circle', { key: '2', cx: 18, cy: 7, r: 2 }),
        h('circle', { key: '3', cx: 6, cy: 19, r: 2 }),
        h('path', { key: '4', d: 'M6 7v10M18 9c0 4-4 5-12 5' })
      ];
    case 'plus':
      return h('path', { d: 'M12 5v14M5 12h14' });
    case 'check':
      return h('path', { d: 'M5 13l4 4L19 7' });
    case 'copy':
      return [
        h('rect', { key: '1', x: 9, y: 9, width: 11, height: 11, rx: 2 }),
        h('path', { key: '2', d: 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1' })
      ];
    case 'close':
      return h('path', { d: 'M6 6l12 12M18 6L6 18' });
    case 'settings':
      return [
        h('circle', { key: '1', cx: 12, cy: 12, r: 3 }),
        h('path', { key: '2', d: 'M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12' })
      ];
    case 'chevronDown':
      return h('path', { d: 'M6 9l6 6 6-6' });
    case 'chevronUp':
      return h('path', { d: 'M18 15l-6-6-6 6' });
    case 'search':
      return [h('circle', { key: '1', cx: 11, cy: 11, r: 7 }), h('path', { key: '2', d: 'M20 20l-3.8-3.8' })];
    case 'share':
      return [h('path', { key: '1', d: 'M14 4h6v6' }), h('path', { key: '2', d: 'M10 14L20 4' }), h('path', { key: '3', d: 'M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5' })];
    case 'data':
      return [
        h('path', { key: '1', d: 'M4 20V10M10 20V4M16 20v-7M21 20v-4' })
      ];
    case 'database':
      return [
        h('ellipse', { key: '1', cx: 12, cy: 5, rx: 7, ry: 2.5 }),
        h('path', { key: '2', d: 'M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5' }),
        h('path', { key: '3', d: 'M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5' })
      ];
    case 'clock':
      return [h('circle', { key: '1', cx: 12, cy: 12, r: 9 }), h('path', { key: '2', d: 'M12 7v5l3.5 2' })];
    case 'gauge':
      return [
        h('path', { key: '1', d: 'M4.5 18a9 9 0 1 1 15 0' }),
        h('path', { key: '2', d: 'M12 13l4-4' }),
        h('circle', { key: '3', cx: 12, cy: 13, r: 1.5, fill: 'currentColor' })
      ];
    case 'browse':
      return [h('path', { key: '1', d: 'M4 6h16M4 12h16M4 18h10' })];
    case 'flatList':
      return h('path', { d: 'M4 7h16M4 12h16M4 17h16' });
    case 'compareSplit':
      return [h('rect', { key: '1', x: 3, y: 4, width: 18, height: 16, rx: 2 }), h('path', { key: '2', d: 'M12 4v16' })];
    case 'agent':
      return [h('rect', { key: '1', x: 4, y: 6, width: 16, height: 13, rx: 3 }), h('path', { key: '2', d: 'M12 2v4M9 12h.01M15 12h.01M9 16h6' })];
    case 'folder':
      return h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z' });
    case 'workspaceTree':
      return [h('path', { key: '1', d: 'M6 4v14h12M6 10h8M6 15h8' }), h('circle', { key: '2', cx: 6, cy: 4, r: 1.5 })];
    case 'api':
      return h('path', { d: 'M8 7l-4 5 4 5M16 7l4 5-4 5M13.5 5l-3 14' });
    case 'plugin':
      return h('path', { d: 'M12 3l2.2 5.2L19.5 10l-5.3 1.8L12 17l-2.2-5.2L4.5 10l5.3-1.8L12 3z' });
    case 'skill':
      return h('path', { d: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z' });
    case 'sparkle':
      return h('path', { d: 'M12 2l2.1 6.4L20.5 10.5l-6.4 2.1L12 19l-2.1-6.4-6.4-2.1 6.4-2.1L12 2z' });
    case 'checklist':
      return h('path', { d: 'M4 7l2 2 3-3M12 7h8M4 15l2 2 3-3M12 15h8' });
    case 'queue':
      return h('path', { d: 'M4 6h16M4 12h12M4 18h8M17 15l3 3-3 3' });
    case 'users':
      return [
        h('circle', { key: '1', cx: 9, cy: 8, r: 3 }),
        h('path', { key: '2', d: 'M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5' }),
        h('circle', { key: '3', cx: 17, cy: 9, r: 2.2 }),
        h('path', { key: '4', d: 'M16 14.3c2.1.4 3.8 1.9 4.5 4.7' })
      ];
    case 'panelLeft':
      return [h('rect', { key: '1', x: 3, y: 4, width: 18, height: 16, rx: 2 }), h('path', { key: '2', d: 'M9 4v16' })];
    case 'rightUp':
      return h('path', { d: 'M7 17L17 7M9 7h8v8' });
    default:
      return h('circle', { cx: 12, cy: 12, r: 7 });
  }
}

function makeIcon(kind: string) {
  return function IconComp({ size = 14, className = '', style }: IconProps): ReactElement {
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className: className || undefined,
      style: { display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style },
      'aria-hidden': true
    }, renderIconPaths(kind));
  };
}

export const IconBranchOutlineRegular = makeIcon('branch');
export const IconPlusOutlineRegular = makeIcon('plus');
export const IconCheckOutlineRegular = makeIcon('check');
export const IconCopyOutlineRegular = makeIcon('copy');
export const IconCloseOutlineRegular = makeIcon('close');
export const IconSettingsOutlineMedium = makeIcon('settings');
export const IconChevronDownOutlineMedium = makeIcon('chevronDown');
export const IconChevronUpOutlineMedium = makeIcon('chevronUp');
export const IconSearchOutlineRegular = makeIcon('search');
export const IconShareOutlineRegular = makeIcon('share');
export const IconDataOutlineRegular = makeIcon('data');
export const IconDatabaseOutlineRegular = makeIcon('database');
export const IconClockOutlineRegular = makeIcon('clock');
export const IconGaugeOutlineRegular = makeIcon('gauge');
export const IconBrowseOutlineRegular = makeIcon('browse');
export const IconFlatListOutlineRegular = makeIcon('flatList');
export const IconCompareSplitOutlineRegular = makeIcon('compareSplit');
export const IconAgentPresetOutlineRegular = makeIcon('agent');
export const IconFolderOpenOutlineRegular = makeIcon('folder');
export const IconWorkspaceTreeOutlineRegular = makeIcon('workspaceTree');
export const IconApiOutlineRegular = makeIcon('api');
export const IconPluginPinwheelOutlineRegular = makeIcon('plugin');
export const IconSkillOutlineRegular = makeIcon('skill');
export const IconSparkleRegular = makeIcon('sparkle');
export const IconChecklistOutlineRegular = makeIcon('checklist');
export const IconQueueOutlineRegular = makeIcon('queue');
export const IconUsersOutlineRegular = makeIcon('users');
export const IconPanelLeftOutlineRegular = makeIcon('panelLeft');
export const IconRightUpOutlineRegular = makeIcon('rightUp');

export function useDismissOnOutsidePointer(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onDismiss?: () => void
): void {
  useEffect(() => {
    if (!active) return undefined;
    const onDown = (ev: PointerEvent) => {
      if (ref?.current && !ref.current.contains(ev.target as Node)) onDismiss?.();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onDismiss?.();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [ref, active, onDismiss]);
}

export function StateDot({
  state = 'idle',
  size = 10,
  className = ''
}: { state?: string; size?: number; className?: string }): ReactElement {
  const colorMap: Record<string, string> = {
    running: '#3b82f6',
    active: '#3b82f6',
    live: '#22c55e',
    done: '#22c55e',
    completed: '#22c55e',
    idle: '#94a3b8',
    waiting: '#f59e0b',
    error: '#ef4444',
    failed: '#ef4444'
  };
  const c = colorMap[String(state || 'idle').toLowerCase()] || '#94a3b8';
  return h('span', {
    className: `agy-state-dot ${className}`.trim(),
    style: {
      display: 'inline-block',
      width: size,
      height: size,
      borderRadius: '999px',
      background: c,
      flexShrink: 0,
      boxShadow: (state === 'running' || state === 'active') ? `0 0 0 3px ${c}33` : undefined
    }
  });
}

export function MarkdownText({ text = '' }: { text?: string }): ReactElement {
  return h('div', {
    className: 'agy-md-text',
    style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.55, fontSize: 12.5 }
  }, String(text || ''));
}

function JsonNodeView({ name, val, depth = 0 }: { name?: string; val: unknown; depth?: number }): ReactElement {
  const [open, setOpen] = useState(depth < 1);
  if (val === null || typeof val !== 'object') {
    const color = typeof val === 'string' ? '#10b981' : typeof val === 'number' ? '#f59e0b' : '#a855f7';
    return h('div', { style: { paddingLeft: depth * 12, fontFamily: 'var(--font-mono)', fontSize: 11.5 } },
      name !== undefined ? h('span', { style: { opacity: 0.72 } }, `${name}: `) : null,
      h('span', { style: { color } }, JSON.stringify(val))
    );
  }
  const isArr = Array.isArray(val);
  const entries = isArr ? val.map((v, i) => [String(i), v] as const) : Object.entries(val as Record<string, unknown>);
  return h('div', { style: { paddingLeft: depth * 12, fontFamily: 'var(--font-mono)', fontSize: 11.5 } },
    h('div', { style: { cursor: 'pointer', userSelect: 'none' }, onClick: () => setOpen((o) => !o) },
      h('span', { style: { opacity: 0.6, marginRight: 4 } }, open ? '▾' : '▸'),
      name !== undefined ? h('span', { style: { opacity: 0.85 } }, `${name}: `) : null,
      h('span', { style: { opacity: 0.6 } }, isArr ? `[${entries.length}]` : `{${entries.length}}`)
    ),
    open ? entries.slice(0, 80).map(([k, v]) => h(JsonNodeView, { key: k, name: k, val: v, depth: depth + 1 })) : null
  );
}

export function JsonTree({ data, label }: { data: unknown; label?: string }): ReactElement {
  return h('div', { style: { padding: '4px 0' } }, h(JsonNodeView, { name: label, val: data, depth: 0 }));
}

export interface MenuItem {
  id: string;
  label: ReactNode;
  disabled?: boolean;
}

export function Menu({
  open,
  onClose,
  items = [],
  selectedId,
  onSelect,
  anchor,
  align = 'end',
  side = 'bottom'
}: {
  open: boolean;
  onClose?: () => void;
  items?: ReadonlyArray<MenuItem>;
  selectedId?: string;
  onSelect?: (id: string) => void;
  anchor?: ReactNode | RefObject<HTMLElement | null>;
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  portal?: boolean;
}): ReactElement | null {
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  useDismissOnOutsidePointer(wrapRef, Boolean(open), onClose);

  const isRefAnchor = Boolean(anchor && typeof anchor === 'object' && 'current' in (anchor as any) && !React.isValidElement(anchor));

  const menuPopup = open
    ? h('div', {
        role: 'menu',
        style: isRefAnchor && (anchor as RefObject<HTMLElement | null>)?.current
          ? (() => {
              const r = (anchor as RefObject<HTMLElement | null>).current!.getBoundingClientRect();
              return {
                position: 'fixed' as const,
                zIndex: 9999,
                top: side === 'top' ? Math.max(8, r.top - 220) : Math.min(window.innerHeight - 200, r.bottom + 4),
                left: align === 'start' ? r.left : Math.max(8, r.right - 180),
                minWidth: 160,
                maxHeight: 300,
                overflowY: 'auto' as const,
                background: 'var(--dsw-alias-bg-layer-1, #1e1e22)',
                border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.12))',
                borderRadius: 10,
                padding: 4,
                boxShadow: 'var(--dsw-shadow-lv3, 0 12px 32px rgba(0,0,0,0.45))'
              };
            })()
          : {
              position: 'absolute' as const,
              zIndex: 9999,
              ...(side === 'top' ? { bottom: 'calc(100% + 4px)' } : { top: 'calc(100% + 4px)' }),
              ...(align === 'start' ? { left: 0 } : { right: 0 }),
              minWidth: 168,
              maxHeight: 300,
              overflowY: 'auto' as const,
              background: 'var(--dsw-alias-bg-layer-1, #1e1e22)',
              border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.12))',
              borderRadius: 10,
              padding: 4,
              boxShadow: 'var(--dsw-shadow-lv3, 0 12px 32px rgba(0,0,0,0.45))'
            }
      },
        items.map((it) =>
          h('button', {
            key: it.id,
            type: 'button',
            disabled: Boolean(it.disabled),
            onClick: () => { onSelect?.(it.id); onClose?.(); },
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              width: '100%',
              textAlign: 'left',
              whiteSpace: 'nowrap',
              border: 'none',
              background: it.id === selectedId ? 'var(--dsw-alias-interactive-bg-active, rgba(77,107,254,0.16))' : 'transparent',
              color: 'var(--dsw-alias-label-primary, #f1f2f6)',
              padding: '6px 10px',
              borderRadius: 7,
              cursor: it.disabled ? 'not-allowed' : 'pointer',
              opacity: it.disabled ? 0.5 : 1,
              fontSize: 12.5
            }
          },
            h('span', null, it.label),
            it.id === selectedId ? h('span', { style: { color: 'var(--dsw-alias-brand-primary, #4d6bfe)' } }, '✓') : null
          )
        )
      )
    : null;

  if (isRefAnchor) return menuPopup;
  return h('div', {
    ref: wrapRef,
    style: { position: 'relative', display: 'inline-flex', alignItems: 'center' }
  }, anchor as ReactNode, menuPopup);
}

export function FileTypeIcon({ path: filePath = '', size = 14 }: { path?: string; kind?: string; size?: number; className?: string }): ReactElement {
  const ext = String(filePath).split('.').pop()?.toLowerCase() || '';
  const color = ['js', 'mjs', 'cjs', 'ts', 'tsx'].includes(ext)
    ? '#f59e0b'
    : ['json', 'yml', 'yaml', 'toml'].includes(ext)
      ? '#10b981'
      : ['md', 'txt'].includes(ext)
        ? '#3b82f6'
        : ['css', 'scss', 'html'].includes(ext)
          ? '#ec4899'
          : 'currentColor';
  return h('span', { style: { color, display: 'inline-flex', alignItems: 'center' } },
    h(IconFolderOpenOutlineRegular, { size })
  );
}

export function Tooltip({ content, title, children }: { content?: ReactNode; title?: string; children?: ReactNode }): ReactElement {
  const tip = typeof content === 'string' ? content : (typeof title === 'string' ? title : undefined);
  return h('span', { title: tip, style: { display: 'inline-flex', alignItems: 'center' } }, children);
}

const SIMPLE_HIGHLIGHTER: CodeHighlighter = {
  tokenize(code: string): HighlightSpan[][] {
    return String(code || '').split('\n').map((line) => [{ text: line }]);
  }
};

export function useCodeHighlighter(): CodeHighlighter {
  return SIMPLE_HIGHLIGHTER;
}

export function writeClipboard(text: string): Promise<boolean> {
  const s = String(text ?? '');
  try {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(s).then(() => true).catch(() => false);
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}
