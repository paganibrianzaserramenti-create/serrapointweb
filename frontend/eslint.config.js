// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Testi in italiano: gli apostrofi nel JSX sono voluti e sicuri in React Native
    rules: { 'react/no-unescaped-entities': 'off' },
  },
]);
