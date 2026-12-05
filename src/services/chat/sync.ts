import {
  deleteSession as dbDeleteSession,
  loadFile as dbLoadFile,
  loadSession,
  loadSessionSummaries,
  saveFiles,
  saveSession,
  type StoredFile,
} from './db.js'
import type { Session, SessionSummary } from './types.js'

/**
 * 远程会话持久层（v2A）。IndexedDB 仍是唯一的工作存储；本模块做三件事：
 * 1. 启动同步：按 updatedAt 拉取服务端较新的会话、推送本地较新/服务端缺失的会话（含首次迁移上传），
 *    并按墓碑清理本地已删会话——服务端是同步仲裁者，不是数据主页。
 * 2. 写镜像：persist() 等写路径成功后延迟推送（去抖 2s，页面隐藏时立即冲刷）。
 * 3. 附件回源：本地无原件时按需从服务端拉取并回填缓存（导入数据本来就容忍缺原件，此路径让跨端也有原件）。
 *
 * 服务端仅 tailnet 可达（tailscale serve 挂 /data，同源无 CORS）；探活失败即整体停用，
 * 应用退化为纯本地模式，与改造前行为完全一致。APK（https://localhost 源）与本地开发天然停用。
 */

const BASE = '/data'
/** 探活超时：探不通就当离线，不拖慢启动 */
const PROBE_TIMEOUT_MS = 4000
/** 会话镜像去抖：流式期间 persist 每 2s 落盘一次，镜像最多再合并 2s */
const MIRROR_DEBOUNCE_MS = 2000

type SyncIndex = { sessions: { id: string; updatedAt: number }[]; deleted: string[] }

let enabled: boolean | null = null

const fetchWithTimeout = async (url: string, init: RequestInit = {}, timeoutMs = 15000) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** 探测 /data 是否可用；结果进程内缓存（离线判定在本次页面生命周期内不再翻转）。 */
export const syncEnabled = async (): Promise<boolean> => {
  if (enabled !== null) {
    return enabled
  }
  try {
    const response = await fetchWithTimeout(`${BASE}/healthz`, {}, PROBE_TIMEOUT_MS)
    enabled = response.ok
  } catch {
    enabled = false
  }
  return enabled
}

/**
 * 同步决策（纯函数）：对每个 id 比较本地与服务端的 updatedAt。
 * - 服务端较新或本地缺失 → 拉取；本地较新 → 推送
 * - 本地存在、服务端缺失且未墓碑 → 推送（覆盖首次部署的存量迁移）
 * - 本地存在、已在墓碑 → 本地删除（并绝不推送，防止已删会话复活）
 */
export const planSync = (
  local: SessionSummary[],
  remote: { id: string; updatedAt: number }[],
  tombstones: string[]
): { pull: string[]; push: string[]; tombstone: string[] } => {
  const remoteById = new Map(remote.map((item) => [item.id, item.updatedAt]))
  const tombstoned = new Set(tombstones)
  const pull: string[] = []
  const push: string[] = []
  for (const item of remote) {
    const mine = local.find((summary) => summary.id === item.id)
    if (!mine || mine.updatedAt < item.updatedAt) {
      pull.push(item.id)
    } else if (mine.updatedAt > item.updatedAt) {
      push.push(item.id)
    }
  }
  for (const mine of local) {
    if (!remoteById.has(mine.id) && !tombstoned.has(mine.id)) {
      push.push(mine.id)
    }
  }
  return { pull, push, tombstone: local.filter((mine) => tombstoned.has(mine.id)).map((mine) => mine.id) }
}

/** 服务端返回体的最小校验；深度结构由打开会话时的 normalizeSession 兜底。 */
const isSessionPayload = (value: unknown, expectedId: string): value is Session =>
  typeof value === 'object' &&
  value !== null &&
  (value as Session).id === expectedId &&
  typeof (value as Session).updatedAt === 'number' &&
  Array.isArray((value as Session).messages)

const putSession = async (session: Session): Promise<void> => {
  const response = await fetchWithTimeout(`${BASE}/sessions/${encodeURIComponent(session.id)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(session),
  })
  // 409 = 墓碑拒绝，属预期内的收敛结果；其余非 2xx 视为失败抛出
  if (!response.ok && response.status !== 409) {
    throw new Error(`PUT session failed: ${response.status}`)
  }
}

/** 本页面生命周期内已上传的附件 id，避免重复整包重传 */
const uploadedFiles = new Set<string>()

const putFile = async (id: string, blob: Blob): Promise<void> => {
  const response = await fetchWithTimeout(`${BASE}/files/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'content-type': blob.type || 'application/octet-stream' },
    body: blob,
  })
  if (response.ok) {
    uploadedFiles.add(id)
  } else {
    throw new Error(`PUT file failed: ${response.status}`)
  }
}

