package com.kinspirit.app;

import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/**
 * Chooses where call sound plays: "speaker", "earpiece", "headset" (wired) or "bluetooth".
 * routes() lists what this phone offers, choose(id) switches, reset() hands control back to Android when the call ends.
 */
@CapacitorPlugin(name = "KinSpeaker")
public class KinSpeakerPlugin extends Plugin {
    /** Last output picked (used on Android 11 and older, which cannot say which output is in use). */
    private String chosen = null;
    /** The audio mode before we changed it, so it can be put back. -1 = we did not change it. */
    private int savedMode = -1;

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    /** Our name for an Android output type, or null for types a call cannot use. */
    private static String idOf(int type) {
        switch (type) {
            case 2: // TYPE_BUILTIN_SPEAKER
                return "speaker";
            case 1: // TYPE_BUILTIN_EARPIECE
                return "earpiece";
            case 3: // TYPE_WIRED_HEADSET
            case 4: // TYPE_WIRED_HEADPHONES
            case 22: // TYPE_USB_HEADSET
                return "headset";
            case 7: // TYPE_BLUETOOTH_SCO
            case 23: // TYPE_HEARING_AID
                return "bluetooth";
            default:
                // TYPE_BLE_HEADSET (26) exists on Android 12 and newer.
                return Build.VERSION.SDK_INT >= 31 && type == 26 ? "bluetooth" : null;
        }
    }

    private static JSObject route(String id, boolean active) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("active", active);
        return o;
    }

    @PluginMethod
    public void routes(PluginCall call) {
        AudioManager am = audio();
        JSArray list = new JSArray();
        List<String> seen = new ArrayList<>();
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo current = am.getCommunicationDevice();
                String currentId = current == null ? null : idOf(current.getType());
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    String id = idOf(d.getType());
                    if (id == null || seen.contains(id)) continue;
                    seen.add(id);
                    list.put(route(id, id.equals(currentId)));
                }
            } else {
                boolean wired = false;
                boolean bluetooth = false;
                for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                    String id = idOf(d.getType());
                    if ("headset".equals(id)) wired = true;
                    if ("bluetooth".equals(id) || d.getType() == 8) bluetooth = true; // 8 = TYPE_BLUETOOTH_A2DP
                }
                String now = chosen != null ? chosen : (wired ? "headset" : (am.isSpeakerphoneOn() ? "speaker" : null));
                list.put(route("speaker", "speaker".equals(now)));
                if (getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) {
                    list.put(route("earpiece", "earpiece".equals(now)));
                }
                if (wired) list.put(route("headset", "headset".equals(now)));
                if (bluetooth) list.put(route("bluetooth", "bluetooth".equals(now)));
            }
        } catch (Exception e) {
            // Report what we have: an empty list tells the page to say so.
        }
        JSObject r = new JSObject();
        r.put("routes", list);
        call.resolve(r);
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void choose(PluginCall call) {
        String id = call.getString("id");
        if (id == null) {
            call.reject("Missing output.", "bad_id");
            return;
        }
        AudioManager am = audio();
        try {
            // Android only moves call sound while the phone is in "call" mode. The browser usually sets it; make sure it is set.
            if (am.getMode() != AudioManager.MODE_IN_COMMUNICATION) {
                if (savedMode < 0) savedMode = am.getMode();
                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            }
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo target = null;
                for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) {
                    if (id.equals(idOf(d.getType()))) {
                        target = d;
                        break;
                    }
                }
                if (target == null || !am.setCommunicationDevice(target)) {
                    call.reject("That output is not available.", "unavailable");
                    return;
                }
            } else if ("bluetooth".equals(id)) {
                am.setSpeakerphoneOn(false);
                am.startBluetoothSco();
                am.setBluetoothScoOn(true);
            } else {
                am.stopBluetoothSco();
                am.setBluetoothScoOn(false);
                am.setSpeakerphoneOn("speaker".equals(id));
            }
            chosen = id;
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not switch the sound.", "failed");
        }
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void reset(PluginCall call) {
        // Only undo what we did. A call where nobody used the chooser is left alone.
        if (chosen != null || savedMode >= 0) {
            AudioManager am = audio();
            try {
                if (Build.VERSION.SDK_INT >= 31) {
                    am.clearCommunicationDevice();
                } else {
                    am.stopBluetoothSco();
                    am.setBluetoothScoOn(false);
                    am.setSpeakerphoneOn(false);
                }
                if (savedMode >= 0) am.setMode(savedMode);
            } catch (Exception ignored) {
            }
        }
        chosen = null;
        savedMode = -1;
        call.resolve();
    }
}
