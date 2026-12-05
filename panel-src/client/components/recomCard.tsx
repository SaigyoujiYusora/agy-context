import type { ReactElement } from 'react'
import { IconShare } from '../primitives'
import type { ClientCtx, LocaleService } from '../services'
import type { ViewKit } from '../viewkit'

export function resetRecomCache(): void {}

export function makeRecomCard(kit: ViewKit, ctx: ClientCtx): () => ReactElement {
  return function RecomCard(): ReactElement {
    kit.useLocaleTick()
    const localeSvc = ctx.locale as LocaleService | undefined
    const isEn = typeof localeSvc?.getLocale === 'function' && localeSvc.getLocale().active === 'en'
    return (
      <a
        className="lc-card lc-recom"
        href="https://github.com/SaigyoujiYusora/agy-context"
        target="_blank"
        rel="noreferrer"
      >
        <div className="lc-recom-link">
          <div className="lc-recom-main">
            <div className="lc-recom-mark lc-recom-mark-loaded" style={{ background: '#ffffff' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 3L4.5 20.5h3.6l1.7-4.2h4.4l1.7 4.2h3.6L12 3zm0 5.4l1.5 4.4h-3l1.5-4.4z" fill="#3b82f6" />
              </svg>
            </div>
            <div className="lc-recom-copy">
              <div className="lc-recom-brand"><span>Antigravity</span></div>
              <div className="lc-recom-slogan">
                {isEn ? 'Agentic coding & multi-agent orchestration.' : 'Agentic 编程与多智能体协作。'}
              </div>
            </div>
          </div>
          <div className="lc-recom-promo">
            <span className="lc-recom-spark" aria-hidden="true">✦</span>
            <span>{isEn ? 'AGY Swarm & Side Question live!' : 'AGY Swarm 真名编队与侧边提问已上线！'}</span>
          </div>
          <IconShare size={14} className="lc-recom-arrow" />
        </div>
      </a>
    )
  }
}
