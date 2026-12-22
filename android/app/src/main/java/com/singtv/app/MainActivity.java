package com.singtv.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

/**
 * Fire TV (Android) shell for Sing TV.
 *
 * Hosts the shared React + Vite web frontend from the APK assets via
 * WebViewAssetLoader (served over https://appassets.androidplatform.net so
 * ES module scripts, secure context and localStorage all work without
 * file:// CORS issues). The shell is intentionally thin:
 *
 * - D-pad / Enter / Back are forwarded to the web app as keydown events
 *   (ArrowUp/Down/Left/Right, Enter, Escape keyCode 27), matching the
 *   frontend's spatial-navigation engine in src/lib/spatialNav.ts.
 * - Fullscreen immersive mode, keep screen on, hardware acceleration.
 * - A tiny JS bridge (window.AndroidShell) for dismissing the soft keyboard
 *   and reloading the WebView.
 */
public class MainActivity extends Activity {
    private static final String START_URL =
            "https://appassets.androidplatform.net/assets/index.html";

    private FrameLayout root;
    private WebView webView;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b1018"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0b1018"));
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Embedded providers need their own session cookies. Keep WebView's
        // actual default user agent rather than claiming to be another browser.
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String host = request.getUrl().getHost();
                if ("appassets.androidplatform.net".equals(host)) {
                    return false;
                }
                // Never let an embed/ad navigate the top-level app away; subframes
                // (the player iframe) may navigate freely.
                return request.isForMainFrame();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                reportResourceError(request.getUrl().toString(), error.getErrorCode(),
                        error.getDescription().toString());
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                reportResourceError(error.getUrl(), WebViewClient.ERROR_FAILED_SSL_HANDSHAKE,
                        "Certificate error (" + error.getPrimaryError() + ")");
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                webView.setVisibility(View.GONE);
                webView.setFocusable(false);
                webView.setFocusableInTouchMode(false);
                view.requestFocus();
            }

            @Override
            public void onHideCustomView() {
                hideCustomView();
            }
        });

        webView.addJavascriptInterface(new ShellBridge(), "AndroidShell");
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();

        webView.loadUrl(START_URL);
    }

    /** Native video fullscreen hides the app overlay; restore it before input. */
    private boolean hideCustomView() {
        if (customView == null) return false;
        View previousView = customView;
        WebChromeClient.CustomViewCallback callback = customViewCallback;
        // Clear first: the callback may reenter onHideCustomView.
        customView = null;
        customViewCallback = null;
        root.removeView(previousView);
        webView.setVisibility(View.VISIBLE);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();
        if (callback != null) callback.onCustomViewHidden();
        applyImmersive();
        dispatchWindowEvent("singtv:fullscreenexit");
        return true;
    }

    private void applyImmersive() {
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersive();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        applyImmersive();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidShell");
            webView.destroy();
        }
        super.onDestroy();
    }

    /**
     * Forward remote-control keys to the web app as window keydown events.
     * D-pad/Enter/Back are consumed here so the WebView's own focus/scroll
     * handling never competes with the spatial-navigation engine.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        String key = null;
        int jsKeyCode = 0;
        String code = null;
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                key = "ArrowUp"; jsKeyCode = 38; code = "ArrowUp"; break;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                key = "ArrowDown"; jsKeyCode = 40; code = "ArrowDown"; break;
            case KeyEvent.KEYCODE_DPAD_LEFT:
                key = "ArrowLeft"; jsKeyCode = 37; code = "ArrowLeft"; break;
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                key = "ArrowRight"; jsKeyCode = 39; code = "ArrowRight"; break;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_BUTTON_A:
                key = "Enter"; jsKeyCode = 13; code = "Enter"; break;
            case KeyEvent.KEYCODE_BACK:
                key = "Escape"; jsKeyCode = 27; code = "Escape"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    hideCustomView();
                    dispatchWindowEvent("singtv:mediaplaypause");
                }
                return true;
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    hideCustomView();
                    dispatchWindowEvent("singtv:medianext");
                }
                return true;
            default:
                return super.dispatchKeyEvent(event);
        }

        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            boolean arrow = keyCode >= KeyEvent.KEYCODE_DPAD_UP && keyCode <= KeyEvent.KEYCODE_DPAD_RIGHT;
            if (!arrow && event.getRepeatCount() > 0) return true;
            // The first navigation key leaves native video fullscreen and
            // shows our controls. It must not click an invisible control.
            if (hideCustomView()) return true;
            webView.requestFocus();
            dispatchKeyToWeb(key, code, jsKeyCode, event.getRepeatCount() > 0);
        }
        return true;
    }

    private void dispatchKeyToWeb(String key, String code, int keyCode, boolean repeat) {
        if (webView == null) return;
        String js = "(function(){"
                + "var k=" + jsString(key) + ",c=" + jsString(code) + ",kc=" + keyCode + ";"
                + "var e=new KeyboardEvent('keydown',{key:k,code:c,keyCode:kc,which:kc,repeat:" + repeat + ",bubbles:true,cancelable:true});"
                + "try{Object.defineProperty(e,'keyCode',{get:function(){return kc;}});"
                + "Object.defineProperty(e,'which',{get:function(){return kc;}});}catch(_){}"
                + "window.dispatchEvent(e);"
                + "})();";
        webView.evaluateJavascript(js, null);
    }

    private void dispatchWindowEvent(String name) {
        if (webView == null) return;
        webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent(" + jsString(name) + "));", null);
    }

    private void reportResourceError(String url, int errorCode, String description) {
        // Log host/code for ADB diagnostics, without query strings or tokens.
        Log.w("SingTV.Network", "host=" + Uri.parse(url).getHost()
                + " code=" + errorCode + " detail=" + description);
        if (webView == null) return;
        String js = "window.dispatchEvent(new CustomEvent('singtv:resourceerror',{detail:{"
                + "url:" + jsString(url) + ",errorCode:" + errorCode
                + ",description:" + jsString(description) + "}}));";
        webView.post(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    private static String jsString(String s) {
        return org.json.JSONObject.quote(s);
    }

    /** Minimal bridge exposed to the web app as window.AndroidShell. */
    public class ShellBridge {
        @JavascriptInterface
        public void dismissKeyboard() {
            runOnUiThread(() -> {
                android.view.inputmethod.InputMethodManager imm =
                        (android.view.inputmethod.InputMethodManager)
                                getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null && webView != null) {
                    imm.hideSoftInputFromWindow(webView.getWindowToken(), 0);
                    webView.clearFocus();
                    webView.requestFocus();
                }
            });
        }

        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(() -> {
                if (webView == null) return;
                webView.requestFocus();
                android.view.inputmethod.InputMethodManager imm =
                        (android.view.inputmethod.InputMethodManager)
                                getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.showSoftInput(webView, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
                }
            });
        }

        @JavascriptInterface
        public void reload() {
            runOnUiThread(() -> {
                if (webView != null) webView.reload();
            });
        }
    }
}
