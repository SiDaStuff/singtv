/**
 * Vega OS shell for Sing TV.
 *
 * A thin React Native (Vega) app that hosts the existing web frontend in the
 * Vega WebView. The production web build (../dist, produced by `npm run
 * build`) is copied into vega/assets/ before packaging; the WebView loads it
 * via the default package asset path `file:///pkg/assets/index.html`.
 *
 * Key delivery on Vega (per the WebView component reference):
 * - D-pad arrows (keyCodes 37-40) and Enter (13) are delivered to web content
 *   by default — Vega's WebView spatial navigation forwards them, and our web
 *   app calls preventDefault where it handles them itself.
 * - Back (keyCode 27) reaches web content only with allowSystemKeyEvents.
 *   Note the doc caveat: the WebView *always consumes* the Back event once
 *   this prop is true (even if our JS ignores it) — our overlay-first-exit
 *   logic runs entirely in web JS, so that is what we want. Only one WebView
 *   is created, so the "last created instance" caveat is moot.
 * - mediaPlaybackRequiresUserAction defaults to true on Vega; the keepfast
 *   embed needs programmatic autoplay, so it is set to false.
 *
 * Fullscreen: no native flag exists or is needed — the player iframe fills
 * the viewport and the page never uses the fullscreen API.
 */
import React from "react";
import { SafeAreaView, StyleSheet } from "react-native";
import { WebView } from "@amazon-devices/webview";

export default function App() {
  return (
    <SafeAreaView style={styles.container}>
      <WebView
        source={{ uri: "file:///pkg/assets/index.html" }}
        style={styles.webview}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        allowsDefaultMediaControl={true}
        mediaPlaybackRequiresUserAction={false}
        hasTVPreferredFocus={true}
        allowSystemKeyEvents={true}
        backgroundColor="#0b1018"
        onMessage={(_event) => {
          // Reserved: the web frontend currently needs no shell callbacks.
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0b1018",
  },
  webview: {
    flex: 1,
    backgroundColor: "#0b1018",
  },
});
