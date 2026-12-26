(() => {
  'use strict';

  const button = document.getElementById('photoCameraBtn');
  const dialog = document.getElementById('cameraZoomDialog');
  if (!button || !dialog) return;
  const video = document.getElementById('cameraZoomVideo');
  const lens = document.getElementById('cameraLens');
  const lensControls = document.getElementById('cameraLensControls');
  const options = document.getElementById('cameraOptions');
  const slider = document.getElementById('cameraZoomRange');
  const controls = document.getElementById('cameraZoomControls');
  const status = document.getElementById('cameraZoomStatus');
  const shot = document.getElementById('cameraZoomShot');
  const preferenceKey = 'mt-camera-confirmed-color-v1';
  let active = null;

  function preference() {
    try { return localStorage.getItem(preferenceKey); }
    catch (_error) { return null; }
  }

  function stopTracks(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }

  function stopPreview(session) {
    const stream = session?.stream;
    if (session) {
      session.stream = null;
      session.track = null;
    }
    video.srcObject = null;
    stopTracks(stream);
  }

  function close() {
    const session = active;
    active = null;
    stopPreview(session);
    if (dialog.open) dialog.close();
  }

  function resetControls() {
    controls.hidden = true;
    slider.disabled = true;
    shot.disabled = true;
  }

  function fail(session, message) {
    if (active !== session) return;
    stopPreview(session);
    resetControls();
    lens.disabled = false;
    status.textContent = message + ' Можна вибрати інший об’єктив або відкрити системну камеру.';
  }

  function identifiedAsFront(label) {
    return /\b(?:front|selfie|user-facing)\b|фронтал|передн[яійю]/iu.test(label);
  }

  async function listLenses(session, track) {
    let devices;
    try { devices = await navigator.mediaDevices.enumerateDevices(); }
    catch (_error) { return; }
    if (active !== session || session.track !== track) return;
    const id = track.getSettings().deviceId;
    session.lenses = devices.filter(device => device.kind === 'videoinput' && device.deviceId &&
        (!identifiedAsFront(device.label) || device.deviceId === id));
    if (id && !session.lenses.some(device => device.deviceId === id)) {
      session.lenses.unshift({deviceId: id, label: track.label});
    }
    lens.replaceChildren(...session.lenses.map((device,index)=>{
      const option = new Option(device.label || ('Камера ' + (index + 1)), String(index));
      return option;
    }));
    lens.value = String(session.lenses.findIndex(device=>device.deviceId===id));
    if (lens.selectedIndex < 0) lens.prepend(new Option('Поточна камера', '', true, true));
    lensControls.hidden = session.lenses.filter(device=>device.deviceId!==id).length===0;
  }

  // Use the browser's device model locally. A generic rear-facing hint or a
  // numbered lens alone is insufficient on phones with multiple sensors.
  async function matchedRearLens(devices) {
    const agent = navigator.userAgentData;
    if (agent?.platform !== 'Android' || typeof agent.getHighEntropyValues !== 'function') return null;
    try {
      const {model} = await agent.getHighEntropyValues(['model']);
      if (!/^(?:Ulefone )?Armor 29 Ultra$/i.test(String(model || '').trim())) return null;
      const matches = devices.filter(device => device.label === 'camera 0, facing back');
      return matches.length === 1 ? matches[0] : null;
    } catch (_error) {
      return null;
    }
  }

  async function setZoom(track, value, tolerance) {
    await track.applyConstraints({advanced: [{zoom: value}]});
    const actual = track.getSettings().zoom;
    if (!Number.isFinite(actual) || Math.abs(actual - value) > tolerance) {
      throw new Error('ZOOM_NOT_APPLIED');
    }
    return actual;
  }

  async function enableZoom(session, track) {
    const range = track.getCapabilities?.().zoom;
    const original = track.getSettings().zoom;
    if (range && [range.min, range.max, original].every(Number.isFinite) && range.max > range.min &&
        original >= range.min && original <= range.max) {
      const step = Number.isFinite(range.step) && range.step > 0 ? range.step : 0.01;
      const tolerance = Math.max(step / 2, 0.001);
      try {
        const probe = Math.abs(range.max - original) > Math.abs(original - range.min) ? range.max : range.min;
        await setZoom(track, probe, tolerance);
        if (active !== session || session.track !== track) return;
        const confirmed = await setZoom(track, original, tolerance);
        if (active !== session || session.track !== track) return;
        session.tolerance = tolerance;
        slider.min = range.min;
        slider.max = range.max;
        slider.step = step;
        slider.value = confirmed;
        controls.hidden = false;
        slider.disabled = false;
        status.textContent = 'Зум камери: ' + confirmed + '×';
        return;
      } catch (_error) {
        try { await track.applyConstraints({advanced: [{zoom: original}]}); }
        catch (_restoreError) { /* The preview still reflects the actual frame. */ }
      }
    }
    if (active === session && session.track === track) {
      status.textContent = 'Нативний зум для цієї камери недоступний. Знімок зробити можна.';
    }
  }

  async function startPreview(session, deviceId, {retryDefault=false, discoverPreferred=false}={}) {
    stopPreview(session);
    resetControls();
    lens.disabled = true;
    status.textContent = 'Відкриваємо камеру…';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {...(deviceId ? {deviceId: {exact: deviceId}} : {facingMode: {exact: 'environment'}}),
          width: {ideal: 1920}, height: {ideal: 1080}, zoom: true}
      });
      if (active !== session || document.hidden) {
        stopTracks(stream);
        if (active === session) close();
        return;
      }
      session.stream = stream;
      const track = stream.getVideoTracks()[0];
      session.track = track;
      const settings = track.getSettings();
      if (settings.facingMode === 'user' || identifiedAsFront(track.label)) {
        fail(session, 'Ця камера фронтальна.');
        return;
      }
      track.addEventListener('ended', () => {
        if (session.track === track) fail(session, 'Камера від’єдналася.');
      });
      await listLenses(session, track);
      if (active !== session || session.track !== track) return;

      if (discoverPreferred) {
        const preferred = await matchedRearLens(session.lenses);
        if (active !== session || session.track !== track) return;
        if (preferred && preferred.deviceId !== settings.deviceId) {
          await startPreview(session, preferred.deviceId, {retryDefault: true});
          return;
        }
      }

      video.srcObject = stream;
      await video.play();
      if (active !== session || session.track !== track) return;
      await enableZoom(session, track);
      if (active === session && session.track === track) {
        lens.disabled = false;
        shot.disabled = false;
      }
    } catch (error) {
      if (active !== session) return;
      if (retryDefault && ['NotFoundError','OverconstrainedError'].includes(error.name)) {
        await startPreview(session, null);
        return;
      }
      fail(session, error.name === 'NotAllowedError' ? 'Доступ до камери не надано.' : 'Не вдалося відкрити цей об’єктив.');
    }
  }

  function open() {
    if (dialog.open) return;
    if ((calcState.photos || []).length >= 3) {
      showToast('Максимум 3 фото на заявку');
      return;
    }
    const session = {form: formSessionId, stream: null, lenses: []};
    active = session;
    lensControls.hidden = true;
    dialog.showModal();
    options.open = false;
    const storedId = preference();
    void startPreview(session, storedId, {retryDefault: !!storedId, discoverPreferred: !storedId});
  }

  lens.addEventListener('change', () => {
    const session = active;
    const device = session?.lenses[lens.value];
    if (!device) return;
    session.userSelectedId = device.deviceId;
    options.open = false;
    void startPreview(session, device.deviceId);
  });

  async function changeZoom() {
    const session = active;
    const track = session?.track;
    if (!track || slider.disabled) return;
    slider.disabled = true;
    shot.disabled = true;
    lens.disabled = true;
    try {
      const actual = await setZoom(track, Number(slider.value), session.tolerance);
      if (active !== session || session.track !== track) return;
      slider.value = actual;
      status.textContent = 'Зум камери: ' + actual + '×';
      slider.disabled = false;
    } catch (_error) {
      if (active !== session || session.track !== track) return;
      controls.hidden = true;
      status.textContent = 'Камера не підтвердила зміну зуму. Знімок зробити можна.';
    }
    if (active === session && session.track === track) {
      lens.disabled = false;
      shot.disabled = false;
    }
  }

  function capture() {
    const session = active;
    if (!session?.track || shot.disabled || !video.videoWidth || !video.videoHeight) return;
    shot.disabled = true;
    lens.disabled = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      canvas.toBlob(blob => {
        if (active !== session) return;
        if (!blob) {
          fail(session, 'Не вдалося створити знімок.');
          return;
        }
        if (session.form === formSessionId) {
          const id = session.track.getSettings().deviceId;
          const remember = id && id === session.userSelectedId;
          handlePhotoFile(new File([blob], 'camera.jpg', {type: 'image/jpeg'}), () => {
            if(typeof mtRefreshIncidentTypeLock==='function')mtRefreshIncidentTypeLock();
            if (remember) {
              try { localStorage.setItem(preferenceKey, id); }
              catch (_error) { /* The photo is already attached. */ }
            }
          });
        }
        close();
      }, 'image/jpeg', 0.95);
    } catch (_error) {
      fail(session, 'Не вдалося створити знімок.');
    }
  }

  button.addEventListener('click', open);
  video.addEventListener('error', () => { if (active?.stream) fail(active, 'Не вдалося показати відео.'); });
  slider.addEventListener('change', changeZoom);
  shot.addEventListener('click', capture);
  document.getElementById('cameraSystemBtn').addEventListener('click', () => {
    close();
    document.getElementById('f_photoCameraInput').click();
  });
  document.getElementById('cameraZoomClose').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) close(); });
  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dialog.open && active?.stream) close();
  });
})();
