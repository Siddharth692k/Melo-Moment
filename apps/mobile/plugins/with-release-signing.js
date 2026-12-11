// Expo config plugin: sign release builds with the Melo Moment upload key when one is set up.
//
// The android/ folder is generated (expo prebuild), so this re-applies the change every time.
//
// Set-up (see RUNNING.md › "Google Play"):
//   apps/mobile/keystore.properties   (git-ignored)
//     storeFile=keys/melo-upload.jks    path relative to apps/mobile
//     keyAlias=melo-upload
//     storePassword=...                 or env MELO_UPLOAD_STORE_PASSWORD
//     keyPassword=...                   or env MELO_UPLOAD_KEY_PASSWORD
//
// Without that file, release builds keep the debug key: fine for an APK you sideload,
// not accepted by Google Play (the Play build script refuses to run without the key).

const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// melo-release-signing';

const LOADER = `${MARK}
def meloKeystoreFile = new File(rootProject.projectDir.parentFile, 'keystore.properties')
def meloKeystore = new Properties()
if (meloKeystoreFile.exists()) { meloKeystoreFile.withInputStream { meloKeystore.load(it) } }
def meloSecret = { String key, String env -> System.getenv(env) ?: meloKeystore.getProperty(key) }
`;

const RELEASE_CONFIG = `
        release {
            if (meloKeystoreFile.exists()) {
                storeFile new File(rootProject.projectDir.parentFile, meloKeystore.getProperty('storeFile'))
                keyAlias meloKeystore.getProperty('keyAlias')
                storePassword meloSecret('storePassword', 'MELO_UPLOAD_STORE_PASSWORD')
                keyPassword meloSecret('keyPassword', 'MELO_UPLOAD_KEY_PASSWORD')
            }
        }`;

function apply(gradle) {
  if (gradle.includes(MARK)) return gradle;

  // 1. Read keystore.properties before the android { } block.
  gradle = gradle.replace(/^android \{/m, `${LOADER}\nandroid {`);

  // 2. Add a release signing config next to the debug one.
  gradle = gradle.replace(/(signingConfigs \{\s*debug \{[^}]*\})/, `$1${RELEASE_CONFIG}`);

  // 3. Release builds use it when the key is set up, the debug key otherwise.
  gradle = gradle.replace(
    /(release \{\s*(?:\/\/[^\n]*\n\s*)*)signingConfig signingConfigs\.debug/,
    '$1signingConfig meloKeystoreFile.exists() ? signingConfigs.release : signingConfigs.debug',
  );

  if (!gradle.includes('signingConfigs.release : signingConfigs.debug')) {
    throw new Error('with-release-signing: the generated build.gradle changed shape; update the plugin.');
  }
  return gradle;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = apply(c.modResults.contents);
    return c;
  });
};
