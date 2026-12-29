package org.projectludlow.test;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Base64;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Shows the bundled pages. The app asks for no internet permission, so nothing in it can leave the phone. The camera is only for scanning the other phone's codes. */
@SuppressWarnings("deprecation") // the older camera calls work on every Android version this app supports
public class MainActivity extends Activity {
  private static final int ASK_FOR_WEB = 1, ASK_FOR_NATIVE = 2;
  private WebView web;
  private PermissionRequest waiting;
  private Camera camera;
  private SurfaceTexture unseen;
  private boolean sending, asking, refused;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    int night = Color.parseColor("#0f1630");
    Window w = getWindow(); w.setStatusBarColor(night); w.setNavigationBarColor(night);
    web = new WebView(this); web.setBackgroundColor(night);
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(false); // the live camera picture starts by itself
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; } // it never goes anywhere else
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(final PermissionRequest q) { runOnUiThread(new Runnable() { public void run() {
        boolean onlyVideo = q.getResources().length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(q.getResources()[0]);
        if (!onlyVideo || !"file".equals(q.getOrigin().getScheme())) { q.deny(); return; }
        if (mayUseCamera()) { q.grant(q.getResources()); return; }
        waiting = q; asking = true; requestPermissions(new String[] {Manifest.permission.CAMERA}, ASK_FOR_WEB);
      } }); }
      @Override public void onPermissionRequestCanceled(PermissionRequest q) { if (waiting == q) waiting = null; }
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

  private boolean mayUseCamera() { return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; }
  private void tell(String js) { if (web != null) web.evaluateJavascript(js, null); }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    boolean yes = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
    asking = false; refused = !yes;
    if (code == ASK_FOR_WEB && waiting != null) { PermissionRequest q = waiting; waiting = null; if (yes) q.grant(q.getResources()); else q.deny(); }
    if (code == ASK_FOR_NATIVE) { if (yes) openCamera(); else tell("window.LUDLOW_CAM&&LUDLOW_CAM('denied')"); }
  }

  // The second way in: plain grey frames straight from the camera, one at a time, for phones whose WebView won't open it.
  private void openCamera() {
    closeCamera();
    try {
      camera = Camera.open(); if (camera == null) throw new RuntimeException("none");
      Camera.Parameters p = camera.getParameters(); p.setPreviewSize(640, 480); p.setPreviewFormat(ImageFormat.NV21);
      if (p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO)) p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
      camera.setParameters(p); unseen = new SurfaceTexture(10); camera.setPreviewTexture(unseen); sending = false;
      camera.setPreviewCallback(new Camera.PreviewCallback() { public void onPreviewFrame(byte[] nv21, Camera c) {
        if (sending || web == null || nv21 == null) return; sending = true; byte[] grey = new byte[480 * 480];
        for (int y = 0; y < 480; y++) System.arraycopy(nv21, y * 640 + 80, grey, y * 480, 480);
        web.evaluateJavascript("window.LUDLOW_FRAME&&LUDLOW_FRAME('" + Base64.encodeToString(grey, Base64.NO_WRAP) + "',480,480)", new ValueCallback<String>() { public void onReceiveValue(String x) { sending = false; } });
      } });
      camera.startPreview(); tell("window.LUDLOW_CAM&&LUDLOW_CAM('on')");
    } catch (Exception e) { closeCamera(); tell("window.LUDLOW_CAM&&LUDLOW_CAM('" + e.getClass().getSimpleName() + "')"); }
  }
  private void closeCamera() {
    if (camera != null) { try { camera.setPreviewCallback(null); camera.stopPreview(); camera.release(); } catch (Exception e) { /* already gone */ } camera = null; }
    if (unseen != null) { unseen.release(); unseen = null; }
  }

  // Android's own permission question pauses the app. The page must keep running behind it, or its answer would get lost.
  @Override protected void onPause() { super.onPause(); if (asking) return; closeCamera(); if (web != null) web.onPause(); }
  @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
  @Override protected void onDestroy() { closeCamera(); if (web != null) { web.destroy(); web = null; } super.onDestroy(); }

  private class Bridge {
    @JavascriptInterface public void buzz(int ms) {
      Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
      if (v == null) return; int t = Math.max(1, Math.min(ms, 300));
      if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(t, VibrationEffect.DEFAULT_AMPLITUDE));
    }
    // Full brightness and no sleeping while a code is on the screen, so the other phone can read it.
    @JavascriptInterface public void bright(final boolean on) { runOnUiThread(new Runnable() { public void run() {
      Window w = getWindow(); WindowManager.LayoutParams a = w.getAttributes(); a.screenBrightness = on ? 1f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE; w.setAttributes(a);
      if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    } }); }
    @JavascriptInterface public void camStart() { runOnUiThread(new Runnable() { public void run() { 
      // Ask once per try: a "no" to the first question must not bring up a second one straight away.
      if (mayUseCamera()) openCamera(); else if (refused) { refused = false; tell("window.LUDLOW_CAM&&LUDLOW_CAM('denied')"); } else { asking = true; requestPermissions(new String[] {Manifest.permission.CAMERA}, ASK_FOR_NATIVE); }
    } }); }
    @JavascriptInterface public void camStop() { runOnUiThread(new Runnable() { public void run() { closeCamera(); } }); }
  }
}
