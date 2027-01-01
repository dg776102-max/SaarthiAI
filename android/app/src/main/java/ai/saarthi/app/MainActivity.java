package ai.saarthi.app;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;

/** Saarthi in its own window. Only Saarthi's own pages stay inside and may use the microphone or camera. */
public class MainActivity extends Activity {
  private static final String HOST = "saarthi-ai-aa0w.onrender.com";
  private WebView web;
  private ValueCallback<Uri[]> files;
  private PermissionRequest waiting;

  private static boolean ours(Uri u) {
    return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost());
  }

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setUserAgentString(s.getUserAgentString() + " SaarthiApp");
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        if (ours(r.getUrl())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
        return true;
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
        if (files != null) files.onReceiveValue(null);
        files = done;
        Intent pick = p.createIntent();
        pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        try { startActivityForResult(pick, 1); } catch (Exception e) { files = null; return false; }
        return true;
      }

      @Override
      public void onPermissionRequest(final PermissionRequest request) {
        if (!ours(request.getOrigin())) { request.deny(); return; }
        ArrayList<String> need = new ArrayList<>();
        for (String r : request.getResources()) {
          if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
          if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
        }
        if (need.isEmpty()) request.grant(request.getResources());
        else { waiting = request; requestPermissions(need.toArray(new String[0]), 2); }
      }
    });
    web.setDownloadListener((url, agent, disposition, type, length) -> {
      if (!ours(Uri.parse(url))) return;
      DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
      r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, disposition, type));
      r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      try { ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r); } catch (Exception ignored) { }
    });
    if (state == null || web.restoreState(state) == null) web.loadUrl("https://" + HOST + "/");
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (code != 2 || waiting == null) return;
    boolean all = results.length > 0;
    for (int r : results) all &= r == PackageManager.PERMISSION_GRANTED;
    if (all) waiting.grant(waiting.getResources()); else waiting.deny();
    waiting = null;
  }

  @Override
  protected void onActivityResult(int code, int result, Intent data) {
    if (code != 1 || files == null) return;
    Uri[] picked = null;
    if (result == RESULT_OK && data != null && data.getClipData() != null) {
      picked = new Uri[data.getClipData().getItemCount()];
      for (int i = 0; i < picked.length; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
    } else picked = WebChromeClient.FileChooserParams.parseResult(result, data);
    files.onReceiveValue(picked);
    files = null;
  }

  @Override
  protected void onSaveInstanceState(Bundle state) {
    super.onSaveInstanceState(state);
    web.saveState(state);
  }

  @Override
  public void onBackPressed() {
    if (web.canGoBack()) web.goBack(); else super.onBackPressed();
  }
}
