package com.adeeb.instinct;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.DisplayMetrics;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;

public class InstinctForegroundService extends Service {
    public static volatile boolean isRunning = false;
    public static volatile String lastStatus = "متوقف";

    private volatile boolean stopRequested = false;
    private String serverUrl = "";
    private String token = "";
    private String chatId = "";
    private String deviceId = "";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences("instinct_prefs", MODE_PRIVATE);
        serverUrl = prefs.getString("server_url", "").replaceAll("/+$", "");
        token = prefs.getString("agent_token", "");
        chatId = prefs.getString("chat_id", "");
        String androidId = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
        deviceId = "android-" + (androidId != null ? androidId : Build.MODEL.replaceAll("\\s+", "_"));

        startForegroundNotification();
        if (!isRunning) {
            isRunning = true;
            stopRequested = false;
            new Thread(this::runLoop, "InstinctAgentLoop").start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopRequested = true;
        isRunning = false;
        lastStatus = "متوقف";
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundNotification() {
        String channelId = "instinct_agent_channel";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(channelId, "Instinct Mobile Agent", NotificationManager.IMPORTANCE_LOW);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, channelId)
                : new Notification.Builder(this);
        b.setContentTitle("Instinct Agent (أديب AI)")
                .setContentText("متصل ويستقبل الأوامر من تيليجرام")
                .setSmallIcon(android.R.drawable.stat_notify_sync);
        startForeground(101, b.build());
    }

    private void runLoop() {
        long lastHb = 0;
        boolean registered = false;
        while (!stopRequested) {
            try {
                if (serverUrl.isEmpty() || token.isEmpty()) {
                    lastStatus = "أدخل رابط السيرفر والتوكن أولاً";
                    Thread.sleep(3000);
                    continue;
                }
                if (!registered) {
                    registerDevice();
                    registered = true;
                }
                long now = System.currentTimeMillis();
                if (now - lastHb >= 15000) {
                    sendHeartbeat();
                    lastHb = now;
                    lastStatus = "متصل بالسيرفر (" + Build.MODEL + ")";
                }
                JSONObject poll = fetchJson("GET", "/api/v2/instinct/poll?deviceId=" + Uri.encode(deviceId), null, 15000);
                JSONObject task = poll.optJSONObject("task");
                if (task != null) {
                    lastStatus = "جاري تنفيذ مهمة #" + task.optInt("id");
                    handleTask(task);
                    lastStatus = "متصل (" + Build.MODEL + ")";
                }
                Thread.sleep(3000);
            } catch (Exception e) {
                registered = false;
                lastStatus = "إعادة اتصال: " + e.getMessage();
                try { Thread.sleep(5000); } catch (InterruptedException ignored) {}
            }
        }
    }

