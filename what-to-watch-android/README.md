# What Should I Watch? for Android

The same screens as the website and the iPhone app (`../public`), shipped inside the app with Capacitor 8.
Android 7 (API 24) and up, targets Android 16 (API 36).

    npm ci
    npm run sync                       # public/ -> www/ -> the Android project
    cd android && ./gradlew assembleDebug bundleRelease

The release bundle is **unsigned**. No signing key is in the repo.

- `android/app/src/main/java/.../NativeStore.java`: the list's file, the share sheet, saving a backup file.
- `../public/lib/android.js`: the back button and the Android wording.
- Backup: Android's own backup takes `wtw-list.json` and nothing else (no sign-in token, no pasted keys).
- Shared title links (`/t/movie/807`): the app accepts them. For Android to open them in the app on its own, the site
  must also serve `public/.well-known/assetlinks.json` with the release signing key's SHA-256, which doesn't exist yet.
- `npm run ui` drives a running emulator (`APK=path/to/app-debug.apk`) and writes `ui-shots/`.
- `scripts/make-icons.py` remakes the icons from the iPhone app's icon.

Build and test on GitHub: **Actions > What to Watch Android app > Run workflow** (shows once the file is on `main`).
