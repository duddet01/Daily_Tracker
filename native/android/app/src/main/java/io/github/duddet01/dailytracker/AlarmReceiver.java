package io.github.duddet01.dailytracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

/** A reminder's time has come: start ringing (works with the app closed and the phone locked). */
public class AlarmReceiver extends BroadcastReceiver {

    // keeps the phone awake between this alarm and the ringing service taking over
    static PowerManager.WakeLock wake;

    static synchronized void holdWake(Context c) {
        PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
        if (pm == null) return;
        if (wake == null) {
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DailyTracker:ring");
            wake.setReferenceCounted(false);
        }
        wake.acquire(90_000);
    }

    static synchronized void releaseWake() {
        if (wake != null && wake.isHeld()) wake.release();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!AlarmStore.ACTION_ALARM.equals(intent.getAction())) return;
        int id = intent.getIntExtra("id", 0);
        JSONObject alarm = AlarmStore.find(context, id);
        if (alarm == null) Log.i("DTRing", "alarm " + id + " no longer set");
        else AlarmStore.log(context, "Rang: " + alarm.optString("title"));
        if (alarm == null) return;          // cancelled meanwhile
        AlarmStore.remove(context, id);     // it has fired: a restart must not ring it again
        holdWake(context);
        Intent ring = new Intent(context, RingService.class)
            .setAction(RingService.ACTION_RING)
            .putExtra("alarm", alarm.toString());
        try {
            ContextCompat.startForegroundService(context, ring);
        } catch (Exception e) {
            Log.w("DTRing", "ringing service refused", e);
            AlarmStore.log(context, "Android blocked the ringing, used a notification sound instead");
            // Android refused to start the ringing service from the background (for example when exact
            // alarms are switched off): fall back to a notification that plays the tone itself
            RingService.postFallback(context, alarm);
            releaseWake();
        }
    }
}