    private JSONObject getSysInfoJson() throws Exception {
        JSONObject info = new JSONObject();
        info.put("hostname", Build.MANUFACTURER + " " + Build.MODEL);
        info.put("os_version", "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
        info.put("platform", "android");
        info.put("accessibility_enabled", InstinctAccessibilityService.getInstance() != null);
        return info;
    }

    private void registerDevice() throws Exception {
        JSONObject body = new JSONObject();
        body.put("deviceId", deviceId);
        body.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
        body.put("chatId", chatId);
        body.put("capabilities", new JSONArray("[\"sysinfo\",\"launch_app\",\"gui_interact\",\"uia\",\"vision_gui\"]"));
        body.put("systemInfo", getSysInfoJson());
        fetchJson("POST", "/api/v2/instinct/register", body, 15000);
    }

    private void sendHeartbeat() throws Exception {
        JSONObject body = new JSONObject();
        body.put("deviceId", deviceId);
        body.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
        body.put("systemInfo", getSysInfoJson());
        fetchJson("POST", "/api/v2/instinct/heartbeat", body, 15000);
    }

    private void handleTask(JSONObject task) {
        int taskId = task.optInt("id");
        int exitCode = 0;
        String output = "";
        String error = "";
        try {
            JSONObject action = new JSONObject(task.optString("command_payload", "{}"));
            String type = action.optString("type", "");
            InstinctAccessibilityService acc = InstinctAccessibilityService.getInstance();

            switch (type) {
                case "sysinfo": {
                    output = getSysInfoJson().toString(2);
                    break;
                }
                case "launch_app": {
                    String app = action.optString("app", "").trim();
                    output = launchAndroidAppOrUrl(app);
                    break;
                }
                case "close_app": {
                    if (acc != null) {
                        acc.pressGlobal("home");
                        output = "تم الرجوع للشاشة الرئيسية";
                    } else {
                        exitCode = 1;
                        error = "يرجى تفعيل صلاحية التحكم في الشاشة (Accessibility) من تطبيق Instinct.";
                    }
                    break;
                }
                case "uia":
                case "gui_interact": {
                    if (acc == null) {
                        exitCode = 1;
                        error = "صلاحية Accessibility غير مفعلة على الهاتف.";
                        break;
                    }
                    String op = action.optString("op", "list_windows");
                    if ("list_windows".equals(op) || "read_screen".equals(op)) {
                        output = acc.readScreenNodes().toString(2);
                    } else if ("click".equals(op)) {
                        String target = action.optString("target", action.optString("text", ""));
                        boolean ok = !target.isEmpty() ? acc.clickByText(target) : acc.clickAt((float) action.optDouble("x", 0), (float) action.optDouble("y", 0));
                        output = ok ? "تم النقر بنجاح" : "لم يتم العثور على العنصر";
                        if (!ok) exitCode = 1;
                    } else if ("type".equals(op)) {
                        String target = action.optString("target", "");
                        String text = action.optString("text", "");
                        boolean ok = acc.typeText(target, text);
                        output = ok ? "تمت الكتابة بنجاح" : "تعذر العثور على حقل كتابة";
                        if (!ok) exitCode = 1;
                    } else if ("press".equals(op)) {
                        boolean ok = acc.pressGlobal(action.optString("key", "back"));
                        output = ok ? "تم تنفيذ المفتاح" : "مفتاح غير مدعوم";
                        if (!ok) exitCode = 1;
                    } else if ("screenshot".equals(op)) {
                        String b64 = acc.takeScreenBase64();
                        if (b64 != null) {
                            uploadShot(taskId, b64);
                            output = "تم التقاط الشاشة وإرسالها لتيليجرام";
                        } else {
                            exitCode = 1;
                            error = "التقاط الشاشة يتطلب Android 11 أو أحدث وتفعيل Accessibility";
                        }
                    } else {
                        output = "عملية غير مدعومة: " + op;
                    }
                    break;
                }
                case "vision_gui": {
                    if (acc == null) {
                        exitCode = 1;
                        error = "صلاحية Accessibility غير مفعلة على الهاتف.";
                        break;
                    }
                    output = runVisionLoop(taskId, action, acc);
                    break;
                }
                default: {
                    exitCode = 1;
                    error = "الأمر '" + type + "' غير مدعوم على وكيل الموبايل (Android).";
                    break;
                }
            }
        } catch (Exception e) {
            exitCode = 1;
            error = e.getMessage() != null ? e.getMessage() : "خطأ أثناء التنفيذ";
        }
        try {
            JSONObject res = new JSONObject();
            res.put("taskId", taskId);
            res.put("deviceId", deviceId);
            res.put("exitCode", exitCode);
            res.put("output", output);
            res.put("error", error);
            fetchJson("POST", "/api/v2/instinct/result", res, 15000);
        } catch (Exception ignored) {}
    }

    private String runVisionLoop(int taskId, JSONObject action, InstinctAccessibilityService acc) throws Exception {
        String goal = action.optString("goal", "");
        int maxSteps = Math.min(action.optInt("maxSteps", 6), 8);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        StringBuilder hist = new StringBuilder();
        for (int i = 0; i < maxSteps; i++) {
            String b64 = acc.takeScreenBase64();
            if (b64 == null) throw new Exception("تعذر التقاط شاشة الموبايل (يتطلب Android 11+)");
            JSONObject req = new JSONObject();
            req.put("goal", goal);
            req.put("imageBase64", b64);
            req.put("width", dm.widthPixels);
            req.put("height", dm.heightPixels);
            req.put("stepHistory", hist.toString());
            JSONObject resp = fetchJson("POST", "/api/v2/instinct/vision-step", req, 60000);
            JSONObject step = resp.optJSONObject("step");
            if (step == null) break;
            String op = step.optString("op", "wait");
            hist.append("خطوة ").append(i + 1).append(": ").append(op).append("\n");
            if ("done".equals(op)) {
                uploadShot(taskId, b64);
                return step.optString("summary", "تم التنفيذ") + "\n" + hist;
            } else if ("click".equals(op)) {
                acc.clickAt((float) step.optDouble("x", 0), (float) step.optDouble("y", 0));
            } else if ("type".equals(op)) {
                acc.typeText("", step.optString("text", ""));
            } else if ("press".equals(op)) {
                acc.pressGlobal(step.optString("key", "back"));
            }
            Thread.sleep(1000);
        }
        return hist.toString();
    }

    private void uploadShot(int taskId, String b64) {
        try {
            JSONObject up = new JSONObject();
            up.put("taskId", taskId);
            up.put("filename", "android_screen_" + System.currentTimeMillis() + ".jpg");
            up.put("mime", "image/jpeg");
            up.put("contentBase64", b64);
            fetchJson("POST", "/api/v2/instinct/upload", up, 60000);
        } catch (Exception ignored) {}
    }

    private String launchAndroidAppOrUrl(String app) {
        if (app.startsWith("http://") || app.startsWith("https://")) {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(app));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            return "تم فتح الرابط على الموبايل: " + app;
        }
        PackageManager pm = getPackageManager();
        String lower = app.toLowerCase();
        Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
        mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);
        for (ResolveInfo ri : apps) {
            String label = ri.loadLabel(pm).toString().toLowerCase();
            String pkg = ri.activityInfo.packageName.toLowerCase();
            if (label.contains(lower) || pkg.contains(lower)) {
                Intent launch = pm.getLaunchIntentForPackage(ri.activityInfo.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launch);
                    return "تم فتح التطبيق: " + ri.loadLabel(pm);
                }
            }
        }
        throw new RuntimeException("لم يتم العثور على التطبيق على الموبايل: " + app);
    }

    private JSONObject fetchJson(String method, String endpoint, JSONObject body, int timeoutMs) throws Exception {
        URL url = new URL(serverUrl + endpoint);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod(method);
        conn.setConnectTimeout(timeoutMs);
        conn.setReadTimeout(timeoutMs);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("x-agent-token", token);
        if (body != null) {
            conn.setDoOutput(true);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
        }
        int code = conn.getResponseCode();
        BufferedReader br = new BufferedReader(new InputStreamReader(
                code >= 400 ? conn.getErrorStream() : conn.getInputStream(), StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = br.readLine()) != null) sb.append(line);
        br.close();
        JSONObject json = new JSONObject(sb.length() > 0 ? sb.toString() : "{}");
        if (code >= 400) {
            throw new Exception(json.optString("error", "HTTP " + code));
        }
        return json;
    }
}
