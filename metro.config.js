const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Ensure platform-specific extensions resolve in the right order
config.resolver.sourceExts = [
  "mjs",
  "cjs",
  "js",
  "jsx",
  "ts",
  "tsx",
  "json",
];

module.exports = config;
