# Next Tech Solution - Android Field App

This Android Studio project packages the supplied `NextTech_Redesigned.html` demo into a WebView so it runs as an Android app, with local HTML assets, Android file picker support, and WebView geolocation permission handling.

## Open and run
1. Install Android Studio (stable) and a JDK compatible with its bundled Gradle.
2. Extract this ZIP.
3. Android Studio → **Open** → choose this folder (`NextTech_FieldApp_Android`).
4. Let Gradle sync finish. If prompted to install SDK 35, accept.
5. Create/start an Android emulator or connect a phone with USB debugging enabled.
6. Press **Run ▶**.

## Included
- `app/src/main/assets/www/index.html` – original supplied demo page
- Kotlin `MainActivity` – WebView, browser link handling, file picker, geolocation permission prompts
- Android manifest, app theme, Gradle configuration
- Firebase setup notes and example security rules
- Separate owner and employee dashboard home screens and role-specific bottom navigation

The owner dashboard now summarizes Firebase-backed employees, attendance, and jobs, with attendance and job analytics. Finance figures remain unavailable until expense, purchase, and salary collections are implemented; the dashboard labels those values instead of showing sample data. Other modules that still use browser-local demo storage are not yet shared production data.

## Firebase and job-completion photos
The app uses Firebase Authentication and Firestore for its implemented workflows. Employee completion photos are uploaded to private Firebase Storage paths under `job-completions/{jobId}/{attemptId}/`; the job and attempt documents store each private path with basic image metadata (filename, content type, and size).

Firebase Authentication sessions are restored when the app opens, so employees stay signed in across app restarts until they log out. Accounts that are missing or marked inactive in Firestore are still signed out.

Review `FIRESTORE_RULES_STARTER.txt` and `FIREBASE_STORAGE_RULES_STARTER.txt` together before deploying rules. They are local starters and are not published automatically. Photo uploads and viewing will be denied until appropriate rules are deployed to the configured Firebase project. Test Owner and assigned-employee access, along with unrelated-employee denial, before production. Other original demo features may still use browser storage and should be assessed separately before relying on them for shared production data.

## Employee GPS sharing
GPS sharing starts after a successful employee attendance mark (after required runtime permissions are granted). An Android foreground service requests high-accuracy updates on a 60-second interval. The latest fix is written to `employeeLocations/{Firebase UID}`; history records are written to `locationHistory/{Firebase UID}/records/{recordId}` with the GPS capture time, Firebase upload time, job ID, and work-session ID. The stable record ID makes retries idempotent. Firestore's Android offline persistence queues writes while disconnected; the UI and notification show upload success only after Firebase acknowledges a write. The GPS screen displays the acquired coordinates and separate latest/history sync states. Employees can stop sharing from the screen or notification; the app currently has no separate checkout/shift-end workflow.

The Owner can open Employee Locations to view authorized employees' latest fixes and assigned job site/address, and open the 50 most recent points under the new history path. Latest employee locations update through a Firestore real-time listener. Existing job records contain site/address text but no job coordinates, and employee profiles do not currently provide profile-photo URLs, so the map cannot show job-coordinate comparisons or employee photos.

### Maps and Firebase setup
1. In the Google Cloud project associated with Firebase, enable **Maps SDK for Android** and create an API key.
2. Restrict the key to Android apps using package name `com.nexttech.fieldapp` and the SHA-1 signing-certificate fingerprints for the build you will install. Restrict its API access to Maps SDK for Android.
3. Add `MAPS_API_KEY=your_restricted_key` to the root `local.properties` file (or set the `MAPS_API_KEY` environment variable). Do not commit the key. Without it, employee location records still appear in the Owner list, but the map is replaced with setup guidance.
4. Review and merge the `employeeLocations/{userId}` and `locationHistory/{userId}/records/{recordId}` rules from `FIRESTORE_RULES_STARTER.txt` into the rules for the existing Firebase project. Do not replace deployed rules blindly: the starter also contains rules for other app workflows. Publish only after reviewing the complete merged rules. Employees can write only under their own UID; active Owners can read locations and history.
5. Download the Android app's `google-services.json` from Firebase Console and place it at `app/google-services.json`; this credential-bearing project config is intentionally excluded from Git. Configure `MAPS_API_KEY` locally as described above.
6. Build and install with `.\gradlew.bat assembleDebug`. The APK is written to `app\build\outputs\apk\debug\app-debug.apk`. Confirm the Firebase config belongs to the intended project, deploy reviewed Firestore rules, configure the Maps key, then test on Android with an employee and Owner account. Do not use the debug APK as a production-signed release.

The build was verified locally, but GPS acquisition, Firebase rule enforcement, Maps rendering, and background behavior have not been tested on a physical device or against deployed rules. Android may defer location updates due to battery management; the foreground notification remains visible while sharing is active. No `ACCESS_BACKGROUND_LOCATION` permission or automatic tracking restart is currently implemented. Android may defer updates under battery restrictions, and a killed process/device restart requires additional recovery work before this can be considered production-complete.
