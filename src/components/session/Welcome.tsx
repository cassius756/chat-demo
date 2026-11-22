import { useIsMobile } from '../../app/viewport.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { BrandMark } from './BrandMark.js'
import { MobileHeader } from './MobileHeader.js'
import { openSessionSettings } from './sessionSettingsState.js'
import styles from './Welcome.module.css'

const greetingKey = (): TranslationKey => {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 12) {
    return 'welcomeMorningChat'
  }
  if (hour >= 12 && hour < 18) {
    return 'welcomeAfternoonChat'
  }
  return 'welcomeEveningChat'
}

/** 新对话：品牌标记 + 问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader onOpenSettings={openSessionSettings} /> : null}
      <div className={styles.welcome}>
        <div className={styles.intro}>
          <BrandMark className={styles.brandMark} />
          <div className={styles.greeting}>{t(greetingKey())}</div>
        </div>
        <ChatInput sessionId={null} />
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
