package com.manyusitech.systemoptima;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Primary Trusted Web Activity launcher for SYSTEMOPTIMA.
 * Enforces HTTPS-only navigation locked to the verified platform origin,
 * preventing arbitrary intent URL redirection.
 */
public class SystemOptimaTwaActivity extends LauncherActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
    }

    @Override
    protected Uri getLaunchingUrl() {
        Intent intent = getIntent();
        Uri defaultUri = Uri.parse(BuildConfig.TRUSTED_APP_URL);
        if (intent != null && intent.getData() != null) {
            Uri incoming = intent.getData();
            String scheme = incoming.getScheme();
            String host = incoming.getHost();
            if ("https".equalsIgnoreCase(scheme)
                    && host != null
                    && host.equalsIgnoreCase(BuildConfig.TRUSTED_APP_HOST)) {
                return incoming;
            }
        }
        return defaultUri;
    }
}
