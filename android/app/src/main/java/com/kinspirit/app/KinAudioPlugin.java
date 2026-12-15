package com.kinspirit.app;

import android.Manifest;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** list(): the audio files (MP3, M4A, voice recordings...) on the phone, newest first. copy(): makes chosen ones readable by the page. */
@CapacitorPlugin(
    name = "KinAudio",
    permissions = {
        @Permission(alias = "audio", strings = { "android.permission.READ_MEDIA_AUDIO" }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class KinAudioPlugin extends Plugin {
    private static final String DIR = "picked-audio";
    private static final int MAX_ITEMS = 1500;

    private String alias() {
        return Build.VERSION.SDK_INT >= 33 ? "audio" : "storage";
    }

    @PluginMethod
    public void list(PluginCall call) {
        if (getPermissionState(alias()) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias(), call, "afterPermission");
            return;
        }
        load(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) {
            load(call);
            return;
        }
        JSObject r = new JSObject();
        r.put("granted", false);
        r.put("items", new JSArray());
        call.resolve(r);
    }

    private void load(final PluginCall call) {
        getBridge().execute(new Runnable() {
            @Override
            public void run() {
                JSArray items = new JSArray();
                Uri base = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                String[] cols = {
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.DISPLAY_NAME,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.DATE_ADDED,
                    MediaStore.Audio.Media.MIME_TYPE
                };
                // Skip ringtones, alarms and notification sounds; keep music and recordings.
                String where =
                    MediaStore.Audio.Media.IS_RINGTONE + "=0 AND " + MediaStore.Audio.Media.IS_ALARM + "=0 AND " +
                    MediaStore.Audio.Media.IS_NOTIFICATION + "=0 AND " + MediaStore.Audio.Media.SIZE + ">10000";
                try (Cursor c = getContext().getContentResolver().query(base, cols, where, null, MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
                    if (c != null) {
                        int n = 0;
                        while (c.moveToNext() && n < MAX_ITEMS) {
                            long id = c.getLong(0);
                            JSObject o = new JSObject();
                            o.put("uri", ContentUris.withAppendedId(base, id).toString());
                            o.put("name", c.getString(1));
                            o.put("size", c.getLong(2));
                            o.put("duration", c.getLong(3)); // milliseconds
                            o.put("added", c.getLong(4)); // seconds since 1970
                            o.put("type", c.isNull(5) ? "" : c.getString(5));
                            items.put(o);
                            n++;
                        }
                    }
                } catch (Exception e) {
                    call.reject("Could not read the audio on this phone.");
                    return;
                }
                JSObject r = new JSObject();
                r.put("granted", true);
                r.put("items", items);
                call.resolve(r);
            }
        });
    }

    /** copy({ uris }): copies the chosen audio into the app cache and returns { files: [{ path, name, type, size }] }. */
    @PluginMethod
    public void copy(final PluginCall call) {
        final JSArray uris = call.getArray("uris");
        if (uris == null) {
            call.reject("Nothing chosen.");
            return;
        }
        getBridge().execute(new Runnable() {
            @Override
            public void run() {
                KinFiles.sweep(getContext(), DIR);
                JSArray files = new JSArray();
                for (int i = 0; i < uris.length(); i++) {
                    try {
                        files.put(KinFiles.copyToCache(getContext(), Uri.parse(uris.getString(i)), DIR));
                    } catch (Exception ignored) {
                    }
                }
                JSObject r = new JSObject();
                r.put("files", files);
                call.resolve(r);
            }
        });
    }
}
