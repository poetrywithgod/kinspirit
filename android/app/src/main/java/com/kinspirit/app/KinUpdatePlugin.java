package com.kinspirit.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Updates for people who installed the APK directly (not from Google Play).
 * download() saves the new APK in the app's cache, install() hands it to Android's installer, which installs it over the old app.
 * Android only installs it when it is signed with the same key as the app already on the phone.
 */
@CapacitorPlugin(name = "KinUpdate")
public class KinUpdatePlugin extends Plugin {
    private static final String DIR = "updates";
    private static final String NAME = "kinspirit-update.apk";
    /** Only Kinspirit's own releases can be downloaded. */
    private static final String ALLOWED = "https://github.com/poetrywithgod/kinspirit/releases/";
    private final ExecutorService pool = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        // An old download is not worth keeping.
        File f = file(getContext());
        if (f.exists() && System.currentTimeMillis() - f.lastModified() > 3L * 24 * 3600 * 1000) f.delete();
    }

    private static File file(Context ctx) {
        File d = new File(ctx.getCacheDir(), DIR);
        d.mkdirs();
        return new File(d, NAME);
    }

    @PluginMethod
    public void download(final PluginCall call) {
        final String url = call.getString("url");
        if (url == null || !url.startsWith(ALLOWED)) {
            call.reject("That is not a Kinspirit update.", "bad_url");
            return;
        }
        final File dest = file(getContext());
        pool.execute(new Runnable() {
            @Override
            public void run() {
                File part = new File(dest.getPath() + ".part");
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    c.setInstanceFollowRedirects(true);
                    if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                    long total = c.getContentLengthLong();
                    long got = 0;
                    int last = -1;
                    try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            got += n;
                            if (total > 0) {
                                int p = (int) (got * 100 / total);
                                if (p != last) {
                                    last = p;
                                    JSObject o = new JSObject();
                                    o.put("percent", p);
                                    notifyListeners("progress", o);
                                }
                            }
                        }
                    }
                    if (total > 0 && got != total) throw new Exception("incomplete");
                    if (dest.exists()) dest.delete();
                    if (!part.renameTo(dest)) throw new Exception("rename failed");
                    call.resolve();
                } catch (Exception e) {
                    part.delete();
                    call.reject("The update could not be downloaded.", "download_failed");
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        });
    }

    /**
     * The newest release's tag (like v57), read from where GitHub's "latest release" page points.
     * Unlike GitHub's API it has no hourly limit, which phones on a shared mobile network can use up.
     */
    @PluginMethod
    public void latest(final PluginCall call) {
        pool.execute(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(ALLOWED + "latest").openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(10000);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestMethod("HEAD");
                    String to = c.getHeaderField("Location");
                    if (to == null || !to.startsWith(ALLOWED + "tag/")) throw new Exception("no release");
                    JSObject r = new JSObject();
                    r.put("tag", to.substring((ALLOWED + "tag/").length()));
                    call.resolve(r);
                } catch (Exception e) {
                    call.reject("Could not check for updates.", "check_failed");
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context ctx = getContext();
        File f = file(ctx);
        if (!f.exists() || f.length() < 1024 * 1024) {
            call.reject("No update has been downloaded.", "no_file");
            return;
        }
        // Android 8 and newer: the person must allow installs from this app once.
        if (Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(s);
            call.reject("Allow installs from Kinspirit first.", "permission");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("The installer could not be opened.", "install_failed");
        }
    }
}
