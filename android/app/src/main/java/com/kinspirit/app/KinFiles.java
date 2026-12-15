package com.kinspirit.app;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicInteger;

/** Copies a file the phone handed us (a content:// address) into the app's own cache so the web page can read it. */
final class KinFiles {
    private static final AtomicInteger COUNTER = new AtomicInteger();

    private KinFiles() {}

    /** Returns {path, name, type, size} for the copy. Throws if the file cannot be read. */
    static JSObject copyToCache(Context ctx, Uri uri, String dirName) throws Exception {
        ContentResolver cr = ctx.getContentResolver();
        String name = null;
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        } catch (Exception ignored) {
        }
        if (name == null || name.trim().isEmpty()) name = uri.getLastPathSegment();
        if (name == null || name.trim().isEmpty()) name = "shared-file";
        String type = cr.getType(uri);

        File dir = new File(ctx.getCacheDir(), dirName);
        dir.mkdirs();
        String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
        File out = new File(dir, System.currentTimeMillis() + "_" + COUNTER.incrementAndGet() + "_" + safe);
        long total = 0;
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) throw new Exception("cannot open " + uri);
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                os.write(buf, 0, n);
                total += n;
            }
        } catch (Exception e) {
            out.delete();
            throw e;
        }
        JSObject r = new JSObject();
        r.put("path", out.getAbsolutePath());
        r.put("name", name);
        r.put("type", type == null ? "" : type);
        r.put("size", total);
        return r;
    }

    /** Removes copies older than a day so the cache does not fill the phone. */
    static void sweep(Context ctx, String dirName) {
        try {
            File[] files = new File(ctx.getCacheDir(), dirName).listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - 24L * 3600 * 1000;
            for (File f : files) if (f.lastModified() < cutoff) f.delete();
        } catch (Exception ignored) {
        }
    }
}
