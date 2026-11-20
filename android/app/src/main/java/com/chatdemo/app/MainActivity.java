package com.chatdemo.app;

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

    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(PlatformColor.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * 平台外观能力：Material You 动态取色与状态栏联动。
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
                } catch (Exception ignored) {
                    // 窗口不可用时忽略
                }
            }
            call.resolve();
        }
    }
}
