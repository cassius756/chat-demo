import { create } from 'zustand'

/**
 * 新对话草稿设置：主页（无活跃会话）的会话设置面板写入，
 * 发送第一条消息创建会话时应用并清空（store.ts 的 sessionId === null 分支消费）。
 * 字段语义与会话设置一致：undefined = 跟随全局。
 */
export type DraftSettings = {
  systemPrompt?: string
  thinking?: boolean
  search?: boolean
  maxOutputTokens?: number
}

export const useDraftSettings = create<{ draft: DraftSettings }>(() => ({ draft: {} }))

export const setDraftSettings = (patch: DraftSettings) =>
  useDraftSettings.setState((state) => ({ draft: { ...state.draft, ...patch } }))

/** 取走草稿并清空（创建新会话时消费） */
export const takeDraftSettings = (): DraftSettings => {
  const draft = useDraftSettings.getState().draft
  useDraftSettings.setState({ draft: {} })
  return draft
}
