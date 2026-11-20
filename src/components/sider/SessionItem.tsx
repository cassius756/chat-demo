import clsx from 'clsx'
import { memo, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconEditOutline16, IconEllipsisOutline16, IconTrashOutline16 } from '../base/icons.js'
import {
  getSessionSystemPrompt,
  renameSession,
  selectSession,
  setSessionSystemPrompt,
} from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  onDelete,
}: {
  session: SessionSummary
  active: boolean
  onDelete: () => void
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const [promptOpen, setPromptOpen] = useState(false)
  const displayTitle = session.title || t('untitledChat')

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active)}
      onClick={() => {
        selectSession(session.id)
        closeMobileSider()
      }}
    >
      <div className={styles.title}>{displayTitle}</div>
      <div className={styles.action} onClick={(event) => event.stopPropagation()}>
        <Menu
          options={[
            {
              key: 'rename',
              label: t('sessionItemMenuRenameOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => setEditing(true),
            },
            {
              key: 'prompt',
              label: t('sessionItemMenuPromptOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => setPromptOpen(true),
            },
            {
              key: 'delete',
              label: t('delete'),
              icon: <IconTrashOutline16 />,
              danger: true,
              onSelect: onDelete,
            },
          ]}
        >
          {({ toggle }) => (
            <IconButton icon={<IconEllipsisOutline16 />} aria-label={t('more')} onClick={toggle} />
          )}
        </Menu>
      </div>
      {promptOpen ? (
        <SessionPromptDialog sessionId={session.id} onClose={() => setPromptOpen(false)} />
      ) : null}
    </div>
  )
})

/** 会话级系统提示词：仅本会话生效，留空跟随全局设置 */
const SessionPromptDialog = ({
  sessionId,
  onClose,
}: {
  sessionId: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [value, setValue] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    void getSessionSystemPrompt(sessionId).then((prompt) => {
      if (!cancelled) {
        setValue(prompt)
        setLoaded(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const save = () => {
    setSessionSystemPrompt(sessionId, value)
    onClose()
  }

  return (
    <Modal
      title={t('sessionPromptTitle')}
      onClose={() => {
        // 未加载完成不允许关闭，避免误触丢失输入
        if (loaded) {
          onClose()
        }
      }}
      footer={
        <>
          <Button variant="outlined" disabled={!loaded} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="outlined" disabled={!loaded || !value.trim()} onClick={save}>
            {t('sessionPromptFollowGlobal')}
          </Button>
          <Button disabled={!loaded} onClick={save}>
            {t('confirm')}
          </Button>
        </>
      }
    >
      <div className={styles.promptDialog}>
        <div className={styles.promptDialogHint}>{t('sessionPromptDescription')}</div>
        <textarea
          className={styles.promptDialogInput}
          placeholder={t('sessionPromptPlaceholder')}
          spellCheck={false}
          autoFocus
          disabled={!loaded}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              save()
            }
          }}
        />
      </div>
    </Modal>
  )
}
