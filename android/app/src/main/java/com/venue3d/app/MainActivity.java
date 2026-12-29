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
import android.view.Gravity;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;

/** The website, shown full screen. It asks once for the address of the PC that runs the server. */
public class MainActivity extends Activity {
    private static final int PICK_VIDEO = 1;
    private static final String ADDRESS = "address";

    private WebView web;
    private SharedPreferences settings;
    private ValueCallback<Uri[]> picking;
    private AlertDialog asking;
    private TextView status; // never a blank screen: what is happening is written over it until the page is up
    private String problem = "";
    private boolean failed;
    private final Runnable tooLong = () -> fail("No answer from the PC. Check the address, and that the phone is not on a guest network.");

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
            public void onPageFinished(WebView view, String url) {
                if (failed) return;
                status.removeCallbacks(tooLong);
                status.setText("Starting the app...");
                status.postDelayed(MainActivity.this::checkStarted, 4000);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // only our own server is shown inside the app
                Uri to = request.getUrl();
                Uri home = Uri.parse(settings.getString(ADDRESS, ""));
                return to.getAuthority() == null || !to.getAuthority().equals(home.getAuthority());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) fail("Could not reach the PC (" + error.getDescription() + "). Check that the server is running and the phone is on the same Wi-Fi.");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) problem = message.message();
                return false;
            }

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
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setPadding(48, 48, 48, 48);
        status.setTextColor(Color.BLACK);
        status.setBackgroundColor(Color.WHITE);
        status.setOnClickListener(v -> askAddress("Type the address shown on your PC."));
        frame.addView(status);
        setContentView(frame);

        String address = settings.getString(ADDRESS, "");
        if (Uri.parse(address).getAuthority() == null) askAddress("Type the address shown on your PC.");
        else open(address);
    }

    private void open(String address) {
        failed = false;
        problem = "";
        status.removeCallbacks(tooLong);
        status.setText("Connecting to " + address + "\n\nTap to change the address.");
        status.setVisibility(View.VISIBLE);
        status.postDelayed(tooLong, 15000);
        web.loadUrl(address);
    }

    private void fail(String why) {
        failed = true;
        status.removeCallbacks(tooLong);
        status.setText(why + "\n\nTap to change the address.");
        status.setVisibility(View.VISIBLE);
    }

    /** the page arrived: did the website actually appear? */
    private void checkStarted() {
        web.evaluateJavascript("document.getElementById('root') ? document.getElementById('root').childElementCount : -1", count -> {
            if ("-1".equals(count)) fail("That address did not give the Venue Designer website.");
            else if ("0".equals(count)) {
                android.content.pm.PackageInfo engine = WebView.getCurrentWebViewPackage();
                fail("The website could not start on this phone.\n" + problem + "\n\nWebView " + (engine == null ? "unknown" : engine.versionName)
                        + ". Update \"Android System WebView\" in the Play Store and try again.");
            } else status.setVisibility(View.GONE);
        });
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
                    Uri to = Uri.parse(typed);
                    if (to.getHost() == null || to.getHost().isEmpty()) {
                        box.post(() -> askAddress("That is not a complete address. It looks like 192.168.1.5:8787"));
                        return;
                    }
                    // a home address typed without the port means our server's usual one
                    if (to.getScheme().equals("http") && to.getPort() == -1) typed = "http://" + to.getHost() + ":8787";
                    settings.edit().putString(ADDRESS, typed).apply();
                    open(typed);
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
