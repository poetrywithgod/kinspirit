package com.kinspirit.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/**
 * Shows Kinspirit notifications itself so each one carries the sender's profile picture with the Kinspirit
 * badge on it. The server sends "data" messages (no ready-made notification) and this builds the notification.
 * Capacitor's own push service also listens; this one has the higher priority, so it receives the messages.
 */
public class KinMessagingService extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        // The app registers the token again every time it starts, so nothing to do here.
    }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        if (d == null || !d.containsKey("title")) return;
        // The app is open and on screen: it already shows the message or the incoming call itself.
        if (MainActivity.visible) return;

        boolean call = "true".equals(d.get("call"));
        String cid = d.get("cid");
        String title = d.get("title");
        String body = d.get("body") != null ? d.get("body") : "";
        Context ctx = getApplicationContext();
        makeChannels(ctx);

        Bitmap photo = fetch(d.get("icon"));
        Bitmap large = badge(ctx, photo);

        Intent open = new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (cid != null) open.setAction(Intent.ACTION_VIEW).setData(Uri.parse("https://kinspirit.vercel.app/?chat=" + Uri.encode(cid)));
        else if (d.get("meeting") != null) open.setAction(Intent.ACTION_VIEW).setData(Uri.parse("https://kinspirit.vercel.app/m/" + Uri.encode(d.get("meeting"))));
        // A mention keeps its own notification, so later messages do not cover it.
        int id = (cid != null ? cid + ("true".equals(d.get("mention")) ? "-mention" : "") : title + body).hashCode();
        PendingIntent pi = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, call ? "kin_calls" : "kin_messages")
            .setSmallIcon(R.drawable.ic_stat_kinspirit)
            .setColor(0xFFC42759)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setLargeIcon(large)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setCategory(call ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(call ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(false);
        if (cid != null && !call && photo != null) asConversation(ctx, b, open, cid, title, body, photo);
        if (call) b.setTimeoutAfter(45000);
        if (Build.VERSION.SDK_INT < 26) {
            b.setSound(Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/" + (call ? "kin_ring" : "kin_message")));
            b.setVibrate(new long[] {0, 250, 150, 250});
        }
        try {
            NotificationManagerCompat.from(ctx).notify(cid != null ? cid : "kin", id, b.build());
        } catch (SecurityException ignored) {
            // notifications not allowed
        }
    }

    /**
     * A chat message is shown the way Android shows conversations: the sender's photo is the main picture.
     * A plain large picture is tucked to the side (or hidden) on many phones, leaving only the app's logo.
     */
    private static void asConversation(Context ctx, NotificationCompat.Builder b, Intent open, String cid, String title, String body, Bitmap photo) {
        // One-to-one titles are "@name"; group messages are "Group name" with "@name: text".
        String sender = title;
        String text = body;
        boolean group = !title.startsWith("@");
        if (group) {
            int at = body.indexOf(": ");
            if (!body.startsWith("@") || at < 0) return;
            sender = body.substring(0, at);
            text = body.substring(at + 2);
        }
        try {
            IconCompat face = IconCompat.createWithAdaptiveBitmap(adaptive(photo));
            Person from = new Person.Builder().setName(sender).setKey(cid + ":" + sender).setIcon(face).build();
            ShortcutInfoCompat shortcut = new ShortcutInfoCompat.Builder(ctx, "chat-" + cid)
                .setShortLabel(title)
                .setIcon(face)
                .setIntent(new Intent(open))
                .setLongLived(true)
                .setPerson(from)
                .build();
            ShortcutManagerCompat.pushDynamicShortcut(ctx, shortcut);
            NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(new Person.Builder().setName("You").build())
                .addMessage(text, System.currentTimeMillis(), from)
                .setGroupConversation(group);
            if (group) style.setConversationTitle(title);
            b.setShortcutId(shortcut.getId()).setStyle(style);
        } catch (Exception ignored) {
            // the ordinary notification, with the photo at the side, is still shown
        }
    }

    /** The photo with the margin Android trims from launcher-style pictures. */
    private static Bitmap adaptive(Bitmap photo) {
        int size = 216;
        int inner = 144;
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        cv.drawColor(0xFFD8D6D7);
        int s = Math.min(photo.getWidth(), photo.getHeight());
        Rect src = new Rect((photo.getWidth() - s) / 2, (photo.getHeight() - s) / 2, (photo.getWidth() + s) / 2, (photo.getHeight() + s) / 2);
        int pad = (size - inner) / 2;
        cv.drawBitmap(photo, src, new Rect(pad, pad, pad + inner, pad + inner), new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG));
        return out;
    }

    private static void makeChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        AudioAttributes aa = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        if (nm.getNotificationChannel("kin_messages") == null) {
            NotificationChannel c = new NotificationChannel("kin_messages", "Messages", NotificationManager.IMPORTANCE_HIGH);
            c.setDescription("New messages");
            c.setSound(Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/kin_message"), aa);
            c.enableVibration(true);
            c.enableLights(true);
            nm.createNotificationChannel(c);
        }
        if (nm.getNotificationChannel("kin_calls") == null) {
            NotificationChannel c = new NotificationChannel("kin_calls", "Calls", NotificationManager.IMPORTANCE_HIGH);
            c.setDescription("Incoming calls");
            AudioAttributes ring = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            c.setSound(Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/kin_ring"), ring);
            c.enableVibration(true);
            c.enableLights(true);
            nm.createNotificationChannel(c);
        }
    }

    /** Downloads the sender's picture (short timeouts; a missing picture just means the app icon is shown alone). */
    private static Bitmap fetch(String url) {
        if (url == null || url.isEmpty()) return null;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            try (InputStream in = c.getInputStream()) {
                return BitmapFactory.decodeStream(in);
            }
        } catch (Exception e) {
            return null;
        }
    }

    /** A round picture of the friend with the small Kinspirit app icon in the bottom-right corner. */
    private static Bitmap badge(Context ctx, Bitmap photo) {
        int size = 256;
        Bitmap app = BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher_round);
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        if (photo == null) {
            // No picture: show the app icon large.
            if (app != null) cv.drawBitmap(app, null, new Rect(0, 0, size, size), p);
            return out;
        }
        // Centre-crop the photo into a circle.
        int s = Math.min(photo.getWidth(), photo.getHeight());
        Rect src = new Rect((photo.getWidth() - s) / 2, (photo.getHeight() - s) / 2, (photo.getWidth() + s) / 2, (photo.getHeight() + s) / 2);
        cv.drawCircle(size / 2f, size / 2f, size / 2f, p);
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        cv.drawBitmap(photo, src, new Rect(0, 0, size, size), p);
        p.setXfermode(null);
        if (app != null) {
            int b = size * 2 / 5;
            int pad = size / 40;
            Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
            ring.setColor(0xFFFFFFFF);
            cv.drawCircle(size - b / 2f - pad, size - b / 2f - pad, b / 2f + pad, ring);
            cv.drawBitmap(app, null, new Rect(size - b - pad, size - b - pad, size - pad, size - pad), p);
        }
        return out;
    }
}
