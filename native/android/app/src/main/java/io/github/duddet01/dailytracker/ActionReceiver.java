package io.github.duddet01.dailytracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/**
 * The buttons on a reminder notification. They work without opening the app: the answer is
 * saved on the phone and applied to your log the next time the app is open (straight away if it
 * already is).
 */
public class ActionReceiver extends BroadcastReceiver {
    static final String PREFIX = "io.github.duddet01.dailytracker.ACT_";
    static final String TAKEN = "taken", WATER = "water", SNOOZE = "snooze", SILENCE = "silence", DISMISS = "dismiss";
    private static final long SNOOZE_MS = 10 * 60 * 1000L;

    @Override
    public void onReceive(Context context, Intent intent) {
        String act = intent.getStringExtra("act");
        JSONObject a;
        try {
            a = new JSONObject(intent.getStringExtra("alarm"));
        } catch (Exception e) {
            return;
        }
        int id = a.optInt("id");
        long now = System.currentTimeMillis();
        try {
            if (TAKEN.equals(act)) {
                RingService.stopRinging(context, id, true);
                AlarmStore.cancelFollowUps(context, a);
                AlarmStore.pushAction(context, new JSONObject()
                    .put("type", "taken").put("keys", a.optJSONArray("keys")).put("day", a.optString("day")).put("t", now));
            } else if (WATER.equals(act)) {
                RingService.stopRinging(context, id, true);
                AlarmStore.pushAction(context, new JSONObject().put("type", "water").put("ml", 250).put("t", now));
            } else if (SNOOZE.equals(act)) {
                RingService.stopRinging(context, id, true);
                long at = now + SNOOZE_MS;
                JSONObject again = new JSONObject(a.toString())
                    .put("id", (int) ((at / 1000) % 1_000_000_000L) + 1_000_000_000)
                    .put("at", at)
                    .put("clock", false);
                AlarmStore.add(context, again);
                AlarmStore.pushAction(context, new JSONObject()
                    .put("type", "snooze").put("at", at).put("title", a.optString("title")).put("body", a.optString("body"))
                    .put("tab", a.optString("tab")).put("keys", a.optJSONArray("keys")).put("day", a.optString("day")));
            } else if (SILENCE.equals(act)) {
                RingService.stopRinging(context, id, false);
            } else if (DISMISS.equals(act)) {
                RingService.stopRinging(context, id, true);
                return;
            }
        } catch (Exception e) {
            return;
        }
        String label = TAKEN.equals(act) ? "Taken" : WATER.equals(act) ? "Log 250 ml" : SNOOZE.equals(act) ? "Snooze" : "Stop";
        AlarmStore.log(context, "You tapped " + label + ": " + a.optString("title"));
        RingtonePlugin.emitActions();
    }
}
