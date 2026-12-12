package com.adeeb.instinct;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private EditText etServer, etChatId, etToken;
    private TextView tvStatus;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SharedPreferences prefs = getSharedPreferences("instinct_prefs", MODE_PRIVATE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(40, 40, 40, 40);

        TextView title = new TextView(this);
        title.setText("Instinct Mobile — وكيل أديب AI للأندرويد");
        title.setTextSize(20);
        root.addView(title);

        tvStatus = new TextView(this);
        tvStatus.setPadding(0, 20, 0, 20);
        root.addView(tvStatus);

        etServer = new EditText(this);
        etServer.setHint("رابط السيرفر (مثال: https://adeeb-ai-mobile.onrender.com)");
        etServer.setText(prefs.getString("server_url", "https://adeeb-ai-mobile.onrender.com"));
        root.addView(etServer);

        etChatId = new EditText(this);
        etChatId.setHint("Telegram Chat ID");
        etChatId.setText(prefs.getString("chat_id", ""));
        root.addView(etChatId);

        etToken = new EditText(this);
        etToken.setHint("Agent Token");
        etToken.setText(prefs.getString("agent_token", ""));
        root.addView(etToken);

        Button btnAcc = new Button(this);
        btnAcc.setText("1. تفعيل صلاحية التحكم في الشاشة (Accessibility)");
        btnAcc.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
        root.addView(btnAcc);

        Button btnStart = new Button(this);
        btnStart.setText("2. حفظ البيانات وتشغيل الوكيل");
        btnStart.setOnClickListener(v -> {
            prefs.edit()
                    .putString("server_url", etServer.getText().toString().trim())
                    .putString("chat_id", etChatId.getText().toString().trim())
                    .putString("agent_token", etToken.getText().toString().trim())
                    .apply();
            Intent svc = new Intent(this, InstinctForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(svc);
            else startService(svc);
            Toast.makeText(this, "تم تشغيل Instinct Mobile", Toast.LENGTH_SHORT).show();
        });
        root.addView(btnStart);

        Button btnStop = new Button(this);
        btnStop.setText("إيقاف الوكيل");
        btnStop.setOnClickListener(v -> stopService(new Intent(this, InstinctForegroundService.class)));
        root.addView(btnStop);

        ScrollView sv = new ScrollView(this);
        sv.addView(root);
        setContentView(sv);

        handler.post(refreshStatus);
    }

    private final Runnable refreshStatus = new Runnable() {
        @Override
        public void run() {
            String accState = InstinctAccessibilityService.getInstance() != null ? "مفعّلة" : "غير مفعّلة";
            tvStatus.setText("الحالة: " + InstinctForegroundService.lastStatus + "\nصلاحية الشاشة: " + accState);
            handler.postDelayed(this, 1500);
        }
    };

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(refreshStatus);
        super.onDestroy();
    }
}
