package io.github.duddet01.dailytracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONObject;

/**
 * Rings a reminder the way an alarm clock does: the app plays the ringtone itself on the alarm
 * stream (so it follows the alarm volume and still rings when the phone is on silent or vibrate),
 * while a notification shows the reminder with its buttons. Ringing stops after the chosen length,
 * or as soon as you answer; the notification then stays until you clear it.
 */
public class RingService extends Service {
    static final String ACTION_RING = "io.github.duddet01.dailytracker.RING";
    static final String ACTION_STOP = "io.github.duddet01.dailytracker.STOP";
    static final String RING_CHANNEL = "dtr_ring";

    static RingService running;     // the service while it is ringing (same process as the receivers)

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;
    private AudioFocusRequest focus;
    private JSONObject current;
    private float vol;

    private final Runnable timeUp = () -> finish(false);
    private final Runnable fadeIn = new Runnable() {
        @Override
        public void run() {
            if (player == null) return;
            vol = Math.min(1f, vol + 0.08f);
            try { player.setVolume(vol, vol); } catch (IllegalStateException ignored) { }
            if (vol < 1f) handler.postDelayed(this, 300);
        }
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_RING.equals(intent.getAction())) {
            try {
                ring(new JSONObject(intent.getStringExtra("alarm")));
            } catch (Exception e) {
                // a foreground service must show its notification even if something went wrong
                ensureChannel(this);
                Notification n = new NotificationCompat.Builder(this, RING_CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_dt).setContentTitle("Reminder").build();
                startInForeground(1, n);
                finish(false);
            }
        } else if (ACTION_STOP.equals(intent.getAction())) {
            stop(intent.getIntExtra("id", -1), intent.getBooleanExtra("remove", true));
        }
        return START_NOT_STICKY;
    }

    /* ---------- ringing ---------- */

    private void ring(JSONObject a) {
        running = this;
        stopSound();
        handler.removeCallbacks(timeUp);
        if (current != null) leaveInShade(current);
        current = a;
        ensureChannel(this);
        startInForeground(a.optInt("id"), build(this, a, true, RING_CHANNEL));
        JSONObject ring = AlarmStore.ring(this);
        if (ring.optBoolean("sound", true)) playSound(ring);
        if (ring.optBoolean("vibrate", true)) vibrate();
        int secs = Math.max(5, Math.min(120, ring.optInt("seconds", 10)));
        handler.postDelayed(timeUp, secs * 1000L);
        RingtonePlugin.emitRing(a);
    }

    private void startInForeground(int id, Notification n) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(id, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(id, n);
        }
    }

    /** Ringing time is over: keep the reminder in the notification shade, quietly. */
    private void finish(boolean remove) {
        stopSound();
        handler.removeCallbacks(timeUp);
        ServiceCompat.stopForeground(this, remove ? ServiceCompat.STOP_FOREGROUND_REMOVE : ServiceCompat.STOP_FOREGROUND_DETACH);
        if (current != null && !remove) leaveInShade(current);
        current = null;
        running = null;
        AlarmReceiver.releaseWake();
        stopSelf();
    }

    /** id -1 stops whatever is ringing. remove: also clear its notification. */
    void stop(int id, boolean remove) {
        if (current != null && (id == -1 || current.optInt("id") == id)) {
            finish(remove);
        } else {
            if (remove && id != -1) NotificationManagerCompat.from(this).cancel(id);
            if (current == null) {
                running = null;
                stopSelf();
            }
        }
    }

    /** Called from the notification buttons and from the app. */
    static void stopRinging(Context c, int id, boolean remove) {
        if (running != null) {
            running.stop(id, remove);
        } else if (remove && id != -1) {
            NotificationManagerCompat.from(c).cancel(id);
        }
    }

    static boolean isRinging() {
        return running != null && running.current != null;
    }

    private void leaveInShade(JSONObject a) {
        try {
            NotificationManagerCompat.from(this).notify(a.optInt("id"), build(this, a, false, RING_CHANNEL));
        } catch (SecurityException ignored) {
            // notifications are switched off for the app
        }
    }

    private void playSound(JSONObject ring) {
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attrs).build();
                am.requestAudioFocus(focus);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
            }
        }
        player = start(soundUri(this, ring, false), attrs);
        Log.i("DTRing", "sound " + soundUri(this, ring, false) + (player == null ? " FAILED" : " playing"));
        if (player == null) player = start(soundUri(this, new JSONObject(), false), attrs);   // your own sound is gone: use the chime
    }

    private MediaPlayer start(Uri uri, AudioAttributes attrs) {
        MediaPlayer p = new MediaPlayer();
        try {
            p.setAudioAttributes(attrs);
            p.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            p.setDataSource(this, uri);
            p.setLooping(true);
            p.prepare();
            vol = 0.35f;                        // starts softer, then rises over a few seconds
            p.setVolume(vol, vol);
            p.start();
            handler.postDelayed(fadeIn, 300);
            return p;
        } catch (Exception e) {
            Log.w("DTRing", "could not play " + uri, e);
            p.release();
            return null;
        }
    }

    private void vibrate() {
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null || !vibrator.hasVibrator()) return;
        long[] pattern = { 0, 700, 500 };
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioAttributes attrs = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0), attrs);
        } else {
            vibrator.vibrate(pattern, 0);
        }
    }

    private void stopSound() {
        handler.removeCallbacks(fadeIn);
        if (player != null) {
            try { player.stop(); } catch (IllegalStateException ignored) { }
            player.release();
            player = null;
        }
        if (vibrator != null) {
            vibrator.cancel();
            vibrator = null;
        }
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (am != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focus != null) am.abandonAudioFocusRequest(focus);
            } else {
                am.abandonAudioFocus(null);
            }
        }
        focus = null;
    }

    @Override
    public void onDestroy() {
        stopSound();
        handler.removeCallbacksAndMessages(null);
        if (running == this) running = null;
        AlarmReceiver.releaseWake();
        super.onDestroy();
    }

    /* ---------- sounds, channels and the notification ---------- */

    /** Your own sound if one is set, otherwise the chosen built-in tone (res/raw). */
    static Uri soundUri(Context c, JSONObject ring, boolean forChannel) {
        String uri = ring.optString("uri", "");
        if (!uri.isEmpty() && !(forChannel && uri.startsWith("file:"))) return Uri.parse(uri);
        String raw = ring.optString("raw", "ring_chime_short");
        int res = c.getResources().getIdentifier(raw, "raw", c.getPackageName());
        if (res == 0) res = c.getResources().getIdentifier("ring_chime_short", "raw", c.getPackageName());
        return Uri.parse("android.resource://" + c.getPackageName() + "/" + res);
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(RING_CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(RING_CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Water, medicine and bedtime reminders. The app plays the ringtone itself, at the alarm volume.");
        ch.setSound(null, null);            // the sound comes from the app, not from the notification
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.setBypassDnd(true);
        nm.createNotificationChannel(ch);
    }

    /**
     * Backup path when Android won't let the app start ringing from the background: a notification
     * whose channel plays the tone once.
     */
    static void postFallback(Context c, JSONObject a) {
        JSONObject ring = AlarmStore.ring(c);
        boolean sound = ring.optBoolean("sound", true);
        Uri uri = soundUri(c, ring, true);
        String id = sound ? "dtr_fb_" + Integer.toHexString(uri.toString().hashCode()) : "dtr_fb_silent";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(id) == null) {
                NotificationChannel ch = new NotificationChannel(id, "Reminders (backup)", NotificationManager.IMPORTANCE_HIGH);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.enableVibration(ring.optBoolean("vibrate", true));
                if (sound) {
                    ch.setSound(uri, new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
                } else {
                    ch.setSound(null, null);
                }
                nm.createNotificationChannel(ch);
            }
        }
        try {
            NotificationManagerCompat.from(c).notify(a.optInt("id"), build(c, a, false, id));
        } catch (SecurityException ignored) {
            // notifications are switched off for the app
        }
        RingtonePlugin.emitRing(a);
    }

    static Notification build(Context c, JSONObject a, boolean ringing, String channel) {
        int id = a.optInt("id");
        String kind = a.optString("kind", "other");
        boolean test = a.optBoolean("test");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, channel)
            .setSmallIcon(R.drawable.ic_stat_dt)
            .setColor(0xFFE2F163)
            .setContentTitle(a.optString("title", "Reminder"))
            .setContentText(a.optString("body", ""))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(a.optString("body", "")))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(!ringing)
            .setWhen(a.optLong("at", System.currentTimeMillis()))
            .setShowWhen(true)
            .setOngoing(ringing)
            .setAutoCancel(true)
            .setContentIntent(openIntent(c, a))
            .setDeleteIntent(actionIntent(c, a, ActionReceiver.DISMISS));
        if ("med".equals(kind)) {
            b.addAction(0, "Taken", actionIntent(c, a, ActionReceiver.TAKEN));
        } else if ("water".equals(kind)) {
            b.addAction(0, "Log 250 ml", actionIntent(c, a, ActionReceiver.WATER));
        }
        if (!test) b.addAction(0, "Snooze 10 min", actionIntent(c, a, ActionReceiver.SNOOZE));
        if (ringing) b.addAction(0, "Stop", actionIntent(c, a, ActionReceiver.SILENCE));
        return b.build();
    }

    private static PendingIntent actionIntent(Context c, JSONObject a, String act) {
        int id = a.optInt("id");
        Intent i = new Intent(c, ActionReceiver.class)
            .setAction(ActionReceiver.PREFIX + act)
            .setData(Uri.parse("dailytracker://act/" + id + "/" + act))
            .putExtra("act", act)
            .putExtra("alarm", a.toString());
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent openIntent(Context c, JSONObject a) {
        int id = a.optInt("id");
        Intent i = new Intent(c, MainActivity.class)
            .setAction(MainActivity.ACTION_OPEN)
            .setData(Uri.parse("dailytracker://open/" + id))
            .putExtra("alarm", a.toString())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
