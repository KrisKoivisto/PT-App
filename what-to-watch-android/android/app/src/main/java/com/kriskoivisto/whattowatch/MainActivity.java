package com.kriskoivisto.whattowatch;

import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/** The one screen of the app: a web view that shows the What Should I Watch? pages bundled inside the app. */
public class MainActivity extends BridgeActivity {
    private boolean pageUp = false;
    // A shared title link that opened the app, like /t/movie/807, until the page has taken it.
    private String pendingLink;
    private int linkTries;
    private boolean created;
    private final Runnable paperBehind = () -> getWindow().getDecorView().setBackgroundColor(getColor(R.color.paper));

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Black until the page is on screen, so its TV-on opening starts from black with no white flash.
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        long started = SystemClock.uptimeMillis();
        splash.setKeepOnScreenCondition(() -> !pageUp && SystemClock.uptimeMillis() - started < 4000);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                pageUp = true;
                view.postDelayed(MainActivity.this::barIcons, 500); // again once the splash screen has let go of the bars
                view.postDelayed(paperBehind, 1700); // the length of the page's TV-on opening
            }
        });
        super.onCreate(savedInstanceState);

        // The page's first script runs after this method returns, so it finds window.wtwStore already there.
        getBridge().getWebView().addJavascriptInterface(new NativeStore(this), "wtwStore");

        // Back: the page closes whatever is on top (public/lib/android.js). With nothing left, leave the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge().getWebView();
                web.evaluateJavascript("!!(window.wtwBack && window.wtwBack())", used -> {
                    if (!"true".equals(used)) moveTaskToBack(true);
                });
            }
        });
        barIcons();
        // Not again when Android rebuilds the screen: that link has been shown.
        if (savedInstanceState == null) receiveLink(getIntent());
        created = true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Capacitor also calls this from inside onCreate with the opening intent; onCreate deals with that one.
        if (created) receiveLink(intent);
    }

    /** Only https://what-to-watch.kriskoivisto.com/t/movie/123 or /t/tv/123; anything else just opens the app. */
    private void receiveLink(Intent intent) {
        Uri url = intent == null ? null : intent.getData();
        if (url == null || !"https".equals(url.getScheme()) || !"what-to-watch.kriskoivisto.com".equals(url.getHost())) return;
        String path = url.getPath();
        if (path == null || !path.matches("/t/(movie|tv)/[0-9]+")) return;
        pendingLink = path;
        linkTries = 0;
        deliverLink();
    }

    /** Hand the link to the page (window.wtwOpenLink in public/app.js), trying again while the page is still starting. */
    private void deliverLink() {
        if (pendingLink == null || getBridge() == null || linkTries++ >= 40) return;
        String path = pendingLink;
        WebView web = getBridge().getWebView();
        web.evaluateJavascript("!!(window.wtwOpenLink && window.wtwOpenLink('" + path + "'))", opened -> {
            if (!path.equals(pendingLink)) return; // a newer link took over
            if ("true".equals(opened)) pendingLink = null;
            else web.postDelayed(this::deliverLink, 500);
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // The phone switched between light and dark while the app was open.
        paperBehind.run();
        new Handler(Looper.getMainLooper()).post(this::barIcons);
    }

    /** Dark status and gesture bar icons on the light page, light ones on the dark page. */
    private void barIcons() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(!dark);
        bars.setAppearanceLightNavigationBars(!dark);
    }
}
