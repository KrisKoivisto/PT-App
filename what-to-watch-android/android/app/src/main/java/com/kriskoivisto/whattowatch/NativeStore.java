package com.kriskoivisto.whattowatch;

import android.content.Intent;
import android.util.AtomicFile;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * What the page can't do in a web view, as window.wtwStore:
 * the list in a file that Android's backup takes along (res/xml/backup_rules*.xml include this file and nothing else),
 * the share sheet, and saving a backup file where the person chooses.
 */
public class NativeStore {
    static final String FILE = "wtw-list.json";
    private static final String TAG = "NativeStore";

    private final MainActivity activity;
    private final AtomicFile list;
    private final ActivityResultLauncher<String> saveAs;
    private String pendingText;

    NativeStore(MainActivity activity) {
        this.activity = activity;
        list = new AtomicFile(new File(activity.getFilesDir(), FILE));
        saveAs = activity.getActivityResultRegistry().register("wtw-save", new ActivityResultContracts.CreateDocument("application/json"), uri -> {
            String text = pendingText;
            pendingText = null;
            if (uri == null || text == null) return; // closed without picking a place
            try (OutputStream out = activity.getContentResolver().openOutputStream(uri, "wt")) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                say("Backup saved.");
            } catch (Exception e) {
                Log.w(TAG, "backup not saved", e);
                say("Couldn't save the backup there.");
            }
        });
    }

    private void say(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_SHORT).show();
    }

    /** The saved { at, profile } JSON, or "" when there is none. */
    @JavascriptInterface
    public synchronized String get() {
        try {
            return new String(list.readFully(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    @JavascriptInterface
    public synchronized boolean set(String value) {
        FileOutputStream out = null;
        try {
            out = list.startWrite();
            out.write(value.getBytes(StandardCharsets.UTF_8));
            list.finishWrite(out);
            return true;
        } catch (IOException e) {
            if (out != null) list.failWrite(out);
            Log.w(TAG, "list not saved", e);
            return false;
        }
    }

    @JavascriptInterface
    public void share(String title, String text, String url) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, (text + " " + url).trim())
            .putExtra(Intent.EXTRA_SUBJECT, title)
            .putExtra(Intent.EXTRA_TITLE, title);
        activity.runOnUiThread(() -> activity.startActivity(Intent.createChooser(send, null)));
    }

    @JavascriptInterface
    public void saveFile(String name, String text) {
        activity.runOnUiThread(() -> {
            pendingText = text;
            saveAs.launch(name);
        });
    }
}
