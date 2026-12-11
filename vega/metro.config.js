/**
 * Metro configuration for the Sing TV Vega shell.
 * Extends the community default (@react-native/metro-config) — required for
 * `react-native build-vega`, which refuses to run without it.
 */
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro-config
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
