package com.clientpro.cashier;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import androidx.core.content.FileProvider;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Shows the shared web app from the APK and gives it storage, camera, sharing and printing. */
public class MainActivity extends Activity {
    // A name reserved for this use: never resolves on the internet, and https so the camera is allowed.
    static final String HOST = "appassets.androidplatform.net";
    private static final int CAMERA = 1;
    private static final int PICK_FILE = 2;

    WebView web;
    private DataStore store;
    private PermissionRequest cameraRequest;
    private ValueCallback<Uri[]> fileCallback;
    private final ExecutorService background = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new DataStore(this);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "ClientProAndroid");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    /** Very old phones' built-in browser can't run the app; say what to do instead of a blank screen. */
    private void checkPageWorks() {
        web.evaluateJavascript("typeof window.clientproBack === 'function'", ok -> {
            if ("true".equals(ok) || isFinishing()) return;
            new AlertDialog.Builder(this)
                    .setMessage("محتاج تحدّث \"Android System WebView\" من متجر Play عشان التطبيق يشتغل")
                    .setCancelable(false)
                    .setPositiveButton("حدّث", (d, w) -> {
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")));
                        } catch (ActivityNotFoundException e) {
                            Log.w("ClientPro", "No browser or Play store");
                        }
                        finish();
                    })
                    .show();
        });
    }

    @Override
    protected void onStop() {
        super.onStop();
        background.execute(store::dailyCopy);
    }

    @Override
    protected void onDestroy() {
        background.shutdown();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.clientproBack ? clientproBack() : false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code != CAMERA || cameraRequest == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) allowCamera(cameraRequest);
        else cameraRequest.deny();
        cameraRequest = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK_FILE || fileCallback == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        fileCallback.onReceiveValue(uri == null ? null : new Uri[] {uri});
        fileCallback = null;
    }

    private static void allowCamera(PermissionRequest r) {
        r.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
    }

    private static boolean ours(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    private class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!ours(uri) || uri.getPath() == null) return null;
            String path = uri.getPath().substring(1);
            String type = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".ttf") ? "font/ttf" : "application/octet-stream";
            try {
                return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, getAssets().open(path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            checkPageWorks();
        }

        /** The phone ran out of memory for the page: start it again. Saved data and the open invoice come back. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e("ClientPro", "Page process ended, crashed=" + detail.didCrash());
            recreate();
            return true;
        }

        /** Links such as WhatsApp open outside; nothing from the internet loads in the app. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (ours(uri)) return false;
            if ("https".equals(uri.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException e) {
                    Log.w("ClientPro", "No app opens " + uri.getHost());
                }
            }
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean camera = false;
            for (String r : request.getResources()) camera |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r);
            if (!camera || !ours(request.getOrigin())) {
                request.deny();
            } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                allowCamera(request);
            } else {
                cameraRequest = request;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            // Backups use any type: file managers label .json in different ways.
            boolean image = String.join(",", params.getAcceptTypes()).contains("image/");
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
            try {
                startActivityForResult(pick, PICK_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
        }
    }

    /** Called from the web app as window.ClientProAndroid. */
    private class Bridge {
        @JavascriptInterface
        public String load() {
            return store.load();
        }

        @JavascriptInterface
        public boolean save(String json) {
            return store.save(json);
        }

        @JavascriptInterface
        public void savePhotos(String json) {
            background.execute(() -> store.savePhotos(json));
        }

        @JavascriptInterface
        public boolean share(String name, String type, String base64) {
            try {
                File dir = new File(getCacheDir(), "share");
                if (!dir.isDirectory() && !dir.mkdirs()) return false;
                File f = new File(dir, new File(name).getName());
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(android.content.ClipData.newRawUri(name, uri));
                runOnUiThread(() -> startActivity(Intent.createChooser(send, name)));
                return true;
            } catch (Exception e) {
                Log.e("ClientPro", "Share failed", e);
                return false;
            }
        }

        @JavascriptInterface
        public void print(String title) {
            runOnUiThread(() -> ((PrintManager) getSystemService(PRINT_SERVICE)).print(title, web.createPrintDocumentAdapter(title), new PrintAttributes.Builder().build()));
        }
    }
}
