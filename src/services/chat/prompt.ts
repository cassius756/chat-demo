/** 官方默认身份说明；会话未设置提示词时使用 */
export const DEFAULT_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

/**
 * 生效的系统提示词：会话级 > 官方默认。
 * 提示词是会话属性：在会话管理（侧栏菜单）中修改，不进设置，也不可经对话内容修改；
 * 只取非空白内容，自定义文案为整体替换而非拼接，需要保留身份时请在文案里自行写明。
 */
export const resolveSystemPrompt = (sessionPrompt: string | undefined): string =>
  sessionPrompt?.trim() || DEFAULT_SYSTEM_PROMPT
