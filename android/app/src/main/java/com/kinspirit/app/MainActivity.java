package com.kinspirit.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** True while the app is on screen; the notification service stays quiet then. */
    public static volatile boolean visible = false;

    @Override
    public void onStart() {
        super.onStart();
        visible = true;
    }

    @Override
    public void onStop() {
        visible = false;
        super.onStop();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(KinCallPlugin.class);
        registerPlugin(KinSharePlugin.class);
        registerPlugin(KinAudioPlugin.class);
        registerPlugin(KinUpdatePlugin.class);
        registerPlugin(KinSpeakerPlugin.class);
        registerPlugin(KinReaderPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        KinSharePlugin.ingest(getApplicationContext(), getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        KinSharePlugin.ingest(getApplicationContext(), intent);
    }
}
