package com.nexttech.fieldapp

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseNetworkException
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import com.google.firebase.firestore.SetOptions
import java.nio.charset.StandardCharsets
import java.util.Date
import java.util.UUID

class LocationTrackingService : Service() {

    companion object {
        const val ACTION_START = "com.nexttech.fieldapp.location.START"
        const val ACTION_STOP = "com.nexttech.fieldapp.location.STOP"
        const val ACTION_GPS_STATUS = "com.nexttech.fieldapp.location.GPS_STATUS"
        const val EXTRA_GPS_STATUS = "gpsStatus"
        const val EXTRA_NETWORK_STATUS = "networkStatus"
        const val EXTRA_EMPLOYEE_NAME = "employeeName"
        const val EXTRA_EMPLOYEE_PHONE = "employeePhone"
        const val EXTRA_JOB_ID = "jobId"
        const val EXTRA_ATTENDANCE_DATE = "attendanceDate"
        const val UPDATE_INTERVAL_MILLIS = 60 * 1000L

        private const val CHANNEL_ID = "employee_location_sharing"
        private const val NOTIFICATION_ID = 4107
        private const val TAG = "LocationTracking"
        private const val MIN_UPDATE_INTERVAL_MILLIS = 30 * 1000L
        private const val POOR_ACCURACY_METERS = 100f

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private lateinit var locationClient: com.google.android.gms.location.FusedLocationProviderClient
    private var locationCallback: LocationCallback? = null
    private var employeeUid: String? = null
    private var employeeName = "Employee"
    private var employeePhone: String? = null
    private var jobId = ""
    private var attendanceDate: String? = null
    private var hasLocationDocument = false
    private var notificationText = "Waiting for a GPS fix."
    private var workSessionId: String? = null
    private var latestUploadStatus = "pending"
    private var historyUploadStatus = "pending"
    private var currentRecordId: String? = null
    private var currentAccuracyMeters: Double? = null
    private var startupInProgress = false
    private var startGeneration = 0

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "event=service_created")
        locationClient = LocationServices.getFusedLocationProviderClient(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.i(
            TAG,
            "event=service_start_command action=${intent?.action ?: "none"} " +
                "startId=$startId flags=$flags"
        )
        when (intent?.action) {
            ACTION_START -> startTracking(intent)
            ACTION_STOP -> stopTracking("stopped")
            else -> stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    private fun startTracking(intent: Intent) {
        if (startupInProgress || (isRunning && locationCallback != null)) {
            Log.i(TAG, "event=duplicate_start_ignored")
            return
        }
        startupInProgress = true
        val generation = ++startGeneration
        employeeName = intent.getStringExtra(EXTRA_EMPLOYEE_NAME)
            ?.takeIf { it.isNotBlank() } ?: "Employee"
        employeePhone = intent.getStringExtra(EXTRA_EMPLOYEE_PHONE)
        jobId = intent.getStringExtra(EXTRA_JOB_ID).orEmpty()
        attendanceDate = intent.getStringExtra(EXTRA_ATTENDANCE_DATE)
        startAsForeground()

        val fineLocationGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarseLocationGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val notificationGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        Log.i(
            TAG,
            "event=location_permission_state fineGranted=$fineLocationGranted " +
                "coarseGranted=$coarseLocationGranted notificationGranted=$notificationGranted " +
                "sdk=${Build.VERSION.SDK_INT} foregroundServiceType=location"
        )

        val user = FirebaseAuth.getInstance().currentUser
        val authenticatedPhone = user?.phoneNumber
        if (user == null || authenticatedPhone.isNullOrBlank() ||
            authenticatedPhone != employeePhone
        ) {
            rejectStart(generation, "employee_auth_mismatch", "Sign in again to track location.")
            return
        }
        if (attendanceDate?.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) != true) {
            rejectStart(generation, "invalid_attendance_date", "Attendance status could not be verified.")
            return
        }
        employeeUid = user.uid
        if (!hasLocationPermission()) {
            rejectStart(generation, "permission_disabled", "Location permission is required to track.")
            return
        }
        if (!notificationGranted) {
            rejectStart(
                generation,
                "notification_permission_disabled",
                "Notification permission is required while tracking."
            )
            return
        }
        val locationManager = getSystemService(LocationManager::class.java)
        if (!locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            rejectStart(generation, "gps_disabled", "Turn on device Location to start tracking.")
            return
        }

        notificationText = "Verifying active attendance before requesting location."
        updateNotification(notificationText)
        verifyTrackingAuthorization(authenticatedPhone, attendanceDate!!, generation)
    }

    private fun verifyTrackingAuthorization(phone: String, date: String, generation: Int) {
        val firestore = FirebaseFirestore.getInstance()
        firestore.collection("users")
            .document(phone)
            .get(Source.SERVER)
            .addOnSuccessListener { profile ->
                if (!isCurrentStart(generation)) return@addOnSuccessListener
                val role = profile.getString("role")
                if (!profile.exists() || profile.get("active") != true ||
                    role !in setOf("head", "technician")
                ) {
                    rejectStart(generation, "profile_not_authorized", "Active employee access is required.")
                    return@addOnSuccessListener
                }

                firestore.collection("attendance")
                    .document(phone)
                    .collection("records")
                    .document(date)
                    .get(Source.SERVER)
                    .addOnSuccessListener { attendance ->
                        if (!isCurrentStart(generation)) return@addOnSuccessListener
                        val activeCheckIn = attendance.exists() &&
                            attendance.getString("status") == "Present" &&
                            attendance.getString("trackingStatus") == "active"
                        if (!activeCheckIn) {
                            rejectStart(
                                generation,
                                "attendance_not_active",
                                "Check in before starting work location tracking."
                            )
                            return@addOnSuccessListener
                        }
                        val sessionId = attendance.getString("workSessionId")
                        if (sessionId == null ||
                            !sessionId.matches(
                                Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
                            )
                        ) {
                            rejectStart(
                                generation,
                                "attendance_session_invalid",
                                "This attendance record has no valid GPS session. Contact an administrator."
                            )
                            return@addOnSuccessListener
                        }
                        prepareWorkSession(sessionId)
                        startLocationUpdates(generation)
                    }
                    .addOnFailureListener { exception ->
                        if (!isCurrentStart(generation)) return@addOnFailureListener
                        logFirestoreFailure("attendance_session_read", exception)
                        rejectStart(
                            generation,
                            "attendance_verification_failed",
                            "Could not verify today's attendance. Check your connection."
                        )
                    }
            }
            .addOnFailureListener { exception ->
                if (!isCurrentStart(generation)) return@addOnFailureListener
                logFirestoreFailure("employee_profile_read", exception)
                rejectStart(
                    generation,
                    "profile_verification_failed",
                    "Could not verify active employee access."
                )
            }
    }

    private fun prepareWorkSession(sessionId: String) {
        workSessionId = sessionId
    }

    private fun startLocationUpdates(generation: Int) {
        if (!isCurrentStart(generation)) return
        startupInProgress = false
        isRunning = true
        notificationText = "Tracking active · waiting for a GPS fix."
        publishStatus(
            "waiting",
            if (hasNetworkConnection()) "available" else "unavailable"
        )
        updateNotification(notificationText)

        val request = LocationRequest.Builder(
            Priority.PRIORITY_HIGH_ACCURACY,
            UPDATE_INTERVAL_MILLIS
        )
            .setMinUpdateIntervalMillis(MIN_UPDATE_INTERVAL_MILLIS)
            .setWaitForAccurateLocation(false)
            .build()
        Log.i(
            TAG,
            "event=location_request_start priority=high_accuracy " +
                "intervalMs=$UPDATE_INTERVAL_MILLIS " +
                "minIntervalMs=$MIN_UPDATE_INTERVAL_MILLIS waitForAccurateLocation=false"
        )

        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val location = result.lastLocation
                Log.i(
                    TAG,
                    "event=location_result_received locationCount=${result.locations.size} " +
                        "hasLastLocation=${location != null}"
                )
                if (location == null) {
                    Log.w(TAG, "event=location_result_empty reason=last_location_null")
                } else {
                    val ageMillis = (System.currentTimeMillis() - location.time).coerceAtLeast(0L)
                    Log.i(
                        TAG,
                        "event=location_fix_received accuracyMeters=${location.accuracy} " +
                            "ageMs=$ageMillis"
                    )
                    saveLocation(location)
                }
            }

            override fun onLocationAvailability(
                locationAvailability: com.google.android.gms.location.LocationAvailability
            ) {
                Log.i(
                    TAG,
                    "event=location_availability available=${locationAvailability.isLocationAvailable}"
                )
                if (!locationAvailability.isLocationAvailable) {
                    updateSyncState(gpsStatus = "unavailable")
                    publishStatus("unavailable")
                    updateNotification("Tracking on · GPS unavailable. Waiting for a location fix.")
                } else if (currentRecordId == null) {
                    publishStatus("waiting")
                }
            }
        }
        locationCallback = callback

