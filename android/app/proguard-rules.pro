# Keep the JS bridge method reachable from WebView JavaScript.
-keepclassmembers class com.singtv.app.MainActivity$ShellBridge {
    public *;
}
