package com.kinspirit.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** start() / stop(): runs the call foreground service so the microphone keeps working in the background. */
@CapacitorPlugin(name = "KinCall")
public class KinCallPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        JSObject r = new JSObject();
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            r.put("started", false);
            call.resolve(r);
            return;
        }
        try {
            Intent i = new Intent(getContext(), KinCallService.class);
            i.putExtra("title", call.getString("title", "Kinspirit call"));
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
            getContext().stopService(new Intent(getContext(), KinCallService.class));
        } catch (Exception ignored) {
        }
        call.resolve();
    }
}
