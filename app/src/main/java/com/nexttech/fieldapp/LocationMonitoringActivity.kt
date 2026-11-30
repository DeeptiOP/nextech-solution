package com.nexttech.fieldapp

import android.app.AlertDialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.OnMapReadyCallback
import com.google.android.gms.maps.model.BitmapDescriptorFactory
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.LatLngBounds
import com.google.android.gms.maps.model.Marker
import com.google.android.gms.maps.model.MarkerOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class LocationMonitoringActivity : ComponentActivity(), OnMapReadyCallback {

    private enum class LocationFreshness {
        ACTIVE,
        STALE,
        OFFLINE,
        STOPPED,
        PERMISSION_DISABLED
    }

    private data class EmployeeLocation(
        val id: String,
        val name: String,
        val phone: String,
        val latitude: Double?,
        val longitude: Double?,
        val accuracy: Double?,
        val sharingEnabled: Boolean,
        val sharingStatus: String,
        val jobId: String,
        val updatedAtMillis: Long?
    )

    private lateinit var statusView: TextView
    private lateinit var locationsList: LinearLayout
    private var mapView: MapView? = null
    private var googleMap: GoogleMap? = null
    private var locationsListener: ListenerRegistration? = null
    private var jobsListener: ListenerRegistration? = null
    private var ownerAuthorized = false
    private var initialCameraPositionSet = false
    private var selectedEmployeeId: String? = null
    private var freshnessRefreshScheduled = false
    private val markersById = mutableMapOf<String, Marker>()
    private var locations: List<EmployeeLocation> = emptyList()
    private val jobDetails = mutableMapOf<String, String>()
    private val freshnessHandler = Handler(Looper.getMainLooper())
    private val freshnessRefresh = object : Runnable {
        override fun run() {
            if (ownerAuthorized && ::locationsList.isInitialized) {
                renderLocations()
                renderMapMarkers()
            }
            freshnessHandler.postDelayed(this, LocationTrackingService.UPDATE_INTERVAL_MILLIS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildScreen(savedInstanceState)
        verifyOwner()
    }

    private fun buildScreen(savedInstanceState: Bundle?) {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(242, 246, 252))
        }

        val toolbar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
            setBackgroundColor(Color.rgb(8, 48, 105))
        }
        val back = TextView(this).apply {
            text = "‹"
            textSize = 32f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setOnClickListener { finish() }
        }
        toolbar.addView(back, LinearLayout.LayoutParams(dp(42), dp(44)))
        val title = TextView(this).apply {
            text = "Employee Locations"
            textSize = 18f
            setTextColor(Color.WHITE)
            setPadding(dp(8), 0, 0, 0)
        }
        toolbar.addView(
            title,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        )
        root.addView(toolbar)

        statusView = TextView(this).apply {
            text = "Checking owner access…"
            textSize = 13f
            setTextColor(Color.rgb(40, 58, 82))
            setPadding(dp(14), dp(10), dp(14), dp(10))
            setBackgroundColor(Color.WHITE)
        }
        root.addView(statusView)

        if (hasMapsApiKey()) {
            val map = MapView(this)
            mapView = map
            map.onCreate(savedInstanceState)
            map.getMapAsync(this)
            root.addView(
                map,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1.2f
                )
            )
        } else {
            val mapSetup = TextView(this).apply {
                text = "Google Maps is not configured. Add a restricted MAPS_API_KEY to local.properties to display the map. Employee location details will still appear below."
                textSize = 13f
                setTextColor(Color.rgb(65, 81, 105))
                gravity = Gravity.CENTER
                setPadding(dp(24), dp(20), dp(24), dp(20))
                setBackgroundColor(Color.rgb(233, 241, 252))
            }
            root.addView(
                mapSetup,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1.2f
                )
            )
        }

        val listScroll = ScrollView(this)
        locationsList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(8), dp(12), dp(16))
        }
        listScroll.addView(locationsList)
        root.addView(
            listScroll,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        )

        setContentView(root)
    }

    private fun hasMapsApiKey(): Boolean {
        val appInfo = packageManager.getApplicationInfo(
            packageName,
            PackageManager.GET_META_DATA
        )
        return !appInfo.metaData
            ?.getString("com.google.android.geo.API_KEY")
            .isNullOrBlank()
    }

    private fun verifyOwner() {
        val phone = FirebaseAuth.getInstance().currentUser?.phoneNumber
        if (phone.isNullOrBlank()) {
            Log.e(
                "OwnerLocationFirestore",
                "event=owner_profile_check_failed reason=authenticated_phone_missing"
            )
            statusView.text = "You must be signed in to view employee locations."
            return
        }

        FirebaseFirestore.getInstance()
            .collection("users")
            .document(phone)
            .get()
            .addOnSuccessListener { profile ->
                val active = profile.get("active") == true
                val roleIsOwner = profile.getString("role") == "owner"
                Log.i(
                    "OwnerLocationFirestore",
                    "event=owner_profile_check exists=${profile.exists()} " +
                        "activeBooleanTrue=$active roleIsOwner=$roleIsOwner"
                )
                if (!profile.exists() || !active || !roleIsOwner) {
                    Log.w(
                        "OwnerLocationFirestore",
                        "event=owner_profile_check_failed reason=profile_not_active_owner"
                    )
                    statusView.text = "Owner access is required to monitor employee locations."
                    return@addOnSuccessListener
                }

                ownerAuthorized = true
                statusView.text = "Showing latest employee location updates. Old fixes are marked as last available."
                subscribeToLocations()
                subscribeToJobs()
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_DOCUMENT_users", exception)
                statusView.text =
                    "Could not verify Owner access (${firestoreErrorCode(exception)})."
            }
    }

    private fun subscribeToLocations() {
        if (!ownerAuthorized || locationsListener != null) return

        locationsListener = FirebaseFirestore.getInstance()
            .collection("employeeLocations")
            .addSnapshotListener { snapshot, exception ->
                if (exception != null) {
                    logFirestoreFailure("LISTEN_COLLECTION_employeeLocations", exception)
                    statusView.text =
                        "Could not load employee locations (${firestoreErrorCode(exception)})."
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener

                locations = snapshot.documents.mapNotNull { document ->
                    val latitude = document.getDouble("latitude")
                    val longitude = document.getDouble("longitude")
                    val accuracy = document.getDouble("accuracy")
                    val updatedAt = document.getTimestamp("updatedAt")
                    EmployeeLocation(
                        id = document.id,
                        name = document.getString("employeeName") ?: "Employee",
                        phone = document.getString("employeePhone") ?: "",
                        latitude = latitude,
                        longitude = longitude,
                        accuracy = accuracy,
                        sharingEnabled = document.getBoolean("sharingEnabled") ?: false,
                        sharingStatus = document.getString("sharingStatus") ?: "stopped",
                        jobId = document.getString("jobId") ?: "",
                        updatedAtMillis = updatedAt?.toDate()?.time
                    )
                }.sortedBy { it.name.lowercase(Locale.ROOT) }

                statusView.text = if (locations.isEmpty()) {
                    "No employee location records yet. Employees must check in, grant location access, and receive a GPS fix."
                } else {
                    "${locations.size} employee location record(s). Work-session tracking is active only when sharing is enabled."
                }
                renderLocations()
                renderMapMarkers()
            }
    }

    private fun subscribeToJobs() {
        if (!ownerAuthorized || jobsListener != null) return

        jobsListener = FirebaseFirestore.getInstance()
            .collection("jobs")
            .addSnapshotListener { snapshot, exception ->
                if (exception != null) {
                    logFirestoreFailure("LISTEN_COLLECTION_jobs", exception)
                    statusView.text =
                        "Employee locations are available, but assigned job details could not load (${firestoreErrorCode(exception)})."
                    return@addSnapshotListener
                }
                if (snapshot == null) return@addSnapshotListener

                jobDetails.clear()
                snapshot.documents.forEach { job ->
                    val details = listOfNotNull(
                        job.getString("site")?.takeIf { it.isNotBlank() },
                        job.getString("address")?.takeIf { it.isNotBlank() }
                    ).joinToString(" · ")
                    if (details.isNotBlank()) jobDetails[job.id] = details
                }
                renderLocations()
            }
    }

    override fun onMapReady(map: GoogleMap) {
        googleMap = map
        map.uiSettings.isZoomControlsEnabled = true
        map.uiSettings.isCompassEnabled = true
        map.setOnMarkerClickListener { marker ->
            val id = marker.tag as? String
            id?.let {
                selectedEmployeeId = it
                renderLocations(it)
            }
            false
        }
        renderMapMarkers()
    }

    private fun renderLocations(selectedId: String? = selectedEmployeeId) {
        locationsList.removeAllViews()
        selectedEmployeeId = selectedId?.takeIf { id -> locations.any { it.id == id } }
        if (locations.isEmpty()) {
            locationsList.addView(
                textBlock(
                    "No shared locations",
                    "When an employee marks attendance and grants location permission, their latest work-session location and timestamp will appear here."
                )
            )
            return
        }

        locations.forEach { location ->
            val selected = location.id == selectedEmployeeId
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), dp(12), dp(14), dp(12))
                setBackgroundColor(
                    if (selected) Color.rgb(232, 241, 255) else Color.WHITE
                )
                elevation = dp(2).toFloat()
                isClickable = true
                isFocusable = true
                setOnClickListener {
                    selectedEmployeeId = location.id
                    focusLocation(location)
                    renderLocations(location.id)
                }
            }
            val name = TextView(this).apply {
                text = location.name
                textSize = 15f
                setTextColor(Color.rgb(18, 42, 75))
            }
            row.addView(name)
            val status = TextView(this).apply {
                text = displayStatus(location)
                textSize = 12f
                setTextColor(statusColor(location))
                setPadding(0, dp(4), 0, dp(4))
            }
            row.addView(status)

            val coordinates = if (location.latitude != null && location.longitude != null) {
                "${"%.6f".format(Locale.US, location.latitude)}, ${"%.6f".format(Locale.US, location.longitude)}"
            } else {
                "Coordinates unavailable"
            }
            val accuracy = location.accuracy?.let { "GPS accuracy: ${it.toInt()} m" }
                ?: "GPS accuracy unavailable"
            val job = location.jobId.takeIf { it.isNotBlank() }?.let { jobId ->
                val details = jobDetails[jobId]
                if (details.isNullOrBlank()) "Assigned job: $jobId"
                else "Assigned job: $details ($jobId)"
            } ?: "No assigned job"
            row.addView(
                textBlock(
                    coordinates,
                    "Employee phone: ${location.phone.ifBlank { location.id }}\n" +
                        "$accuracy\nLast updated: ${formatTimestamp(location.updatedAtMillis)}\n$job"
                )
            )
            val historyAction = TextView(this).apply {
                text = "View recent location history"
                textSize = 13f
                setTextColor(Color.rgb(8, 78, 155))
                setPadding(0, dp(10), 0, 0)
                isClickable = true
                isFocusable = true
                setOnClickListener { showLocationHistory(location) }
            }
            row.addView(historyAction)

            val params = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8)
            }
            locationsList.addView(row, params)
        }
    }


    private fun showLocationHistory(location: EmployeeLocation) {
        if (!ownerAuthorized) return
        statusView.text = "Loading ${location.name}'s location history…"
        FirebaseFirestore.getInstance()
            .collection("locationHistory")
            .document(location.id)
            .collection("records")
            .orderBy("capturedAt", Query.Direction.DESCENDING)
            .limit(50)
            .get()
            .addOnSuccessListener { snapshot ->
                val lines = snapshot.documents.mapNotNull { point ->
                    val latitude = point.getDouble("latitude") ?: return@mapNotNull null
                    val longitude = point.getDouble("longitude") ?: return@mapNotNull null
                    val recordedAt = point.getTimestamp("capturedAt")?.toDate()?.time
                    "${formatTimestamp(recordedAt)}  ·  ${"%.6f".format(Locale.US, latitude)}, ${"%.6f".format(Locale.US, longitude)}  ·  ±${(point.getDouble("accuracy") ?: 0.0).toInt()} m"
                }
                statusView.text = "Showing up to 50 most recent GPS history points."
                AlertDialog.Builder(this)
                    .setTitle("${location.name} · Location history")
                    .setMessage(if (lines.isEmpty()) "No saved location history is available." else lines.joinToString("\n\n"))
                    .setPositiveButton("Close", null)
                    .show()
            }
            .addOnFailureListener { exception ->
                logFirestoreFailure("GET_COLLECTION_locationHistory_records", exception)
                statusView.text =
                    "Could not load location history (${firestoreErrorCode(exception)})."
            }
    }

    private fun logFirestoreFailure(operation: String, exception: Exception) {
        Log.e(
            "OwnerLocationFirestore",
            "event=firestore_read_failed operation=$operation code=${firestoreErrorCode(exception)}"
        )
    }

    private fun firestoreErrorCode(exception: Exception): String =
        (exception as? FirebaseFirestoreException)?.code?.name
            ?: exception.javaClass.simpleName

    private fun textBlock(heading: String, detail: String): LinearLayout {
        val block = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val title = TextView(this).apply {
            text = heading
            textSize = 12f
            setTextColor(Color.rgb(35, 54, 80))
        }
        val body = TextView(this).apply {
            text = detail
            textSize = 11f
            setTextColor(Color.rgb(87, 102, 124))
            setPadding(0, dp(4), 0, 0)
        }
        block.addView(title)
        block.addView(body)
        return block
    }

    private fun displayStatus(location: EmployeeLocation): String {
        val status = when (locationFreshness(location)) {
            LocationFreshness.ACTIVE -> "Sharing · recent GPS update"
            LocationFreshness.STALE -> "Stale · last location is not live"
            LocationFreshness.OFFLINE -> "Offline · last location is not live"
            LocationFreshness.STOPPED -> "Sharing stopped"
            LocationFreshness.PERMISSION_DISABLED -> "Location permission disabled"
        }
        val lowAccuracy = location.accuracy?.takeIf { it > POOR_ACCURACY_METERS }
            ?.let { " · low accuracy ±${it.toInt()} m" }
            .orEmpty()
        return status + lowAccuracy
    }

    private fun statusColor(location: EmployeeLocation): Int {
        return when (locationFreshness(location)) {
            LocationFreshness.ACTIVE -> Color.rgb(13, 135, 72)
            LocationFreshness.STALE -> Color.rgb(177, 115, 0)
            LocationFreshness.OFFLINE,
            LocationFreshness.PERMISSION_DISABLED -> Color.rgb(190, 55, 55)
            LocationFreshness.STOPPED -> Color.rgb(95, 107, 125)
        }
    }

    private fun locationFreshness(location: EmployeeLocation): LocationFreshness {
        if (location.sharingStatus == "permission_disabled") {
            return LocationFreshness.PERMISSION_DISABLED
        }
        if (!location.sharingEnabled) return LocationFreshness.STOPPED
        val updatedAt = location.updatedAtMillis ?: return LocationFreshness.OFFLINE
        val age = (System.currentTimeMillis() - updatedAt).coerceAtLeast(0)
        return when {
            age <= LOCATION_FRESHNESS_MILLIS -> LocationFreshness.ACTIVE
            age > OFFLINE_TIMEOUT_MILLIS -> LocationFreshness.OFFLINE
            else -> LocationFreshness.STALE
        }
    }

    private fun markerHue(location: EmployeeLocation): Float =
        when (locationFreshness(location)) {
            LocationFreshness.ACTIVE -> BitmapDescriptorFactory.HUE_GREEN
            LocationFreshness.STALE -> BitmapDescriptorFactory.HUE_ORANGE
            LocationFreshness.OFFLINE,
            LocationFreshness.PERMISSION_DISABLED -> BitmapDescriptorFactory.HUE_RED
            LocationFreshness.STOPPED -> BitmapDescriptorFactory.HUE_AZURE
        }

    private fun renderMapMarkers() {
        val map = googleMap ?: return
        map.clear()
        markersById.clear()
        val bounds = LatLngBounds.Builder()
        var markerCount = 0

        locations.forEach { location ->
            val latitude = location.latitude ?: return@forEach
            val longitude = location.longitude ?: return@forEach
            if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0) {
                return@forEach
            }

            val point = LatLng(latitude, longitude)
            val marker = map.addMarker(
                MarkerOptions()
                    .position(point)
                    .title(location.name)
                    .snippet(
                        "${displayStatus(location)} · ${formatTimestamp(location.updatedAtMillis)}"
                    )
                    .icon(BitmapDescriptorFactory.defaultMarker(markerHue(location)))
            )
            marker?.let {
                it.tag = location.id
                markersById[location.id] = it
            }
            bounds.include(point)
            markerCount += 1
        }

        if (!initialCameraPositionSet && markerCount > 0) {
            initialCameraPositionSet = true
            if (markerCount == 1) {
                val first = locations.first {
                    it.latitude != null && it.longitude != null
                }
                map.moveCamera(
                    CameraUpdateFactory.newLatLngZoom(
                        LatLng(first.latitude!!, first.longitude!!),
                        14f
                    )
                )
            } else {
                mapView?.post {
                    map.animateCamera(
                        CameraUpdateFactory.newLatLngBounds(bounds.build(), dp(48))
                    )
                }
            }
        }
    }

    private fun focusLocation(location: EmployeeLocation) {
        val latitude = location.latitude ?: return
        val longitude = location.longitude ?: return
        googleMap?.animateCamera(
            CameraUpdateFactory.newLatLngZoom(LatLng(latitude, longitude), 15f)
        )
        markersById[location.id]?.showInfoWindow()
    }

    private fun formatTimestamp(timeMillis: Long?): String {
        if (timeMillis == null) return "Timestamp unavailable"
        return SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.getDefault())
            .format(Date(timeMillis))
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    override fun onStart() {
        super.onStart()
        mapView?.onStart()
        if (!freshnessRefreshScheduled) {
            freshnessRefreshScheduled = true
            freshnessHandler.postDelayed(
                freshnessRefresh,
                LocationTrackingService.UPDATE_INTERVAL_MILLIS
            )
        }
        subscribeToLocations()
    }

    override fun onResume() {
        super.onResume()
        mapView?.onResume()
    }

    override fun onPause() {
        mapView?.onPause()
        super.onPause()
    }

    override fun onStop() {
        freshnessHandler.removeCallbacks(freshnessRefresh)
        freshnessRefreshScheduled = false
        locationsListener?.remove()
        locationsListener = null
        jobsListener?.remove()
        jobsListener = null
        mapView?.onStop()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        mapView?.onSaveInstanceState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onLowMemory() {
        super.onLowMemory()
        mapView?.onLowMemory()
    }

    override fun onDestroy() {
        freshnessHandler.removeCallbacks(freshnessRefresh)
        freshnessRefreshScheduled = false
        locationsListener?.remove()
        locationsListener = null
        jobsListener?.remove()
        jobsListener = null
        mapView?.onDestroy()
        super.onDestroy()
    }

    private companion object {
        const val POOR_ACCURACY_METERS = 100.0
        const val LOCATION_FRESHNESS_MILLIS =
            LocationTrackingService.UPDATE_INTERVAL_MILLIS * 2 + 5 * 60 * 1000L
        const val OFFLINE_TIMEOUT_MILLIS = 2 * 60 * 60 * 1000L
    }
}
