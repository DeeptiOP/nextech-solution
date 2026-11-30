# NextTech FieldApp — source audit and implementation report

## Requested behavior
- Work-session tracking: start after a successful employee attendance mark.
- Requested location update interval: 60 seconds.
- Location history: enabled.
- Owner: view employee latest locations and recent location history.

## Changes made in this source package
1. Changed the fused-location request interval from 20 minutes to 60 seconds.
2. Kept location updates in an Android location foreground service with a persistent notification.
3. Starts the existing location service after the Firestore attendance transaction commits successfully for `head` and `technician` roles. Existing runtime location and notification permission flows are reused.
4. Keeps the latest fix in `employeeLocations/{Firebase UID}` for the live owner map.
5. Appends each accepted fix to `locationHistory/{Firebase UID}/records/{recordId}` with coordinates, accuracy, captured time, server upload time, job ID and work-session ID. The deterministic record ID makes an identical fix retry idempotent.
6. Added Firestore starter rules for own-UID history creation, owner/employee reads and idempotent retries that cannot change captured location fields.
7. Added an Owner action to view the 50 most recent history points for an employee from the new path.
8. The native service reports separate GPS, latest-write, history-write and network states; success is shown only after the relevant Firestore task succeeds.
9. Updated the employee GPS screen and replaced the inaccurate prototype notice in Android mode while retaining the browser-mode warning.

## Audit findings and production blockers

### Android tracking lifecycle
- The project already had a location foreground service, runtime permission handling, a persistent notification and an Owner map activity.
- The app targets SDK 35 and declares `FOREGROUND_SERVICE_LOCATION` and `foregroundServiceType="location"`.
- There is no `ACCESS_BACKGROUND_LOCATION` permission and no automatic service recovery after process/device restart. The current foreground-service approach is valid only when started from an allowed visible-app flow; do not claim uninterrupted tracking after force-stop, reboot or OEM battery termination.
- The current attendance model records one `Present` document per employee per date. It has no check-out timestamp or shift schedule. In this implementation, tracking starts after successful attendance and stops when the employee stops sharing or logs out. It does not yet auto-stop at a configured shift end.
- Android may batch/defer GPS updates because of device settings, permissions, GPS signal, battery saver and manufacturer policy. A 60-second request is not a guarantee of one cloud write every exact 60 seconds.

### Firebase / security
- `app/google-services.json` includes the Firebase project `nextech-solution` and an Android client matching `com.nexttech.fieldapp`; it also contains a second client registration. Confirm the intended project and app registration in Firebase Console before production deployment.
- Firestore and Storage rule files are starter files, not proof of currently deployed rules. Review and merge the updated Firestore rules with the actual deployed rules; do not overwrite production rules blindly.
- The new history rule is immutable except for the upload timestamp on an idempotent retry, but the entire rule set still needs Firebase Emulator Suite tests for Owner, active employee, inactive employee and unrelated employee access.
- Storage rules must also be deployed and tested for assigned-employee and Owner photo access.
- Add Firebase App Check (Play Integrity for Android) and monitor rejected/abusive requests before public rollout.
- Location history grows continuously: at a 60-second cadence an 8-hour shift can create about 480 points per employee/day. Define retention, export and deletion policy and monitor Firestore costs.

### Existing application scope
- The README and source indicate some modules still use browser-local demo storage rather than shared Firestore data. These modules must be identified and migrated/validated before representing the entire app as production-ready.
- Maps requires a restricted Maps SDK for Android key supplied through `MAPS_API_KEY`; no key is embedded in this package.
- Release signing, Play Integrity/App Check, crash reporting, device testing and production Firebase rule deployment are not completed by this source-only patch.

## Validation performed here
- JavaScript syntax check (`node --check app/src/main/assets/www/gps.js`): passed.
- `app/google-services.json` JSON parse: passed.
- `AndroidManifest.xml` XML parse: passed.
- Gradle `assembleDebug`: passed after the GPS/history changes.
- JavaScript syntax check (`node --check app/src/main/assets/www/gps.js`): passed.
- No physical Android device, emulator, live Firebase project or deployed rules was available for end-to-end verification. The exact exception from the reported device cannot be recovered from the screenshot; the original service only logged a generic failure message. The updated APK logs the Firestore code, exception class, category and message.

## Required release gates
1. Open the project in Android Studio with Gradle 9.6.0, JDK 17-compatible Android Gradle tooling and Android SDK 35 installed; run `assembleDebug` and `test`.
2. Add a restricted Maps API key locally; do not commit `local.properties`.
3. Verify Firebase project ID, package registration, phone-auth provider, Firestore database and Storage bucket.
4. Run Firestore/Storage Emulator Suite rule tests for every role and denial case.
5. Test on real Android 13–16 devices: attendance check-in, permission denial/regrant, notification denial, screen lock, app swiping, force-stop, reboot, GPS off, poor network, battery saver and logout.
6. Add explicit shift-end/check-out behavior if tracking must stop automatically at the end of working hours.
7. Decide retention period and access audit policy for location history; secure owner access and test history export/deletion.
8. Configure a production signing key, versioning, Play Integrity/App Check, crash reporting and staged rollout. Do not ship the debug APK.

## Important
This package contains source changes and a documented audit. It is not certified fail-proof or production-ready until the release gates above pass against the actual Firebase project and supported Android devices.
