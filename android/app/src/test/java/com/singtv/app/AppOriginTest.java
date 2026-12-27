package com.singtv.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class AppOriginTest {
    @Test public void appUsesTheVerifiedOwnersHttpsOrigin() {
        assertTrue(AppOrigin.isAppPage("https://sidastuff.com/singtv-app/index.html"));
        assertTrue(AppOrigin.isAppPage("https://sidastuff.com:443/singtv-app/index.html#settings"));
        assertTrue(AppOrigin.isBundledAsset("https://sidastuff.com/singtv-app/assets/app.js"));
        assertTrue(AppOrigin.isBundledAsset("https://sidastuff.com/singtv-app/assets/style.css?v=1"));
    }

    @Test public void otherOriginsCannotServeTheApp() {
        for (String origin : new String[] { "http://sidastuff.com", "https://www.sidastuff.com",
                "https://sidastuff.com:444", "https://sidastuff.com.evil.example",
                "https://sidastuff.com@evil.example", "https://evil@sidastuff.com",
                "https://appassets.androidplatform.net" }) {
            assertFalse(origin, AppOrigin.isBundledAsset(origin + "/singtv-app/index.html"));
            assertFalse(origin, AppOrigin.isAppPage(origin + "/singtv-app/index.html"));
        }
    }

    @Test public void websitePagesCannotReplaceTheBundledDocument() {
        for (String path : new String[] { "/", "/index.html", "/assets/index.html",
                "/singtv-app-other/index.html", "/singtv-app/assets/app.js",
                "/singtv-app/origin-migration.html", "/singtv-app/index.html?redirect=1" }) {
            assertFalse(path, AppOrigin.isAppPage(AppOrigin.ORIGIN + path));
        }
    }

    @Test public void traversalAndMalformedPathsAreRejected() {
        for (String path : new String[] { "/singtv-app/../index.html",
                "/singtv-app/./index.html", "/singtv-app/%2e%2e/index.html",
                "/singtv-app/assets/%2e%2e/app.js", "/singtv-app/%5cindex.html" }) {
            assertFalse(path, AppOrigin.isBundledAsset(AppOrigin.ORIGIN + path));
        }
        assertFalse(AppOrigin.isBundledAsset("not a url"));
        assertFalse(AppOrigin.isBundledAsset(null));
    }
}
