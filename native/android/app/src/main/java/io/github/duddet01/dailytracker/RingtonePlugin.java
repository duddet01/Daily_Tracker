package io.github.duddet01.dailytracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/**
 * Daily Tracker's own Android code, reached from the app as the "Ringtone" plugin.
 *
 * Reminders: setAlarms hands Android the reminders of the coming days; AlarmReceiver and RingService
 * ring them like an alarm clock, even with the app closed. Answers given from a notification wait in
 * a queue (takeActions) and are announced with the "actions" event; a reminder that starts ringing
 * while the app is open is announced with the "ring" event.
 *
 * Older builds used one notification channel per ringtone; those channel methods remain so the app
 * can clean them up.
 *
 * (The notes below describe those older ringtone channels.)
 *
 * On Android 8+ the sound of a notification belongs to its "channel", and a channel's sound can't be
 * changed after it is created. So each ringtone setting gets its own channel, and the app deletes the
 * channels it no longer uses. Channels play on the alarm stream, so reminders follow the alarm volume.
 *
 * "Your own sound" is saved into the phone's Notifications folder (through MediaStore), which gives
 * Android a sound address it is allowed to play for a channel.
 */
@CapacitorPlugin(name = "Ringtone")
public class RingtonePlugin extends Plugin {

    private static RingtonePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
    }

    /** A reminder started ringing (the app shows its pop-up if it is open). */
    static void emitRing(JSONObject alarm) {
        RingtonePlugin p = instance;
        if (p == null) return;
        try {
            p.notifyListeners("ring", new JSObject(alarm.toString()));
        } catch (Exception ignored) {
            // the app isn't listening yet
        }
    }

    /** New answers from the notification buttons are waiting in takeActions. */
    static void emitActions() {
        RingtonePlugin p = instance;
        if (p != null) p.notifyListeners("actions", new JSObject());
    }

    /* ---------- reminders ---------- */

    /** { alarms: [...], ring: { sound, raw?, uri?, seconds, vibrate } } replaces every scheduled reminder */
    @PluginMethod
    public void setAlarms(PluginCall call) {
        try {
            JSObject ring = call.getObject("ring", new JSObject());
            AlarmStore.setRing(getContext(), ring);
            JSArray list = call.getArray("alarms", new JSArray());
            AlarmStore.replaceAll(getContext(), new JSONArray(list.toString()));
            JSObject r = new JSObject();
            r.put("count", AlarmStore.alarms(getContext()).length());
            r.put("exact", AlarmStore.canExact(getContext()));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not set the reminders: " + e.getMessage());
        }
    }

    /** { alarm, ring? } adds one reminder (the test, or a snooze) */
    @PluginMethod
    public void addAlarm(PluginCall call) {
        try {
            JSObject ring = call.getObject("ring", null);
            if (ring != null) AlarmStore.setRing(getContext(), ring);
            AlarmStore.add(getContext(), new JSONObject(call.getObject("alarm").toString()));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not set the reminder: " + e.getMessage());
        }
    }

    /** { id (-1 = whatever is ringing), remove } */
    @PluginMethod
    public void stopRing(PluginCall call) {
        int id = call.getInt("id", -1);
        boolean remove = Boolean.TRUE.equals(call.getBoolean("remove", true));
        getActivity().runOnUiThread(() -> {
            RingService.stopRinging(getContext(), id, remove);
            call.resolve();
        });
    }

    /** resolves { actions: [...] } and empties the queue */
    @PluginMethod
    public void takeActions(PluginCall call) {
        JSObject r = new JSObject();
        try {
            r.put("actions", new JSArray(AlarmStore.takeActions(getContext()).toString()));
        } catch (Exception e) {
            r.put("actions", new JSArray());
        }
        call.resolve(r);
    }

    /** Everything that decides whether reminders can ring, for the app's "Reminder check". */
    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("notifications", NotificationManagerCompat.from(c).areNotificationsEnabled());
        r.put("exact", AlarmStore.canExact(c));
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        r.put("battery", Build.VERSION.SDK_INT < Build.VERSION_CODES.M || (pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName())));
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        if (am != null) {
            r.put("alarmVolume", am.getStreamVolume(AudioManager.STREAM_ALARM));
            r.put("alarmMax", am.getStreamMaxVolume(AudioManager.STREAM_ALARM));
        }
        r.put("scheduled", AlarmStore.alarms(c).length());
        try {
            r.put("next", new JSArray(AlarmStore.next(c, 3).toString()));
            r.put("history", new JSArray(AlarmStore.history(c).toString()));
        } catch (Exception ignored) { }
        r.put("ringing", RingService.isRinging());
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("maker", Build.MANUFACTURER);
        boolean channelOn = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel ch = nm == null ? null : nm.getNotificationChannel(RingService.RING_CHANNEL);
            channelOn = ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        r.put("channel", channelOn);
        call.resolve(r);
    }

    /** { which: battery | exact | app | notifications } opens the matching Android settings page */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Context c = getContext();
        String which = call.getString("which", "app");
        String pkg = c.getPackageName();
        Intent i;
        if ("battery".equals(which) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + pkg));
        } else if ("exact".equals(which) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + pkg));
        } else if ("notifications".equals(which) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (Exception e) {
            c.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }

    /* ---------- older ringtone channels (kept for cleaning up) ---------- */

    private NotificationManager manager() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }

    /** { id, name, description?, raw? (res/raw file name without extension) | uri?, vibrate?, alarm? } */
    @PluginMethod
    public void createChannel(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("A channel id is required");
            return;
        }
        String name = call.getString("name", "Reminders");
        String raw = call.getString("raw");
        String uri = call.getString("uri");
        boolean vibrate = Boolean.TRUE.equals(call.getBoolean("vibrate", true));
        boolean alarm = Boolean.TRUE.equals(call.getBoolean("alarm", true));

        Uri sound = null;
        if (raw != null && !raw.isEmpty()) {
            sound = Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + getContext().getPackageName() + "/raw/" + raw);
        } else if (uri != null && !uri.isEmpty()) {
            sound = Uri.parse(uri);
        }

        NotificationChannel channel = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(call.getString("description", "Water, medicine and bedtime reminders"));
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.enableVibration(vibrate);
        if (vibrate) {
            channel.setVibrationPattern(new long[] { 0, 600, 300, 600, 300, 600 });
        }
        if (sound != null) {
            AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(alarm ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
            channel.setSound(sound, attributes);
        } else {
            channel.setSound(null, null);
        }
        manager().createNotificationChannel(channel);
        call.resolve();
    }

    /** { id } */
    @PluginMethod
    public void deleteChannel(PluginCall call) {
        String id = call.getString("id");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && id != null) {
            manager().deleteNotificationChannel(id);
        }
        call.resolve();
    }

    /** resolves { ids: [...] } */
    @PluginMethod
    public void listChannels(PluginCall call) {
        JSArray ids = new JSArray();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            List<NotificationChannel> channels = manager().getNotificationChannels();
            for (NotificationChannel c : channels) {
                ids.put(c.getId());
            }
        }
        JSObject result = new JSObject();
        result.put("ids", ids);
        call.resolve(result);
    }

        /** { data (base64), name } saves "your own sound" inside the app and resolves { uri } */
    @PluginMethod
    public void saveSound(PluginCall call) {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("No sound was sent.");
            return;
        }
        String name = call.getString("name", "sound.wav").replaceAll("[^A-Za-z0-9 ._()-]", "_");
        try {
            File dir = new File(getContext().getFilesDir(), "sounds");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("no space");
            File f = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(f)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            JSObject result = new JSObject();
            result.put("uri", Uri.fromFile(f).toString());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not save the sound: " + e.getMessage());
        }
    }

    /** { uri } removes a sound this app saved earlier */
    @PluginMethod
    public void deleteSound(PluginCall call) {
        String uri = call.getString("uri");
        if (uri != null && !uri.isEmpty()) {
            try {
                Uri u = Uri.parse(uri);
                if ("file".equals(u.getScheme()) && u.getPath() != null) {
                    File f = new File(u.getPath());
                    if (f.getCanonicalPath().startsWith(getContext().getFilesDir().getCanonicalPath())) f.delete();
                } else {
                    getContext().getContentResolver().delete(u, null, null);   // saved by an older version
                }
            } catch (Exception e) {
                // already gone, or not ours: nothing to do
            }
        }
        call.resolve();
    }
}
