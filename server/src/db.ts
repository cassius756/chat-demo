import { Pool } from 'pg'

/**
 * 数据层：连接池 + 幂等建表。
 * 数据模型刻意贴近客户端 IndexedDB 的"会话整文档"形状：
 * - sessions：一行一个会话（jsonb 含消息树），updated_at 为客户端 Session.updatedAt
 * - deleted_sessions：删除墓碑，防止残留设备把已删会话重新上传
 * - files：附件原件（bytea），id 即客户端本地附件 id
 */

export type SessionRow = {
  id: string
  updated_at: string | number
  data: { createdAt?: unknown; title?: unknown } & Record<string, unknown>
}

const connectionString = () => {
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL is required')
  }
  return url
}

let pool: Pool | null = null

/** 惰性创建：允许测试/调用方先设置 DATABASE_URL 再触发首个查询 */
export const getPool = (): Pool => {
  if (!pool) {
    pool = new Pool({ connectionString: connectionString() })
  }
  return pool
}

export const initSchema = async (): Promise<void> => {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS sessions (
      id text PRIMARY KEY,
      updated_at bigint NOT NULL,
      data jsonb NOT NULL,
      server_updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS sessions_updated_at_idx ON sessions (updated_at);

    CREATE TABLE IF NOT EXISTS deleted_sessions (
      id text PRIMARY KEY,
      deleted_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS files (
      id text PRIMARY KEY,
      content_type text NOT NULL DEFAULT 'application/octet-stream',
      size bigint NOT NULL,
      data bytea NOT NULL,
      server_updated_at timestamptz NOT NULL DEFAULT now()
    );
  `)
}
