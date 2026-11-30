package com.nexttech.fieldapp

import android.Manifest
import android.content.ClipData
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.view.View
import android.webkit.GeolocationPermissions
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.QuerySnapshot
import com.google.firebase.firestore.Source
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import org.json.JSONArray
import org.json.JSONObject
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.io.File
import java.util.Date
import java.util.Locale
import java.util.UUID

class MainActivity : ComponentActivity() {

    companion object {
        private const val ATTENDANCE_LOG_TAG = "AttendanceFirestore"
        private const val JOB_COMPLETION_STORAGE_TAG = "JobCompletionStorage"
        private const val MAX_COMPLETION_IMAGE_BYTES = 5L * 1024L * 1024L
        private const val MAX_COMPLETION_IMAGES = 10
        private const val APP_ASSET_HOST = "appassets.androidplatform.net"
        private const val APP_ASSET_PATH = "/assets/www/index.html"
        private const val APP_ASSET_FILE = "www/index.html"
        private const val APP_ASSET_URL = "https://$APP_ASSET_HOST$APP_ASSET_PATH"
    }

    private data class CompletionImageUpload(
        val uri: Uri,
        val contentType: String,
        val sizeBytes: Long,
        val fileName: String
    )

    private data class UploadedCompletionPhotos(
        val jobId: String,
        val phone: String,
        val attemptId: String,
        val paths: List<String>,
        val images: List<CompletionImageUpload>
    )

