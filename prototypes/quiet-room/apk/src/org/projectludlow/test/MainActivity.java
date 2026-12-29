package org.projectludlow.test;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Shows the bundled pages. The app asks for no internet permission, so nothing in it can leave the phone. */
public class MainActivity extends Activity {
  private WebView web;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    int night = Color.parseColor("#0f1630");
    Window w = getWindow(); w.setStatusBarColor(night); w.setNavigationBarColor(night);
    web = new WebView(this); web.setBackgroundColor(night);
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowContentAccess(false);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; } // it never goes anywhere else
    });
    web.addJavascriptInterface(new Bridge(), "Android");
    web.loadUrl("file:///android_asset/index.html");
    setContentView(web);
  }

  @Override public void onBackPressed() {
    web.evaluateJavascript("window.HP?HP.back():false", new ValueCallback<String>() {
      public void onReceiveValue(String handled) { if (!"true".equals(handled)) MainActivity.super.onBackPressed(); }
    });
  }

  @Override protected void onDestroy() { if (web != null) { web.destroy(); web = null; } super.onDestroy(); }

  private class Bridge {
    @JavascriptInterface public void buzz(int ms) {
      Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
      if (v == null) return; int t = Math.max(1, Math.min(ms, 300));
      if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(t, VibrationEffect.DEFAULT_AMPLITUDE));
    }
  }
}
