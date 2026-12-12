package com.adeeb.instinct;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public class InstinctAccessibilityService extends AccessibilityService {
    private static volatile InstinctAccessibilityService instance;

    public static InstinctAccessibilityService getInstance() {
        return instance;
    }

    @Override
    public void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // No-op; we query nodes on demand
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (instance == this) instance = null;
    }

    public JSONArray readScreenNodes() {
        JSONArray arr = new JSONArray();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return arr;
        collectNodes(root, arr, 0);
        return arr;
    }

    private void collectNodes(AccessibilityNodeInfo node, JSONArray arr, int depth) {
        if (node == null || depth > 14 || arr.length() >= 80) return;
        CharSequence text = node.getText();
        CharSequence desc = node.getContentDescription();
        if ((text != null && text.length() > 0) || (desc != null && desc.length() > 0) || node.isClickable() || node.isEditable()) {
            try {
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                JSONObject o = new JSONObject();
                o.put("text", text != null ? text.toString() : "");
                o.put("desc", desc != null ? desc.toString() : "");
                o.put("id", node.getViewIdResourceName() != null ? node.getViewIdResourceName() : "");
                o.put("clickable", node.isClickable());
                o.put("editable", node.isEditable());
                o.put("x", r.centerX());
                o.put("y", r.centerY());
                arr.put(o);
            } catch (Exception ignored) {}
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            collectNodes(node.getChild(i), arr, depth + 1);
        }
    }

    public boolean clickByText(String targetText) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || targetText == null || targetText.isEmpty()) return false;
        List<AccessibilityNodeInfo> list = root.findAccessibilityNodeInfosByText(targetText);
        if (list != null) {
            for (AccessibilityNodeInfo n : list) {
                AccessibilityNodeInfo cur = n;
                while (cur != null) {
                    if (cur.isClickable()) {
                        return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    }
                    cur = cur.getParent();
                }
                Rect r = new Rect();
                n.getBoundsInScreen(r);
                if (r.width() > 0 && r.height() > 0) {
                    return clickAt(r.centerX(), r.centerY());
                }
            }
        }
        return false;
    }

    public boolean clickAt(float x, float y) {
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(p, 0, 80);
        GestureDescription gd = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gd, null, null);
    }

    public boolean scrollScreen(boolean down) {
        int h = getResources().getDisplayMetrics().heightPixels;
        int w = getResources().getDisplayMetrics().widthPixels;
        Path p = new Path();
        float startY = down ? h * 0.72f : h * 0.28f;
        float endY = down ? h * 0.28f : h * 0.72f;
        p.moveTo(w / 2f, startY);
        p.lineTo(w / 2f, endY);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(p, 0, 350);
        GestureDescription gd = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGesture(gd, null, null);
    }

    public boolean typeText(String targetText, String value) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo target = null;
        if (targetText != null && !targetText.isEmpty()) {
            List<AccessibilityNodeInfo> list = root.findAccessibilityNodeInfosByText(targetText);
            if (list != null) {
                for (AccessibilityNodeInfo n : list) {
                    if (n.isEditable()) { target = n; break; }
                }
            }
        }
        if (target == null) {
            target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        }
        if (target == null) {
            target = findFirstEditable(root);
        }
        if (target == null) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value != null ? value : "");
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    private AccessibilityNodeInfo findFirstEditable(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isEditable()) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo found = findFirstEditable(node.getChild(i));
            if (found != null) return found;
        }
        return null;
    }

    public boolean pressGlobal(String key) {
        if (key == null) return false;
        switch (key.toLowerCase()) {
            case "back": return performGlobalAction(GLOBAL_ACTION_BACK);
            case "home": return performGlobalAction(GLOBAL_ACTION_HOME);
            case "recents": return performGlobalAction(GLOBAL_ACTION_RECENTS);
            case "notifications": return performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
            case "scroll_down":
            case "pagedown": return scrollScreen(true);
            case "scroll_up":
            case "pageup": return scrollScreen(false);
            default: return false;
        }
    }

    public String takeScreenBase64() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null;
        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<String> out = new AtomicReference<>(null);
        takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult screenshot) {
                try {
                    Bitmap bmp = Bitmap.wrapHardwareBuffer(screenshot.getHardwareBuffer(), screenshot.getColorSpace());
                    if (bmp != null) {
                        Bitmap soft = bmp.copy(Bitmap.Config.ARGB_8888, false);
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        soft.compress(Bitmap.CompressFormat.JPEG, 70, baos);
                        out.set(Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
                        soft.recycle();
                        bmp.recycle();
                    }
                    screenshot.getHardwareBuffer().close();
                } catch (Exception ignored) {}
                latch.countDown();
            }

            @Override
            public void onFailure(int errorCode) {
                latch.countDown();
            }
        });
        try { latch.await(6, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
        return out.get();
    }
}
