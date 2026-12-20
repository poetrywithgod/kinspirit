package com.kinspirit.app;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** start() / stop(): runs the reading foreground service so reading aloud continues in the background. */
@CapacitorPlugin(name = "KinReader")
public class KinReaderPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        JSObject r = new JSObject();
        try {
            Intent i = new Intent(getContext(), KinReaderService.class);
            i.putExtra("title", call.getString("title", "Kinspirit is reading aloud"));
            ContextCompat.startForegroundService(getContext(), i);
            r.put("started", true);
        } catch (Exception e) {
            r.put("started", false);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), KinReaderService.class));
        } catch (Exception ignored) {
        }
        call.resolve();
    }
}
