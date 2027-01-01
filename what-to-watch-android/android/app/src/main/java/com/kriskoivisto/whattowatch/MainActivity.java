package com.kriskoivisto.whattowatch;

import android.content.res.Configuration;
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
