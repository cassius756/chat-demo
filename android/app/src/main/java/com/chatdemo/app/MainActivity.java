package com.chatdemo.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.util.TypedValue;
import android.view.Window;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {

    static final String PREFS = "appearance";
    static final String KEY_BG = "lastBg";

    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(PlatformColor.class);
        super.onCreate(savedInstanceState);
        // 冷启动时把窗口背景换成上次生效的主题底色，缩短启动屏与主题的色差
        try {
            String bg = getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_BG, "");
            if (bg.matches("#[0-9a-fA-F]{6}")) {
                getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.parseColor(bg)));
            }
        } catch (Exception ignored) {
            // 读取失败保持默认启动屏
        }
    }

    /**
     * 平台外观能力：Material You 动态取色、状态栏联动与启动背景记忆。
     * 动态取色读取 DeviceDefault 主题的 colorPrimary（Android 12+ 由系统 monet 注入）。
     */
    @CapacitorPlugin(name = "PlatformColor")
    public static class PlatformColor extends Plugin {

        @PluginMethod
        public void getAccent(PluginCall call) {
            String hex = "";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    TypedValue value = new TypedValue();
                    getContext()
                        .getTheme()
                        .applyStyle(android.R.style.Theme_DeviceDefault_DayNight, true);
                    getContext().getTheme().resolveAttribute(android.R.attr.colorPrimary, value, true);
                    int color = getContext().getResources().getColor(value.resourceId, getContext().getTheme());
                    hex = String.format("#%06X", 0xFFFFFF & color);
                } catch (Exception ignored) {
                    // 个别 ROM 不暴露动态色，回落空串
                }
            }
            JSObject result = new JSObject();
            result.put("hex", hex);
            call.resolve(result);
        }

        @PluginMethod
        public void setStatusBarColor(PluginCall call) {
            String hex = call.getString("hex", "");
            if (hex.matches("#[0-9a-fA-F]{6}")) {
                try {
                    int color = Color.parseColor(hex);
                    Window window = getActivity().getWindow();
                    window.setStatusBarColor(color);
                    window.setNavigationBarColor(color);
                    // 记住底色，下次冷启动窗口背景直接对齐主题
                    SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                    prefs.edit().putString(KEY_BG, hex).apply();
                } catch (Exception ignored) {
                    // 窗口不可用时忽略
                }
            }
            call.resolve();
        }
    }
}
