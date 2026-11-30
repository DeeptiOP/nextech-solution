(function () {
  const originalLocationPage = window.locationPage;
  const originalGo = window.go;
  let lastLocationPayload = null;

  function employeeJobs() {
    if (typeof jobRecords !== 'function') return [];
    return jobRecords().filter(
      (job) =>
        (Array.isArray(job.members) && job.members.includes(current)) ||
        job.employee === current
    );
  }

  function employeeLocationPage() {
    const jobs = employeeJobs().filter(
      (job) => !['Completed', 'Rejected', 'Cancelled'].includes(
        typeof jobWorkflowStatus === 'function'
          ? jobWorkflowStatus(job)
          : String(job.status || '')
      )
    );
    const jobOptions = [
      '<option value="">No assigned job</option>',
      ...jobs.map(
        (job) =>
          `<option value="${esc(job.id)}">${esc(job.site || job.title || 'Assigned job')}</option>`
      )
    ].join('');

    $('screen').innerHTML = `
      <div class="card">
        <h2>GPS Location Sharing</h2>
        <p class="muted">Work location sharing starts after attendance is successfully marked. While active, a persistent Android notification is shown, GPS updates are requested every 60 seconds, and location history is recorded.</p>
        <div class="notice" id="gpsShareStatus" role="status" aria-live="polite">Checking tracking status…</div>
        <div id="gpsAcquisitionStatus" class="muted" style="margin-top:10px">GPS: waiting for a location fix.</div>
        <div id="gpsLocationDetails" class="muted" style="margin-top:10px">Latitude: unavailable<br>Longitude: unavailable<br>GPS accuracy: unavailable<br>Last GPS update: unavailable</div>
        <div id="gpsLatestUploadStatus" class="muted" style="margin-top:8px">Latest location upload: not confirmed.</div>
        <div id="gpsHistoryUploadStatus" class="muted" style="margin-top:4px">Location history upload: not confirmed.</div>
        <div id="gpsNetworkStatus" class="muted" style="margin-top:4px">Network: status unknown.</div>
        <div class="fields">
          <div>
            <label for="gpsJobSelect">Associate with assigned job (optional)</label>
            <select id="gpsJobSelect">${jobOptions}</select>
          </div>
        </div>
        <div id="gpsShareError" class="login-error" role="alert"></div>
        <div class="actions">
          <button type="button" id="gpsStartButton" onclick="startGpsSharing()">Start Location Sharing</button>
          <button type="button" class="alt" id="gpsStopButton" onclick="stopGpsSharing()">Stop Sharing</button>
          <button type="button" class="alt" id="gpsSettingsButton" onclick="openGpsSettings()" hidden>Open GPS Settings</button>
        </div>
      </div>
      <div class="card">
        <h3>Privacy and status</h3>
        <p class="muted">The app shares location during an active work session after attendance is marked. A persistent notification remains visible while tracking is active. You can stop sharing from this screen or the notification; signing out also stops the work session. Location history is retained for authorized owner review.</p>
      </div>`;
    AndroidEmployee.listenToMyLocation();
    renderSharingControls(AndroidEmployee.isLocationSharing());
    if (lastLocationPayload) onMyLocationUpdated(lastLocationPayload);
  }

  function ownerLocationPage() {
    $('screen').innerHTML = `
      <div class="card">
        <h2>Employee Location Monitoring</h2>
        <p class="muted">View current and last-known employee locations. A stale GPS fix is shown as last available, never as live.</p>
        <div id="ownerGpsStatus" class="notice" role="status">Employee location records refresh from Firebase while this map is open. Stale fixes are shown as last available.</div>
        <div class="actions">
          <button type="button" onclick="AndroidEmployee.openLocationMonitoring()">Open Employee Location Map</button>
        </div>
      </div>
      <div class="card">
        <h3>Location freshness</h3>
        <p class="muted">Locations older than 7 minutes are marked stale; locations older than 2 hours are marked offline. Neither state should be treated as live. Employee locations and their history are visible only to authorized owners.</p>
      </div>`;
  }

  function renderSharingControls(isRunning) {
    const status = $('gpsShareStatus');
    const startButton = $('gpsStartButton');
    const stopButton = $('gpsStopButton');
    if (!status || !startButton || !stopButton) return;

    startButton.disabled = isRunning;
    stopButton.disabled = !isRunning;
    status.textContent = isRunning
      ? 'Tracking service: running. This does not confirm Firebase uploads.'
      : 'Tracking service: stopped.';
  }

  function parsePayload(payload) {
    return typeof payload === 'string' ? JSON.parse(payload) : payload;
  }

  function startGpsSharing() {
    const error = $('gpsShareError');
    if (error) error.textContent = '';
    const jobId = $('gpsJobSelect')?.value || '';
    $('gpsShareStatus').textContent = 'Requesting permission and starting GPS…';
    AndroidEmployee.startLocationSharing(jobId);
  }

  function stopGpsSharing() {
    const error = $('gpsShareError');
    if (error) error.textContent = '';
    $('gpsShareStatus').textContent = 'Stopping location sharing…';
    AndroidEmployee.stopLocationSharing();
  }

  function openGpsSettings() {
    AndroidEmployee.openLocationSettings();
  }

  function onMyLocationUpdated(payload) {
    const data = parsePayload(payload);
    if (
      lastLocationPayload &&
      data.historyRecordId &&
      data.historyRecordId === lastLocationPayload.historyRecordId
    ) {
      data.latestUploadStatus = mergeUploadStatus(
        lastLocationPayload.latestUploadStatus,
        data.latestUploadStatus
      );
      data.historyUploadStatus = mergeUploadStatus(
        lastLocationPayload.historyUploadStatus,
        data.historyUploadStatus
      );
    }
    lastLocationPayload = data;
    if (page !== 'location' || owner()) return;

    renderSharingControls(Boolean(data.serviceRunning));
    const acquisition = $('gpsAcquisitionStatus');
    const details = $('gpsLocationDetails');
    const latestUpload = $('gpsLatestUploadStatus');
    const historyUpload = $('gpsHistoryUploadStatus');
    const network = $('gpsNetworkStatus');
    if (!acquisition || !details || !latestUpload || !historyUpload || !network) return;

    if (!data.exists) {
      acquisition.textContent = data.permissionDenied
        ? 'GPS: location permission denied.'
        : data.gpsUnavailable
          ? 'GPS: unavailable. Check device location settings.'
          : data.serviceRunning
            ? 'GPS: waiting for the first location fix.'
            : 'GPS: no location has been acquired in this session.';
      details.innerHTML = 'Latitude: unavailable<br>Longitude: unavailable<br>GPS accuracy: unavailable<br>Last GPS update: unavailable';
      latestUpload.textContent = 'Latest location upload: not confirmed.';
      historyUpload.textContent = 'Location history upload: not confirmed.';
      network.textContent = 'Network: status unknown.';
      return;
    }

    const latitude = Number(data.latitude);
    const longitude = Number(data.longitude);
    const accuracy = Number(data.accuracy);
    const capturedAt = typeof data.capturedAtMillis === 'number'
      ? data.capturedAtMillis
      : data.updatedAtMillis;
    const capturedText = typeof capturedAt === 'number'
      ? new Date(capturedAt).toLocaleString()
      : 'Unavailable';
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
    acquisition.textContent = data.gpsStatus === 'unavailable'
      ? 'GPS: unavailable. Last acquired fix is shown below.'
      : hasCoordinates
        ? 'GPS: location acquired.'
        : 'GPS: waiting for a valid location fix.';
    details.innerHTML =
      `Latitude: ${esc(Number.isFinite(latitude) ? latitude.toFixed(6) : 'unavailable')}<br>` +
      `Longitude: ${esc(Number.isFinite(longitude) ? longitude.toFixed(6) : 'unavailable')}<br>` +
      `GPS accuracy: ${esc(Number.isFinite(accuracy) ? `${Math.round(accuracy)} m` : 'unavailable')}<br>` +
      `Last GPS update: ${esc(capturedText)}<br>` +
      `Assigned job: ${esc(data.jobId || 'None')}`;
    latestUpload.textContent = `Latest location upload: ${uploadStatusText(data.latestUploadStatus, data.pendingWrites)}`;
    historyUpload.textContent = `Location history upload: ${uploadStatusText(data.historyUploadStatus, false)}`;
    network.textContent = data.networkStatus === 'unavailable' || data.fromCache
      ? 'Network: unavailable; Firebase synchronization is pending or failed.'
      : data.networkStatus === 'available'
        ? 'Network: available.'
        : 'Network: status unknown.';
  }

  function uploadStatusText(status, pendingWrites) {
    if (pendingWrites || status === 'pending') return 'pending; not yet confirmed by Firebase.';
    if (status === 'uploaded') return 'confirmed by Firebase.';
    if (status === 'failed') return 'failed; Firebase did not confirm the write.';
    return 'not confirmed.';
  }

  function mergeUploadStatus(previous, current) {
    if (previous === 'uploaded' || previous === 'failed') return previous;
    return current || previous || 'unknown';
  }

  function onGpsAvailabilityChanged(payload) {
    const data = parsePayload(payload);
    const previous = lastLocationPayload;
    if (data.exists) {
      lastLocationPayload = { ...(previous || {}), ...data };
      if (previous && previous.historyRecordId === data.historyRecordId) {
        lastLocationPayload.latestUploadStatus = mergeUploadStatus(
          previous.latestUploadStatus,
          data.latestUploadStatus
        );
        lastLocationPayload.historyUploadStatus = mergeUploadStatus(
          previous.historyUploadStatus,
          data.historyUploadStatus
        );
      }
    } else if (previous) {
      lastLocationPayload = {
        ...previous,
        gpsStatus: data.gpsStatus || previous.gpsStatus,
        networkStatus: data.networkStatus || previous.networkStatus
      };
    }
    if (page !== 'location' || owner()) return;

    if (data.exists && lastLocationPayload) {
      onMyLocationUpdated(lastLocationPayload);
    } else {
      const acquisition = $('gpsAcquisitionStatus');
      if (acquisition) {
        if (data.gpsStatus === 'unavailable') {
          acquisition.textContent = 'GPS: unavailable. Check device location settings.';
        } else if (data.gpsStatus === 'waiting') {
          acquisition.textContent = 'GPS: available; waiting for a location fix.';
        }
      }
    }
    const effectiveStatus = lastLocationPayload || data;
    const network = $('gpsNetworkStatus');
    const acquisition = $('gpsAcquisitionStatus');
    if (acquisition && effectiveStatus.gpsStatus === 'unavailable') {
      acquisition.textContent = 'GPS: unavailable. Last acquired fix is shown below.';
    }
    if (network && data.networkStatus) {
      network.textContent = data.networkStatus === 'unavailable'
        ? 'Network: unavailable; Firebase synchronization is pending or failed.'
        : 'Network: available.';
    }
    const latestUpload = $('gpsLatestUploadStatus');
    const historyUpload = $('gpsHistoryUploadStatus');
    if (latestUpload && effectiveStatus.latestUploadStatus) {
      latestUpload.textContent = `Latest location upload: ${uploadStatusText(effectiveStatus.latestUploadStatus, false)}`;
    }
    if (historyUpload && effectiveStatus.historyUploadStatus) {
      historyUpload.textContent = `Location history upload: ${uploadStatusText(effectiveStatus.historyUploadStatus, false)}`;
    }
    if (data.errorMessage) {
      const error = $('gpsShareError');
      if (error) error.textContent = data.errorMessage;
    }
  }

  function onGpsShareState(payload) {
    const data = parsePayload(payload);
    if (page === 'location' && !owner() && $('gpsShareStatus')) {
      $('gpsShareStatus').textContent =
        data.status === 'starting'
          ? 'Tracking service: starting. Firebase upload status will be reported separately.'
          : 'Tracking service: stopped.';
      renderSharingControls(data.status === 'starting');
    }
  }

  function onGpsShareError(payload) {
    const data = parsePayload(payload);
    const message = data.message || 'Location sharing could not be completed.';
    const error = $('gpsShareError');
    if (page === 'location' && !owner() && error) {
      error.textContent = message;
      const acquisition = $('gpsAcquisitionStatus');
      if (acquisition) {
        acquisition.textContent = /permission/i.test(message)
          ? 'GPS: location permission denied.'
          : /GPS|location/i.test(message)
            ? `GPS: ${message}`
            : acquisition.textContent;
      }
      $('gpsShareStatus').textContent = 'Tracking/synchronization error: ' + message;
      const settingsButton = $('gpsSettingsButton');
      if (settingsButton && /GPS is turned off/i.test(message)) {
        settingsButton.hidden = false;
      }
    } else if (page === 'location' && owner() && $('ownerGpsStatus')) {
      $('ownerGpsStatus').textContent = message;
    }
  }

  function refreshGpsLocationPage() {
    if (page === 'location' && androidEmployee && !owner()) {
      AndroidEmployee.listenToMyLocation();
    }
  }

  if (typeof androidEmployee === 'undefined' || !androidEmployee) {
    window.locationPage = originalLocationPage;
    return;
  }

  window.locationPage = function () {
    if (owner()) ownerLocationPage();
    else employeeLocationPage();
  };
  window.startGpsSharing = startGpsSharing;
  window.stopGpsSharing = stopGpsSharing;
  window.openGpsSettings = openGpsSettings;
  window.onMyLocationUpdated = onMyLocationUpdated;
  window.onGpsAvailabilityChanged = onGpsAvailabilityChanged;
  window.onGpsShareState = onGpsShareState;
  window.onGpsShareError = onGpsShareError;
  window.refreshGpsLocationPage = refreshGpsLocationPage;
  window.go = function (destination) {
    if (page === 'location' && destination !== 'location') {
      AndroidEmployee.stopListeningToMyLocation();
    }
    originalGo(destination);
  };
})();
