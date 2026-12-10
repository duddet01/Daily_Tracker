package io.github.duddet01.dailytracker;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    static final String ACTION_OPEN = "io.github.duddet01.dailytracker.OPEN";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // the app's own plugin (ringing reminders, "your own sound"); must be registered before super.onCreate
        registerPlugin(RingtonePlugin.class);
        super.onCreate(savedInstanceState);
        openedFromReminder(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openedFromReminder(intent);
    }

    /** Tapping a reminder: stop the ringing and tell the app which page to show. */
    private void openedFromReminder(Intent intent) {
        if (intent == null || !ACTION_OPEN.equals(intent.getAction())) return;
        try {
            JSONObject a = new JSONObject(intent.getStringExtra("alarm"));
            RingService.stopRinging(this, a.optInt("id"), true);
            AlarmStore.pushAction(this, new JSONObject()
                .put("type", "open").put("tab", a.optString("tab")).put("test", a.optBoolean("test")));
            RingtonePlugin.emitActions();
        } catch (Exception ignored) {
            // not a reminder we know: just open the app
        }
        intent.setAction(Intent.ACTION_MAIN);   // don't repeat this when the activity is recreated
    }
}
