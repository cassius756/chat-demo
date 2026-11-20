import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.chatdemo.app',
  appName: 'ChatDemo',
  webDir: 'dist',
  android: {
    // 安全上下文（https://localhost）：IndexedDB、localStorage 与 navigator.clipboard 按标准行为工作
    allowMixedContent: false,
  },
  server: {
    // WebView 虚拟域使用 https，保住安全上下文；语音录制依赖的 getUserMedia 也要求安全上下文
    androidScheme: 'https',
  },
};

export default config;
