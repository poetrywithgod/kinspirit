package com.kinspirit.app;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * show() / hide(): the media notification for music and for PDFs read aloud. It also keeps the sound going while
 * Kinspirit is in the background. Button presses come back to the page as "action" events.
 */
@CapacitorPlugin(name = "KinMedia")
public class KinMediaPlugin extends Plugin {
    private static volatile KinMediaPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @PluginMethod
    public void show(PluginCall call) {
        Intent i = new Intent(getContext(), KinMediaService.class);
        i.setAction(KinMediaService.SHOW);
        i.putExtra("title", call.getString("title", "Kinspirit"));
        i.putExtra("subtitle", call.getString("subtitle", ""));
        i.putExtra("playing", Boolean.TRUE.equals(call.getBoolean("playing", false)));
        i.putExtra("duration", call.getData().optLong("duration", 0));
        i.putExtra("position", call.getData().optLong("position", 0));
        try {
            // Already running: an ordinary start is enough, and is allowed while the app is in the background.
            if (KinMediaService.running) getContext().startService(i);
            else ContextCompat.startForegroundService(getContext(), i);
            KinMediaService.wanted = true;
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not show the media controls.");
        }
    }

    @PluginMethod
    public void hide(PluginCall call) {
        stopControls();
        call.resolve();
    }

    /**
     * Sent as a message to the service, so it arrives after any "show" still on its way. Stopping a service that
     * was asked to start in the foreground, before it has done so, would crash the app.
     */
    private void stopControls() {
        if (!KinMediaService.wanted) return;
        KinMediaService.wanted = false;
        Intent i = new Intent(getContext(), KinMediaService.class).setAction(KinMediaService.HIDE);
        try {
            getContext().startService(i);
        } catch (Exception e) {
            getContext().stopService(i);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopControls();
        instance = null;
    }

    /** Returns false when there is no page left to tell. */
    static boolean emit(String action, long positionMs) {
        KinMediaPlugin p = instance;
        if (p == null) return false;
        JSObject o = new JSObject();
        o.put("action", action);
        if (positionMs >= 0) o.put("position", positionMs / 1000.0);
        p.notifyListeners("action", o);
        return true;
    }
}
