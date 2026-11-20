import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupNative } from './app/native.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import './app/theme.css'
import './app/global.css'

// 外观（主题/颜色/字号/密度/动效）已固定为默认：字号 m、舒适密度、动效开启。
// 这里清掉历史版本留下的外观存储键，避免误导后续排查。
for (const key of [
  'chat-demo:accent',
  'chat-demo:chat-background',
  'chat-demo:active-theme',
  'chat-demo:font-size',
  'chat-demo:density',
  'chat-demo:motion',
]) {
  try {
    localStorage.removeItem(key)
  } catch {
    // 存储不可用时跳过清理
  }
}

ensureKatex()
setupTheme()
void setupNative()

createRoot(document.getElementById('root') as HTMLElement).render(<App />)
