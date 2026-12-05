export function isAbsoluteWorkspacePath(p: string): boolean {
  const s = String(p || '').trim();
  return s.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(s) || s.startsWith('\\\\');
}

export function resolveWorkspacePath(base: string | undefined, target: string): string {
  const t = String(target || '').trim();
  if (!t || !base || isAbsoluteWorkspacePath(t)) return t;
  const normBase = String(base).replace(/[\\/]+$/, '');
  const normTarget = t.replace(/^[\\/]+/, '');
  return `${normBase}/${normTarget}`;
}

export function fileAddressFor(p: string, line?: number): string {
  const norm = String(p || '').replace(/\\/g, '/');
  const encoded = encodeURI(norm);
  return line && line > 0 ? `file:///${encoded.replace(/^\/+/, '')}#L${line}` : `file:///${encoded.replace(/^\/+/, '')}`;
}

export function workspaceTitleOf(cwd: string | undefined): string {
  const s = String(cwd || '').trim().replace(/[\\/]+$/, '');
  if (!s) return '';
  const parts = s.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || s;
}

export function pathPartsOf(p: string): { dir: string; base: string; ext: string } {
  const norm = String(p || '').replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  const dir = idx >= 0 ? norm.slice(0, idx + 1) : '';
  const base = idx >= 0 ? norm.slice(idx + 1) : norm;
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return { dir, base, ext };
}
