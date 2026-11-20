import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  type StoreNames,
} from 'idb'
import { toSessionSummary, type Session, type SessionSummary } from './types.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 11

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

let persistRequested = false

/** 首次打开数据库时申请持久化存储，降低浏览器在空间压力下驱逐 IndexedDB 数据的风险；被拒绝不影响使用。 */
const requestPersistentStorage = () => {
  if (persistRequested) {
    return
  }
  persistRequested = true
  navigator.storage?.persist?.().catch(() => {
    // 不支持持久化的环境直接跳过
  })
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
/**
 * 数据迁移注册表：键 N 表示「版本 N 升到 N+1」的数据迁移，在 upgrade 事务内按版本顺序执行。
 * 调整已存储的数据结构时：DB_VERSION 递增一位，并把迁移函数登记到对应旧版本键上；
 * 存储与索引的创建仍走下方幂等初始化，不写迁移。当前没有数据迁移（历史版本只加过存储）。
 */
const MIGRATIONS: Record<
  number,
  (
    db: IDBPDatabase<ChatDB>,
    tx: IDBPTransaction<ChatDB, StoreNames<ChatDB>[], 'versionchange'>
  ) => void
> = {}

/**
 * 需要依次执行的迁移版本（oldVersion 升到 newVersion）；只返回登记过的迁移，允许跳版本安装。
 * oldVersion 为 0 表示全新安装，直接按当前结构创建，不执行数据迁移。
 */
export const pendingMigrations = (
  oldVersion: number,
  newVersion: number,
  migrations: Readonly<Record<number, unknown>> = MIGRATIONS
): number[] => {
  if (oldVersion <= 0) {
    return []
  }
  const versions: number[] = []
  for (let version = oldVersion; version < newVersion; version += 1) {
    if (Object.hasOwn(migrations, version)) {
      versions.push(version)
    }
  }
  return versions
}

const getDB = () => {
  requestPersistentStorage()
  return (dbPromise ??= openDB<ChatDB>('chat-demo', DB_VERSION, {
    upgrade(db, oldVersion, newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
      // 数据迁移按版本顺序在同一个 upgrade 事务内执行
      for (const version of pendingMigrations(oldVersion ?? 0, newVersion ?? 0)) {
        MIGRATIONS[version](db, tx)
      }
    },
  }).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))
}

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

/** 用量统计：遍历全部会话里带 usage 的回答消息聚合；仅在设置面板展开时调用 */
export type UsageStats = {
  sessionCount: number
  replyCount: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  /** 本地时区按日聚合，最多保留最近 30 天，新日期在前 */
  byDay: { day: string; inputTokens: number; outputTokens: number }[]
  /** 按输出 token 排序的前 5 个会话；title 为空串时由界面兜底 */
  topSessions: { id: string; title: string; outputTokens: number }[]
}

const dayKeyOf = (ms: number) => {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export const loadUsageStats = async (): Promise<UsageStats> => {
  const sessions = await (await getDB()).getAll('sessions')
  const totals = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }
  const days = new Map<string, { inputTokens: number; outputTokens: number }>()
  const perSession: UsageStats['topSessions'] = []
  let replyCount = 0
  for (const session of sessions) {
    let sessionOutput = 0
    for (const message of session.messages) {
      const usage = message.role === 'assistant' ? message.usage : undefined
      if (!usage) {
        continue
      }
      replyCount += 1
      totals.inputTokens += usage.input_tokens
      totals.outputTokens += usage.output_tokens
      totals.cacheReadTokens += usage.cache_read_input_tokens
      totals.cacheCreationTokens += usage.cache_creation_input_tokens
      sessionOutput += usage.output_tokens
      const day = dayKeyOf(message.createdAt)
      const item = days.get(day) ?? { inputTokens: 0, outputTokens: 0 }
      item.inputTokens += usage.input_tokens
      item.outputTokens += usage.output_tokens
      days.set(day, item)
    }
    perSession.push({ id: session.id, title: session.title, outputTokens: sessionOutput })
  }
  return {
    sessionCount: sessions.length,
    replyCount,
    ...totals,
    byDay: [...days.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .slice(0, 30)
      .map(([day, item]) => ({ day, ...item })),
    topSessions: perSession
      .filter((item) => item.outputTokens > 0)
      .sort((a, b) => b.outputTokens - a.outputTokens)
      .slice(0, 5),
  }
}

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可更新设置；只写详情，摘要与列表排序不受影响。patch 中的 undefined 字段被清除。 */
export const updateSessionSettings = async (
  id: string,
  patch: {
    systemPrompt?: string | undefined
    thinking?: boolean | undefined
    search?: boolean | undefined
    maxOutputTokens?: number | undefined
  }
): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          for (const key of ['systemPrompt', 'thinking', 'search', 'maxOutputTokens'] as const) {
            if (key in patch) {
              // 覆盖清除时赋 undefined（读取端一律 ?? 回落，语义等价；避免动态 delete 的性能反模式）
              session[key] = patch[key] as never
            }
          }
          await sessions.put(session)
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSession = async (session: Session): Promise<void> => {
  await (await getDB()).add('sessionsStaging', session)
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 图片位于会话 JSON 之后；全部读完后回填具体 MIME，保留归档给出的 isImage 标识。 */
export const updateStagingFileTypes = async (types: ReadonlyMap<string, string>): Promise<void> => {
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const session = cursor.value
        let changed = false
        for (const message of session.messages) {
          if (message.role !== 'user') {
            continue
          }
          for (const file of message.files) {
            const type = types.get(file.id) ?? ''
            if (file.mimeType !== type) {
              file.mimeType = type
              changed = true
            }
          }
        }
        if (changed) {
          await cursor.update(session)
        }
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
