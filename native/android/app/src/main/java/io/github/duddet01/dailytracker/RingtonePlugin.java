package io.github.duddet01.dailytracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.util.List;

/**
 * Ringtone channels for Daily Tracker reminders.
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

    /** { data (base64), name, mime } resolves { uri } */
    @PluginMethod
    public void saveSound(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Your own sound needs Android 10 or newer.");
            return;
        }
        String data = call.getString("data");
        if (data == null || data.isEmpty()) {
            call.reject("No sound was sent.");
            return;
        }
        String name = call.getString("name", "Daily Tracker sound");
        String mime = call.getString("mime", "audio/wav");
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_NOTIFICATIONS + "/Daily Tracker");
            values.put(MediaStore.Audio.AudioColumns.IS_NOTIFICATION, 1);
            values.put(MediaStore.Audio.AudioColumns.IS_MUSIC, 0);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            Uri item = resolver.insert(collection, values);
            if (item == null) {
                call.reject("Could not save the sound on this phone.");
                return;
            }
            OutputStream out = resolver.openOutputStream(item);
            if (out == null) {
                call.reject("Could not write the sound on this phone.");
                return;
            }
            try {
                out.write(bytes);
            } finally {
                out.close();
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(item, done, null, null);
            JSObject result = new JSObject();
            result.put("uri", item.toString());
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
                getContext().getContentResolver().delete(Uri.parse(uri), null, null);
            } catch (Exception e) {
                // already gone, or not ours: nothing to do
            }
        }
        call.resolve();
    }
}
