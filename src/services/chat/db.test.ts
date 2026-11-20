import { describe, expect, it } from 'vitest'
import { pendingMigrations } from './db.js'

describe('pendingMigrations', () => {
  const registry = { 11: () => {}, 13: () => {} }

  it('全新安装（oldVersion 0）不执行数据迁移', () => {
    expect(pendingMigrations(0, 11, registry)).toEqual([])
  })

  it('只返回区间内已登记的迁移版本，按升序', () => {
    expect(pendingMigrations(11, 14, registry)).toEqual([11, 13])
  })

  it('跳版本安装也能补齐路径上的迁移', () => {
    expect(pendingMigrations(10, 14, registry)).toEqual([11, 13])
  })

  it('版本未变或区间内无登记时为空', () => {
    expect(pendingMigrations(11, 11, registry)).toEqual([])
    expect(pendingMigrations(12, 13, registry)).toEqual([])
  })

  it('当前注册表为空：任何升级路径都无数据迁移（只加过存储，未改数据结构）', () => {
    expect(pendingMigrations(1, 11)).toEqual([])
  })
})
