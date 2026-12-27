# SYSTEMOPTIMA Android Wrapper (Trusted Web Activity)

- **Package ID**: `com.manyusitech.systemoptima`
- **Architecture**: Trusted Web Activity (`com.google.androidbrowserhelper:androidbrowserhelper:2.5.0`)
- **Minimum Android**: API 23 (Android 6.0)
- **Target / Compile SDK**: API 35 (Android 15)
- **Versioning**: `versionCode 1`, `versionName "1.0.0"`

## Prerequisites (Host Build Machine)

Android binaries cannot be compiled inside lightweight Node-only CI/sandbox containers without a JDK and Android SDK. Build on a workstation or CI runner equipped with:
- JDK 17
- Android SDK (`platforms;android-35`, `build-tools;35.0.0`)
- Gradle 8.9 (or Android Studio Ladybug+)

## Generate Upload Keystore (Once, Outside Git)

```bash
keytool -genkeypair -v \
  -keystore ~/systemoptima-upload.jks \
  -alias systemoptima-release \
  -keyalg RSA -keysize 2048 -validity 10000
```

Extract the SHA-256 signing fingerprint (required for `/.well-known/assetlinks.json`):

```bash
keytool -list -v -keystore ~/systemoptima-upload.jks -alias systemoptima-release | grep SHA256
```

Set `ANDROID_SHA256_FINGERPRINTS` on the SYSTEMOPTIMA server environment to that `AA:BB:...` SHA-256 value (or Play App Signing certificate SHA-256 when using Google Play App Signing) so Digital Asset Links verification removes the browser URL bar inside the TWA.

## Build Commands

### Debug APK (Verification / Testing)
```bash
gradle assembleDebug -PSYSTEMOPTIMA_APP_URL=https://ais-pre-ebo6xugsdg26oev7briecy-367840399508.europe-west1.run.app
```
Output: `android/app/build/outputs/apk/debug/app-debug.apk`

### Signed Release APK (Direct Sideload / Server Distribution)
Create `android/keystore.properties` from `android/keystore.properties.example` (or export `KEYSTORE_FILE`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`), then run:

```bash
gradle assembleRelease -PSYSTEMOPTIMA_APP_URL=https://ais-pre-ebo6xugsdg26oev7briecy-367840399508.europe-west1.run.app
```
Output: `android/app/build/outputs/apk/release/app-release.apk`

Copy the verified release APK to `android/releases/systemoptima-release.apk` (or set `ANDROID_APK_PATH`) on the web server to automatically enable the in-app APK download card with SHA-256 verification.

### Signed Release AAB (Google Play Store)
```bash
gradle bundleRelease -PSYSTEMOPTIMA_APP_URL=https://ais-pre-ebo6xugsdg26oev7briecy-367840399508.europe-west1.run.app
```
Output: `android/app/build/outputs/bundle/release/app-release.aab`
