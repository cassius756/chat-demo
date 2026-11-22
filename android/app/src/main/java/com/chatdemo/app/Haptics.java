package com.chatdemo.app;

import android.app.Activity;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;

/** 轻触反馈：发送、停止、复制等操作触发系统键盘级触感，不需要 VIBRATE 权限 */
public class Haptics {
    private final Activity activity;

    Haptics(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void tap() {
        activity.runOnUiThread(() ->
            activity.getWindow().getDecorView().performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
        );
    }
}
