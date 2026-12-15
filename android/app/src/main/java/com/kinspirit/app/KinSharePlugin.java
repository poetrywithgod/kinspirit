package com.kinspirit.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Parcelable;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Receives files from other apps' Share menu (WhatsApp, Files, Music, Gallery...).
 * MainActivity hands every incoming share to ingest(); the page asks for them with take() and also hears a "shared" event.
 */
@CapacitorPlugin(name = "KinShare")
public class KinSharePlugin extends Plugin {
    private static final String DIR = "shared";
    private static final List<JSObject> pending = new ArrayList<>();
    private static final ExecutorService pool = Executors.newSingleThreadExecutor();
    private static volatile KinSharePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    /** Called from MainActivity for every new intent. Copies shared files in the background. */
    static void ingest(final Context ctx, final Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        final List<Uri> uris = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(action)) {
                Uri u = getStream(intent);
                if (u != null) uris.add(u);
            } else {
                ArrayList<Uri> many = getStreams(intent);
                if (many != null) uris.addAll(many);
            }
        } catch (Exception ignored) {
        }
        intent.setAction(Intent.ACTION_MAIN); // so turning the phone does not re-send the same share
        if (uris.isEmpty()) return;
        pool.execute(new Runnable() {
            @Override
            public void run() {
                KinFiles.sweep(ctx, DIR);
                boolean any = false;
                for (Uri u : uris) {
                    try {
                        JSObject f = KinFiles.copyToCache(ctx, u, DIR);
                        synchronized (pending) {
                            pending.add(f);
                        }
                        any = true;
                    } catch (Exception ignored) {
                    }
                }
                KinSharePlugin p = instance;
                if (any && p != null) p.notifyListeners("shared", new JSObject());
            }
        });
    }

    @SuppressWarnings("deprecation")
    private static Uri getStream(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        Parcelable p = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return p instanceof Uri ? (Uri) p : null;
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<Uri> getStreams(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
        ArrayList<Parcelable> raw = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
        if (raw == null) return null;
        ArrayList<Uri> out = new ArrayList<>();
        for (Parcelable p : raw) if (p instanceof Uri) out.add((Uri) p);
        return out;
    }

    /** Hands over (and forgets) the files received so far. */
    @PluginMethod
    public void take(PluginCall call) {
        JSArray files = new JSArray();
        synchronized (pending) {
            for (JSObject f : pending) files.put(f);
            pending.clear();
        }
        JSObject r = new JSObject();
        r.put("files", files);
        call.resolve(r);
    }
}
