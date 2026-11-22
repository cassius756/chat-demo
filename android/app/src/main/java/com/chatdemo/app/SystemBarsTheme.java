package com.chatdemo.app;

import android.app.Activity;
import android.graphics.Color;
import android.view.Window;
import android.webkit.JavascriptInterface;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * 把网页主题同步到 Android 系统栏：背景色与图标深浅。
 * 主题色由 Web 侧的 theme.ts 传入，避免依赖系统深浅色（应用可手动选择浅色/深色）。
 */
public class SystemBarsTheme {
    private final Activity activity;

    SystemBarsTheme(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void apply(String statusColor, boolean lightStatus, String navColor, boolean lightNav) {
        final int status;
        final int navigation;
        try {
            status = Color.parseColor(statusColor);
            navigation = Color.parseColor(navColor);
        } catch (IllegalArgumentException error) {
            return;
        }
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            window.setStatusBarColor(status);
            window.setNavigationBarColor(navigation);
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(lightStatus);
            controller.setAppearanceLightNavigationBars(lightNav);
        });
    }
}
