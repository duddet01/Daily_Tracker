package io.github.duddet01.dailytracker;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // the app's own plugin (ringtone channels and "your own sound"); must be registered before super.onCreate
        registerPlugin(RingtonePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
