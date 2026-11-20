/** 官方默认身份说明；全局提示词为空时使用 */
export const DEFAULT_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

/**
 * 生效的系统提示词：全局设置 > 官方默认。
 * 只在设置（对话外）修改，会话内不提供任何修改入口；只取非空白内容，
 * 自定义提示词为整体替换而非拼接，需要保留身份时请在文案里自行写明。
 */
export const resolveSystemPrompt = (globalPrompt: string): string =>
  globalPrompt.trim() || DEFAULT_SYSTEM_PROMPT
