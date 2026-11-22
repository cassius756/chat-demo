import clsx from 'clsx'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { IconCloseOutline16 } from './icons.js'
import { IconButton } from './IconButton.js'
import styles from './Modal.module.css'

/** 当前打开的遮盖层（弹窗/侧板），后打开的在末尾；Esc 只关闭最上层 */
const openOverlays: { onClose: () => void }[] = []

const onDocumentKeyDown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    openOverlays.at(-1)?.onClose()
  }
}

/** 注册遮盖层（Esc 关闭语义与弹窗同栈），返回注销函数 */
export const registerOverlay = (onClose: () => void) => {
  const entry = { onClose }
  openOverlays.push(entry)
  if (openOverlays.length === 1) {
    document.addEventListener('keydown', onDocumentKeyDown)
  }
  return () => {
    const index = openOverlays.indexOf(entry)
    if (index >= 0) {
      openOverlays.splice(index, 1)
    }
    if (openOverlays.length === 0) {
      document.removeEventListener('keydown', onDocumentKeyDown)
    }
  }
}

/** 关闭最上层遮盖层（安卓返回键链的第一环）；没有打开的返回 false */
export const closeTopOverlay = (): boolean => {
  const top = openOverlays.at(-1)
  if (!top) {
    return false
  }
  top.onClose()
  return true
}

/** 遮罩 + 居中卡片，Esc / 点遮罩关闭 */
export const Modal = ({
  title,
  children,
  footer,
  closable = false,
  className,
  mainClassName,
  onClose,
}: {
  title: ReactNode
  children?: ReactNode
  footer?: ReactNode
  /** 标题栏右侧显示关闭按钮 */
  closable?: boolean
  className?: string
  /** 内容区的 class */
  mainClassName?: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const titleId = useId()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => registerOverlay(() => onCloseRef.current()), [])

  return createPortal(
    <div
      className={styles.overlay}
      data-modal-overlay
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className={clsx(styles.content, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className={styles.header}>
          <div id={titleId} className={styles.title}>
            {title}
          </div>
          {closable ? (
            <IconButton
              className={styles.close}
              tone="primary"
              icon={<IconCloseOutline16 />}
              aria-label={t('close')}
              onClick={onClose}
            />
          ) : null}
        </div>
        {children ? <div className={clsx(styles.main, mainClassName)}>{children}</div> : null}
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </div>,
    document.body
  )
}