    private lateinit var webView: WebView
    private var employeeRole = "technician"
    private var employeeName = "Employee"
    private var employeePhone = ""
    private var assignedJobsListener: ListenerRegistration? = null
    private var myLocationListener: ListenerRegistration? = null
    private var dashboardEnhancementInjected = false
    private var pendingLocationShareJobId: String? = null
    private var pendingLocationShareAttendanceDate: String? = null
    private var trackingVerificationInProgress = false

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCompletionImageUris: List<Uri> = emptyList()
    private var requestedCompletionPhotoSource: String? = null
    private var pendingCameraCaptureUri: Uri? = null
    private var pendingCameraCaptureFile: File? = null
    private var selectedCameraCaptureUri: Uri? = null
    private var selectedCameraCaptureFile: File? = null
    private var uploadedCompletionPhotos: UploadedCompletionPhotos? = null
    private var geoCallback: GeolocationPermissions.Callback? = null
    private var geoOrigin: String? = null
    private var gpsStatusReceiverRegistered = false
    private val gpsStatusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != LocationTrackingService.ACTION_GPS_STATUS) return
            val hasLocation = intent.getBooleanExtra("hasLocation", false)
            Log.d(
                "EmployeeLocation",
                "event=native_gps_status_received " +
                    "gpsStatus=${intent.getStringExtra(LocationTrackingService.EXTRA_GPS_STATUS) ?: "unknown"} " +
                    "hasLocation=$hasLocation " +
                    "latestUploadStatus=${intent.getStringExtra("latestUploadStatus") ?: "unknown"} " +
                    "historyUploadStatus=${intent.getStringExtra("historyUploadStatus") ?: "unknown"}"
            )
            val payload = JSONObject()
                .put(
                    "gpsStatus",
                    intent.getStringExtra(LocationTrackingService.EXTRA_GPS_STATUS) ?: "unknown"
                )
            intent.getStringExtra(LocationTrackingService.EXTRA_NETWORK_STATUS)?.let {
                payload.put("networkStatus", it)
            }
            payload.put("latestUploadStatus", intent.getStringExtra("latestUploadStatus") ?: "unknown")
            payload.put("historyUploadStatus", intent.getStringExtra("historyUploadStatus") ?: "unknown")
            payload.put("historyRecordId", intent.getStringExtra("historyRecordId") ?: "")
            payload.put("serviceRunning", intent.getBooleanExtra("serviceRunning", false))
            if (hasLocation) {
                payload.put("exists", true)
                    .put("latitude", intent.getDoubleExtra("latitude", 0.0))
                    .put("longitude", intent.getDoubleExtra("longitude", 0.0))
                    .put("accuracy", intent.getDoubleExtra("accuracy", 0.0))
                    .put("capturedAtMillis", intent.getLongExtra("capturedAtMillis", 0L))
                    .put("jobId", intent.getStringExtra("jobId") ?: "")
            }
            intent.getStringExtra("errorMessage")?.let { payload.put("errorMessage", it) }
            postJobCallback("onGpsAvailabilityChanged", payload)
        }
    }

    // File picker
    private val filePicker =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->

            val callback = fileCallback
            fileCallback = null

            val data = result.data
            val galleryUris = if (result.resultCode == RESULT_OK && data != null) {
                if (data.clipData != null) {
                    Array(data.clipData!!.itemCount) { index ->
                        data.clipData!!.getItemAt(index).uri
                    }
                } else {
                    data.data?.let { arrayOf(it) }
                }
            } else {
                null
            }
            val cameraUri = pendingCameraCaptureUri
            val cameraFile = pendingCameraCaptureFile
            val capturedPhoto = result.resultCode == RESULT_OK &&
                data?.clipData == null &&
                cameraUri != null &&
                cameraFile?.isFile == true &&
                cameraFile.length() > 0L

            if (selectedCameraCaptureFile != null &&
                selectedCameraCaptureFile != cameraFile
            ) {
                selectedCameraCaptureFile?.delete()
            }
            selectedCameraCaptureUri = if (capturedPhoto) cameraUri else null
            selectedCameraCaptureFile = if (capturedPhoto) cameraFile else null
            if (!capturedPhoto) cameraFile?.delete()
            pendingCameraCaptureUri = null
            pendingCameraCaptureFile = null

            val selectedUris = when {
                capturedPhoto -> arrayOf(cameraUri!!)
                result.resultCode == RESULT_OK -> galleryUris
                else -> null
            }
            pendingCompletionImageUris = selectedUris?.toList() ?: emptyList()
            callback?.onReceiveValue(selectedUris)
        }

    // Location permission
    private val locationPermission =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->

            val granted =
                results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                        results[Manifest.permission.ACCESS_COARSE_LOCATION] == true

            geoCallback?.invoke(geoOrigin, granted, false)

            geoCallback = null
            geoOrigin = null

            val pendingJobId = pendingLocationShareJobId
            val pendingAttendanceDate = pendingLocationShareAttendanceDate
            if (pendingJobId != null) {
                pendingLocationShareJobId = null
                pendingLocationShareAttendanceDate = null
                if (granted && pendingAttendanceDate != null) {
                    requestNotificationPermissionOrStartSharing(
                        pendingJobId,
                        pendingAttendanceDate,
                        requestPermissions = true
                    )
                } else {
                    reportLocationShareError(
                        "Location permission is required to start sharing."
                    )
                }
            }
        }

    private val locationNotificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val jobId = pendingLocationShareJobId
            val date = pendingLocationShareAttendanceDate
            pendingLocationShareJobId = null
            pendingLocationShareAttendanceDate = null
            if (granted && jobId != null && date != null) {
                startLocationTrackingService(jobId, date)
            } else if (jobId != null) {
                reportLocationShareError(
                    "Notification permission is required to show active location sharing."
                )
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        setContentView(webView)
        webView.isVerticalScrollBarEnabled = true
        webView.overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = true
        webView.settings.setGeolocationEnabled(true)

        webView.webViewClient = object : WebViewClient() {

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                if (url != APP_ASSET_URL ||
                    dashboardEnhancementInjected
                ) {
                    return
                }

                dashboardEnhancementInjected = true
                listOf("dashboard.js", "gps.js", "finance-workflows.js").forEach { assetName ->
                    val script = assets.open("www/$assetName")
                        .bufferedReader()
                        .use { it.readText() }
                    view.evaluateJavascript(script, null)
                }
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val requestUrl = request.url
                if (requestUrl.scheme == "https" &&
                    requestUrl.host == APP_ASSET_HOST &&
                    requestUrl.path == APP_ASSET_PATH
                ) {
                    return WebResourceResponse(
                        "text/html",
                        "UTF-8",
                        assets.open(APP_ASSET_FILE)
                    )
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    Log.e(
                        "FieldAppWebView",
                        "Main page failed: ${error.errorCode} ${error.description}"
                    )
                }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                url: String
            ): Boolean {

                if (url.startsWith("https://") || url.startsWith("http://")) {

                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: Exception) {
                    }

                    return true
                }

                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {

            override fun onGeolocationPermissionsShowPrompt(
                origin: String,
                callback: GeolocationPermissions.Callback
            ) {

                val fine = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

                val coarse = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED

                if (fine || coarse) {

                    callback.invoke(origin, true, false)

                } else {

                    geoOrigin = origin
                    geoCallback = callback

                    locationPermission.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: WebChromeClient.FileChooserParams
            ): Boolean {

                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                pendingCompletionImageUris = emptyList()
                selectedCameraCaptureFile?.delete()
                selectedCameraCaptureUri = null
                selectedCameraCaptureFile = null
                pendingCameraCaptureUri = null
                pendingCameraCaptureFile?.delete()
                pendingCameraCaptureFile = null

                val galleryIntent = params.createIntent().apply {
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                try {
                    when (requestedCompletionPhotoSource) {
                        "camera" -> {
                            val cameraIntent = createCompletionCameraIntent()
                            if (cameraIntent == null) {
                                throw IllegalStateException("No camera app is available.")
                            }
                            filePicker.launch(cameraIntent)
                        }
                        "gallery" -> filePicker.launch(galleryIntent)
                        else -> {
                            val chooserIntent = Intent.createChooser(
                                galleryIntent,
                                "Select or capture completion photos"
                            )
                            val cameraIntent = createCompletionCameraIntent()
                            if (cameraIntent != null) {
                                chooserIntent.putExtra(
                                    Intent.EXTRA_INITIAL_INTENTS,
                                    arrayOf(cameraIntent)
                                )
                            }
                            filePicker.launch(chooserIntent)
                        }
                    }
                } catch (exception: Exception) {
                    pendingCameraCaptureFile?.delete()
                    pendingCameraCaptureUri = null
                    pendingCameraCaptureFile = null
                    fileCallback?.onReceiveValue(null)
                    fileCallback = null
                    postJobCallback(
                        "onJobPhotoPickerError",
                        JSONObject().put(
                            "error",
                            exception.localizedMessage ?: "Could not open photo selection."
                        )
                    )
                    Toast.makeText(
                        this@MainActivity,
                        exception.localizedMessage
                            ?: "Could not open photo selection. Try again.",
                        Toast.LENGTH_LONG
                    ).show()
                } finally {
                    requestedCompletionPhotoSource = null
                }

                return true
            }
        }

        employeeRole = intent.getStringExtra("EMPLOYEE_ROLE") ?: "technician"
        employeeName = intent.getStringExtra("EMPLOYEE_NAME") ?: "Employee"
        employeePhone = intent.getStringExtra("EMPLOYEE_PHONE") ?: ""

        webView.addJavascriptInterface(object {

            @android.webkit.JavascriptInterface
            fun getEmployeeRole(): String {
                return employeeRole
            }

            @android.webkit.JavascriptInterface
            fun getEmployeeName(): String {
                return employeeName
            }

            @android.webkit.JavascriptInterface
            fun getEmployeePhone(): String {
                return employeePhone
            }

            @android.webkit.JavascriptInterface
            fun startLocationSharing(jobId: String) {
                runOnUiThread {
                    beginLocationSharing(jobId)
                }
            }

            @android.webkit.JavascriptInterface
            fun stopLocationSharing() {
                runOnUiThread {
                    stopLocationSharingFromUi()
                }
            }

            @android.webkit.JavascriptInterface
            fun listenToMyLocation() {
                listenToMyLocationDocument()
            }

            @android.webkit.JavascriptInterface
            fun stopListeningToMyLocation() {
                myLocationListener?.remove()
                myLocationListener = null
            }

            @android.webkit.JavascriptInterface
            fun isLocationSharing(): Boolean {
                return LocationTrackingService.isRunning
            }

            @android.webkit.JavascriptInterface
            fun openLocationSettings() {
                runOnUiThread {
                    startActivity(Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                }
            }

            @android.webkit.JavascriptInterface
            fun openLocationMonitoring() {
                runOnUiThread {
                    if (employeeRole == "owner") {
                        startActivity(
                            Intent(this@MainActivity, LocationMonitoringActivity::class.java)
                        )
                    } else {
                        reportLocationShareError(
                            "Only an owner can open employee location monitoring."
                        )
                    }
                }
            }

            @android.webkit.JavascriptInterface
            fun loadEmployees() {
                this@MainActivity.loadEmployees(
                    employeeRole,
                    employeeName,
                    employeePhone
                )
            }

            @android.webkit.JavascriptInterface
            fun createEmployeeProfile(payload: String) {
                this@MainActivity.createEmployeeProfile(
                    employeeRole,
                    employeePhone,
                    payload
                )
            }

            @android.webkit.JavascriptInterface
            fun updateEmployeeProfile(targetPhone: String, payload: String) {
                this@MainActivity.updateEmployeeProfile(
                    employeeRole,
                    employeePhone,
                    targetPhone,
                    payload
                )
            }

            @android.webkit.JavascriptInterface
            fun deleteEmployeeProfile(targetPhone: String) {
                this@MainActivity.deleteEmployeeProfile(
                    employeeRole,
                    employeePhone,
                    targetPhone
                )
            }

            @android.webkit.JavascriptInterface
            fun loadAttendance() {
                this@MainActivity.loadAttendance(employeeRole, employeePhone)
            }

            @android.webkit.JavascriptInterface
            fun markAttendance(status: String) {
                this@MainActivity.markAttendance(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    status
                )
            }

            @android.webkit.JavascriptInterface
            fun saveOwnerAttendance(targetPhone: String, date: String, status: String) {
                this@MainActivity.saveOwnerAttendance(
                    employeeRole,
                    employeePhone,
                    targetPhone,
                    date,
                    status
                )
            }

            @android.webkit.JavascriptInterface
            fun checkOutAttendance() {
                this@MainActivity.checkOutAttendance(employeeRole, employeePhone)
            }

            @android.webkit.JavascriptInterface
            fun loadJobs() {
                this@MainActivity.loadJobs(employeeRole, employeePhone)
            }

            @android.webkit.JavascriptInterface
            fun watchJobs() {
                this@MainActivity.watchJobs(employeeRole, employeePhone)
            }

            @android.webkit.JavascriptInterface
            fun respondToJob(jobId: String, response: String) {
                this@MainActivity.respondToJob(
                    employeeRole,
                    employeePhone,
                    jobId,
                    response
                )
            }

            @android.webkit.JavascriptInterface
            fun createJob(payload: String) {
                this@MainActivity.createJob(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    payload
                )
            }

            @android.webkit.JavascriptInterface
            fun updateJobDraft(payload: String) {
                this@MainActivity.updateJobDraft(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    payload
                )
            }

            @android.webkit.JavascriptInterface
            fun cancelJob(jobId: String, reason: String) {
                this@MainActivity.cancelJob(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    jobId,
                    reason
                )
            }

            @android.webkit.JavascriptInterface
            fun recordJobProgress(jobId: String, note: String) {
                this@MainActivity.recordJobProgress(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    jobId,
                    note
                )
            }

            @android.webkit.JavascriptInterface
            fun startJob(jobId: String) {
                this@MainActivity.startJob(employeeRole, employeeName, employeePhone, jobId)
            }

            @android.webkit.JavascriptInterface
            fun uploadJobCompletionPhotos(jobId: String, imageCount: Int) {
                this@MainActivity.uploadJobCompletionPhotos(
                    employeeRole,
                    employeePhone,
                    jobId,
                    imageCount
                )
            }

            @android.webkit.JavascriptInterface
            fun openCompletionPhotoPicker(source: String) {
                this@MainActivity.openCompletionPhotoPicker(employeeRole, source)
            }

            @android.webkit.JavascriptInterface
            fun submitJobCompletion(jobId: String, payload: String, attemptId: String) {
                this@MainActivity.submitJobCompletion(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    jobId,
                    payload,
                    attemptId
                )
            }

            @android.webkit.JavascriptInterface
            fun removeSelectedCompletionPhoto(index: Int) {
                this@MainActivity.removeSelectedCompletionPhoto(index)
            }

            @android.webkit.JavascriptInterface
            fun clearSelectedCompletionPhotos() {
                this@MainActivity.clearSelectedCompletionPhotos()
            }

            @android.webkit.JavascriptInterface
            fun discardJobCompletionPhotos(jobId: String, attemptId: String) {
                this@MainActivity.discardJobCompletionPhotos(
                    employeeRole,
                    employeePhone,
                    jobId,
                    attemptId
                )
            }

            @android.webkit.JavascriptInterface
            fun loadJobCompletionImage(jobId: String, imagePath: String, targetId: String) {
                this@MainActivity.loadJobCompletionImage(
                    employeeRole,
                    employeePhone,
                    jobId,
                    imagePath,
                    targetId
                )
            }

            @android.webkit.JavascriptInterface
            fun reviewJob(
                jobId: String,
                action: String,
                reason: String,
                instructions: String,
                remarks: String
            ) {
                this@MainActivity.reviewJob(
                    employeeRole,
                    employeeName,
                    employeePhone,
                    jobId,
                    action,
                    reason,
                    instructions,
                    remarks
                )
            }

            @android.webkit.JavascriptInterface
            fun loadJobHistory(jobId: String) {
                this@MainActivity.loadJobHistory(employeeRole, employeePhone, jobId)
            }

            @android.webkit.JavascriptInterface
            fun logout() {
                runOnUiThread { signOutAfterStoppingLocation() }
            }

        }, "AndroidEmployee")

        webView.loadUrl(APP_ASSET_URL)
    }

    private fun loadEmployees(role: String, employeeName: String, expectedPhone: String) {
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postJobCallback(
                "onEmployeesLoaded",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }

        if (role != "owner") {
            if (role !in setOf("head", "technician")) {
                postJobCallback(
                    "onEmployeesLoaded",
                    JSONObject().put("error", "Employee directory is unavailable for this role.")
                )
                return
            }
            FirebaseFirestore.getInstance()
                .collection("users")
                .whereEqualTo("active", true)
                .whereIn("role", listOf("head", "technician"))
                .get(Source.SERVER)
                .addOnSuccessListener { snapshot ->
                    val employees = snapshot.documents.filter { profile ->
                        jobEmployeeRole(profile) != null && isActiveProfile(profile)
                    }
                    postJobCallback(
                        "onEmployeesLoaded",
                        JSONObject().put("employees", jobEmployeesJson(employees))
                    )
                }
                .addOnFailureListener { exception ->
                    logFirestoreFailure("LIST_ACTIVE_EMPLOYEE_ROSTER", "/users", exception, phone)
                    postJobCallback(
                        "onEmployeesLoaded",
                        JSONObject().put(
                            "error",
                            exception.localizedMessage ?: "Could not load the active employee roster."
                        )
                    )
                }
            return
        }

        FirebaseFirestore.getInstance()
            .collection("users")
            .get(Source.SERVER)
            .addOnSuccessListener { snapshot ->
                val managedEmployees = snapshot.documents.filter { profile ->
                    jobEmployeeRole(profile) != null
                }
                val employees = managedEmployees.filter(::isActiveProfile)
                postJobCallback(
                    "onEmployeesLoaded",
                    JSONObject()
                        .put("employees", jobEmployeesJson(employees))
                        .put("managedEmployees", jobEmployeesJson(managedEmployees))
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("LIST_COLLECTION", "/users", exception, phone)
                postJobCallback(
                    "onEmployeesLoaded",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not load employees from Firestore."
                    )
                )
            }
    }

    private fun updateEmployeeProfile(
        role: String,
        expectedPhone: String,
        targetPhone: String,
        payload: String
    ) {
        val callerPhone = authenticatedPhone(expectedPhone)
        if (role != "owner" || callerPhone == null || targetPhone == callerPhone) {
            postJobCallback(
                "onEmployeeProfileUpdated",
                JSONObject().put("error", "Only an owner can update another employee profile.")
            )
            return
        }

        val data = try {
            JSONObject(payload)
        } catch (_: org.json.JSONException) {
            postJobCallback(
                "onEmployeeProfileUpdated",
                JSONObject().put("error", "Employee profile update data is invalid.")
            )
            return
        }
        val name = data.optString("name").trim()
        val employeeRole = data.optString("role").trim().lowercase(Locale.ROOT)
        if (name.isBlank() || name.length > 100 ||
            employeeRole !in setOf("head", "technician") ||
            !data.has("active") || data.opt("active") !is Boolean
        ) {
            postJobCallback(
                "onEmployeeProfileUpdated",
                JSONObject().put("error", "Provide a name, employee role, and active status.")
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("users").document(targetPhone)
        reference.get(Source.SERVER)
            .addOnSuccessListener { profile ->
                if (!profile.exists() || jobEmployeeRole(profile) == null) {
                    postJobCallback(
                        "onEmployeeProfileUpdated",
                        JSONObject().put("error", "Employee profile was not found.")
                    )
                    return@addOnSuccessListener
                }
                reference.update(
                    mapOf(
                        "name" to name,
                        "role" to employeeRole,
                        "active" to data.getBoolean("active")
                    )
                ).addOnSuccessListener {
                    postJobCallback(
                        "onEmployeeProfileUpdated",
                        JSONObject().put("phone", targetPhone)
                    )
                }.addOnFailureListener { exception ->
                    logFirestoreFailure("UPDATE_DOCUMENT", "/users/$targetPhone", exception, callerPhone)
                    postJobCallback(
                        "onEmployeeProfileUpdated",
                        JSONObject().put(
                            "error",
                            exception.localizedMessage ?: "Could not update employee profile."
                        )
                    )
                }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_DOCUMENT", "/users/$targetPhone", exception, callerPhone)
                postJobCallback(
                    "onEmployeeProfileUpdated",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not verify employee profile."
                    )
                )
            }
    }

    private fun createEmployeeProfile(role: String, expectedPhone: String, payload: String) {
        val callerPhone = authenticatedPhone(expectedPhone)
        if (role != "owner" || callerPhone == null) {
            postJobCallback(
                "onEmployeeProfileCreated",
                JSONObject().put("error", "Only an owner can create employee profiles.")
            )
            return
        }

        val data = try {
            JSONObject(payload)
        } catch (_: org.json.JSONException) {
            postJobCallback(
                "onEmployeeProfileCreated",
                JSONObject().put("error", "Employee profile data is invalid.")
            )
            return
        }
        val phone = data.optString("phone").trim()
        val name = data.optString("name").trim()
        val employeeRole = data.optString("role").trim().lowercase(Locale.ROOT)
        if (!phone.matches(Regex("^\\+[1-9][0-9]{7,14}$")) ||
            phone == callerPhone ||
            name.isBlank() ||
            name.length > 100 ||
            employeeRole !in setOf("head", "technician")
        ) {
            postJobCallback(
                "onEmployeeProfileCreated",
                JSONObject().put(
                    "error",
                    "Enter a valid international phone number, employee name, and role."
                )
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("users").document(phone)
        firestore.runTransaction { transaction ->
            val existingProfile = transaction.get(reference)
            if (existingProfile.exists()) {
                throw IllegalStateException("An employee profile already exists for this phone number.")
            }
            transaction.set(
                reference,
                mapOf(
                    "name" to name,
                    "role" to employeeRole,
                    "active" to true
                )
            )
            null
        }.addOnSuccessListener {
            postJobCallback(
                "onEmployeeProfileCreated",
                JSONObject().put("phone", phone)
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("CREATE_DOCUMENT", "/users/$phone", exception, callerPhone)
            postJobCallback(
                "onEmployeeProfileCreated",
                JSONObject().put(
                    "error",
                    exception.localizedMessage ?: "Could not create employee profile."
                )
            )
        }
    }

    private fun deleteEmployeeProfile(role: String, expectedPhone: String, targetPhone: String) {
        val callerPhone = authenticatedPhone(expectedPhone)
        if (role != "owner" || callerPhone == null || targetPhone == callerPhone) {
            postJobCallback(
                "onEmployeeProfileDeleted",
                JSONObject().put("error", "Only an owner can delete another employee profile.")
            )
            return
        }

        val reference = FirebaseFirestore.getInstance()
            .collection("users")
            .document(targetPhone)
        reference.get(Source.SERVER)
            .addOnSuccessListener { profile ->
                if (!profile.exists() || jobEmployeeRole(profile) == null) {
                    postJobCallback(
                        "onEmployeeProfileDeleted",
                        JSONObject().put("error", "Employee profile was not found.")
                    )
                    return@addOnSuccessListener
                }
                reference.delete()
                    .addOnSuccessListener {
                        postJobCallback(
                            "onEmployeeProfileDeleted",
                            JSONObject().put("phone", targetPhone)
                        )
                    }
                    .addOnFailureListener { exception ->
                        logFirestoreFailure("DELETE_DOCUMENT", "/users/$targetPhone", exception, callerPhone)
                        postJobCallback(
                            "onEmployeeProfileDeleted",
                            JSONObject().put(
                                "error",
                                exception.localizedMessage ?: "Could not delete employee profile."
                            )
                        )
                    }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_DOCUMENT", "/users/$targetPhone", exception, callerPhone)
                postJobCallback(
                    "onEmployeeProfileDeleted",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not verify employee profile."
                    )
                )
            }
    }

    private fun loadJobs(role: String, expectedPhone: String) {
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null || role !in setOf("owner", "head", "technician")) {
            postJobCallback(
                "onJobsLoaded",
                JSONObject().put(
                    "error",
                    if (phone == null) {
                        "Authenticated employee phone is unavailable."
                    } else {
                        "Job access is unavailable for this role."
                    }
                )
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        if (role == "owner") {
            loadOwnerJobs(firestore)
            return
        }

        firestore.collection("jobs")
            .whereArrayContains("members", phone)
            .get(Source.SERVER)
            .addOnSuccessListener { snapshot ->
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject()
                        .put("jobs", jobDocumentsJson(snapshot.documents))
                        .put("employees", JSONArray())
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_COLLECTION", "/jobs", exception, phone)
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not load assigned jobs."
                    )
                )
            }
    }

    private fun watchJobs(role: String, expectedPhone: String) {
        if (role !in setOf("owner", "head", "technician") || assignedJobsListener != null) return

        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postJobCallback(
                "onJobsLoaded",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }

        val jobs = FirebaseFirestore.getInstance().collection("jobs")
        val query: Query = if (role == "owner") {
            jobs
        } else {
            jobs.whereArrayContains("members", phone)
        }
        assignedJobsListener = query.addSnapshotListener { snapshot, exception ->
            if (exception != null) {
                logFirestoreFailure("LISTEN_COLLECTION", "/jobs", exception, phone)
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not receive assigned job updates."
                    )
                )
            } else if (snapshot != null) {
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject()
                        .put("jobs", jobDocumentsJson(snapshot.documents))
                        .put("employees", JSONArray())
                )
            }
        }
    }

    private fun beginLocationSharing(
        jobId: String,
        requestedAttendanceDate: String = attendanceDate(),
        requestPermissions: Boolean = true
    ) {
        if (employeeRole !in setOf("head", "technician")) {
            reportLocationShareError("Location sharing is available to employees only.")
            return
        }

        val user = FirebaseAuth.getInstance().currentUser
        if (user == null || user.phoneNumber != employeePhone) {
            reportLocationShareError("Sign in again before starting location sharing.")
            return
        }
        if (LocationTrackingService.isRunning) {
            reportLocationShareError("Location sharing is already active. Stop it before changing jobs.")
            return
        }
        if (trackingVerificationInProgress) return;

        if (!requestedAttendanceDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) {
            reportLocationShareError("Today's attendance could not be verified.")
            return
        }

        trackingVerificationInProgress = true
        val firestore = FirebaseFirestore.getInstance()
        firestore.collection("users")
            .document(user.phoneNumber!!)
            .get(Source.SERVER)
            .addOnSuccessListener { profile ->
                if (FirebaseAuth.getInstance().currentUser?.phoneNumber != user.phoneNumber) {
                    trackingVerificationInProgress = false
                    reportLocationShareError("Your login session changed. Sign in again.")
                    return@addOnSuccessListener
                }
                if (!profile.exists() || profile.get("active") != true ||
                    profile.getString("role") != employeeRole
                ) {
                    trackingVerificationInProgress = false
                    reportLocationShareError("An active employee profile is required for tracking.")
                    return@addOnSuccessListener
                }

                firestore.collection("attendance")
                    .document(user.phoneNumber!!)
                    .collection("records")
                    .document(requestedAttendanceDate)
                    .get(Source.SERVER)
                    .addOnSuccessListener { attendance ->
                        trackingVerificationInProgress = false
                        if (!isActiveAttendance(attendance)) {
                            reportLocationShareError(
                                "Check in before starting work location tracking."
                            )
                            return@addOnSuccessListener
                        }
                        if (!isValidWorkSessionId(attendance.getString("workSessionId"))) {
                            reportLocationShareError(
                                "This attendance record has no valid GPS session. Contact an administrator."
                            )
                            return@addOnSuccessListener
                        }
                        prepareLocationSharing(
                            jobId,
                            requestedAttendanceDate,
                            requestPermissions
                        )
                    }
                    .addOnFailureListener { exception ->
                        trackingVerificationInProgress = false
                        logFirestoreFailure(
                            "GET_DOCUMENT",
                            "/attendance/<authenticatedPhone>/records/$requestedAttendanceDate",
                            exception,
                            user.phoneNumber!!
                        )
                        reportLocationShareError(
                            "Could not verify today's attendance. Check your connection."
                        )
                    }
            }
            .addOnFailureListener { exception ->
                trackingVerificationInProgress = false
                logFirestoreFailure(
                    "GET_DOCUMENT",
                    "/users/<authenticatedPhone>",
                    exception,
                    user.phoneNumber!!
                )
                reportLocationShareError("Could not verify active employee access.")
            }
    }

    private fun prepareLocationSharing(
        jobId: String,
        date: String,
        requestPermissions: Boolean
    ) {
        val locationManager = getSystemService(LocationManager::class.java)
        if (!locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            reportLocationShareError("GPS is turned off. Enable device location and try again.")
            return
        }

        val fineGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarseGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (!fineGranted && !coarseGranted) {
            if (!requestPermissions) {
                reportLocationShareError(
                    "Location permission is needed to resume tracking. Open GPS Location Sharing to grant it."
                )
                return
            }
            pendingLocationShareJobId = jobId
            pendingLocationShareAttendanceDate = date
            locationPermission.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                )
            )
            return
        }

        requestNotificationPermissionOrStartSharing(jobId, date, requestPermissions)
    }

    private fun requestNotificationPermissionOrStartSharing(
        jobId: String,
        date: String,
        requestPermissions: Boolean
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            if (!requestPermissions) {
                reportLocationShareError(
                    "Notification permission is needed to resume visible location tracking."
                )
                return
            }
            pendingLocationShareJobId = jobId
            pendingLocationShareAttendanceDate = date
            locationNotificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        startLocationTrackingService(jobId, date)
    }

    private fun startLocationTrackingService(jobId: String, date: String) {
        val user = FirebaseAuth.getInstance().currentUser
        if (user == null || user.phoneNumber != employeePhone) {
            reportLocationShareError("Your login session changed. Sign in again and retry.")
            return
        }
        if (!LocationTrackingService.isRunning) {
            val intent = Intent(this, LocationTrackingService::class.java).apply {
                action = LocationTrackingService.ACTION_START
                putExtra(LocationTrackingService.EXTRA_EMPLOYEE_NAME, employeeName)
                putExtra(LocationTrackingService.EXTRA_EMPLOYEE_PHONE, employeePhone)
                putExtra(LocationTrackingService.EXTRA_JOB_ID, jobId)
                putExtra(LocationTrackingService.EXTRA_ATTENDANCE_DATE, date)
            }
            try {
                ContextCompat.startForegroundService(this, intent)
                postJobCallback(
                    "onGpsShareState",
                    JSONObject().put("status", "starting")
                )
            } catch (exception: IllegalStateException) {
                reportLocationShareError(
                    exception.localizedMessage ?: "Android could not start location sharing."
                )
            }
        }
    }

    private fun isActiveAttendance(snapshot: DocumentSnapshot): Boolean =
        snapshot.exists() &&
            snapshot.getString("status") == "Present" &&
            snapshot.getString("trackingStatus") == "active"

    private fun isValidWorkSessionId(workSessionId: String?): Boolean =
        workSessionId?.matches(
            Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        ) == true

    private fun reconcileAttendanceTracking() {
        if (employeeRole !in setOf("head", "technician") ||
            LocationTrackingService.isRunning ||
            trackingVerificationInProgress
        ) {
            return
        }
        val phone = authenticatedPhone(employeePhone) ?: return
        val date = attendanceDate()
        FirebaseFirestore.getInstance()
            .collection("attendance")
            .document(phone)
            .collection("records")
            .document(date)
            .get(Source.SERVER)
            .addOnSuccessListener { record ->
                if (isActiveAttendance(record) && !LocationTrackingService.isRunning) {
                    beginLocationSharing("", date, requestPermissions = false)
                }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure(
                    "GET_DOCUMENT",
                    "/attendance/<authenticatedPhone>/records/$date",
                    exception,
                    phone
                )
            }
    }

    private fun stopLocationSharingFromUi() {
        if (!LocationTrackingService.isRunning) {
            postJobCallback(
                "onGpsShareState",
                JSONObject().put("status", "stopped")
            )
            return
        }
        startService(
            Intent(this, LocationTrackingService::class.java)
                .setAction(LocationTrackingService.ACTION_STOP)
        )
    }

    private fun signOutAfterStoppingLocation() {
        val user = FirebaseAuth.getInstance().currentUser
        val completeSignOut = {
            if (LocationTrackingService.isRunning) {
                startService(
                    Intent(this, LocationTrackingService::class.java)
                        .setAction(LocationTrackingService.ACTION_STOP)
                )
            }
            myLocationListener?.remove()
            myLocationListener = null
            FirebaseAuth.getInstance().signOut()
            val intent = Intent(this, PhoneLoginActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
            }
            startActivity(intent)
            finish()
        }

        val phone = user?.phoneNumber
        if (LocationTrackingService.isRunning && !phone.isNullOrBlank()) {
            FirebaseFirestore.getInstance()
                .collection("employeeLocations")
                .document(phone)
                .update(
                    mapOf(
                        "sharingEnabled" to false,
                        "sharingStatus" to "stopped",
                        "statusUpdatedAt" to FieldValue.serverTimestamp()
                    )
                )
                .addOnCompleteListener { task ->
                    if (!task.isSuccessful) {
                        Log.w(
                            "EmployeeLocation",
                            "Could not sync stopped status before logout.",
                            task.exception
                        )
                    }
                    completeSignOut()
                }
        } else {
            completeSignOut()
        }
    }

    private fun listenToMyLocationDocument() {
        val user = FirebaseAuth.getInstance().currentUser
        val phone = authenticatedPhone(employeePhone)
        if (user == null || phone == null || employeeRole == "owner") {
            reportLocationShareError("Employee location details are unavailable.")
            return
        }

        myLocationListener?.remove()
        myLocationListener = FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .document(phone)
            .addSnapshotListener(
                com.google.firebase.firestore.MetadataChanges.INCLUDE
            ) { snapshot, exception ->
                if (exception != null) {
                    val firestoreException = exception as? FirebaseFirestoreException
                    val category = when (firestoreException?.code) {
                        FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                            "permission_denied"
                        FirebaseFirestoreException.Code.UNAUTHENTICATED ->
                            "authentication_failure"
                        FirebaseFirestoreException.Code.UNAVAILABLE,
                        FirebaseFirestoreException.Code.DEADLINE_EXCEEDED ->
                            "network_or_firestore_unavailable"
                        else -> "firestore_read_failure"
                    }
                    Log.e(
                        "EmployeeLocation",
                        "event=firestore_read_failed operation=own_location " +
                            "category=$category code=${firestoreException?.code ?: "none"} " +
                            "message=${exception.message}",
                        exception
                    )
                    reportLocationShareError(
                        exception.localizedMessage ?: "Could not load GPS sharing status."
                    )
                } else if (snapshot == null || !snapshot.exists()) {
                    val permissionDenied =
                        ContextCompat.checkSelfPermission(
                            this,
                            Manifest.permission.ACCESS_FINE_LOCATION
                        ) != PackageManager.PERMISSION_GRANTED &&
                            ContextCompat.checkSelfPermission(
                                this,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            ) != PackageManager.PERMISSION_GRANTED
                    postJobCallback(
                        "onMyLocationUpdated",
                        JSONObject()
                            .put("exists", false)
                            .put("permissionDenied", permissionDenied)
                            .put("serviceRunning", LocationTrackingService.isRunning)
                    )
                } else {
                    val updatedAt = snapshot.getTimestamp("updatedAt")
                    val capturedAt = snapshot.getTimestamp("capturedAt")
                    postJobCallback(
                        "onMyLocationUpdated",
                        JSONObject()
                            .put("exists", true)
                            .put("employeeId", snapshot.getString("employeeId") ?: phone)
                            .put("latitude", snapshot.getDouble("latitude") ?: JSONObject.NULL)
                            .put("longitude", snapshot.getDouble("longitude") ?: JSONObject.NULL)
                            .put("accuracy", snapshot.getDouble("accuracy") ?: JSONObject.NULL)
                            .put("sharingEnabled", snapshot.getBoolean("sharingEnabled") ?: false)
                            .put("sharingStatus", snapshot.getString("sharingStatus") ?: "stopped")
                            .put("jobId", snapshot.getString("jobId") ?: "")
                            .put("updatedAtMillis", updatedAt?.toDate()?.time ?: JSONObject.NULL)
                            .put("capturedAtMillis", capturedAt?.toDate()?.time ?: JSONObject.NULL)
                            .put(
                                "latestUploadStatus",
                                if (snapshot.metadata.hasPendingWrites()) "pending"
                                else snapshot.getString("latestUploadStatus") ?: "unknown"
                            )
                            .put(
                                "historyUploadStatus",
                                snapshot.getString("historyUploadStatus") ?: "unknown"
                            )
                            .put("gpsStatus", snapshot.getString("gpsStatus") ?: "unknown")
                            .put("networkStatus", snapshot.getString("networkStatus") ?: "unknown")
                            .put(
                                "permissionDenied",
                                snapshot.getString("sharingStatus") == "permission_disabled"
                            )
                            .put("historyRecordId", snapshot.getString("historyRecordId") ?: "")
                            .put("workSessionId", snapshot.getString("workSessionId") ?: "")
                            .put("pendingWrites", snapshot.metadata.hasPendingWrites())
                            .put("fromCache", snapshot.metadata.isFromCache)
                            .put("serviceRunning", LocationTrackingService.isRunning)
                    )
                }
            }
    }

    private fun markLocationPermissionDisabledIfNeeded() {
        if (employeeRole !in setOf("head", "technician") ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            return
        }

        if (FirebaseAuth.getInstance().currentUser == null) return
        val phone = authenticatedPhone(employeePhone) ?: return
        val reference = FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .document(phone)
        reference.get().addOnSuccessListener { document ->
            if (document.getBoolean("sharingEnabled") == true) {
                reference.update(
                    mapOf(
                        "sharingEnabled" to false,
                        "sharingStatus" to "permission_disabled",
                        "statusUpdatedAt" to FieldValue.serverTimestamp()
                    )
                ).addOnFailureListener { exception ->
                    Log.e(
                        "EmployeeLocation",
                        "Could not record disabled location permission.",
                        exception
                    )
                }
            }
        }.addOnFailureListener { exception ->
            Log.e(
                "EmployeeLocation",
                "Could not check the employee location sharing record.",
                exception
            )
        }
    }

    private fun reportLocationShareError(message: String) {
        postJobCallback(
            "onGpsShareError",
            JSONObject().put("message", message)
        )
    }

    override fun onStart() {
        super.onStart()
        if (!gpsStatusReceiverRegistered) {
            ContextCompat.registerReceiver(
                this,
                gpsStatusReceiver,
                IntentFilter(LocationTrackingService.ACTION_GPS_STATUS),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            gpsStatusReceiverRegistered = true
        }
        markLocationPermissionDisabledIfNeeded()
        reconcileAttendanceTracking()
        if (::webView.isInitialized && webView.url?.endsWith("index.html") == true) {
            webView.evaluateJavascript(
                "window.startJobUpdates && window.startJobUpdates(); window.refreshGpsLocationPage && window.refreshGpsLocationPage()",
                null
            )
        }
    }

    override fun onStop() {
        if (gpsStatusReceiverRegistered) {
            unregisterReceiver(gpsStatusReceiver)
            gpsStatusReceiverRegistered = false
        }
        assignedJobsListener?.remove()
        assignedJobsListener = null
        myLocationListener?.remove()
        myLocationListener = null
        super.onStop()
    }

    private fun loadOwnerJobs(firestore: FirebaseFirestore) {
        firestore.collection("jobs")
            .get(Source.SERVER)
            .addOnSuccessListener { snapshot ->
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject().put("jobs", jobDocumentsJson(snapshot.documents))
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("LIST_COLLECTION", "/jobs", exception)
                postJobCallback(
                    "onJobsLoaded",
                    JSONObject().put(
                        "jobsError",
                        exception.localizedMessage ?: "Could not load jobs from Firestore."
                    )
                )
            }
    }

    private fun createJob(
        role: String,
        employeeName: String,
        expectedPhone: String,
        payload: String
    ) {
        if (role != "owner") {
            postJobCallback("onJobSaved", JSONObject().put("error", "Only the Owner can create jobs."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postJobCallback(
                "onJobSaved",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }

        val input = try {
            JSONObject(payload)
        } catch (_: org.json.JSONException) {
            postJobCallback("onJobSaved", JSONObject().put("error", "Job details are invalid."))
            return
        }
        val jobId = input.optString("id")
        val title = input.optString("title").trim()
        val category = input.optString("category")
        val workType = input.optString("workType")
        val assignmentType = input.optString("assignmentType")
        val customerName = input.optString("customerName").trim()
        val customerPhone = input.optString("customerPhone").trim()
        val customerEmail = input.optString("customerEmail").trim()
        val site = input.optString("site").trim()
        val type = input.optString("type")
        val address = input.optString("address").trim()
        val city = input.optString("city").trim()
        val area = input.optString("area").trim()
        val pincode = input.optString("pincode").trim()
        val latitude = input.optString("latitude").trim()
        val longitude = input.optString("longitude").trim()
        val siteContact = input.optString("siteContact").trim()
        val siteContactPhone = input.optString("siteContactPhone").trim()
        val requirements = input.optString("requirements").trim()
        val materialsRequired = input.optString("materialsRequired").trim()
        val priority = input.optString("priority")
        val startDate = input.optString("startDate")
        val deadline = input.optString("deadline")
        val status = input.optString("status")
        val description = input.optString("description").trim()
        val instructions = input.optString("instructions").trim()
        val remarks = input.optString("remarks").trim()
        val work = jsonStringList(input.optJSONArray("work"))
        val members = jsonStringList(input.optJSONArray("members")).distinct()
        val memberNamesInput = input.optJSONObject("memberNames")
        val memberNames = members.associateWith { member ->
            memberNamesInput?.optString(member)?.takeIf { it.isNotBlank() } ?: member
        }

        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            title.isBlank() ||
            category !in setOf("CCTV", "Internet", "Wi-Fi", "Audio-Video", "Other") ||
            workType !in setOf("Installation", "Maintenance", "Repair", "Inspection", "Other") ||
            assignmentType !in setOf("Individual", "Group") ||
            customerName.isBlank() ||
            customerPhone.length < 7 ||
            (customerEmail.isNotBlank() && !android.util.Patterns.EMAIL_ADDRESS.matcher(customerEmail).matches()) ||
            site.isBlank() ||
            type !in setOf("Headquarter", "Outstation") ||
            priority !in setOf("Low", "Normal", "High", "Urgent") ||
            (startDate.isNotBlank() && deadline.isNotBlank() && startDate > deadline) ||
            (latitude.isNotBlank() && latitude.toDoubleOrNull()?.let { it in -90.0..90.0 } != true) ||
            (longitude.isNotBlank() && longitude.toDoubleOrNull()?.let { it in -180.0..180.0 } != true) ||
            status !in setOf("Draft", "Pending") ||
            work.isEmpty() ||
            (status == "Pending" && members.isEmpty()) ||
            (members.isNotEmpty() && assignmentType == "Individual" && members.size != 1) ||
            (members.isNotEmpty() && assignmentType == "Group" && members.size < 2) ||
            members.size > 50
        ) {
            postJobCallback(
                "onJobSaved",
                JSONObject().put("error", "Job details are incomplete or invalid.")
            )
            return
        }
        if (startDate.isNotBlank() && !startDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) ||
            deadline.isNotBlank() && !deadline.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))
        ) {
            postJobCallback("onJobSaved", JSONObject().put("error", "Job schedule dates are invalid."))
            return
        }

        val data = hashMapOf<String, Any>(
            "employee" to phone,
            "employeeName" to employeeName,
            "role" to role,
            "date" to attendanceDate(),
            "title" to title,
            "category" to category,
            "workType" to workType,
            "assignmentType" to assignmentType,
            "customerName" to customerName,
            "customerPhone" to customerPhone,
            "customerEmail" to customerEmail,
            "site" to site,
            "type" to type,
            "address" to address,
            "city" to city,
            "area" to area,
            "pincode" to pincode,
            "latitude" to latitude,
            "longitude" to longitude,
            "siteContact" to siteContact,
            "siteContactPhone" to siteContactPhone,
            "requirements" to requirements,
            "materialsRequired" to materialsRequired,
            "priority" to priority,
            "startDate" to startDate,
            "deadline" to deadline,
            "status" to status,
            "work" to work,
            "description" to description,
            "instructions" to instructions,
            "remarks" to remarks,
            "members" to members,
            "memberNames" to memberNames,
            "files" to emptyList<String>(),
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        val reference = FirebaseFirestore.getInstance()
            .collection("jobs")
            .document(jobId)

        FirebaseFirestore.getInstance()
            .runTransaction { transaction ->
                if (transaction.get(reference).exists()) {
                    throw IllegalStateException("JOB_ALREADY_EXISTS")
                }
                transaction.set(reference, data)
                true
            }
            .addOnSuccessListener {
                postJobCallback("onJobSaved", JSONObject().put("ok", true).put("id", jobId))
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("CREATE_DOCUMENT", "/jobs/$jobId", exception, phone)
                val message = exception.localizedMessage ?: "Could not save the job."
                postJobCallback(
                    "onJobSaved",
                    if (message.contains("JOB_ALREADY_EXISTS")) {
                        JSONObject().put("duplicate", true)
                    } else {
                        JSONObject().put("error", message)
                    }
                )
            }
    }

    private fun updateJobDraft(
        role: String,
        employeeName: String,
        expectedPhone: String,
        payload: String
    ) {
        if (role != "owner") {
            postJobCallback("onJobSaved", JSONObject().put("error", "Only the Owner can edit job drafts."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        val input = try {
            JSONObject(payload)
        } catch (_: org.json.JSONException) {
            postJobCallback("onJobSaved", JSONObject().put("error", "Job details are invalid."))
            return
        }
        val jobId = input.optString("id")
        val title = input.optString("title").trim()
        val members = jsonStringList(input.optJSONArray("members")).distinct()
        val memberNamesInput = input.optJSONObject("memberNames")
        val memberNames = members.associateWith { member ->
            memberNamesInput?.optString(member)?.takeIf { it.isNotBlank() } ?: member
        }
        val assignmentType = input.optString("assignmentType")
        val status = input.optString("status")
        if (phone == null ||
            !jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            title.isBlank() ||
            assignmentType !in setOf("Individual", "Group") ||
            status !in setOf("Draft", "Pending") ||
            (status == "Pending" && members.isEmpty()) ||
            (members.isNotEmpty() && assignmentType == "Individual" && members.size != 1) ||
            (members.isNotEmpty() && assignmentType == "Group" && members.size < 2) ||
            members.size > 50
        ) {
            postJobCallback("onJobSaved", JSONObject().put("error", "Job draft details are incomplete or invalid."))
            return
        }

        val updates = hashMapOf<String, Any>(
            "title" to title,
            "category" to input.optString("category"),
            "workType" to input.optString("workType"),
            "assignmentType" to assignmentType,
            "customerName" to input.optString("customerName").trim(),
            "customerPhone" to input.optString("customerPhone").trim(),
            "customerEmail" to input.optString("customerEmail").trim(),
            "site" to input.optString("site").trim(),
            "type" to input.optString("type"),
            "address" to input.optString("address").trim(),
            "city" to input.optString("city").trim(),
            "area" to input.optString("area").trim(),
            "pincode" to input.optString("pincode").trim(),
            "latitude" to input.optString("latitude").trim(),
            "longitude" to input.optString("longitude").trim(),
            "siteContact" to input.optString("siteContact").trim(),
            "siteContactPhone" to input.optString("siteContactPhone").trim(),
            "requirements" to input.optString("requirements").trim(),
            "materialsRequired" to input.optString("materialsRequired").trim(),
            "priority" to input.optString("priority"),
            "startDate" to input.optString("startDate"),
            "deadline" to input.optString("deadline"),
            "status" to status,
            "work" to jsonStringList(input.optJSONArray("work")),
            "description" to input.optString("description").trim(),
            "instructions" to input.optString("instructions").trim(),
            "remarks" to input.optString("remarks").trim(),
            "members" to members,
            "memberNames" to memberNames,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val auditReference = reference.collection("auditHistory").document()
        firestore.runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists() || existing.getString("status") != "Draft") {
                throw IllegalStateException("JOB_DRAFT_NOT_EDITABLE")
            }
            val previousStatus = existing.getString("status") ?: "Draft"
            transaction.update(reference, updates)
            transaction.set(
                auditReference,
                mapOf(
                    "action" to if (status == "Pending") "JOB_ASSIGNED" else "JOB_DRAFT_EDITED",
                    "previousStatus" to previousStatus,
                    "newStatus" to status,
                    "userName" to employeeName,
                    "userPhone" to phone,
                    "userRole" to role,
                    "at" to FieldValue.serverTimestamp(),
                    "remarks" to if (status == "Pending") "Draft reviewed and assigned." else "Draft updated."
                )
            )
            true
        }.addOnSuccessListener {
            postJobCallback("onJobSaved", JSONObject().put("ok", true).put("id", jobId))
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            val message = if (exception.localizedMessage?.contains("JOB_DRAFT_NOT_EDITABLE") == true) {
                "This job is no longer a draft and cannot be edited here."
            } else {
                exception.localizedMessage ?: "Could not update the job draft."
            }
            postJobCallback("onJobSaved", JSONObject().put("error", message))
        }
    }

    private fun cancelJob(
        role: String,
        employeeName: String,
        expectedPhone: String,
        jobId: String,
        reason: String
    ) {
        if (role != "owner") {
            postJobCallback("onJobCancelled", JSONObject().put("error", "Only the Owner can cancel jobs."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        val cleanReason = reason.trim()
        if (phone == null ||
            employeeName.isBlank() ||
            !jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            cleanReason.isBlank() ||
            cleanReason.length > 2000
        ) {
            postJobCallback("onJobCancelled", JSONObject().put("error", "Provide a valid cancellation reason."))
            return
        }
        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val auditReference = reference.collection("auditHistory").document()
        firestore.runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists()) throw IllegalStateException("JOB_NOT_FOUND")
            val previousStatus = existing.getString("status") ?: "Unknown"
            if (previousStatus !in setOf("Draft", "Pending", "Assigned") ||
                existing.get("startedAt") != null
            ) {
                throw IllegalStateException("JOB_CANNOT_CANCEL")
            }
            transaction.update(
                reference,
                mapOf(
                    "status" to "Cancelled",
                    "cancelReason" to cleanReason,
                    "cancelledBy" to phone,
                    "cancelledByName" to employeeName.trim(),
                    "cancelledAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            transaction.set(
                auditReference,
                jobAuditData(
                    "JOB_CANCELLED",
                    previousStatus,
                    "Cancelled",
                    employeeName.trim(),
                    phone,
                    role,
                    cleanReason
                )
            )
            true
        }.addOnSuccessListener {
            postJobCallback("onJobCancelled", JSONObject().put("ok", true).put("id", jobId))
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            val message = when {
                exception.message.orEmpty().contains("JOB_NOT_FOUND") -> "The job no longer exists."
                exception.message.orEmpty().contains("JOB_CANNOT_CANCEL") -> "Started or completed jobs cannot be cancelled."
                else -> exception.localizedMessage ?: "Could not cancel the job."
            }
            postJobCallback("onJobCancelled", JSONObject().put("error", message))
        }
    }

    private fun startJob(
        role: String,
        employeeName: String,
        expectedPhone: String,
        jobId: String
    ) {
        if (role !in setOf("head", "technician")) {
            postJobCallback("onJobStateChanged", JSONObject().put("error", "Only assigned employees can start work."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null || employeeName.isBlank()) {
            postJobCallback("onJobStateChanged", JSONObject().put("error", "Authenticated employee details are unavailable."))
            return
        }
        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) {
            postJobCallback("onJobStateChanged", JSONObject().put("error", "The selected job is invalid."))
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val auditReference = reference.collection("auditHistory").document()
        firestore.runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists()) throw IllegalStateException("JOB_NOT_FOUND")
            val assignedMembers = existing.get("members") as? List<*>
            if (assignedMembers?.contains(phone) != true) throw SecurityException("JOB_NOT_ASSIGNED")
            val previousStatus = existing.getString("status") ?: "Unknown"
            if (previousStatus in setOf("Completion Submitted", "Completed")) {
                throw IllegalStateException("JOB_CANNOT_START")
            }
            val isRework = previousStatus == "Rework Required"
            if (previousStatus !in setOf("Pending", "Assigned", "In Progress", "Rework Required")) {
                throw IllegalStateException("JOB_CANNOT_START")
            }
            val responses = mutableMapOf<String, String>()
            (existing.get("responses") as? Map<*, *>)?.forEach { (member, state) ->
                if (member is String && state is String) responses[member] = state
            }
            val memberStarts = mutableMapOf<String, Any>()
            if (!isRework) {
                (existing.get("memberStarts") as? Map<*, *>)?.forEach { (member, start) ->
                    if (member is String && start is Map<*, *>) {
                        memberStarts[member] = start.entries
                            .mapNotNull { (key, value) ->
                                if (key is String && value != null) key to value else null
                            }
                            .toMap()
                    }
                }
            }
            if (memberStarts.containsKey(phone) ||
                (previousStatus == "In Progress" && existing.getString("startedBy") == phone)
            ) {
                throw IllegalStateException("JOB_ALREADY_STARTED")
            }
            if (!isRework && responses[phone] !in setOf("Accepted", "In Progress")) {
                throw IllegalStateException("JOB_NOT_ACCEPTED")
            }
            responses[phone] = "In Progress"
            memberStarts[phone] = mapOf(
                "employeeName" to employeeName.trim(),
                "role" to role,
                "startedAt" to FieldValue.serverTimestamp()
            )
            val priorApproval = existing.get("approval") as? Map<*, *>
            val reworkContext = listOf(
                priorApproval?.get("rejectionReason") as? String,
                priorApproval?.get("reworkInstructions") as? String,
                priorApproval?.get("reopenReason") as? String
            ).filterNotNull().filter { it.isNotBlank() }.joinToString("\n")
            val updates = mutableMapOf<String, Any>(
                "status" to "In Progress",
                "memberStarts" to memberStarts,
                "responses" to responses,
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (previousStatus != "In Progress") {
                updates["startedAt"] = FieldValue.serverTimestamp()
                updates["startedBy"] = phone
                updates["startedByName"] = employeeName.trim()
                updates["startedByRole"] = role
            }
            transaction.update(reference, updates)
            transaction.set(
                auditReference,
                jobAuditData(
                    when {
                        isRework -> "REWORK_STARTED"
                        previousStatus == "In Progress" -> "JOB_MEMBER_STARTED"
                        else -> "JOB_STARTED"
                    },
                    previousStatus,
                    "In Progress",
                    employeeName.trim(),
                    phone,
                    role,
                    if (isRework) reworkContext else ""
                )
            )
            true
        }.addOnSuccessListener {
            postJobCallback(
                "onJobStateChanged",
                JSONObject().put("ok", true).put("id", jobId).put("status", "In Progress")
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            postJobCallback(
                "onJobStateChanged",
                JSONObject().put(
                    "error",
                    when {
                        exception.message.orEmpty().contains("JOB_NOT_FOUND") -> "The job no longer exists."
                        exception.message.orEmpty().contains("JOB_NOT_ASSIGNED") -> "You are not assigned to this job."
                        exception.message.orEmpty().contains("JOB_ALREADY_STARTED") -> "You have already started work on this job."
                        exception.message.orEmpty().contains("JOB_NOT_ACCEPTED") -> "Accept the assignment before starting work."
                        exception.message.orEmpty().contains("JOB_CANNOT_START") -> "This job cannot be started in its current state."
                        else -> exception.localizedMessage ?: "Could not start the job."
                    }
                )
            )
        }
    }

    private fun recordJobProgress(
        role: String,
        employeeName: String,
        expectedPhone: String,
        jobId: String,
        note: String
    ) {
        if (role !in setOf("head", "technician")) {
            postJobCallback("onJobProgressSaved", JSONObject().put("error", "Only assigned technicians can submit progress."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        val cleanNote = note.trim()
        if (phone == null ||
            !jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            cleanNote.isBlank() ||
            cleanNote.length > 2000 ||
            employeeName.isBlank()
        ) {
            postJobCallback("onJobProgressSaved", JSONObject().put("error", "Enter a valid progress update."))
            return
        }
        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val auditReference = reference.collection("auditHistory").document()
        firestore.runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists()) throw IllegalStateException("JOB_NOT_FOUND")
            if ((existing.get("members") as? List<*>)?.contains(phone) != true) {
                throw SecurityException("JOB_NOT_ASSIGNED")
            }
            if (existing.getString("status") != "In Progress") {
                throw IllegalStateException("JOB_NOT_IN_PROGRESS")
            }
            val memberStarts = existing.get("memberStarts") as? Map<*, *>
            if (memberStarts?.containsKey(phone) != true) {
                throw IllegalStateException("JOB_MEMBER_NOT_STARTED")
            }
            val progress = mutableMapOf<String, Any>()
            (existing.get("memberProgress") as? Map<*, *>)?.forEach { (member, record) ->
                if (member is String && record is Map<*, *>) {
                    progress[member] = record.entries.mapNotNull { (key, value) ->
                        if (key is String && value != null) key to value else null
                    }.toMap()
                }
            }
            val existingEntries = (progress[phone] as? Map<*, *>)?.get("entries") as? List<*>
            val entries = existingEntries?.mapNotNull { value ->
                (value as? Map<*, *>)?.entries?.mapNotNull { (key, item) ->
                    if (key is String && item != null) key to item else null
                }?.toMap()
            }?.toMutableList() ?: mutableListOf()
            if (entries.size >= 50) throw IllegalStateException("JOB_PROGRESS_LIMIT")
            entries.add(
                mapOf(
                    "note" to cleanNote,
                    "employeeName" to employeeName.trim(),
                    "updatedAt" to com.google.firebase.Timestamp.now()
                )
            )
            progress[phone] = mapOf("entries" to entries)
            transaction.update(
                reference,
                mapOf(
                    "memberProgress" to progress,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            transaction.set(
                auditReference,
                jobAuditData(
                    "PROGRESS_UPDATED",
                    "In Progress",
                    "In Progress",
                    employeeName.trim(),
                    phone,
                    role,
                    cleanNote
                )
            )
            true
        }.addOnSuccessListener {
            postJobCallback("onJobProgressSaved", JSONObject().put("ok", true).put("id", jobId))
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            val message = when {
                exception.message.orEmpty().contains("JOB_NOT_FOUND") -> "The job no longer exists."
                exception.message.orEmpty().contains("JOB_NOT_ASSIGNED") -> "You are not assigned to this job."
                exception.message.orEmpty().contains("JOB_NOT_IN_PROGRESS") -> "Progress can only be recorded while the job is in progress."
                exception.message.orEmpty().contains("JOB_MEMBER_NOT_STARTED") -> "Start your part of the team job before reporting progress."
                exception.message.orEmpty().contains("JOB_PROGRESS_LIMIT") -> "This job has reached the progress update limit for your account."
                else -> exception.localizedMessage ?: "Could not save the progress update."
            }
            postJobCallback("onJobProgressSaved", JSONObject().put("error", message))
        }
    }

    private fun openCompletionPhotoPicker(role: String, source: String) {
        if (role !in setOf("head", "technician")) {
            postJobCallback(
                "onJobPhotoPickerError",
                JSONObject().put("error", "Only assigned employees can select completion photos.")
            )
            return
        }
        if (source !in setOf("camera", "gallery")) {
            postJobCallback(
                "onJobPhotoPickerError",
                JSONObject().put("error", "Choose either the camera or gallery.")
            )
            return
        }
        runOnUiThread {
            if (!::webView.isInitialized) {
                postJobCallback(
                    "onJobPhotoPickerError",
                    JSONObject().put("error", "The job completion page is not ready.")
                )
                return@runOnUiThread
            }
            requestedCompletionPhotoSource = source
            webView.evaluateJavascript(
                "window.openAndroidCompletionPhotoInput && window.openAndroidCompletionPhotoInput()",
                null
            )
        }
    }

    private fun uploadJobCompletionPhotos(
        role: String,
        expectedPhone: String,
        jobId: String,
        selectedImageCount: Int
    ) {
        if (role !in setOf("head", "technician")) {
            postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "Only assigned employees can upload completion photos."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "Authenticated employee details are unavailable."))
            return
        }
        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) {
            postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "The selected job is invalid."))
            return
        }
        val existingUpload = uploadedCompletionPhotos
        if (existingUpload != null) {
            if (existingUpload.jobId == jobId && existingUpload.phone == phone) {
                postJobCallback(
                    "onJobCompletionPhotosUploaded",
                    JSONObject()
                        .put("ok", true)
                        .put("id", jobId)
                        .put("attemptId", existingUpload.attemptId)
                        .put("imageCount", existingUpload.paths.size)
                )
            } else {
                postJobCallback(
                    "onJobCompletionPhotosUploaded",
                    JSONObject().put("error", "Discard the previous photo upload before uploading photos for another job.")
                )
            }
            return
        }
        val imageUris = pendingCompletionImageUris.toList()
        if (imageUris.size !in 1..MAX_COMPLETION_IMAGES || selectedImageCount != imageUris.size) {
            postJobCallback(
                "onJobCompletionPhotosUploaded",
                JSONObject().put("error", "Select between 1 and $MAX_COMPLETION_IMAGES completion photos.")
            )
            return
        }
        val images = try {
            imageUris.map(::inspectCompletionImage)
        } catch (exception: Exception) {
            postJobCallback(
                "onJobCompletionPhotosUploaded",
                JSONObject().put("error", exception.localizedMessage ?: "A selected photo could not be read.")
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val attemptId = UUID.randomUUID().toString()
        reference.get(Source.SERVER).addOnSuccessListener { job ->
            if (!job.exists()) {
                postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "The job no longer exists."))
                return@addOnSuccessListener
            }
            val assignedMembers = job.get("members") as? List<*>
            if (assignedMembers?.contains(phone) != true) {
                postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "You are not assigned to this job."))
                return@addOnSuccessListener
            }
            if (job.getString("status") != "In Progress") {
                postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", "The job must be in progress before its photos can be uploaded."))
                return@addOnSuccessListener
            }

            uploadCompletionImages(
                jobId,
                phone,
                attemptId,
                images,
                onProgress = { message ->
                    postJobCallback(
                        "onJobUploadProgress",
                        JSONObject().put("id", jobId).put("message", message)
                    )
                },
                onFailure = { message ->
                    postJobCallback("onJobCompletionPhotosUploaded", JSONObject().put("error", message))
                },
                onSuccess = { imagePaths ->
                    uploadedCompletionPhotos = UploadedCompletionPhotos(
                        jobId = jobId,
                        phone = phone,
                        attemptId = attemptId,
                        paths = imagePaths,
                        images = images
                    )
                    postJobCallback(
                        "onJobCompletionPhotosUploaded",
                        JSONObject()
                            .put("ok", true)
                            .put("id", jobId)
                            .put("attemptId", attemptId)
                            .put("imageCount", imagePaths.size)
                    )
                }
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("GET_DOCUMENT", "/jobs/$jobId", exception, phone)
            postJobCallback(
                "onJobCompletionPhotosUploaded",
                JSONObject().put(
                    "error",
                    exception.localizedMessage ?: "Could not verify the job before uploading photos."
                )
            )
        }
    }

    private fun submitJobCompletion(
        role: String,
        employeeName: String,
        expectedPhone: String,
        jobId: String,
        payload: String,
        attemptId: String
    ) {
        if (role !in setOf("head", "technician")) {
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "Only assigned employees can submit completion."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null || employeeName.isBlank()) {
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "Authenticated employee details are unavailable."))
            return
        }
        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) {
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "The selected job is invalid."))
            return
        }
        val input = try {
            JSONObject(payload)
        } catch (_: org.json.JSONException) {
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "Completion details are invalid."))
            return
        }
        val workPerformed = input.optString("workPerformed").trim()
        val problemIdentified = input.optString("problemIdentified").trim()
        val solutionProvided = input.optString("solutionProvided").trim()
        val remarks = input.optString("remarks").trim()
        val materialsUsed = input.optString("materialsUsed").trim()
        val sparePartsUsed = input.optString("sparePartsUsed").trim()
        val customerFeedback = input.optString("customerFeedback").trim()
        if (workPerformed.isBlank() || problemIdentified.isBlank() ||
            solutionProvided.isBlank() || remarks.isBlank() ||
            workPerformed.length > 5000 || problemIdentified.length > 3000 ||
            solutionProvided.length > 5000 || remarks.length > 2000 ||
            materialsUsed.length > 2000 || sparePartsUsed.length > 2000 ||
            customerFeedback.length > 2000
        ) {
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "Complete all required fields and keep each entry within its limit."))
            return
        }
        val upload = uploadedCompletionPhotos
        if (upload == null || upload.jobId != jobId || upload.phone != phone ||
            upload.attemptId != attemptId || upload.paths.isEmpty()
        ) {
            postJobCallback(
                "onJobCompletionSubmitted",
                JSONObject().put("error", "Upload the required completion photos successfully before submitting.")
            )
            return
        }

        val reference = FirebaseFirestore.getInstance().collection("jobs").document(jobId)
        reference.get(Source.SERVER).addOnSuccessListener { job ->
            if (!job.exists()) {
                postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "The job no longer exists."))
                return@addOnSuccessListener
            }
            val assignedMembers = job.get("members") as? List<*>
            if (assignedMembers?.contains(phone) != true) {
                postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "You are not assigned to this job."))
                return@addOnSuccessListener
            }
            if (job.getString("status") != "In Progress") {
                postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", "The job must be in progress before submitting completion."))
                return@addOnSuccessListener
            }
            val imageMetadata = upload.images.zip(upload.paths).map { (image, path) ->
                mapOf<String, Any>(
                    "path" to path,
                    "fileName" to image.fileName,
                    "contentType" to image.contentType,
                    "sizeBytes" to image.sizeBytes
                )
            }
            saveJobCompletionSubmission(
                reference,
                jobId,
                attemptId,
                role,
                employeeName.trim(),
                phone,
                input,
                workPerformed,
                problemIdentified,
                solutionProvided,
                remarks,
                materialsUsed,
                sparePartsUsed,
                customerFeedback,
                upload.paths,
                imageMetadata
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("GET_DOCUMENT", "/jobs/$jobId", exception, phone)
            postJobCallback(
                "onJobCompletionSubmitted",
                JSONObject().put(
                    "error",
                    exception.localizedMessage ?: "Could not verify the job before submitting completion."
                )
            )
        }
    }

    private fun removeSelectedCompletionPhoto(index: Int) {
        if (index !in pendingCompletionImageUris.indices) return
        val removedUri = pendingCompletionImageUris[index]
        pendingCompletionImageUris = pendingCompletionImageUris.toMutableList().apply {
            removeAt(index)
        }
        if (removedUri == selectedCameraCaptureUri) {
            selectedCameraCaptureFile?.delete()
            selectedCameraCaptureUri = null
            selectedCameraCaptureFile = null
        }
    }

    private fun createCompletionCameraIntent(): Intent? {
        val cameraIntent = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
        if (cameraIntent.resolveActivity(packageManager) == null) return null

        val captureDirectory = File(cacheDir, "job-completion-photos")
        if (!captureDirectory.exists() && !captureDirectory.mkdirs()) {
            throw IllegalStateException("Could not create a temporary camera photo.")
        }
        val captureFile = File.createTempFile("completion-", ".jpg", captureDirectory)
        val captureUri = try {
            FileProvider.getUriForFile(
                this,
                "$packageName.fileprovider",
                captureFile
            )
        } catch (exception: Exception) {
            captureFile.delete()
            throw exception
        }
        cameraIntent.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, captureUri)
        cameraIntent.clipData = ClipData.newRawUri("Completion photo", captureUri)
        cameraIntent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        )
        pendingCameraCaptureUri = captureUri
        pendingCameraCaptureFile = captureFile
        return cameraIntent
    }

    private fun clearSelectedCompletionPhotos() {
        pendingCompletionImageUris = emptyList()
        selectedCameraCaptureFile?.delete()
        selectedCameraCaptureUri = null
        selectedCameraCaptureFile = null
    }

    private fun discardJobCompletionPhotos(
        role: String,
        expectedPhone: String,
        jobId: String,
        attemptId: String
    ) {
        val phone = authenticatedPhone(expectedPhone)
        val upload = uploadedCompletionPhotos
        if (role !in setOf("head", "technician") || phone == null ||
            upload == null || upload.jobId != jobId ||
            upload.phone != phone || upload.attemptId != attemptId
        ) {
            postJobCallback(
                "onJobCompletionPhotosDiscarded",
                JSONObject().put("id", jobId).put("error", "The unsubmitted photo upload could not be identified.")
            )
            return
        }
        cleanupUnlinkedCompletionImages(upload.paths) { cleaned ->
            uploadedCompletionPhotos = null
            postJobCallback(
                "onJobCompletionPhotosDiscarded",
                JSONObject()
                    .put("id", jobId)
                    .put("attemptId", attemptId)
                    .put(
                        "error",
                        if (cleaned) "" else "Some unsubmitted photos could not be removed from Storage."
                    )
            )
        }
    }

    private fun inspectCompletionImage(uri: Uri): CompletionImageUpload {
        val contentType = contentResolver.getType(uri)
            ?: throw IllegalArgumentException("A selected file has no image content type.")
        val allowedTypes = setOf(
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/heic",
            "image/heif",
            "image/avif"
        )
        if (contentType !in allowedTypes) {
            throw IllegalArgumentException("Use a JPEG, PNG, WebP, HEIC, HEIF, or AVIF photo.")
        }
        val input = contentResolver.openInputStream(uri)
            ?: throw IllegalArgumentException("A selected photo could not be opened.")
        var sizeBytes = 0L
        input.use { stream ->
            val buffer = ByteArray(8192)
            while (true) {
                val bytesRead = stream.read(buffer)
                if (bytesRead < 0) break
                sizeBytes += bytesRead
                if (sizeBytes > MAX_COMPLETION_IMAGE_BYTES) {
                    throw IllegalArgumentException("Each photo must be no larger than 5 MB.")
                }
            }
        }
        if (sizeBytes <= 0L) {
            throw IllegalArgumentException("Each photo must be larger than 0 bytes.")
        }
        val displayName = contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                cursor.getString(cursor.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME))
            } else {
                null
            }
        }?.takeIf { it.isNotBlank() } ?: "completion-photo"
        val safeFileName = displayName
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .take(120)
        return CompletionImageUpload(uri, contentType, sizeBytes, safeFileName)
    }

    private fun uploadCompletionImages(
        jobId: String,
        phone: String,
        attemptId: String,
        images: List<CompletionImageUpload>,
        onProgress: (String) -> Unit,
        onFailure: (String) -> Unit,
        onSuccess: (List<String>) -> Unit
    ) {
        val storage = FirebaseStorage.getInstance()
        val uploadedPaths = mutableListOf<String>()

        fun failAndCleanUp(message: String) {
            cleanupUnlinkedCompletionImages(uploadedPaths) { cleaned ->
                onFailure(
                    if (cleaned) message
                    else "$message Some unlinked photos could not be cleaned up; contact an administrator."
                )
            }
        }

        fun uploadNext(index: Int) {
            if (index >= images.size) {
                onSuccess(uploadedPaths.toList())
                return
            }
            val image = images[index]
            val imageReference = storage.reference
                .child("job-completions/$jobId/$attemptId/${UUID.randomUUID()}")
            val metadata = StorageMetadata.Builder()
                .setContentType(image.contentType)
                .setCustomMetadata("attemptId", attemptId)
                .setCustomMetadata("uploaderPhone", phone)
                .build()
            imageReference.putFile(image.uri, metadata)
                .addOnProgressListener { snapshot ->
                    val percent = if (snapshot.totalByteCount > 0L) {
                        (snapshot.bytesTransferred * 100L / snapshot.totalByteCount).toInt()
                    } else {
                        0
                    }
                    onProgress("Uploading photo ${index + 1} of ${images.size} ($percent%)")
                }
                .addOnSuccessListener {
                    uploadedPaths.add(imageReference.path)
                    uploadNext(index + 1)
                }
                .addOnFailureListener { exception ->
                    Log.e(JOB_COMPLETION_STORAGE_TAG, "Photo upload failed for job $jobId.", exception)
                    failAndCleanUp(
                        exception.localizedMessage ?: "Could not upload a completion photo."
                    )
                }
        }

        onProgress("Uploading ${images.size} completion photo${if (images.size == 1) "" else "s"}…")
        uploadNext(0)
    }

    private fun cleanupUnlinkedCompletionImages(
        paths: List<String>,
        onComplete: (Boolean) -> Unit
    ) {
        val storage = FirebaseStorage.getInstance()
        fun deleteNext(index: Int, allDeleted: Boolean) {
            if (index >= paths.size) {
                onComplete(allDeleted)
                return
            }
            storage.reference.child(paths[index]).delete()
                .addOnSuccessListener { deleteNext(index + 1, allDeleted) }
                .addOnFailureListener { exception ->
                    Log.e(JOB_COMPLETION_STORAGE_TAG, "Could not delete an unlinked completion photo.", exception)
                    deleteNext(index + 1, false)
                }
        }
        deleteNext(0, true)
    }

    private fun loadJobCompletionImage(
        role: String,
        expectedPhone: String,
        jobId: String,
        imagePath: String,
        targetId: String
    ) {
        fun fail(message: String) {
            postJobCallback(
                "onJobCompletionImageLoaded",
                JSONObject().put("targetId", targetId).put("error", message)
            )
        }

        if (role !in setOf("owner", "head", "technician") ||
            !jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            !targetId.matches(Regex("[A-Za-z0-9_-]{1,160}")) ||
            !imagePath.matches(
                Regex(
                    "^job-completions/${Regex.escape(jobId)}/[0-9a-f-]{36}/[0-9a-f-]{36}$"
                )
            )
        ) {
            fail("The selected completion photo is invalid.")
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            fail("Authenticated employee phone is unavailable.")
            return
        }

        val imageReference = FirebaseStorage.getInstance().reference.child(imagePath)
        imageReference.metadata
            .addOnSuccessListener { metadata ->
                val contentType = metadata.contentType
                if (contentType == null || contentType !in setOf(
                        "image/jpeg",
                        "image/png",
                        "image/webp",
                        "image/heic",
                        "image/heif",
                        "image/avif"
                    )
                ) {
                    fail("The stored file is not a supported completion photo.")
                    return@addOnSuccessListener
                }
                imageReference.getBytes(MAX_COMPLETION_IMAGE_BYTES)
                    .addOnSuccessListener { bytes ->
                        postJobCallback(
                            "onJobCompletionImageLoaded",
                            JSONObject()
                                .put("targetId", targetId)
                                .put("contentType", contentType)
                                .put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                        )
                    }
                    .addOnFailureListener { exception ->
                        Log.e(JOB_COMPLETION_STORAGE_TAG, "Could not read completion photo for job $jobId.", exception)
                        fail(exception.localizedMessage ?: "Could not load this completion photo.")
                    }
            }
            .addOnFailureListener { exception ->
                Log.e(JOB_COMPLETION_STORAGE_TAG, "Could not verify completion photo for job $jobId.", exception)
                fail(exception.localizedMessage ?: "Could not load this completion photo.")
            }
    }

    private fun saveJobCompletionSubmission(
        reference: com.google.firebase.firestore.DocumentReference,
        jobId: String,
        attemptId: String,
        role: String,
        employeeName: String,
        phone: String,
        input: JSONObject,
        workPerformed: String,
        problemIdentified: String,
        solutionProvided: String,
        remarks: String,
        materialsUsed: String,
        sparePartsUsed: String,
        customerFeedback: String,
        imagePaths: List<String>,
        imageMetadata: List<Map<String, Any>>
    ) {
        val auditReference = reference.collection("auditHistory").document()
        val attemptReference = reference.collection("completionAttempts").document(attemptId)
        FirebaseFirestore.getInstance().runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists()) throw IllegalStateException("JOB_NOT_FOUND")
            val assignedMembers = existing.get("members") as? List<*>
            if (assignedMembers?.contains(phone) != true) throw SecurityException("JOB_NOT_ASSIGNED")
            val previousStatus = existing.getString("status") ?: "Unknown"
            if (previousStatus != "In Progress") throw IllegalStateException("JOB_NOT_IN_PROGRESS")
            if (transaction.get(attemptReference).exists()) {
                throw IllegalStateException("COMPLETION_ATTEMPT_EXISTS")
            }
            val attemptNumber = ((existing.getLong("completionAttemptCount") ?: 0L) + 1L).toInt()
            val submittedAt = FieldValue.serverTimestamp()
            val completion = hashMapOf<String, Any>(
                "attemptId" to attemptId,
                "attemptNumber" to attemptNumber,
                "workPerformed" to workPerformed,
                "problemIdentified" to problemIdentified,
                "solutionProvided" to solutionProvided,
                "remarks" to remarks,
                "materialsUsed" to materialsUsed,
                "sparePartsUsed" to sparePartsUsed,
                "customerFeedback" to customerFeedback,
                "customerConfirmed" to input.optBoolean("customerConfirmed", false),
                "imagePaths" to imagePaths,
                "imageMetadata" to imageMetadata,
                "submittedBy" to phone,
                "submittedByName" to employeeName,
                "submittedByRole" to role,
                "submittedAt" to submittedAt
            )
            val attempt = HashMap(completion)
            attempt["jobId"] = jobId
            attempt["status"] = "Submitted"
            val pendingApproval = mapOf("status" to "Pending")
            transaction.set(attemptReference, attempt)
            transaction.update(
                reference,
                mapOf(
                    "status" to "Completion Submitted",
                    "completion" to completion,
                    "completionAttemptCount" to attemptNumber,
                    "approval" to pendingApproval,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            transaction.set(
                auditReference,
                jobAuditData(
                    if (attemptNumber == 1) "COMPLETION_SUBMITTED" else "COMPLETION_RESUBMITTED",
                    previousStatus,
                    "Completion Submitted",
                    employeeName,
                    phone,
                    role,
                    "Attempt $attemptNumber"
                )
            )
            attemptNumber
        }.addOnSuccessListener { attemptNumber ->
            pendingCompletionImageUris = emptyList()
            selectedCameraCaptureFile?.delete()
            selectedCameraCaptureUri = null
            selectedCameraCaptureFile = null
            uploadedCompletionPhotos = null
            postJobCallback(
                "onJobCompletionSubmitted",
                JSONObject()
                    .put("ok", true)
                    .put("id", jobId)
                    .put("attemptNumber", attemptNumber)
                    .put("imageCount", imagePaths.size)
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            val message = when {
                exception.message.orEmpty().contains("JOB_NOT_FOUND") -> "The job no longer exists."
                exception.message.orEmpty().contains("JOB_NOT_ASSIGNED") -> "You are not assigned to this job."
                exception.message.orEmpty().contains("JOB_NOT_IN_PROGRESS") -> "The job must be in progress before submitting completion."
                exception.message.orEmpty().contains("COMPLETION_ATTEMPT_EXISTS") -> "This completion attempt already exists. Refresh the job before trying again."
                else -> exception.localizedMessage ?: "Could not save completion details."
            }
            postJobCallback("onJobCompletionSubmitted", JSONObject().put("error", message))
        }
    }

    private fun reviewJob(
        role: String,
        employeeName: String,
        expectedPhone: String,
        jobId: String,
        action: String,
        reason: String,
        instructions: String,
        remarks: String
    ) {
        if (role != "owner") {
            postJobCallback("onJobReviewed", JSONObject().put("error", "Only the Owner can review or reopen jobs."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null || employeeName.isBlank()) {
            postJobCallback("onJobReviewed", JSONObject().put("error", "Authenticated Owner details are unavailable."))
            return
        }
        val reviewReason = reason.trim()
        val reworkInstructions = instructions.trim()
        val reviewRemarks = remarks.trim()
        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            action !in setOf("APPROVE", "REJECT", "REOPEN")
        ) {
            postJobCallback("onJobReviewed", JSONObject().put("error", "The selected review action is invalid."))
            return
        }
        if ((action == "REJECT" && (reviewReason.isBlank() || reworkInstructions.isBlank())) ||
            (action == "REOPEN" && reviewReason.isBlank()) ||
            reviewReason.length > 2000 || reworkInstructions.length > 3000 ||
            reviewRemarks.length > 2000
        ) {
            postJobCallback("onJobReviewed", JSONObject().put("error", "Provide the required review reason and rework instructions."))
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val reference = firestore.collection("jobs").document(jobId)
        val eventId = UUID.randomUUID().toString()
        val auditReference = reference.collection("auditHistory").document(eventId)
        val approvalReference = reference.collection("approvalHistory").document(eventId)
        firestore.runTransaction { transaction ->
            val existing = transaction.get(reference)
            if (!existing.exists()) throw IllegalStateException("JOB_NOT_FOUND")
            val previousStatus = existing.getString("status") ?: "Unknown"
            val nextStatus: String
            val approval: Map<String, Any>
            val approvalStatus: String
            val currentCompletion = existing.get("completion") as? Map<*, *>
            val attemptNumber = (currentCompletion?.get("attemptNumber") as? Number)?.toInt() ?: 0

            when (action) {
                "APPROVE", "REJECT" -> {
                    if (previousStatus != "Completion Submitted") {
                        throw IllegalStateException("JOB_NOT_AWAITING_REVIEW")
                    }
                    val submitter = currentCompletion?.get("submittedBy") as? String
                    if (submitter.isNullOrBlank()) throw IllegalStateException("COMPLETION_DATA_MISSING")
                    val attemptId = currentCompletion?.get("attemptId") as? String
                        ?: "attempt-$attemptNumber"
                    if (!attemptId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) {
                        throw IllegalStateException("COMPLETION_DATA_MISSING")
                    }
                    val attemptReference = reference.collection("completionAttempts")
                        .document(attemptId)
                    val savedAttempt = transaction.get(attemptReference)
                    if (!savedAttempt.exists() || savedAttempt.getString("submittedBy") != submitter) {
                        throw IllegalStateException("COMPLETION_DATA_MISSING")
                    }
                    if (action == "APPROVE") {
                        nextStatus = "Completed"
                        approvalStatus = "Approved"
                        approval = mapOf(
                            "status" to approvalStatus,
                            "approvedBy" to phone,
                            "approvedByName" to employeeName.trim(),
                            "approvedAt" to FieldValue.serverTimestamp(),
                            "remarks" to reviewRemarks
                        )
                    } else {
                        nextStatus = "Rework Required"
                        approvalStatus = "Rejected"
                        approval = mapOf(
                            "status" to approvalStatus,
                            "rejectedBy" to phone,
                            "rejectedByName" to employeeName.trim(),
                            "rejectedAt" to FieldValue.serverTimestamp(),
                            "rejectionReason" to reviewReason,
                            "reworkInstructions" to reworkInstructions,
                            "remarks" to reviewRemarks
                        )
                    }
                }
                else -> {
                    if (previousStatus != "Completed") throw IllegalStateException("JOB_NOT_COMPLETED")
                    nextStatus = "Rework Required"
                    approvalStatus = "Reopened"
                    approval = mapOf(
                        "status" to approvalStatus,
                        "reopenedBy" to phone,
                        "reopenedByName" to employeeName.trim(),
                        "reopenedAt" to FieldValue.serverTimestamp(),
                        "reopenReason" to reviewReason
                    )
                }
            }

            transaction.update(
                reference,
                mutableMapOf<String, Any>(
                    "status" to nextStatus,
                    "approval" to approval,
                    "updatedAt" to FieldValue.serverTimestamp()
                ).apply {
                    if (action == "APPROVE") {
                        val approvedCompletion = currentCompletion
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING")
                        put("completedAt", FieldValue.serverTimestamp())
                        put("completedBy", approvedCompletion["submittedBy"] as? String
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING"))
                        put("completedByPhone", approvedCompletion["submittedBy"] as? String
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING"))
                        put("completedByName", approvedCompletion["submittedByName"] as? String
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING"))
                        put("completedByRole", approvedCompletion["submittedByRole"] as? String
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING"))
                        put("completionDescription", approvedCompletion["workPerformed"] as? String
                            ?: throw IllegalStateException("COMPLETION_DATA_MISSING"))
                    }
                }
            )
            val eventAction = when (action) {
                "APPROVE" -> "COMPLETION_APPROVED"
                "REJECT" -> "COMPLETION_REJECTED"
                else -> "JOB_REOPENED"
            }
            val eventRemarks = listOf(reviewReason, reworkInstructions, reviewRemarks)
                .filter { it.isNotBlank() }
                .joinToString("\n")
            transaction.set(
                approvalReference,
                mapOf(
                    "action" to eventAction,
                    "status" to approvalStatus,
                    "previousStatus" to previousStatus,
                    "newStatus" to nextStatus,
                    "userName" to employeeName.trim(),
                    "userPhone" to phone,
                    "userRole" to role,
                    "at" to FieldValue.serverTimestamp(),
                    "remarks" to eventRemarks,
                    "attemptNumber" to attemptNumber
                )
            )
            transaction.set(
                auditReference,
                jobAuditData(
                    eventAction,
                    previousStatus,
                    nextStatus,
                    employeeName.trim(),
                    phone,
                    role,
                    eventRemarks
                )
            )
            nextStatus
        }.addOnSuccessListener { nextStatus ->
            postJobCallback(
                "onJobReviewed",
                JSONObject().put("ok", true).put("id", jobId).put("status", nextStatus)
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
            postJobCallback(
                "onJobReviewed",
                JSONObject().put(
                    "error",
                    when {
                        exception.message.orEmpty().contains("JOB_NOT_FOUND") -> "The job no longer exists."
                        exception.message.orEmpty().contains("JOB_NOT_AWAITING_REVIEW") -> "This job is no longer waiting for Owner review."
                        exception.message.orEmpty().contains("COMPLETION_DATA_MISSING") -> "The saved completion attempt is missing or inconsistent."
                        exception.message.orEmpty().contains("JOB_NOT_COMPLETED") -> "Only a completed job can be reopened."
                        else -> exception.localizedMessage ?: "Could not save the Owner review."
                    }
                )
            )
        }
    }

    private fun jobAuditData(
        action: String,
        previousStatus: String,
        newStatus: String,
        userName: String,
        userPhone: String,
        userRole: String,
        remarks: String
    ): Map<String, Any> = mapOf(
        "action" to action,
        "previousStatus" to previousStatus,
        "newStatus" to newStatus,
        "userName" to userName,
        "userPhone" to userPhone,
        "userRole" to userRole,
        "at" to FieldValue.serverTimestamp(),
        "remarks" to remarks
    )

    private fun loadJobHistory(role: String, expectedPhone: String, jobId: String) {
        if (role !in setOf("owner", "head", "technician")) {
            postJobCallback("onJobHistoryLoaded", JSONObject().put("error", "Job history is unavailable for this role."))
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null || !jobId.matches(Regex("[A-Za-z0-9_-]{1,80}"))) {
            postJobCallback("onJobHistoryLoaded", JSONObject().put("error", "Authenticated employee or job details are invalid."))
            return
        }
        val reference = FirebaseFirestore.getInstance().collection("jobs").document(jobId)
        reference.get(Source.SERVER).addOnSuccessListener { job ->
            if (!job.exists()) {
                postJobCallback("onJobHistoryLoaded", JSONObject().put("error", "The job no longer exists."))
                return@addOnSuccessListener
            }
            val assignedMembers = job.get("members") as? List<*>
            if (role != "owner" && assignedMembers?.contains(phone) != true) {
                postJobCallback("onJobHistoryLoaded", JSONObject().put("error", "You are not assigned to this job."))
                return@addOnSuccessListener
            }
            val attemptsTask = reference.collection("completionAttempts")
                .orderBy("attemptNumber")
                .get(Source.SERVER)
            val auditsTask = reference.collection("auditHistory")
                .orderBy("at")
                .get(Source.SERVER)
            val approvalsTask = reference.collection("approvalHistory")
                .orderBy("at")
                .get(Source.SERVER)
            val history = mutableMapOf(
                "attempts" to JSONArray(),
                "audit" to JSONArray(),
                "approvals" to JSONArray()
            )
            val errors = mutableListOf<String>()
            var remainingQueries = 3

            fun finishHistoryQuery() {
                remainingQueries -= 1
                if (remainingQueries != 0) return
                postJobCallback(
                    "onJobHistoryLoaded",
                    JSONObject()
                        .put("id", jobId)
                        .put("attempts", history.getValue("attempts"))
                        .put("audit", history.getValue("audit"))
                        .put("approvals", history.getValue("approvals"))
                        .put("error", errors.joinToString("\n"))
                )
            }

            fun collectHistory(
                resultKey: String,
                collectionName: String,
                task: com.google.android.gms.tasks.Task<QuerySnapshot>
            ) {
                task.addOnSuccessListener { snapshot ->
                    history[resultKey] = historyDocumentsJson(snapshot.documents)
                    finishHistoryQuery()
                }.addOnFailureListener { exception ->
                    val path = "/jobs/$jobId/$collectionName"
                    logFirestoreFailure("LIST_COLLECTION", path, exception, phone)
                    val detail = if (
                        (exception as? FirebaseFirestoreException)?.code ==
                        FirebaseFirestoreException.Code.PERMISSION_DENIED
                    ) {
                        "Permission denied reading $collectionName. Check the deployed Firestore rules for this job and employee."
                    } else {
                        exception.localizedMessage ?: "Could not load $collectionName."
                    }
                    errors += detail
                    finishHistoryQuery()
                }
            }

            collectHistory("attempts", "completionAttempts", attemptsTask)
            collectHistory("audit", "auditHistory", auditsTask)
            collectHistory("approvals", "approvalHistory", approvalsTask)
        }.addOnFailureListener { exception ->
            logFirestoreFailure("GET_DOCUMENT", "/jobs/$jobId", exception, phone)
            postJobCallback(
                "onJobHistoryLoaded",
                JSONObject().put("id", jobId).put(
                    "error",
                    exception.localizedMessage ?: "Could not load the job."
                )
            )
        }
    }

    private fun historyDocumentsJson(documents: List<DocumentSnapshot>): JSONArray =
        JSONArray().apply {
            documents.forEach { document ->
                val json = JSONObject().put("id", document.id)
                document.data?.forEach { (key, value) ->
                    json.put(key, firestoreValueToJson(value))
                }
                put(json)
            }
        }

    private fun firestoreValueToJson(value: Any?): Any? = when (value) {
        null -> JSONObject.NULL
        is com.google.firebase.Timestamp -> value.toDate().time
        is Map<*, *> -> JSONObject().apply {
            value.forEach { (key, nestedValue) ->
                if (key is String) put(key, firestoreValueToJson(nestedValue))
            }
        }
        is List<*> -> JSONArray().apply {
            value.forEach { addValue -> put(firestoreValueToJson(addValue)) }
        }
        else -> value
    }

    private fun respondToJob(
        role: String,
        expectedPhone: String,
        jobId: String,
        response: String
    ) {
        if (role !in setOf("head", "technician")) {
            postJobCallback(
                "onJobResponseSaved",
                JSONObject().put("error", "Only assigned employees can respond to jobs.")
            )
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postJobCallback(
                "onJobResponseSaved",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }
        if (!jobId.matches(Regex("[A-Za-z0-9_-]{1,80}")) ||
            response !in setOf("Accepted", "Rejected")
        ) {
            postJobCallback(
                "onJobResponseSaved",
                JSONObject().put("error", "The selected job response is invalid.")
            )
            return
        }

        val reference = FirebaseFirestore.getInstance()
            .collection("jobs")
            .document(jobId)
        FirebaseFirestore.getInstance()
            .runTransaction { transaction ->
                val existing = transaction.get(reference)
                if (!existing.exists()) {
                    throw IllegalStateException("JOB_NOT_FOUND")
                }
                val assignedMembers = existing.get("members") as? List<*>
                if (assignedMembers?.contains(phone) != true) {
                    throw SecurityException("JOB_NOT_ASSIGNED")
                }
                if (existing.getString("status") == "Completed") {
                    throw IllegalStateException("JOB_ALREADY_COMPLETED")
                }
                if (existing.getString("status") == "In Progress" && response == "Rejected") {
                    throw IllegalStateException("JOB_CANNOT_DECLINE_STARTED")
                }

                val responses = (existing.get("responses") as? Map<*, *>)
                    ?.entries
                    ?.mapNotNull { (member, state) ->
                        if (member is String && state is String) member to state else null
                    }
                    ?.toMap(mutableMapOf())
                    ?: mutableMapOf()
                val previous = responses[phone] ?: "Pending"
                val allowed = previous == "Pending"
                if (!allowed) {
                    throw IllegalStateException("JOB_INVALID_RESPONSE_TRANSITION")
                }

                responses[phone] = response
                transaction.update(
                    reference,
                    mapOf(
                        "responses" to responses,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
                true
            }
            .addOnSuccessListener {
                postJobCallback(
                    "onJobResponseSaved",
                    JSONObject().put("ok", true).put("id", jobId).put("response", response)
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("UPDATE_DOCUMENT", "/jobs/$jobId", exception, phone)
                val message = exception.localizedMessage ?: "Could not save your job response."
                postJobCallback(
                    "onJobResponseSaved",
                    JSONObject().put(
                        "error",
                        when {
                            message.contains("JOB_NOT_FOUND") -> "The job no longer exists."
                            message.contains("JOB_NOT_ASSIGNED") -> "You are not assigned to this job."
                            message.contains("JOB_ALREADY_COMPLETED") -> "This job is already completed."
                            message.contains("JOB_CANNOT_DECLINE_STARTED") -> "Work has already started on this team job; it can no longer be declined."
                            message.contains("JOB_INVALID_RESPONSE_TRANSITION") -> "This job response has already been submitted or is no longer available."
                            else -> message
                        }
                    )
                )
            }
    }

    private fun jobDocumentsJson(documents: List<DocumentSnapshot>): JSONArray =
        JSONArray().apply {
            documents.sortedByDescending { it.get("date") as? String ?: "" }
                .forEach { document ->
                    put(jobDocumentJson(document))
                }
        }

    private fun jobDocumentJson(document: DocumentSnapshot): JSONObject {
        val data = document.data ?: emptyMap()
        val memberNames = JSONObject()
        (data["memberNames"] as? Map<*, *>)?.forEach { (phone, name) ->
            if (phone is String && name is String) {
                memberNames.put(phone, name)
            }
        }
        val responses = JSONObject()
        (data["responses"] as? Map<*, *>)?.forEach { (phone, response) ->
            if (phone is String && response is String) {
                responses.put(phone, response)
            }
        }
        val memberStarts = firestoreValueToJson(data["memberStarts"]) as? JSONObject
        val memberProgress = firestoreValueToJson(data["memberProgress"]) as? JSONObject
        val createdAtMillis =
            (data["createdAt"] as? com.google.firebase.Timestamp)?.toDate()?.time
        val completion = data["completion"] as? Map<*, *>
        val approval = data["approval"] as? Map<*, *>
        val completedAtMillis =
            ((approval?.get("approvedAt") ?: data["completedAt"]) as? com.google.firebase.Timestamp)
                ?.toDate()?.time
        val startedAtMillis =
            (data["startedAt"] as? com.google.firebase.Timestamp)?.toDate()?.time
        val cancelledAtMillis =
            (data["cancelledAt"] as? com.google.firebase.Timestamp)?.toDate()?.time
        return JSONObject()
            .put("id", document.id)
            .put("employee", data["employee"] as? String ?: "")
            .put("employeeName", data["employeeName"] as? String ?: "")
            .put("role", data["role"] as? String ?: "")
            .put("date", data["date"] as? String ?: document.id)
            .put("title", data["title"] as? String ?: "")
            .put("category", data["category"] as? String ?: "")
            .put("workType", data["workType"] as? String ?: "")
            .put("assignmentType", data["assignmentType"] as? String ?: "")
            .put("site", data["site"] as? String ?: "")
            .put("customer", data["customer"] as? String ?: "")
            .put("customerName", data["customerName"] as? String ?: "")
            .put(
                "customerPhone",
                data["customerPhone"] as? String ?: data["customerMobile"] as? String ?: ""
            )
            .put("customerMobile", data["customerMobile"] as? String ?: "")
            .put("customerEmail", data["customerEmail"] as? String ?: "")
            .put("type", data["type"] as? String ?: "")
            .put("address", data["address"] as? String ?: "")
            .put("city", data["city"] as? String ?: "")
            .put("area", data["area"] as? String ?: "")
            .put("pincode", data["pincode"] as? String ?: "")
            .put("latitude", data["latitude"] as? String ?: "")
            .put("longitude", data["longitude"] as? String ?: "")
            .put("siteContact", data["siteContact"] as? String ?: "")
            .put("siteContactPhone", data["siteContactPhone"] as? String ?: "")
            .put("requirements", data["requirements"] as? String ?: "")
            .put("materialsRequired", data["materialsRequired"] as? String ?: "")
            .put("priority", data["priority"] as? String ?: "")
            .put("startDate", data["startDate"] as? String ?: "")
            .put("deadline", data["deadline"] as? String ?: "")
            .put("status", data["status"] as? String ?: "Unknown")
            .put("cancelReason", data["cancelReason"] as? String ?: "")
            .put("cancelledByName", data["cancelledByName"] as? String ?: "")
            .put("cancelledAtMillis", cancelledAtMillis ?: JSONObject.NULL)
            .put("work", jsonArray(data["work"]))
            .put("description", data["description"] as? String ?: "")
            .put("instructions", data["instructions"] as? String ?: "")
            .put("remarks", data["remarks"] as? String ?: "")
            .put("members", jsonArray(data["members"]))
            .put("memberNames", memberNames)
            .put("memberStarts", memberStarts ?: JSONObject())
            .put("memberProgress", memberProgress ?: JSONObject())
            .put("responses", responses)
            .put("files", jsonArray(data["files"]))
            .put("completion", firestoreValueToJson(completion))
            .put("approval", firestoreValueToJson(approval))
            .put("completionAttemptCount", (data["completionAttemptCount"] as? Number)?.toInt() ?: 0)
            .put("startedBy", data["startedBy"] as? String ?: "")
            .put("startedByName", data["startedByName"] as? String ?: "")
            .put("startedByRole", data["startedByRole"] as? String ?: "")
            .put("startedAtMillis", startedAtMillis ?: JSONObject.NULL)
            .put("completedBy", data["completedBy"] as? String ?: completion?.get("submittedBy") as? String ?: "")
            .put("completedByPhone", data["completedByPhone"] as? String ?: data["completedBy"] as? String ?: completion?.get("submittedBy") as? String ?: "")
            .put("completedByName", data["completedByName"] as? String ?: completion?.get("submittedByName") as? String ?: "")
            .put("completedByRole", data["completedByRole"] as? String ?: completion?.get("submittedByRole") as? String ?: "")
            .put("completionDescription", data["completionDescription"] as? String ?: completion?.get("workPerformed") as? String ?: "")
            .put("completedAtMillis", completedAtMillis ?: JSONObject.NULL)
            .put("createdAtMillis", createdAtMillis ?: JSONObject.NULL)
    }

    private fun jobEmployeesJson(profiles: List<DocumentSnapshot>): JSONArray =
        JSONArray().apply {
            profiles.forEach { profile ->
                val role = jobEmployeeRole(profile) ?: return@forEach
                val name = (profile.get("name") as? String)
                    ?.takeIf { it.isNotBlank() } ?: profile.id
                put(
                    JSONObject()
                        .put("phone", profile.id)
                        .put("name", name)
                        .put("role", role)
                        .put("active", isActiveProfile(profile))
                )
            }
        }

    private fun jsonStringList(array: JSONArray?): List<String> {
        if (array == null) return emptyList()
        return (0 until array.length()).mapNotNull { index ->
            array.optString(index).takeIf { it.isNotBlank() && it != "null" }
        }
    }

    private fun jsonArray(value: Any?): JSONArray {
        val array = JSONArray()
        (value as? List<*>)?.forEach { item ->
            if (item is String) array.put(item)
        }
        return array
    }

    private fun postJobCallback(callback: String, payload: JSONObject) {
        val encodedPayload = JSONObject.quote(payload.toString())
        runOnUiThread {
            if (::webView.isInitialized) {
                if (callback == "onGpsAvailabilityChanged" ||
                    callback == "onMyLocationUpdated"
                ) {
                    Log.d(
                        "EmployeeLocation",
                        "event=webview_gps_callback_dispatched callback=$callback"
                    )
                }
                webView.evaluateJavascript(
                    "window.$callback && window.$callback($encodedPayload)",
                    null
                )
            } else if (callback == "onGpsAvailabilityChanged" ||
                callback == "onMyLocationUpdated"
            ) {
                Log.w(
                    "EmployeeLocation",
                    "event=webview_gps_callback_dropped reason=webview_not_initialized " +
                        "callback=$callback"
                )
            }
        }
    }

    private fun loadAttendance(role: String, expectedPhone: String) {
        logAttendanceIdentity(role, expectedPhone)
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            Log.e(
                ATTENDANCE_LOG_TAG,
                "Attendance load blocked before Firestore read: authenticated phone does not match launch identity."
            )
            postAttendanceCallback(
                "onAttendanceLoaded",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }

        if (role !in setOf("owner", "head", "technician")) {
            postAttendanceCallback(
                "onAttendanceLoaded",
                JSONObject().put("error", "Attendance is unavailable for this role.")
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        if (role == "owner") {
            loadOwnerAttendance(firestore)
            return
        }

        val attendancePath = "/attendance/<authenticatedPhone>/records"
        Log.i(
            ATTENDANCE_LOG_TAG,
            "Firestore start op=GET_COLLECTION path=$attendancePath role=$role"
        )
        firestore.collection("attendance")
            .document(phone)
            .collection("records")
            .get()
            .addOnSuccessListener { snapshot ->
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Firestore success op=GET_COLLECTION path=$attendancePath documents=${snapshot.size()}"
                )
                postAttendanceCallback(
                    "onAttendanceLoaded",
                    attendanceResponse(snapshot.documents)
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_COLLECTION", attendancePath, exception, phone)
                postAttendanceCallback(
                    "onAttendanceLoaded",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not load attendance."
                    )
                )
            }
    }

    private fun loadOwnerAttendance(firestore: FirebaseFirestore) {
        Log.i(
            ATTENDANCE_LOG_TAG,
            "Firestore start op=LIST_COLLECTION path=/users purpose=owner-attendance"
        )
        firestore.collection("users")
            .get(Source.SERVER)
            .addOnSuccessListener { employeeSnapshot ->
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Firestore success op=LIST_COLLECTION path=/users documents=${employeeSnapshot.size()}"
                )
                val employees = employeeSnapshot.documents
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Owner attendance profile filter: reportProfiles=${employees.size}"
                )
                val tasks = employees.map { employee ->
                    val attendancePath = "/attendance/<employeePhone>/records"
                    Log.i(
                        ATTENDANCE_LOG_TAG,
                        "Firestore start op=GET_COLLECTION path=$attendancePath purpose=owner-attendance"
                    )
                    firestore.collection("attendance")
                        .document(employee.id)
                        .collection("records")
                        .get(Source.SERVER)
                        .addOnSuccessListener { snapshot ->
                            Log.i(
                                ATTENDANCE_LOG_TAG,
                                "Firestore success op=GET_COLLECTION path=$attendancePath documents=${snapshot.size()}"
                            )
                        }
                        .addOnFailureListener { exception ->
                            logFirestoreFailure(
                                "GET_COLLECTION",
                                attendancePath,
                                exception,
                                employee.id
                            )
                        }
                }

                if (tasks.isEmpty()) {
                    postAttendanceCallback(
                        "onAttendanceLoaded",
                        attendanceResponse(
                            emptyList(),
                            employees
                        )
                    )
                    return@addOnSuccessListener
                }

                Tasks.whenAllComplete(tasks)
                    .addOnSuccessListener { completedTasks ->
                        val attendanceDocuments = mutableListOf<DocumentSnapshot>()
                        val failedEmployees = JSONArray()
                        var failedReads = 0

                        completedTasks.forEachIndexed { index, task ->
                            if (task.isSuccessful) {
                                val snapshot = task.result as? QuerySnapshot
                                if (snapshot != null) {
                                    attendanceDocuments.addAll(snapshot.documents)
                                } else {
                                    failedReads++
                                    failedEmployees.put(employees[index].id)
                                }
                            } else {
                                failedReads++
                                failedEmployees.put(employees[index].id)
                            }
                        }

                        val response = attendanceResponse(attendanceDocuments, employees)
                        if (failedReads > 0) {
                            val warning = response.optString("warning")
                            val readWarning =
                                "Attendance could not be loaded for $failedReads of ${employees.size} members. Those rows are marked Data Unavailable; check access or connection and retry."
                            response.put(
                                "warning",
                                listOf(warning, readWarning)
                                    .filter { it.isNotBlank() }
                                    .joinToString(" ")
                            )
                            response.put("failedEmployees", failedEmployees)
                        }

                        postAttendanceCallback(
                            "onAttendanceLoaded",
                            response
                        )
                    }
                    .addOnFailureListener { exception ->
                        logFirestoreFailure(
                            "WAIT_FOR_EMPLOYEE_ATTENDANCE_READS",
                            "/attendance/<employeePhone>/records",
                            exception
                        )
                        postAttendanceCallback(
                            "onAttendanceLoaded",
                            JSONObject().put(
                                "error",
                                exception.localizedMessage ?: "Could not load employee attendance."
                            )
                        )
                    }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("LIST_COLLECTION", "/users", exception)
                postAttendanceCallback(
                    "onAttendanceLoaded",
                    JSONObject().put(
                        "error",
                        exception.localizedMessage ?: "Could not load the employee list."
                    )
                )
            }
    }

    private fun saveOwnerAttendance(
        role: String,
        expectedPhone: String,
        targetPhone: String,
        date: String,
        status: String
    ) {
        if (role != "owner" || authenticatedPhone(expectedPhone) == null) {
            postAttendanceCallback(
                "onOwnerAttendanceSaved",
                JSONObject().put("error", "Only the authenticated owner can correct attendance.")
            )
            return
        }
        if (status !in setOf("Present", "Half-Day", "Absent", "Paid Leave")) {
            postAttendanceCallback(
                "onOwnerAttendanceSaved",
                JSONObject().put("error", "Choose Present, Half-Day, Absent, or Paid Leave.")
            )
            return
        }
        if (!targetPhone.matches(Regex("\\+[1-9][0-9]{7,14}")) ||
            !isValidAttendanceCorrectionDate(date)
        ) {
            postAttendanceCallback(
                "onOwnerAttendanceSaved",
                JSONObject().put("error", "Choose an active employee and a valid date up to today.")
            )
            return
        }

        val firestore = FirebaseFirestore.getInstance()
        val profileReference = firestore.collection("users").document(targetPhone)
        val attendanceReference = firestore.collection("attendance")
            .document(targetPhone)
            .collection("records")
            .document(date)
        val attendancePath = "/attendance/$targetPhone/records/$date"
        firestore.runTransaction { transaction ->
            val profile = transaction.get(profileReference)
            val employeeRole = profile.getString("role")
            if (!profile.exists() || profile.get("active") != true ||
                employeeRole !in setOf("head", "technician")
            ) {
                throw IllegalStateException("ATTENDANCE_TARGET_INVALID")
            }
            val employeeName = profile.getString("name").orEmpty()
            val existing = transaction.get(attendanceReference)
            val correction = mapOf(
                "employeeName" to employeeName,
                "role" to employeeRole.orEmpty(),
                "status" to status,
                "trackingStatus" to "not_required",
                "checkedOutAt" to FieldValue.delete()
            )
            if (existing.exists()) {
                transaction.update(attendanceReference, correction)
            } else {
                transaction.set(
                    attendanceReference,
                    mapOf(
                        "employee" to targetPhone,
                        "employeeName" to employeeName,
                        "role" to employeeRole.orEmpty(),
                        "date" to date,
                        "status" to status,
                        "trackingStatus" to "not_required",
                        "workSessionId" to UUID.randomUUID().toString(),
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
            }
            employeeName to employeeRole.orEmpty()
        }.addOnSuccessListener { (employeeName, employeeRole) ->
            Log.i(
                ATTENDANCE_LOG_TAG,
                "Firestore success op=OWNER_ATTENDANCE_CORRECTION path=$attendancePath"
            )
            postAttendanceCallback(
                "onOwnerAttendanceSaved",
                JSONObject()
                    .put("ok", true)
                    .put(
                        "record",
                        JSONObject()
                            .put("employee", targetPhone)
                            .put("employeeName", employeeName)
                            .put("role", employeeRole)
                            .put("date", date)
                            .put("status", status)
                            .put("trackingStatus", "not_required")
                    )
            )
        }.addOnFailureListener { exception ->
            logFirestoreFailure(
                "OWNER_ATTENDANCE_CORRECTION",
                attendancePath,
                exception,
                targetPhone
            )
            val message = if (exception.message.orEmpty().contains("ATTENDANCE_TARGET_INVALID")) {
                "Only active Head Technicians and Technicians can have attendance records."
            } else {
                exception.localizedMessage ?: "Could not save the attendance correction."
            }
            postAttendanceCallback(
                "onOwnerAttendanceSaved",
                JSONObject().put("error", message)
            )
        }
    }

    private fun isValidAttendanceCorrectionDate(date: String): Boolean {
        if (!date.matches(Regex("\\d{4}-\\d{2}-\\d{2}"))) return false
        val formatter = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            isLenient = false
        }
        val position = ParsePosition(0)
        val parsed = formatter.parse(date, position) ?: return false
        return position.index == date.length &&
            formatter.format(parsed) == date &&
            date <= attendanceDate()
    }

    private fun markAttendance(
        role: String,
        employeeName: String,
        expectedPhone: String,
        status: String
    ) {
        logAttendanceIdentity(role, expectedPhone)
        if (status !in setOf("Present", "Half-Day", "Absent")) {
            postAttendanceCallback(
                "onAttendanceMarked",
                JSONObject().put("error", "Choose Present, Half-Day, or Absent.")
            )
            return
        }
        if (role == "owner") {
            Log.w(
                ATTENDANCE_LOG_TAG,
                "Attendance create blocked locally: role=owner path=/attendance/<employeePhone>/records/<date>"
            )
            postAttendanceCallback(
                "onAttendanceMarked",
                JSONObject().put("error", "Owner attendance is not recorded.")
            )
            return
        }

        if (role != "head" && role != "technician") {
            postAttendanceCallback(
                "onAttendanceMarked",
                JSONObject().put("error", "Attendance is unavailable for this role.")
            )
            return
        }

        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            Log.e(
                ATTENDANCE_LOG_TAG,
                "Attendance create blocked before Firestore transaction: authenticated phone does not match launch identity."
            )
            postAttendanceCallback(
                "onAttendanceMarked",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }

        val profilePath = "/users/<authenticatedPhone>"
        FirebaseFirestore.getInstance()
            .collection("users")
            .document(phone)
            .get(Source.SERVER)
            .addOnSuccessListener { profile ->
                val profileRole = profile.getString("role")
                if (!profile.exists() || profile.get("active") != true ||
                    profileRole != role || profileRole !in setOf("head", "technician")
                ) {
                    Log.w(
                        ATTENDANCE_LOG_TAG,
                        "Attendance check-in blocked: profile is not active and authorized."
                    )
                    postAttendanceCallback(
                        "onAttendanceMarked",
                        JSONObject().put("error", "An active employee profile is required.")
                    )
                    return@addOnSuccessListener
                }
                val verifiedEmployeeName = profile.getString("name")
                    ?.takeIf { it.isNotBlank() }
                    ?: employeeName
                createAttendanceIfAbsent(role, verifiedEmployeeName, phone, status)
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_DOCUMENT", profilePath, exception, phone)
                postAttendanceCallback(
                    "onAttendanceMarked",
                    JSONObject().put("error", "Could not verify your employee profile.")
                )
            }
    }

    private fun checkOutAttendance(role: String, expectedPhone: String) {
        if (role !in setOf("head", "technician")) {
            postAttendanceCallback(
                "onAttendanceCheckedOut",
                JSONObject().put("error", "Attendance checkout is unavailable for this role.")
            )
            return
        }
        val phone = authenticatedPhone(expectedPhone)
        if (phone == null) {
            postAttendanceCallback(
                "onAttendanceCheckedOut",
                JSONObject().put("error", "Authenticated employee phone is unavailable.")
            )
            return
        }
        val date = attendanceDate()
        val firestore = FirebaseFirestore.getInstance()
        firestore.collection("users")
            .document(phone)
            .get(Source.SERVER)
            .addOnSuccessListener { profile ->
                if (!profile.exists() || profile.get("active") != true ||
                    profile.getString("role") != role
                ) {
                    postAttendanceCallback(
                        "onAttendanceCheckedOut",
                        JSONObject().put("error", "An active employee profile is required.")
                    )
                    return@addOnSuccessListener
                }

                val attendancePath = "/attendance/<authenticatedPhone>/records/$date"
                val attendanceReference = firestore.collection("attendance")
                    .document(phone)
                    .collection("records")
                    .document(date)
                firestore.runTransaction { transaction ->
                    val record = transaction.get(attendanceReference)
                    if (!record.exists() || record.getString("status") != "Present" ||
                        record.getString("trackingStatus") == "checked_out"
                    ) {
                        throw IllegalStateException("ATTENDANCE_NOT_ACTIVE")
                    }
                    transaction.update(
                        attendanceReference,
                        mapOf(
                            "status" to "Checked Out",
                            "trackingStatus" to "checked_out",
                            "checkedOutAt" to FieldValue.serverTimestamp()
                        )
                    )
                    true
                }.addOnSuccessListener {
                    Log.i(
                        ATTENDANCE_LOG_TAG,
                        "Firestore success op=ATTENDANCE_CHECKOUT path=$attendancePath"
                    )
                    stopLocationTrackingAfterCheckout(phone)
                    postAttendanceCallback(
                        "onAttendanceCheckedOut",
                        JSONObject()
                            .put("ok", true)
                            .put("date", date)
                            .put("status", "Checked Out")
                            .put("trackingStatus", "checked_out")
                    )
                }.addOnFailureListener { exception ->
                    logFirestoreFailure(
                        "ATTENDANCE_CHECKOUT",
                        attendancePath,
                        exception,
                        phone
                    )
                    val message = if (
                        exception.message.orEmpty().contains("ATTENDANCE_NOT_ACTIVE")
                    ) {
                        "Today's attendance is not active or was already checked out."
                    } else {
                        exception.localizedMessage ?: "Could not save checkout."
                    }
                    postAttendanceCallback(
                        "onAttendanceCheckedOut",
                        JSONObject().put("error", message)
                    )
                }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure(
                    "GET_DOCUMENT",
                    "/users/<authenticatedPhone>",
                    exception,
                    phone
                )
                postAttendanceCallback(
                    "onAttendanceCheckedOut",
                    JSONObject().put("error", "Could not verify your employee profile.")
                )
            }
    }

    private fun stopLocationTrackingAfterCheckout(phone: String) {
        if (LocationTrackingService.isRunning) {
            startService(
                Intent(this, LocationTrackingService::class.java)
                    .setAction(LocationTrackingService.ACTION_STOP)
            )
            return
        }

        val locationReference = FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .document(phone)
        locationReference.get(Source.SERVER)
            .addOnSuccessListener { snapshot ->
                if (!snapshot.exists()) return@addOnSuccessListener
                locationReference.update(
                    mapOf(
                        "sharingEnabled" to false,
                        "sharingStatus" to "stopped",
                        "statusUpdatedAt" to FieldValue.serverTimestamp()
                    )
                ).addOnFailureListener { exception ->
                    logFirestoreFailure(
                        "LOCATION_STOP_AFTER_CHECKOUT",
                        "/employeeLocations/<authenticatedPhone>",
                        exception,
                        phone
                    )
                }
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure(
                    "LOCATION_STOP_AFTER_CHECKOUT_READ",
                    "/employeeLocations/<authenticatedPhone>",
                    exception,
                    phone
                )
            }
    }

    private fun createAttendanceIfAbsent(
        role: String,
        employeeName: String,
        phone: String,
        status: String
    ) {
        val date = attendanceDate()
        val reference = FirebaseFirestore.getInstance()
            .collection("attendance")
            .document(phone)
            .collection("records")
            .document(date)
        val record = hashMapOf(
            "employee" to phone,
            "employeeName" to employeeName,
            "role" to role,
            "date" to date,
            "status" to status,
            "trackingStatus" to if (status == "Present") "active" else "not_required",
            "workSessionId" to UUID.randomUUID().toString(),
            "createdAt" to FieldValue.serverTimestamp()
        )

        val attendancePath = "/attendance/<authenticatedPhone>/records/$date"
        Log.i(
            ATTENDANCE_LOG_TAG,
            "Firestore start op=GET_DOCUMENT path=$attendancePath purpose=attendance-read-diagnostic"
        )
        reference.get()
            .addOnSuccessListener { snapshot ->
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Firestore success op=GET_DOCUMENT path=$attendancePath exists=${snapshot.exists()}"
                )
                if (snapshot.exists()) {
                    Log.w(
                        ATTENDANCE_LOG_TAG,
                        "Attendance duplicate detected op=GET_DOCUMENT path=$attendancePath"
                    )
                    postAttendanceCallback(
                        "onAttendanceMarked",
                        JSONObject().put("duplicate", true)
                    )
                    return@addOnSuccessListener
                }

                createAttendanceTransaction(
                    reference = reference,
                    record = record,
                    attendancePath = attendancePath,
                    phone = phone,
                    employeeName = employeeName,
                    role = role,
                    date = date,
                    status = status
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_DOCUMENT", attendancePath, exception, phone)
                postAttendanceCallback(
                    "onAttendanceMarked",
                    JSONObject().put(
                        "error",
                        attendanceFirestoreError(
                            exception,
                            "Could not read today's attendance."
                        )
                    )
                )
            }
    }

    private fun createAttendanceTransaction(
        reference: com.google.firebase.firestore.DocumentReference,
        record: Map<String, Any>,
        attendancePath: String,
        phone: String,
        employeeName: String,
        role: String,
        date: String,
        status: String
    ) {
        Log.i(
            ATTENDANCE_LOG_TAG,
            "Firestore start op=TRANSACTION path=$attendancePath role=$role"
        )
        FirebaseFirestore.getInstance()
            .runTransaction { transaction ->
                val existing = try {
                    Log.i(
                        ATTENDANCE_LOG_TAG,
                        "Firestore transaction step=READ path=$attendancePath"
                    )
                    transaction.get(reference)
                } catch (exception: Exception) {
                    logFirestoreFailure(
                        "TRANSACTION_READ",
                        attendancePath,
                        exception,
                        phone
                    )
                    throw exception
                }
                if (existing.exists()) {
                    Log.w(
                        ATTENDANCE_LOG_TAG,
                        "Attendance duplicate detected op=TRANSACTION_READ path=$attendancePath"
                    )
                    throw IllegalStateException("ATTENDANCE_ALREADY_MARKED")
                }
                try {
                    transaction.set(reference, record)
                    Log.i(
                        ATTENDANCE_LOG_TAG,
                        "Firestore transaction step=CREATE_STAGED path=$attendancePath"
                    )
                } catch (exception: Exception) {
                    logFirestoreFailure(
                        "TRANSACTION_CREATE_STAGE",
                        attendancePath,
                        exception,
                        phone
                    )
                    throw exception
                }
                true
            }
            .addOnSuccessListener {
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Firestore success op=TRANSACTION_COMMIT path=$attendancePath"
                )
                // Start only after Firestore confirms the attendance transaction.
                if (status == "Present" && role in setOf("head", "technician")) {
                    beginLocationSharing("", date)
                }
                postAttendanceCallback(
                    "onAttendanceMarked",
                    JSONObject()
                        .put("ok", true)
                        .put(
                            "record",
                            JSONObject()
                                .put("employee", phone)
                                .put("employeeName", employeeName)
                                .put("role", role)
                                .put("date", date)
                                .put("status", status)
                                .put(
                                    "trackingStatus",
                                    if (status == "Present") "active" else "not_required"
                                )
                        )
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure(
                    "TRANSACTION_COMMIT",
                    attendancePath,
                    exception,
                    phone
                )
                val message = attendanceFirestoreError(
                    exception,
                    "Could not save attendance."
                )
                val result = if (message.contains("ATTENDANCE_ALREADY_MARKED")) {
                    JSONObject().put("duplicate", true)
                } else {
                    JSONObject().put("error", message)
                }
                postAttendanceCallback("onAttendanceMarked", result)
            }
    }

    private fun attendanceFirestoreError(exception: Exception, fallback: String): String {
        if (exception is FirebaseFirestoreException &&
            exception.code == FirebaseFirestoreException.Code.PERMISSION_DENIED
        ) {
            return "Firestore denied attendance access. The deployed rules must allow active employees to read and create their own attendance record."
        }
        return exception.localizedMessage ?: fallback
    }

    private fun authenticatedPhone(expectedPhone: String): String? {
        val phone = FirebaseAuth.getInstance().currentUser?.phoneNumber
        return phone?.takeIf { it.isNotBlank() && it == expectedPhone }
    }

    private fun logAttendanceIdentity(role: String, expectedPhone: String) {
        val authPhone = FirebaseAuth.getInstance().currentUser?.phoneNumber
        Log.i(
            ATTENDANCE_LOG_TAG,
            "Attendance identity role=$role authUserPresent=${FirebaseAuth.getInstance().currentUser != null} " +
                "authPhoneMatchesLaunchPhone=${authPhone != null && authPhone == expectedPhone}"
        )

        if (authPhone.isNullOrBlank()) {
            Log.e(ATTENDANCE_LOG_TAG, "Cannot inspect profile: authenticated phone is unavailable.")
            return
        }

        val profilePath = "/users/<authenticatedPhone>"
        Log.i(ATTENDANCE_LOG_TAG, "Firestore start op=GET_DOCUMENT path=$profilePath purpose=attendance-diagnostic")
        FirebaseFirestore.getInstance()
            .collection("users")
            .document(authPhone)
            .get()
            .addOnSuccessListener { profile ->
                val profileRole = profile.getString("role") ?: "technician"
                val activeValue = profile.get("active")
                val activeText = activeValue?.toString()
                Log.i(
                    ATTENDANCE_LOG_TAG,
                    "Firestore success op=GET_DOCUMENT path=$profilePath exists=${profile.exists()} " +
                        "role=$profileRole roleMatchesLaunchRole=${profileRole == role} " +
                        "activeType=${activeValue?.javaClass?.simpleName ?: "missing"} " +
                        "activeValue=${activeText ?: "missing"}"
                )
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure(
                    "GET_DOCUMENT",
                    profilePath,
                    exception,
                    authPhone
                )
            }
    }

    private fun logFirestoreFailure(
        operation: String,
        path: String,
        exception: Exception,
        vararg sensitivePhones: String
    ) {
        val code = if (exception is FirebaseFirestoreException) {
            exception.code.name
        } else {
            exception.javaClass.simpleName
        }
        Log.e(
            ATTENDANCE_LOG_TAG,
            "Firestore failure op=$operation path=$path code=$code " +
                "exception=${exception.javaClass.simpleName}"
        )
    }

    private fun attendanceResponse(
        attendanceDocuments: List<DocumentSnapshot>,
        employeeDocuments: List<DocumentSnapshot> = emptyList()
    ): JSONObject {
        val records = JSONArray()
        val employees = JSONArray()
        val profilesByPhone = employeeDocuments.associateBy { it.id }
        var incompleteRecordCount = 0

        for (document in attendanceDocuments.sortedByDescending {
            it.get("date") as? String ?: ""
        }) {
            val pathEmployee = document.reference.parent.parent?.id
            val employee = (document.get("employee") as? String)?.takeIf { it.isNotBlank() }
                ?: pathEmployee
                ?: "Unknown"
            val profile = profilesByPhone[employee]
                ?: pathEmployee?.let { profilesByPhone[it] }
            val storedEmployeeName = document.get("employeeName") as? String
            val storedRole = document.get("role") as? String
            val storedDate = document.get("date") as? String
            val storedStatus = document.get("status") as? String
            val storedTrackingStatus = document.get("trackingStatus") as? String
            val employeeName = storedEmployeeName?.takeIf { it.isNotBlank() }
                ?: (profile?.get("name") as? String)?.takeIf { it.isNotBlank() }
                ?: employee
            val role = storedRole?.takeIf { it.isNotBlank() }
                ?: (profile?.get("role") as? String)?.takeIf { it.isNotBlank() }
                ?: "unknown"
            val date = storedDate?.takeIf { it.isNotBlank() } ?: document.id
            val status = storedStatus?.takeIf { it.isNotBlank() } ?: "Unknown"
            val trackingStatus = storedTrackingStatus?.takeIf { it.isNotBlank() }
                ?: if (status == "Present") "active" else "unknown"

            if (storedEmployeeName.isNullOrBlank() || storedRole.isNullOrBlank() ||
                storedDate.isNullOrBlank() || storedStatus.isNullOrBlank()
            ) {
                incompleteRecordCount++
            }

            val createdAtMillis =
                (document.get("createdAt") as? com.google.firebase.Timestamp)?.toDate()?.time
            val checkedOutAtMillis =
                (document.get("checkedOutAt") as? com.google.firebase.Timestamp)?.toDate()?.time
            records.put(
                JSONObject()
                    .put("employee", employee)
                    .put("employeeName", employeeName)
                    .put("role", role)
                    .put("date", date)
                    .put("status", status)
                    .put("trackingStatus", trackingStatus)
                    .put("source", document.getString("source") ?: "")
                    .put("createdAtMillis", createdAtMillis ?: JSONObject.NULL)
                    .put("checkedOutAtMillis", checkedOutAtMillis ?: JSONObject.NULL)
            )
        }

        for (employee in employeeDocuments) {
            val role = employee.get("role") as? String ?: "unknown"
            val name = (employee.get("name") as? String)?.takeIf { it.isNotBlank() }
                ?: employee.id
            employees.put(
                JSONObject()
                    .put("employee", employee.id)
                    .put("employeeName", name)
                    .put("role", role)
                    .put("active", isActiveProfile(employee))
            )
        }

        val response = JSONObject()
            .put("records", records)
            .put("employees", employees)
        if (incompleteRecordCount > 0) {
            response.put(
                "warning",
                "$incompleteRecordCount attendance records have incomplete fields; available data is still shown."
            )
        }
        return response
    }

    private fun isActiveProfile(profile: DocumentSnapshot): Boolean {
        val active = profile.get("active")
        if (active !is Boolean) {
            Log.w(
                "EmployeeProfile",
                "event=profile_field_type_mismatch field=active " +
                    "actualType=${active?.javaClass?.simpleName ?: "missing"}"
            )
        }
        return active == true
    }

    private fun jobEmployeeRole(profile: DocumentSnapshot): String? {
        val normalizedRole = profile.getString("role")
            ?.trim()
            ?.lowercase(Locale.ROOT)
            ?.replace('_', ' ')
            ?.replace('-', ' ')
            ?.replace(Regex("\\s+"), " ")
        return when (normalizedRole) {
            "head", "head technician", "head tech", "headtechnician", "headtech" ->
                "Head Technician"
            "technician", "tech" -> "Technician"
            else -> null
        }
    }

    private fun attendanceDate(): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun postAttendanceCallback(callback: String, payload: JSONObject) {
        val encodedPayload = JSONObject.quote(payload.toString())
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.$callback($encodedPayload)",
                    null
                )
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {

        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}