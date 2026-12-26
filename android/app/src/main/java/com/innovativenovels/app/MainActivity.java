package com.innovativenovels.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugins must be registered before the bridge is created.
        registerPlugin(LocalFileExportPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
