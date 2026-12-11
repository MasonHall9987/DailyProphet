const { withAndroidManifest } = require('expo/config-plugins');

const HOME = 'android.intent.category.HOME';

/**
 * Kiosk manifest changes for MainActivity:
 * - it also answers to the HOME intent, so it can be the tablet's home screen (Android then
 *   starts it at boot and whenever Home is pressed);
 * - lockTaskMode="if_whitelisted" pins it the moment it starts when the app is the device
 *   owner, before any JavaScript has run (a no-op on a tablet that isn't set up as a kiosk).
 */
module.exports = function withKiosk(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const main = app?.activity?.find((a) => a.$['android:name'] === '.MainActivity');
    if (!main) throw new Error('withKiosk: MainActivity not found in the manifest');

    main.$['android:lockTaskMode'] = 'if_whitelisted';
    main['intent-filter'] ??= [];
    const hasHome = main['intent-filter'].some((f) => f.category?.some((c) => c.$['android:name'] === HOME));
    if (!hasHome) {
      main['intent-filter'].push({
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': HOME } }, { $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      });
    }
    return cfg;
  });
};
