package io.github.duddet01.dailytracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The reminders Android should ring, kept on the phone so they survive the app being closed,
 * a restart of the phone, or an app update.
 *
 * Each alarm is { id, at (ms), title, body, kind: med|water|other, tab, keys[], day, test?, clock? }.
 * The ring settings are { sound, raw?, uri?, seconds, vibrate }.
 * Answers given from a notification while the app is closed (Taken, Log 250 ml, Snooze, open)
 * wait in a queue until the app is next opened.
 */
final class AlarmStore {
    private static final String PREFS = "dt_alarms";
    private static final String K_ALARMS = "alarms";
    private static final String K_RING = "ring";
    private static final String K_ACTIONS = "actions";
    private static final String K_LOG = "log";
    static final String ACTION_ALARM = "io.github.duddet01.dailytracker.ALARM";

    private AlarmStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /* ---------- storage ---------- */

    static synchronized JSONArray alarms(Context c) {
        try {
            return new JSONArray(prefs(c).getString(K_ALARMS, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static synchronized void saveAlarms(Context c, JSONArray list) {
        prefs(c).edit().putString(K_ALARMS, list.toString()).commit();
    }

    static synchronized JSONObject ring(Context c) {
        try {
            return new JSONObject(prefs(c).getString(K_RING, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    static synchronized void setRing(Context c, JSONObject ring) {
        prefs(c).edit().putString(K_RING, ring.toString()).commit();
    }

    static synchronized JSONObject find(Context c, int id) {
        JSONArray list = alarms(c);
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && a.optInt("id") == id) return a;
        }
        return null;
    }

    static synchronized void remove(Context c, int id) {
        JSONArray list = alarms(c), out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a != null && a.optInt("id") != id) out.put(a);
        }
        saveAlarms(c, out);
    }

    /* ---------- a short history, shown in the app's Reminder check ---------- */

    /** Keeps the last 30 events: reminders set, rung, answered, or refused by Android. */
    static synchronized void log(Context c, String what) {
        Log.i("DTRing", what);
        try {
            JSONArray old = new JSONArray(prefs(c).getString(K_LOG, "[]")), out = new JSONArray();
            int end = old.length();
            // "Set N reminders" happens on every change: keep only the latest one in a row
            JSONObject last = end > 0 ? old.optJSONObject(end - 1) : null;
            if (what.startsWith("Set ") && last != null && last.optString("m").startsWith("Set ")) end--;
            for (int i = Math.max(0, end - 29); i < end; i++) out.put(old.get(i));
            out.put(new JSONObject().put("t", System.currentTimeMillis()).put("m", what));
            prefs(c).edit().putString(K_LOG, out.toString()).apply();
        } catch (JSONException ignored) {
            prefs(c).edit().putString(K_LOG, "[]").apply();
        }
    }

    static synchronized JSONArray history(Context c) {
        try {
            return new JSONArray(prefs(c).getString(K_LOG, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** The next few reminders, soonest first. */
    static synchronized JSONArray next(Context c, int n) {
        JSONArray list = alarms(c);
        java.util.List<JSONObject> all = new java.util.ArrayList<>();
        for (int i = 0; i < list.length(); i++) if (list.optJSONObject(i) != null) all.add(list.optJSONObject(i));
        java.util.Collections.sort(all, (a, b) -> Long.compare(a.optLong("at"), b.optLong("at")));
        JSONArray out = new JSONArray();
        for (int i = 0; i < Math.min(n, all.size()); i++) {
            JSONObject a = all.get(i);
            try {
                out.put(new JSONObject().put("at", a.optLong("at")).put("title", a.optString("title")).put("kind", a.optString("kind")));
            } catch (JSONException ignored) { }
        }
        return out;
    }

    /* ---------- answers waiting for the app ---------- */

    static synchronized void pushAction(Context c, JSONObject action) {
        try {
            JSONArray q = new JSONArray(prefs(c).getString(K_ACTIONS, "[]"));
            q.put(action);
            prefs(c).edit().putString(K_ACTIONS, q.toString()).commit();
        } catch (JSONException e) {
            // a broken queue is replaced by this one action
            prefs(c).edit().putString(K_ACTIONS, new JSONArray().put(action).toString()).commit();
        }
    }

    static synchronized JSONArray takeActions(Context c) {
        JSONArray q;
        try {
            q = new JSONArray(prefs(c).getString(K_ACTIONS, "[]"));
        } catch (JSONException e) {
            q = new JSONArray();
        }
        prefs(c).edit().putString(K_ACTIONS, "[]").commit();
        return q;
    }

    /* ---------- scheduling ---------- */

    /** Replaces every scheduled reminder with this list. */
    static synchronized void replaceAll(Context c, JSONArray next) {

        JSONArray old = alarms(c);
        for (int i = 0; i < old.length(); i++) {
            JSONObject a = old.optJSONObject(i);
            if (a != null) cancelTimer(c, a.optInt("id"));
        }
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < next.length(); i++) {
            JSONObject a = next.optJSONObject(i);
            if (a == null || a.optLong("at") < now - 60000) continue;
            kept.put(a);
            setTimer(c, a);
        }
        saveAlarms(c, kept);
        log(c, "Set " + kept.length() + " reminders" + (canExact(c) ? "" : " (exact timing is off)"));
    }

    /** Adds one reminder (a test, or a snooze) without touching the others. */
    static synchronized void add(Context c, JSONObject a) {
        remove(c, a.optInt("id"));
        JSONArray list = alarms(c);
        list.put(a);
        saveAlarms(c, list);
        setTimer(c, a);
    }

    /** After a restart, an app update or a clock change: set every future reminder again. */
    static synchronized void rescheduleAll(Context c) {
        replaceAll(c, alarms(c));
    }

    /** "Taken" from a notification: the 30-minute follow-up for the same doses is no longer needed. */
    static synchronized void cancelFollowUps(Context c, JSONObject taken) {
        JSONArray keys = taken.optJSONArray("keys");
        String day = taken.optString("day", "");
        if (keys == null || keys.length() == 0) return;
        JSONArray list = alarms(c), out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject a = list.optJSONObject(i);
            if (a == null) continue;
            boolean same = "med".equals(a.optString("kind")) && day.equals(a.optString("day")) && overlaps(keys, a.optJSONArray("keys"));
            if (same) cancelTimer(c, a.optInt("id"));
            else out.put(a);
        }
        saveAlarms(c, out);
    }

    private static boolean overlaps(JSONArray a, JSONArray b) {
        if (a == null || b == null) return false;
        for (int i = 0; i < a.length(); i++)
            for (int j = 0; j < b.length(); j++)
                if (a.optString(i).equals(b.optString(j))) return true;
        return false;
    }

    static boolean canExact(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static PendingIntent timerIntent(Context c, int id, int extraFlags) {
        Intent i = new Intent(c, AlarmReceiver.class)
            .setAction(ACTION_ALARM)
            .setData(Uri.parse("dailytracker://alarm/" + id))
            .putExtra("id", id);
        return PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_IMMUTABLE | extraFlags);
    }

    private static void setTimer(Context c, JSONObject a) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        int id = a.optInt("id");
        long at = Math.max(a.optLong("at"), System.currentTimeMillis() + 1000);
        PendingIntent pi = timerIntent(c, id, PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (canExact(c)) {
                if (a.optBoolean("clock")) {
                    // an alarm-clock alarm: the most dependable kind (it also shows the alarm icon)
                    Intent show = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN);
                    PendingIntent showPi = PendingIntent.getActivity(c, 0, show, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
                    am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, showPi), pi);
                } else {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                }
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    private static void cancelTimer(Context c, int id) {
        PendingIntent pi = timerIntent(c, id, PendingIntent.FLAG_NO_CREATE);
        if (pi == null) return;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(pi);
        pi.cancel();
    }
}
