import { defineConfig } from 'vitest/config'

export default defineConfig({
  // 与 rspack.config.ts 的 DefinePlugin 对齐：client.ts 顶层的 __API_ORIGIN__ 在测试环境补默认值
  define: {
    __API_ORIGIN__: JSON.stringify('https://api.deepseek.com'),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
