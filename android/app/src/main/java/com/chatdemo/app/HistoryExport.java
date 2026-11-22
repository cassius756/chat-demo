package com.chatdemo.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * WebView 里的 blob 下载不会被 Android 处理：由 JS 分块传 Base64，写入缓存后交给系统分享。
 * 只暴露最小写入接口，不读取应用数据。
 */
public class HistoryExport {
    private final Activity activity;
    private File file;
    private OutputStream output;

    HistoryExport(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public synchronized boolean begin(String name, String mime) {
        close();
        try {
            File dir = new File(activity.getCacheDir(), "exports");
            if (!dir.exists() && !dir.mkdirs()) {
                return false;
            }
            file = new File(dir, safeName(name));
            output = new FileOutputStream(file, false);
            return true;
        } catch (Exception error) {
            cancel();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean append(String base64) {
        if (output == null) {
            return false;
        }
        try {
            output.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finish() {
        final File finished = file;
        if (output == null || finished == null) {
            return false;
        }
        try {
            output.close();
            output = null;
        } catch (Exception error) {
            cancel();
            return false;
        }
        if (!finished.exists() || finished.length() == 0) {
            cancel();
            return false;
        }
        activity.runOnUiThread(() -> share(finished));
        file = null;
        return true;
    }

    @JavascriptInterface
    public synchronized void cancel() {
        close();
        if (file != null) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            file = null;
        }
    }

    private void close() {
        if (output != null) {
            try {
                output.close();
            } catch (Exception ignored) {
                // 已在失败路径，关闭失败无法补救。
            }
            output = null;
        }
    }

    private void share(File archive) {
        try {
            Uri uri = FileProvider.getUriForFile(
                activity,
                activity.getPackageName() + ".fileprovider",
                archive
            );
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/zip");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "ChatDemo");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);
        } catch (Exception error) {
            Toast.makeText(activity, "Export failed", Toast.LENGTH_SHORT).show();
        }
    }

    /** 文件名只保留安全字符，禁止路径穿越 */
    private static String safeName(String name) {
        String safe = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.isEmpty() || safe.equals(".") || safe.equals("..")) {
            return "chat-demo-history.zip";
        }
        return safe;
    }
}
