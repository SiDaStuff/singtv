package com.singtv.app;

import java.net.URI;
import java.net.URISyntaxException;

/** The owner's HTTPS origin, with one path reserved for APK assets. */
final class AppOrigin {
    static final String HOST = "sidastuff.com";
    static final String ASSET_PATH = "/singtv-app/";
    static final String ORIGIN = "https://" + HOST;
    static final String START_URL = ORIGIN + ASSET_PATH + "index.html";
    static final String MIGRATION_URL = ORIGIN + ASSET_PATH + "origin-migration.html";
    static final String LEGACY_MIGRATION_URL =
            "https://appassets.androidplatform.net/assets/singtv-origin-migration.html";

    private AppOrigin() {}

    static boolean isBundledAsset(String url) {
        try {
            URI uri = new URI(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || !HOST.equalsIgnoreCase(uri.getHost())
                    || (uri.getPort() != -1 && uri.getPort() != 443) || uri.getUserInfo() != null) return false;
            String path = uri.getPath();
            if (path == null || !path.startsWith(ASSET_PATH) || path.indexOf('\\') >= 0) return false;
            for (String segment : path.split("/")) {
                if (".".equals(segment) || "..".equals(segment)) return false;
            }
            return true;
        } catch (URISyntaxException | NullPointerException e) {
            return false;
        }
    }

    static boolean isAppPage(String url) {
        if (!isBundledAsset(url)) return false;
        try {
            URI uri = new URI(url);
            return (ASSET_PATH + "index.html").equals(uri.getPath()) && uri.getRawQuery() == null;
        } catch (URISyntaxException e) {
            return false;
        }
    }
}
