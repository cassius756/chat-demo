import clsx from 'clsx'
import { IconMenuOutline20, IconNewChatOutline20, IconSettingsOutline16 } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'
import { useHeaderReveal } from '../messages/scrollRevealState.js'
import styles from './MobileHeader.module.css'

/** 移动端顶栏：左侧菜单打开侧边栏；有回调即显示会话设置齿轮。会话页再显示标题与开启新对话 */
export const MobileHeader = ({
  title,
  onOpenSettings,
}: {
  title?: string
  onOpenSettings?: () => void
}) => {
  const t = useTranslate()
  // 仅会话页跟随滚动收起；欢迎页顶栏常显
  const hidden = useHeaderReveal((state) => state.hidden) && title !== undefined
  return (
    <div className={clsx(styles.header, hidden && styles.hidden)}>
      <IconButton
        size="xl"
        tone="primary"
        icon={<IconMenuOutline20 />}
        aria-label={t('expandSiderbarButton')}
        onClick={openMobileSider}
      />
      {/* 新对话主页：无标题，占位把齿轮推到右侧 */}
      {title === undefined ? (
        <div className={styles.title} />
      ) : (
        <div className={styles.title}>{title}</div>
      )}
      {onOpenSettings ? (
        <IconButton
          size="xl"
          tone="primary"
          icon={<IconSettingsOutline16 />}
          aria-label={t('sessionSettingsTitle')}
          onClick={onOpenSettings}
        />
      ) : null}
      {title === undefined ? null : (
        <IconButton
          size="xl"
          tone="primary"
          icon={<IconNewChatOutline20 />}
          aria-label={t('newChat')}
          onClick={newChat}
        />
      )}
    </div>
  )
}
