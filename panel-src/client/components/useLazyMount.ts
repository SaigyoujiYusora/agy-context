import { useCallback, useEffect, useState } from 'react'

const FALLBACK_MOUNT_MS = 120

export function useLazyMount(force = false): [(el: HTMLElement | null) => void, boolean] {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const ref = useCallback((el: HTMLElement | null) => { setNode(el) }, [])
  const [mounted, setMounted] = useState(() => force || typeof IntersectionObserver !== 'function')
  useEffect(() => {
    if (mounted) return
    if (force) {
      setMounted(true)
      return
    }
    if (node === null) return
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      setMounted(true)
    }
    // Guarantee mount shortly after first paint so cards never stay stuck on skeletons
    // in Electron webviews, narrow sidebars, or actively polling sessions.
    const fallbackTimer = window.setTimeout(finish, FALLBACK_MOUNT_MS)
    const root = node.closest('[data-conversation-scroll]')
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        window.setTimeout(finish, 0)
      }
    }, { root: root instanceof Element ? root : null, rootMargin: '400px' })
    observer.observe(node)
    return () => {
      observer.disconnect()
      clearTimeout(fallbackTimer)
    }
  }, [node, mounted, force])
  return [ref, mounted]
}
