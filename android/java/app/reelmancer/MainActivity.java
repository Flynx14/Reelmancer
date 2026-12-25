package app.reelmancer;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** Fenster der App: eine WebView mit der Oberfläche, die ihre Daten vom eigenen Server holt. */
public final class MainActivity extends Activity {
    // Fester Anschluss, damit die Einstellungen der Oberfläche nach einem Neustart dieselben sind
    private static final int PORT = 47831, ASK = 72;
    private FrameLayout root;
    private WebView web;
    private View full;
    private WebChromeClient.CustomViewCallback fullDone;
    private Server server;
    private AndroidHost host;
    private PermissionRequest asking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(28, 28, 28));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (full != null) v.setPadding(0, 0, 0, 0);
            else pad(v, in);
            return in;
        });
        setContentView(root);
        look("#1c1c1c", true);
        host = new AndroidHost(this);
        try {
            server = start();
        } catch (IOException e) {
            fail("Reelmancer could not start. Close the app and open it again.");
            return;
        }
        open();
    }

    private Server start() throws IOException {
        try {
            return new Server(host, PORT);
        } catch (IOException taken) {
            return new Server(host, 0);
        }
    }

    @SuppressWarnings("deprecation")
    private static void pad(View v, WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
        } else v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
    }

    @SuppressLint("SetJavaScriptEnabled") // die Oberfläche ist JavaScript und kommt nur aus der App selbst
    private void open() {
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(28, 28, 28));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setHorizontalScrollBarEnabled(false);
        web.setVerticalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        String version;
        try {
            version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            version = "";
        }
        String page = server.origin() + "/src/index.html?name=" + Uri.encode(getString(R.string.app_name)) + "&v=" + Uri.encode(version);
        cookies.setCookie(server.origin(), "k=" + server.key + "; Path=/; HttpOnly; SameSite=Strict", done -> {
            if (web != null) web.loadUrl(page);
        });
    }

    private void fail(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(17);
        int p = Math.round(32 * getResources().getDisplayMetrics().density);
        t.setPadding(p, p, p, p);
        root.removeAllViews();
        root.addView(t);
    }

    private boolean ours(Uri url) {
        return server != null && url != null && (url.getScheme() + "://" + url.getEncodedAuthority()).equals(server.origin());
    }

    private final class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !ours(r.getUrl()); // fremde Seiten haben in diesem Fenster nichts zu suchen
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // Android hat die Oberfläche beendet, meist wegen zu wenig Speicher. Das Projekt ist gesichert, also neu öffnen
            if (v == web) {
                leaveFull();
                root.removeView(v);
                v.destroy();
                awake(false);
                if (!isFinishing()) open();
            }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onJsAlert(WebView v, String url, String text, JsResult r) {
            return ask(text, r, false);
        }

        @Override
        public boolean onJsConfirm(WebView v, String url, String text, JsResult r) {
            return ask(text, r, true);
        }

        private boolean ask(String text, JsResult r, boolean choice) {
            if (isFinishing()) return false;
            AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this).setMessage(text).setPositiveButton(android.R.string.ok, (d, w) -> r.confirm()).setOnCancelListener(d -> r.cancel());
            if (choice) b.setNegativeButton(android.R.string.cancel, (d, w) -> r.cancel());
            b.show();
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest r) {
            if (!ours(r.getOrigin())) {
                r.deny();
                return;
            }
            List<String> need = new ArrayList<>();
            for (String p : needs(r)) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) need.add(p);
            if (need.isEmpty()) {
                answer(r);
                return;
            }
            if (asking != null) asking.deny();
            asking = r;
            requestPermissions(need.toArray(new String[0]), ASK);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest r) {
            if (asking == r) asking = null;
        }

        @Override
        public void onShowCustomView(View v, CustomViewCallback done) {
            if (full != null) {
                done.onCustomViewHidden();
                return;
            }
            full = v;
            fullDone = done;
            root.addView(v, new FrameLayout.LayoutParams(-1, -1));
            bars(false);
            root.requestApplyInsets();
        }

        @Override
        public void onHideCustomView() {
            leaveFull();
        }
    }

    private static List<String> needs(PermissionRequest r) {
        List<String> list = new ArrayList<>();
        for (String what : r.getResources()) {
            if (what.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) list.add(Manifest.permission.RECORD_AUDIO);
            if (what.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) list.add(Manifest.permission.CAMERA);
        }
        return list;
    }

    /** Gibt der Oberfläche genau das frei, was der Nutzer Android erlaubt hat. */
    private void answer(PermissionRequest r) {
        List<String> give = new ArrayList<>();
        for (String what : r.getResources()) {
            if (what.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) give.add(what);
            if (what.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) give.add(what);
        }
        if (give.isEmpty()) r.deny();
        else r.grant(give.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        PermissionRequest r = asking;
        asking = null;
        if (code == ASK && r != null) answer(r);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == AndroidHost.PICK && host != null) host.picked(result == RESULT_OK ? data : null);
    }

    void leave(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            android.widget.Toast.makeText(this, "No app is installed for this.", android.widget.Toast.LENGTH_LONG).show();
        }
    }

    void awake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    /** Farbe hinter Status- und Navigationsleiste, passend zum gewählten Design. */
    @SuppressWarnings("deprecation")
    void look(String color, boolean dark) {
        int c = Color.parseColor(color);
        root.setBackgroundColor(c);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(c);
            getWindow().setNavigationBarColor(c);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController w = getWindow().getInsetsController();
            if (w != null) w.setSystemBarsAppearance(dark ? 0 : light, light);
        } else getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    @SuppressWarnings("deprecation")
    private void bars(boolean on) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController w = getWindow().getInsetsController();
            if (w == null) return;
            w.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (on) w.show(WindowInsets.Type.systemBars());
            else w.hide(WindowInsets.Type.systemBars());
        } else getWindow().getDecorView().setSystemUiVisibility(on ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    private void leaveFull() {
        if (full == null) return;
        root.removeView(full);
        full = null;
        WebChromeClient.CustomViewCallback done = fullDone;
        fullDone = null;
        bars(true);
        root.requestApplyInsets();
        if (done != null) done.onCustomViewHidden();
    }

    @Override
    @SuppressWarnings("deprecation") // im Manifest ist der alte Weg für die Zurück-Taste eingestellt
    public void onBackPressed() {
        if (full != null) leaveFull();
        else if (web == null) finish();
        else web.evaluateJavascript("window.goBack ? window.goBack() : false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Die WebView läuft weiter, damit das Sichern und ein begonnener Export noch fertig werden können
        if (web != null) web.evaluateJavascript("window.goSleep && window.goSleep()", null);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        if (host != null) host.close();
        if (server != null) server.stop();
        super.onDestroy();
    }
}
