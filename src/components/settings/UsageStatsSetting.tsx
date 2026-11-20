import { useEffect, useState } from 'react'
import { loadUsageStats, type UsageStats } from '../../services/chat/db.js'
import { Button } from '../base/Button.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './Settings.module.css'

const formatTokens = (value: number) => value.toLocaleString()

/** 用量统计：设置面板展开时才聚合全部会话的 usage（懒加载，不进会话摘要） */
export const UsageStatsSetting = () => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [stats, setStats] = useState<UsageStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!open || stats || loading) {
      return
    }
    setLoading(true)
    loadUsageStats()
      .then(setStats)
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [open, stats, loading])

  return (
    <div className={styles.cell}>
      <div className={styles.apiKey}>
        <div className={styles.label}>{t('usageStats')}</div>
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={loading}
          onClick={() => setOpen((value) => !value)}
        >
          {loading ? t('usageStatsLoading') : open ? t('usageStatsHide') : t('usageStatsLoad')}
        </Button>
      </div>
      {open ? (
        <div className={styles.usageStats}>
          {failed ? (
            <div className={styles.error}>{t('commonNetworkErrorToast')}</div>
          ) : stats === null ? (
            <div className={styles.description}>{t('usageStatsLoading')}</div>
          ) : stats.replyCount === 0 ? (
            <div className={styles.description}>{t('usageStatsEmpty')}</div>
          ) : (
            <>
              <div className={styles.description}>
                {t('usageStatsSessions', {
                  count: formatTokens(stats.sessionCount),
                  messages: formatTokens(stats.replyCount),
                })}
              </div>
              <div className={styles.usageTotals}>
                <span>{t('usageStatsInput', { count: formatTokens(stats.inputTokens) })}</span>
                <span>{t('usageStatsOutput', { count: formatTokens(stats.outputTokens) })}</span>
                <span>
                  {t('usageStatsCacheRead', { count: formatTokens(stats.cacheReadTokens) })}
                </span>
                <span>
                  {t('usageStatsCacheWrite', {
                    count: formatTokens(stats.cacheCreationTokens),
                  })}
                </span>
              </div>
              <div className={styles.label}>{t('usageStatsByDay')}</div>
              <ul className={styles.usageList}>
                {stats.byDay.map((day) => (
                  <li key={day.day}>
                    <span>{day.day}</span>
                    <span>
                      {t('usageStatsInputOutput', {
                        input: formatTokens(day.inputTokens),
                        output: formatTokens(day.outputTokens),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
              <div className={styles.label}>{t('usageStatsTopSessions')}</div>
              <ul className={styles.usageList}>
                {stats.topSessions.map((session) => (
                  <li key={session.id}>
                    <span>{session.title || t('untitledChat')}</span>
                    <span>
                      {t('usageStatsOutput', { count: formatTokens(session.outputTokens) })}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
