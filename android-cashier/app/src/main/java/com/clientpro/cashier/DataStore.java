package com.clientpro.cashier;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;

/** The shop's data: one file in the app, plus a dated copy every day in Download/ClientPro. */
class DataStore {
    private static final String TAG = "ClientPro";
    private final Context context;
    private final File file;
    private final File previous;
    private boolean copyNeeded;

    DataStore(Context context) {
        this.context = context.getApplicationContext();
        file = new File(context.getFilesDir(), "data.json");
        previous = new File(context.getFilesDir(), "data.json.bak");
    }

    /** The saved data, or the copy before it if the last write was damaged; "" when there is none. */
    synchronized String load() {
        for (File f : new File[] {file, previous}) {
            if (!f.exists()) continue;
            try {
                String text = read(f);
                if (new JSONObject(text).optInt("v") == 1) return text;
            } catch (Exception e) {
                Log.e(TAG, "Cannot read " + f.getName(), e);
            }
        }
        return "";
    }

    synchronized boolean save(String json) {
        File tmp = new File(context.getFilesDir(), "data.json.tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            if (file.exists() && !file.renameTo(previous)) Log.w(TAG, "Previous copy not kept");
            if (!tmp.renameTo(file)) return false;
            copyNeeded = true;
            return true;
        } catch (IOException e) {
            Log.e(TAG, "Save failed", e);
            return false;
        }
    }

    /** Writes today's copy where it outlives the app. Never breaks anything if it fails. */
    synchronized void dailyCopy() {
        if (!copyNeeded || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        try {
            String json = load();
            JSONObject data = new JSONObject(json);
            // An app that was just emptied must not overwrite today's good copy.
            if (data.getJSONArray("products").length() == 0 && data.getJSONArray("sales").length() == 0) return;
            String day = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            if (publish("ClientPro-" + day + ".json", day, json)) copyNeeded = false;
        } catch (Exception e) {
            Log.e(TAG, "Daily copy failed", e);
        }
    }

    /** Product photos, in their own file because they are large and rarely change. */
    synchronized void savePhotos(String json) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        try {
            publish("ClientPro-photos.json", "photos", json);
        } catch (Exception e) {
            Log.e(TAG, "Photos copy failed", e);
        }
    }

    /** Writes a file in Download/ClientPro, replacing the one this app last made under the same key. */
    private boolean publish(String name, String key, String json) {
        SharedPreferences prefs = context.getSharedPreferences("backup", Context.MODE_PRIVATE);
        ContentResolver resolver = context.getContentResolver();
        String slot = "photos".equals(key) ? "photos" : "daily";
        Uri uri = key.equals(prefs.getString(slot + "Key", "")) ? Uri.parse(prefs.getString(slot + "Uri", "")) : null;
        if (uri != null && write(resolver, uri, json)) return true;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ClientPro");
        uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null || !write(resolver, uri, json)) return false;
        prefs.edit().putString(slot + "Key", key).putString(slot + "Uri", uri.toString()).apply();
        return true;
    }

    private static boolean write(ContentResolver resolver, Uri uri, String json) {
        try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
            if (out == null) return false;
            out.write(json.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (Exception e) {
            return false; // the person deleted today's file; a new one is made
        }
    }

    private static String read(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
