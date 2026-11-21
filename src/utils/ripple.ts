import type { PointerEvent as ReactPointerEvent } from 'react'

/**
 * Telegram 式按压涟漪：从按压点扩散的圆形，动画结束自动移除。
 * 宿主元素需要 position: relative + overflow: hidden（样式见 global.css 的 .tg-ripple）。
 */
export const rippleOnPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
  const host = event.currentTarget
  const rect = host.getBoundingClientRect()
  const size = Math.max(rect.width, rect.height, 40) * 2
  const ripple = document.createElement('span')
  ripple.className = 'tg-ripple'
  ripple.style.width = `${size}px`
  ripple.style.height = `${size}px`
  ripple.style.left = `${event.clientX - rect.left - size / 2}px`
  ripple.style.top = `${event.clientY - rect.top - size / 2}px`
  host.appendChild(ripple)
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true })
}
