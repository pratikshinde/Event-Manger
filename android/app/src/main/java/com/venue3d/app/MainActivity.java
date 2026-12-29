package com.venue3d.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

/** The website, shown full screen. It asks once for the address of the PC that runs the server. */
public class MainActivity extends Activity {
    private static final int PICK_VIDEO = 1;
    private static final String ADDRESS = "address";

    private WebView web;
    private SharedPreferences settings;
    private ValueCallback<Uri[]> picking;
    private AlertDialog asking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        settings = getPreferences(MODE_PRIVATE);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // only our own server is shown inside the app
                Uri to = request.getUrl();
                Uri home = Uri.parse(settings.getString(ADDRESS, ""));
                return to.getAuthority() == null || !to.getAuthority().equals(home.getAuthority());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) askAddress("Could not reach the PC. Check that the server is running and the phone is on the same Wi-Fi.");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // the "Upload video" button
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picking != null) picking.onReceiveValue(null);
                picking = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"video/*", "application/json"});
                try {
                    startActivityForResult(pick, PICK_VIDEO);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
                return true;
            }
        });

        // keep the page clear of the status and navigation bars
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.WHITE);
        frame.setFitsSystemWindows(true);
        frame.addView(web);
        setContentView(frame);

        String address = settings.getString(ADDRESS, "");
        if (address.isEmpty()) askAddress("Type the address shown on your PC.");
        else web.loadUrl(address);
    }

    private void askAddress(String message) {
        if (asking != null && asking.isShowing()) return;
        EditText box = new EditText(this);
        box.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        box.setHint("192.168.1.5:8787");
        box.setText(settings.getString(ADDRESS, ""));
        asking = new AlertDialog.Builder(this)
                .setTitle("Your PC")
                .setMessage(message)
                .setView(box)
                .setCancelable(false)
                .setPositiveButton("Connect", (dialog, which) -> {
                    String typed = box.getText().toString().trim();
                    if (!typed.startsWith("http://") && !typed.startsWith("https://")) typed = "http://" + typed;
                    settings.edit().putString(ADDRESS, typed).apply();
                    web.loadUrl(typed);
                })
                .show();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_VIDEO || picking == null) return;
        picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // back closes the app only after asking, so a design is not lost by a slip
        new AlertDialog.Builder(this)
                .setTitle("Venue Designer")
                .setPositiveButton("Close app", (dialog, which) -> finish())
                .setNeutralButton("Change PC address", (dialog, which) -> askAddress("Type the address shown on your PC."))
                .setNegativeButton("Cancel", null)
                .show();
    }
}
