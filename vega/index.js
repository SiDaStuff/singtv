/**
 * Sing TV — Vega OS entry point.
 * Registers the RN shell that hosts the web frontend in a Vega WebView.
 */
import { AppRegistry } from "react-native";
import App from "./src/App";

AppRegistry.registerComponent("singtv", () => App);
