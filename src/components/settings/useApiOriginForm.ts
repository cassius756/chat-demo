import { useState } from 'react'
import { ApiError, request } from '../../services/api/client.js'
import { classifyApiError } from '../../services/api/errors.js'
import { normalizeApiOrigin, setApiOrigin, useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'

/**
 * 自定义 API 服务地址：GET /models 做连通性校验。
 * 401/403 视为可达（网关鉴权方式可能不同），网络错误与其他状态码视为失败。
 * 输入清空保存即恢复默认地址。
 */
const verifyOrigin = async (origin: string, apiKey: string | null) => {
  try {
    await request(`${origin}/models`, {
      method: 'GET',
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    })
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      return
    }
    throw error
  }
}

export const useApiOriginForm = (onSaved?: () => void) => {
  const t = useTranslate()
  const apiKey = useSettings((state) => state.apiKey)
  const [value, setValue] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const [invalid, setInvalid] = useState(false)
  const cause = failure?.cause
  const error = invalid
    ? t('apiOriginInvalid')
    : failure === null
      ? null
      : classifyApiError(cause) === 'network'
        ? t('commonNetworkErrorToast')
        : t('apiOriginVerificationFailed', {
            message:
              cause instanceof ApiError && cause.localMessage
                ? t(cause.localMessage.key, cause.localMessage.params)
                : cause instanceof Error
                  ? cause.message
                  : String(cause),
          })

  const submit = async () => {
    if (verifying) {
      return
    }
    const normalized = normalizeApiOrigin(value)
    setFailure(null)
    // 清空输入 = 恢复默认地址，无需校验
    if (!value.trim()) {
      setApiOrigin('')
      setValue('')
      setInvalid(false)
      onSaved?.()
      return
    }
    if (!normalized) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setVerifying(true)
    try {
      await verifyOrigin(normalized, apiKey)
      setApiOrigin(normalized)
      setValue('')
      onSaved?.()
    } catch (e) {
      setFailure({ cause: e })
    } finally {
      setVerifying(false)
    }
  }

  return { value, setValue, verifying, error, submit }
}
