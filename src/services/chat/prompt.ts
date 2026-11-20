/** 官方默认身份说明；全局与会话提示词都为空时使用 */
export const DEFAULT_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

/**
 * 生效的系统提示词，优先级：会话级 > 全局设置 > 官方默认。
 * 全部只取非空白内容；自定义提示词为整体替换而非拼接，需要保留身份时请在文案里自行写明。
 */
export const resolveSystemPrompt = (
  sessionPrompt: string | undefined,
  globalPrompt: string
): string => sessionPrompt?.trim() || globalPrompt.trim() || DEFAULT_SYSTEM_PROMPT
