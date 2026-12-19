export const COMPACT_THRESHOLD_RATIO = 0.8

export const COMPACT_HEADROOM_TOKENS = 65_536

export interface ContextReserve {
  threshold: number
  headroom: number
  output: number
}

export function reserveGeometry(
  _window: number | undefined,
  _maxOutputTokens: number | undefined,
): ContextReserve | undefined {
  // Antigravity does not expose host-side output/compaction reserve limits.
  return undefined
}