        try {
            locationClient.requestLocationUpdates(request, callback, Looper.getMainLooper())
                .addOnSuccessListener {
                    if (!isRunning || startGeneration != generation) return@addOnSuccessListener
                    Log.i(TAG, "event=location_request_registered")
                }
                .addOnFailureListener { exception ->
                    val apiStatus = (exception as? com.google.android.gms.common.api.ApiException)
                        ?.statusCode
                    Log.e(
                        TAG,
                        "event=location_request_failed stage=registration " +
                            "exception=${exception.javaClass.simpleName} " +
                            "apiStatusCode=${apiStatus ?: "none"}",
                        exception
                    )
                    updateNotification(
                        exception.localizedMessage ?: "Could not start GPS updates."
                    )
                    stopTracking("stopped")
                }
        } catch (exception: SecurityException) {
            Log.e(
                TAG,
                "event=location_request_failed stage=registration " +
                    "reason=security_exception exception=${exception.javaClass.simpleName}",
                exception
            )
            stopTracking("permission_disabled")
        }
    }

    private fun isCurrentStart(generation: Int): Boolean =
        startupInProgress && startGeneration == generation

    private fun rejectStart(generation: Int, reason: String, message: String) {
        if (!isCurrentStart(generation)) return
        Log.w(TAG, "event=service_start_rejected reason=$reason")
        publishStatus(
            "unavailable",
            if (hasNetworkConnection()) "available" else "unavailable",
            errorMessage = message
        )
        updateNotification(message)
        stopTracking("stopped")
    }

    private fun saveLocation(location: Location) {
        if (!isRunning) return

        val latitude = location.latitude
        val longitude = location.longitude
        val accuracy = location.accuracy.toDouble()
        if (!latitude.isFinite() || latitude !in -90.0..90.0 ||
            !longitude.isFinite() || longitude !in -180.0..180.0 ||
            !accuracy.isFinite() || accuracy < 0.0
        ) {
            Log.e(
                TAG,
                "event=location_rejected category=invalid_field_values reason=invalid_coordinates_or_accuracy"
            )
            updateNotification("GPS returned an invalid location. Waiting for another fix.")
            return
        }
        currentAccuracyMeters = accuracy
        if (accuracy > POOR_ACCURACY_METERS) {
            Log.w(
                TAG,
                "event=location_fix_low_accuracy accuracyMeters=$accuracy thresholdMeters=$POOR_ACCURACY_METERS"
            )
        }

        val uid = employeeUid ?: return
        val phone = employeePhone ?: return
        val date = attendanceDate ?: return
        val sessionId = workSessionId ?: return
        val capturedAtMillis = location.time
        if (capturedAtMillis <= 0L) {
            Log.e(TAG, "event=location_rejected category=invalid_field_values reason=invalid_capture_time")
            updateNotification("Tracking on · GPS returned an invalid capture time.")
            return
        }

        val recordId = UUID.nameUUIDFromBytes(
            "$phone|$capturedAtMillis|$latitude|$longitude".toByteArray(StandardCharsets.UTF_8)
        ).toString()
        if (!recordId.matches(Regex("[0-9a-f-]{36}")) ||
            uid.isBlank() || !phone.matches(Regex("\\+[1-9][0-9]{1,14}"))
        ) {
            Log.e(TAG, "event=location_rejected category=invalid_document_path")
            updateNotification("Tracking on · Location record path is invalid.")
            return
        }

        val data = mapOf(
            "employeeId" to phone,
            "employeeName" to employeeName,
            "employeePhone" to phone,
            "latitude" to latitude,
            "longitude" to longitude,
            "accuracy" to accuracy,
            "sharingEnabled" to true,
            "sharingStatus" to "sharing",
            "jobId" to jobId,
            "attendanceDate" to date,
            "updatedAt" to FieldValue.serverTimestamp(),
            "statusUpdatedAt" to FieldValue.serverTimestamp(),
            "locationSource" to "fused",
            "capturedAt" to Date(capturedAtMillis),
            "workSessionId" to sessionId,
            "historyRecordId" to recordId,
            "latestUploadStatus" to "pending",
            "historyUploadStatus" to "pending",
            "gpsStatus" to "acquired",
            "networkStatus" to if (hasNetworkConnection()) "available" else "unavailable"
        )

        hasLocationDocument = true
        currentRecordId = recordId
        latestUploadStatus = "pending"
        historyUploadStatus = "pending"
        val ageMillis = (System.currentTimeMillis() - capturedAtMillis).coerceAtLeast(0L)
        Log.i(
            TAG,
            "event=location_fix_accepted accuracyMeters=$accuracy ageMs=$ageMillis"
        )
        publishStatus(
            "acquired",
            if (hasNetworkConnection()) "available" else "unavailable",
            location = location
        )
        val accuracyNotice = if (accuracy > POOR_ACCURACY_METERS) {
            " · low GPS accuracy ${accuracy.toInt()} m"
        } else {
            ""
        }
        updateNotification(
            "Tracking active · GPS fix acquired$accuracyNotice · Firebase uploads pending."
        )
        val firestore = FirebaseFirestore.getInstance()
        val latestReference = firestore.collection("employeeLocations").document(phone)
        try {
            latestReference.set(data, SetOptions.merge())
                .addOnSuccessListener {
                    if (currentRecordId != recordId) return@addOnSuccessListener
                    Log.i(
                        TAG,
                        "event=firestore_write_confirmed operation=latest_location_write " +
                            "path=employeeLocations/{phone}"
                    )
                    latestUploadStatus = "uploaded"
                    publishStatus("acquired", "available", location = location)
                    updateSyncState(
                        latestStatus = "uploaded",
                        networkStatus = "available",
                        expectedRecordId = recordId
                    )
                    updateUploadNotification()
                }
                .addOnFailureListener { exception ->
                    logFirestoreFailure("latest_location_write", exception)
                    if (currentRecordId != recordId) return@addOnFailureListener
                    latestUploadStatus = "failed"
                    publishStatus(
                        "acquired",
                        networkStatusFor(exception),
                        "${firestoreFailureCategory(exception)}: ${exception.localizedMessage.orEmpty()}",
                        location
                    )
                    updateSyncState(
                        latestStatus = "failed",
                        networkStatus = networkStatusFor(exception),
                        expectedRecordId = recordId
                    )
                    updateUploadNotification()
                }
        } catch (exception: IllegalArgumentException) {
            logFirestoreFailure("latest_location_write", exception)
            latestUploadStatus = "failed"
            publishStatus(
                "acquired",
                if (hasNetworkConnection()) "available" else "unavailable",
                "${firestoreFailureCategory(exception)}: ${exception.localizedMessage.orEmpty()}",
                location
            )
            updateUploadNotification()
        }

        val historyRecord = mapOf(
            "employeeId" to phone,
            "latitude" to latitude,
            "longitude" to longitude,
            "accuracy" to accuracy,
            "capturedAt" to Date(capturedAtMillis),
            "uploadedAt" to FieldValue.serverTimestamp(),
            "jobId" to jobId,
            "workSessionId" to sessionId,
            "attendanceDate" to date
        )
        val historyReference = firestore.collection("locationHistory")
            .document(phone)
            .collection("records")
            .document(recordId)
        try {
            historyReference
                .set(historyRecord)
                .addOnSuccessListener {
                    Log.i(
                        TAG,
                        "event=firestore_write_confirmed operation=location_history_write " +
                            "path=locationHistory/{phone}/records/{recordId}"
                    )
                    confirmHistoryUpload(location, recordId)
                }
                .addOnFailureListener { exception ->
                    confirmHistoryRetry(
                        historyReference,
                        location,
                        recordId,
                        phone,
                        latitude,
                        longitude,
                        accuracy,
                        capturedAtMillis,
                        jobId,
                        sessionId,
                        date,
                        exception
                    )
                }
        } catch (exception: IllegalArgumentException) {
            logFirestoreFailure("location_history_write", exception)
            failHistoryUpload(location, recordId, exception)
        }
    }

    private fun confirmHistoryUpload(location: Location, recordId: String) {
        if (currentRecordId != recordId) return
        historyUploadStatus = "uploaded"
        publishStatus("acquired", "available", location = location)
        updateSyncState(
            historyStatus = "uploaded",
            gpsStatus = "acquired",
            networkStatus = "available",
            expectedRecordId = recordId
        )
        updateUploadNotification()
    }

    private fun confirmHistoryRetry(
        reference: com.google.firebase.firestore.DocumentReference,
        location: Location,
        recordId: String,
        phone: String,
        latitude: Double,
        longitude: Double,
        accuracy: Double,
        capturedAtMillis: Long,
        recordJobId: String,
        sessionId: String,
        recordAttendanceDate: String,
        writeException: Exception
    ) {
        reference.get(Source.SERVER)
            .addOnSuccessListener { existing ->
                if (historyRecordMatches(
                        existing,
                        phone,
                        latitude,
                        longitude,
                        accuracy,
                        capturedAtMillis,
                        recordJobId,
                        sessionId,
                        recordAttendanceDate
                    )
                ) {
                    Log.i(TAG, "event=history_retry_already_present outcome=confirmed")
                    confirmHistoryUpload(location, recordId)
                } else {
                    logFirestoreFailure("location_history_write", writeException)
                    failHistoryUpload(location, recordId, writeException)
                }
            }
            .addOnFailureListener { verificationException ->
                logFirestoreFailure("location_history_write", writeException)
                logFirestoreFailure("history_idempotency_verify", verificationException)
                failHistoryUpload(location, recordId, verificationException)
            }
    }

    private fun historyRecordMatches(
        snapshot: DocumentSnapshot,
        phone: String,
        latitude: Double,
        longitude: Double,
        accuracy: Double,
        capturedAtMillis: Long,
        jobId: String,
        sessionId: String,
        attendanceDate: String
    ): Boolean =
        snapshot.exists() &&
            snapshot.getString("employeeId") == phone &&
            snapshot.getDouble("latitude") == latitude &&
            snapshot.getDouble("longitude") == longitude &&
            snapshot.getDouble("accuracy") == accuracy &&
            snapshot.getTimestamp("capturedAt")?.toDate()?.time == capturedAtMillis &&
            snapshot.getString("jobId") == jobId &&
            snapshot.getString("workSessionId") == sessionId &&
            snapshot.getString("attendanceDate") == attendanceDate

    private fun failHistoryUpload(location: Location, recordId: String, exception: Exception) {
        if (currentRecordId != recordId) return
        historyUploadStatus = "failed"
        publishStatus(
            "acquired",
            networkStatusFor(exception),
            "${firestoreFailureCategory(exception)}",
            location
        )
        updateSyncState(
            historyStatus = "failed",
            networkStatus = networkStatusFor(exception),
            expectedRecordId = recordId
        )
        updateUploadNotification()
    }

    private fun updateUploadNotification() {
        val latestText = if (latestUploadStatus == "uploaded") {
            "latest location confirmed"
        } else {
            "latest location $latestUploadStatus"
        }
        val historyText = if (historyUploadStatus == "uploaded") {
            "history confirmed"
        } else {
            "history $historyUploadStatus"
        }
        val accuracyNotice = currentAccuracyMeters
            ?.takeIf { it > POOR_ACCURACY_METERS }
            ?.let { " · low GPS accuracy ${it.toInt()} m" }
            .orEmpty()
        updateNotification("Tracking active · $latestText · $historyText$accuracyNotice.")
    }

    private fun updateSyncState(
        latestStatus: String? = null,
        historyStatus: String? = null,
        gpsStatus: String? = null,
        networkStatus: String? = null,
        expectedRecordId: String? = null
    ) {
        val phone = employeePhone ?: return
        if (!hasLocationDocument) return

        val updates = mutableMapOf<String, Any>(
            "statusUpdatedAt" to FieldValue.serverTimestamp()
        )
        latestStatus?.let { updates["latestUploadStatus"] = it }
        historyStatus?.let { updates["historyUploadStatus"] = it }
        gpsStatus?.let { updates["gpsStatus"] = it }
        networkStatus?.let { updates["networkStatus"] = it }

        val reference = FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .document(phone)
        if (expectedRecordId == null) {
            reference.update(updates).addOnFailureListener { exception ->
                logFirestoreFailure("location_sync_status_write", exception)
            }
            return
        }

        FirebaseFirestore.getInstance().runTransaction { transaction ->
            val latest = transaction.get(reference)
            if (latest.getString("historyRecordId") == expectedRecordId) {
                transaction.update(reference, updates)
            }
        }.addOnFailureListener { exception ->
            logFirestoreFailure("location_sync_status_write", exception)
        }
    }

    private fun publishStatus(
        gpsStatus: String,
        networkStatus: String? = null,
        errorMessage: String? = null,
        location: Location? = null
    ) {
        val intent = Intent(ACTION_GPS_STATUS)
            .setPackage(packageName)
            .putExtra(EXTRA_GPS_STATUS, gpsStatus)
            .putExtra("latestUploadStatus", latestUploadStatus)
            .putExtra("historyUploadStatus", historyUploadStatus)
            .putExtra("historyRecordId", currentRecordId.orEmpty())
            .putExtra("serviceRunning", isRunning)
        networkStatus?.let { intent.putExtra(EXTRA_NETWORK_STATUS, it) }
        errorMessage?.let { intent.putExtra("errorMessage", it) }
        location?.let {
            intent.putExtra("hasLocation", true)
            intent.putExtra("latitude", it.latitude)
            intent.putExtra("longitude", it.longitude)
            intent.putExtra("accuracy", it.accuracy.toDouble())
            intent.putExtra("capturedAtMillis", it.time)
            intent.putExtra("jobId", jobId)
        }
        sendBroadcast(intent)
    }

    private fun hasNetworkConnection(): Boolean {
        val manager = getSystemService(ConnectivityManager::class.java)
        val network = manager.activeNetwork ?: return false
        val capabilities = manager.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun networkStatusFor(exception: Exception): String =
        if (exception is FirebaseNetworkException ||
            (exception is FirebaseFirestoreException &&
                exception.code in setOf(
                    FirebaseFirestoreException.Code.UNAVAILABLE,
                    FirebaseFirestoreException.Code.DEADLINE_EXCEEDED
                ))
        ) "unavailable" else "available"

    private fun firestoreFailureCategory(exception: Exception): String {
        val firestoreCode = (exception as? FirebaseFirestoreException)?.code
        return when {
            firestoreCode == FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                "permission_denied"
            firestoreCode == FirebaseFirestoreException.Code.UNAUTHENTICATED ||
                exception is FirebaseAuthException -> "authentication_failure"
            firestoreCode == FirebaseFirestoreException.Code.UNAVAILABLE ->
                "firestore_unavailable"
            exception is FirebaseNetworkException ||
                firestoreCode == FirebaseFirestoreException.Code.DEADLINE_EXCEEDED ->
                    "network_failure"
            exception.message.orEmpty().contains("path", ignoreCase = true) &&
                firestoreCode == FirebaseFirestoreException.Code.INVALID_ARGUMENT ->
                "invalid_document_path"
            firestoreCode == FirebaseFirestoreException.Code.INVALID_ARGUMENT ->
                "invalid_field_values"
            exception.javaClass.simpleName.contains("serializ", ignoreCase = true) ||
                exception.message.orEmpty().contains("serializ", ignoreCase = true) ->
                "serialization_error"
            exception is IllegalArgumentException &&
                exception.message.orEmpty().contains("path", ignoreCase = true) ->
                "invalid_document_path"
            exception is IllegalArgumentException -> "invalid_field_values"
            else -> "firestore_write_failure"
        }
    }

    private fun logFirestoreFailure(operation: String, exception: Exception) {
        val firestoreCode = (exception as? FirebaseFirestoreException)?.code
        val category = firestoreFailureCategory(exception)
        Log.e(
            TAG,
            "event=firestore_write_failed operation=$operation category=$category " +
                "firestoreCode=${firestoreCode ?: "none"} " +
                "exception=${exception.javaClass.simpleName}"
        )
    }

    private fun updateLocationStatus(status: String) {
        val phone = employeePhone ?: return
        if (!hasLocationDocument) return

        FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .document(phone)
            .set(
                mapOf(
                    "sharingEnabled" to false,
                    "sharingStatus" to status,
                    "statusUpdatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            )
            .addOnFailureListener { exception ->
                logFirestoreFailure("location_sharing_status_write", exception)
            }
    }

    private fun stopTracking(status: String) {
        startGeneration++
        startupInProgress = false
        Log.i(
            TAG,
            "event=tracking_stopped reason=$status callbackRegistered=${locationCallback != null}"
        )
        locationCallback?.let { callback ->
            locationClient.removeLocationUpdates(callback)
        }
        locationCallback = null
        isRunning = false
        updateLocationStatus(status)
        workSessionId = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun hasLocationPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
    }

    private fun startAsForeground() {
        val notification = buildNotification(notificationText)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Employee location sharing",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Visible while an employee has explicitly enabled GPS sharing."
            setShowBadge(false)
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    private fun buildNotification(message: String): Notification {
        val stopIntent = Intent(this, LocationTrackingService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            NOTIFICATION_ID,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("NEXT TECH location sharing")
            .setContentText(message)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, "Stop sharing", stopPendingIntent)
            .build()
    }

    private fun updateNotification(message: String) {
        notificationText = message
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, buildNotification(message))
    }

    override fun onDestroy() {
        startGeneration++
        startupInProgress = false
        Log.i(
            TAG,
            "event=service_destroyed callbackRegistered=${locationCallback != null}"
        )
        locationCallback?.let { callback ->
            locationClient.removeLocationUpdates(callback)
        }
        locationCallback = null
        isRunning = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