/** 上传会话里引用的全部附件原件；本地没有原件（导入数据）的跳过，单个失败不阻塞。 */
const uploadSessionFiles = async (session: Session): Promise<void> => {
  for (const message of session.messages) {
    if (message.role !== 'user') {
      continue
    }
    for (const file of message.files) {
      if (uploadedFiles.has(file.id)) {
        continue
      }
      try {
        const blob = await dbLoadFile(file.id)
        if (blob) {
          await putFile(file.id, blob)
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error(`[sync] upload file ${file.id} failed`, error)
      }
    }
  }
}

/**
 * 启动同步：应用就绪后调用，不阻塞界面。返回同步后的会话列表；同步停用或失败返回 null
 * （调用方保持本地列表不变）。与导入替换并发时由调用方的 epoch 守卫兜底。
 */
export const syncWithServer = async (): Promise<SessionSummary[] | null> => {
  if (!(await syncEnabled())) {
    return null
  }
  try {
    const indexResponse = await fetchWithTimeout(`${BASE}/sync`)
    if (!indexResponse.ok) {
      return null
    }
    const index = (await indexResponse.json()) as SyncIndex
    if (
      !index ||
      !Array.isArray(index.sessions) ||
      !Array.isArray(index.deleted) ||
      !index.sessions.every((item) => typeof item?.id === 'string' && typeof item.updatedAt === 'number')
    ) {
      return null
    }
    const plan = planSync(await loadSessionSummaries(), index.sessions, index.deleted)
    // 墓碑清理直接走本地删除（不经镜像层，不会再上传）
    for (const id of plan.tombstone) {
      await dbDeleteSession(id)
    }
    for (const id of plan.pull) {
      const response = await fetchWithTimeout(`${BASE}/sessions/${encodeURIComponent(id)}`)
      if (!response.ok) {
        continue
      }
      const payload: unknown = await response.json()
      if (isSessionPayload(payload, id)) {
        // 与镜像层无关的本地写入：saveSession 是 db 层原语，不触发镜像
        await saveSession(payload)
      }
    }
    for (const id of plan.push) {
      const session = await loadSession(id)
      if (!session) {
        continue
      }
      await putSession(session)
      await uploadSessionFiles(session)
    }
    return await loadSessionSummaries()
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[sync] startup sync failed', error)
    return null
  }
}

// ---- 写镜像（debounce） ----

const pendingMirrors = new Map<string, { timer: ReturnType<typeof setTimeout>; session: Session }>()
let flushListenerBound = false

const flushMirror = (id: string, session: Session) => {
  void (async () => {
    await putSession(session)
    await uploadSessionFiles(session)
  })().catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error(`[sync] mirror session ${id} failed`, error)
  })
}

/** 页面隐藏/关闭时立即冲刷挂起的镜像，移动端浏览器常见"直接杀页"场景不丢最后一轮。 */
const bindFlushListeners = () => {
  if (flushListenerBound || typeof document === 'undefined') {
    // 非浏览器环境（node 测试）无生命周期事件，跳过
    return
  }
  flushListenerBound = true
  const flush = () => {
    for (const [id, { timer, session }] of pendingMirrors) {
      clearTimeout(timer)
      pendingMirrors.delete(id)
      flushMirror(id, session)
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flush()
    }
  })
  window.addEventListener('pagehide', flush)
}

/** 本地保存成功后的远端镜像；去抖合并流式期间的密集保存，末次携带最新会话对象。 */
export const mirrorSession = (session: Session): void => {
  if (enabled !== true) {
    return
  }
  bindFlushListeners()
  const pending = pendingMirrors.get(session.id)
  if (pending) {
    clearTimeout(pending.timer)
  }
  const timer = setTimeout(() => {
    pendingMirrors.delete(session.id)
    flushMirror(session.id, session)
  }, MIRROR_DEBOUNCE_MS)
  pendingMirrors.set(session.id, { timer, session })
}

/** 本地删除成功后的墓碑写入；同时取消该会话挂起的镜像，避免删后回魂。 */
export const mirrorDelete = (sessionId: string): void => {
  const pending = pendingMirrors.get(sessionId)
  if (pending) {
    clearTimeout(pending.timer)
    pendingMirrors.delete(sessionId)
  }
  if (enabled !== true) {
    return
  }
  void fetchWithTimeout(`${BASE}/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }).catch(
    (error: unknown) => {
      // eslint-disable-next-line no-console
      console.error(`[sync] mirror delete ${sessionId} failed`, error)
    }
  )
}

/** 导入/清空历史后对齐远端：推送新集合、墓碑删除服务端多余会话。 */
export const mirrorReplace = (summaries: SessionSummary[]): void => {
  if (enabled !== true) {
    return
  }
  void (async () => {
    const indexResponse = await fetchWithTimeout(`${BASE}/sync`)
    if (!indexResponse.ok) {
      return
    }
    const index = (await indexResponse.json()) as SyncIndex
    const keep = new Set(summaries.map((summary) => summary.id))
    for (const item of index.sessions ?? []) {
      if (!keep.has(item.id)) {
        await fetchWithTimeout(`${BASE}/sessions/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
      }
    }
    for (const summary of summaries) {
      const session = await loadSession(summary.id)
      if (session) {
        await putSession(session)
        await uploadSessionFiles(session)
      }
    }
  })().catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[sync] mirror replace failed', error)
  })
}

/**
 * 带服务端回源的附件读取：本地命中直接返回（零开销）；miss 且同步可用时拉取并回填本地缓存。
 * 供 useFileView / 导出 / 补传等所有原件消费者替代 db.loadFile。
 */
export const loadFile = async (id: string): Promise<Blob | undefined> => {
  const local = await dbLoadFile(id)
  if (local || !(await syncEnabled())) {
    return local
  }
  try {
    const response = await fetchWithTimeout(`${BASE}/files/${encodeURIComponent(id)}`)
    if (!response.ok) {
      return undefined
    }
    const blob = await response.blob()
    const stored: StoredFile = { id, blob }
    await saveFiles([stored])
    return blob
  } catch {
    return undefined
  }
}
