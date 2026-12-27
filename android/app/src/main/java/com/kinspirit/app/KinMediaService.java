package com.kinspirit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import androidx.core.app.ServiceCompat;

/**
 * The media notification (previous, play/pause, next, stop) on the lock screen and in the notification shade.
 * The sound itself is made by the page; this keeps the app alive and passes the buttons on.
 */
public class KinMediaService extends Service {
    static final String SHOW = "com.kinspirit.app.media.SHOW";
    private static final String PREFIX = "com.kinspirit.app.media.";
    private static final String CHANNEL = "kin_media";
    private static final int ID = 4102;

    static final String HIDE = "com.kinspirit.app.media.HIDE";
    static volatile boolean running = false;
    /** True from the moment the page asks for the controls until it asks for them to go. */
    static volatile boolean wanted = false;

    private MediaSession session;
    private PowerManager.WakeLock wake;

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        session = new MediaSession(this, "Kinspirit");
        session.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    press("play", -1);
                }

                @Override
                public void onPause() {
                    press("pause", -1);
                }

                @Override
                public void onSkipToNext() {
                    press("next", -1);
                }

                @Override
                public void onSkipToPrevious() {
                    press("prev", -1);
                }

                @Override
                public void onStop() {
                    press("stop", -1);
                }

                @Override
                public void onSeekTo(long pos) {
                    press("seek", pos);
                }

                @Override
                public void onCustomAction(String action, android.os.Bundle extras) {
                    if ("stop".equals(action)) press("stop", -1);
                }
            },
            new Handler(Looper.getMainLooper())
        );
        session.setActive(true);
    }

    private void press(String action, long position) {
        boolean heard = KinMediaPlugin.emit(action, position);
        if (!heard || "stop".equals(action)) stopSelf();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (SHOW.equals(action)) {
            show(intent);
        } else if (HIDE.equals(action)) {
            stopSelf();
        } else if (action != null && action.startsWith(PREFIX)) {
            press(action.substring(PREFIX.length()), -1);
        } else {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void show(Intent i) {
        String title = i.getStringExtra("title");
        String subtitle = i.getStringExtra("subtitle");
        boolean playing = i.getBooleanExtra("playing", false);
        long duration = i.getLongExtra("duration", 0);
        long position = i.getLongExtra("position", 0);

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Playing audio and reading aloud", NotificationManager.IMPORTANCE_LOW);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle);
        if (duration > 0) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        session.setMetadata(meta.build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP;
        if (duration > 0) actions |= PlaybackState.ACTION_SEEK_TO;
        session.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    duration > 0 ? position : PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                    playing ? 1f : 0f
                )
                .addCustomAction(new PlaybackState.CustomAction.Builder("stop", "Stop", android.R.drawable.ic_menu_close_clear_cancel).build())
                .build()
        );

        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification n = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_kinspirit)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(tap)
            .setDeleteIntent(button("stop", 4))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(playing)
            .addAction(action(android.R.drawable.ic_media_previous, "Previous", "prev", 1))
            .addAction(
                playing
                    ? action(android.R.drawable.ic_media_pause, "Pause", "pause", 2)
                    : action(android.R.drawable.ic_media_play, "Play", "play", 3)
            )
            .addAction(action(android.R.drawable.ic_media_next, "Next", "next", 5))
            .addAction(action(android.R.drawable.ic_menu_close_clear_cancel, "Stop", "stop", 4))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();

        try {
            if (Build.VERSION.SDK_INT >= 29) ServiceCompat.startForeground(this, ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ID, n);
        } catch (Exception e) {
            stopSelf();
            return;
        }
        awake(playing);
    }

    private PendingIntent button(String name, int code) {
        Intent i = new Intent(this, KinMediaService.class).setAction(PREFIX + name);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification.Action action(int icon, String label, String name, int code) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, button(name, code)).build();
    }

    /** The processor stays awake only while something is actually playing. */
    private void awake(boolean on) {
        if (on) {
            if (wake == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kinspirit:media");
                wake.setReferenceCounted(false);
            }
            wake.acquire(6 * 60 * 60 * 1000L);
        } else if (wake != null && wake.isHeld()) {
            wake.release();
        }
    }

    /** The app was swiped away: the page that made the sound is gone. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        wanted = false;
        awake(false);
        if (session != null) {
            session.setActive(false);
            session.release();
        }
        stopForeground(true);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
