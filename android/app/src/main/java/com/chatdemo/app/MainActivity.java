package com.chatdemo.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        // 仅用于导出历史的原生落盘与分享，页面侧只在原生壳里调用。
        webView.addJavascriptInterface(new HistoryExport(this), "HistoryExport");
        // 让网页主题控制状态栏/导航栏背景与图标深浅。
        webView.addJavascriptInterface(new SystemBarsTheme(this), "SystemBarsTheme");
        // 发送/停止/复制等操作的轻触反馈。
        webView.addJavascriptInterface(new Haptics(this), "Haptics");
    }
}
