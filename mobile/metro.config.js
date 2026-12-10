// Expo's Metro config with Uniwind (Tailwind v4) for HeroUI Native (ADR-0017). Uniwind must stay the outermost wrapper.
const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');

module.exports = withUniwindConfig(getDefaultConfig(__dirname), {
  cssEntryFile: './src/global.css',
  dtsFile: './src/uniwind-types.d.ts',
});
