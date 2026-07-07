/* SunScout front-end: locate → click spot → measure sun → triage photos →
   render pergola → generate postcard/report. */

const $ = (id) => document.getElementById(id);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const state = {
  address: null,
  point: null,          // {lat, lng}
  sun: null,
  weather: null,
  heatmapLayer: null,
  heatmapOn: false,
  photos: [],           // {file, url, verdict}
  selectedPhoto: null,
  renderDataUrl: null,
};

// ---------- map ----------
const map = L.map('map', { zoomControl: true }).setView([33.23, -96.8], 5);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  maxZoom: 21, maxNativeZoom: 19,
  attribution: 'Imagery © Esri',
}).addTo(map);
map.getContainer().classList.add('crosshair');

let marker = null;
map.on('click', (e) => {
  state.point = { lat: e.latlng.lat, lng: e.latlng.lng };
  if (marker) marker.remove();
  marker = L.circleMarker(e.latlng, {
    radius: 9, color: '#f0a52c', weight: 3, fillColor: '#f0a52c', fillOpacity: 0.25,
  }).addTo(map);
  $('btnAnalyze').disabled = false;
  setStatus('analyzeStatus', `Spot locked: ${e.latlng.lat.toFixed(6)}, ${e.latlng.lng.toFixed(6)} — run the sweep.`);
});

// ---------- helpers ----------
function setStatus(id, msg, isErr = false) {
  const el = $(id);
  el.textContent = msg || '';
  el.classList.toggle('err', isErr);
}
async function api(path, opts) {
  const res = await fetch(path, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `${res.status} ${res.statusText}`);
  return json;
}
function fmtHour(h) {
  const ap = h >= 12 ? 'pm' : 'am';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}${ap}`;
}

// ---------- init ----------
MONTHS.forEach((m, i) => {
  const opt = document.createElement('option');
  opt.value = i; opt.textContent = `${m} sun`;
  if (i === new Date().getMonth()) opt.selected = true;
  $('month').appendChild(opt);
});

api('/api/config').then((cfg) => {
  $('keyPills').innerHTML = [
    ['solar', cfg.hasSolar], ['vision', cfg.hasVision], ['render', cfg.hasRender],
  ].map(([k, on]) => `<span class="pill ${on ? 'on' : ''}">${k} ${on ? 'on' : 'sim'}</span>`).join('');
});

refreshLeads();

// ---------- step 1: locate ----------
$('btnLocate').onclick = async () => {
  const address = $('address').value.trim();
  if (!address) return;
  setStatus('geocodeStatus', 'Geocoding…');
  try {
    const g = await api('/api/geocode', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    });
    state.address = g.formatted;
    map.setView([g.lat, g.lng], 20);
    setStatus('geocodeStatus', `✓ ${g.formatted}`);
  } catch (err) {
    setStatus('geocodeStatus', err.message, true);
  }
};
$('address').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnLocate').click(); });

// ---------- step 2: analyze ----------
$('btnAnalyze').onclick = async () => {
  if (!state.point) return;
  setStatus('analyzeStatus', 'Pulling shadow data…');
  $('btnAnalyze').disabled = true;
  try {
    const data = await api('/api/analyze', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...state.point, month: parseInt($('month').value, 10) }),
    });
    state.sun = data.sun;
    state.weather = data.weather;
    showSun(data.sun, data.weather);
    attachHeatmap(data.sun.heatmap);
    $('btnReport').disabled = false;
    setStatus('analyzeStatus', data.solarError ? `Solar API note: ${data.solarError}` : '');
  } catch (err) {
    setStatus('analyzeStatus', err.message, true);
  } finally {
    $('btnAnalyze').disabled = false;
  }
};

function showSun(sun, weather) {
  $('sunResult').style.display = 'block';
  const tag = $('sunTag');
  tag.textContent = sun.simulated
    ? `simulated · ${MONTHS[sun.month]} · add solar api key for measured data`
    : `measured · ${sun.source} · ${sun.grid} · ${MONTHS[sun.month]}`;
  tag.classList.toggle('sim', Boolean(sun.simulated));

  $('sunHours').textContent = sun.sunHours.toFixed(1);

  // Bars for 6am..20pm window
  const bars = $('hourBars');
  bars.innerHTML = '';
  for (let h = 6; h <= 20; h++) {
    const v = sun.hourly[h] || 0;
    const bar = document.createElement('div');
    bar.className = 'bar' + (v >= 0.7 ? ' sun' : v >= 0.3 ? ' part' : '');
    bar.style.height = `${Math.max(10, v * 100)}%`;
    bar.title = `${fmtHour(h)} — direct sun ${(v * 100).toFixed(0)}% of days`;
    bars.appendChild(bar);
  }

  // "no shade 8am to 7pm" line
  const sunny = sun.hourly.map((v, h) => ({ v, h })).filter((x) => x.v >= 0.7);
  $('shadeLine').textContent = sunny.length
    ? `no shade ${fmtHour(sunny[0].h)} to ${fmtHour(sunny[sunny.length - 1].h + 1)}`
    : 'mostly shaded — weak lead for shade products';

  const wx = $('wxLine');
  wx.innerHTML = weather
    ? `🌡 <b>${weather.dayName}</b> · ${weather.date || ''} · <span class="hot">${weather.tempF}°F</span> ${weather.simulated ? '(simulated)' : weather.source} · ${weather.shortForecast}`
    : '';
}

function attachHeatmap(heatmap) {
  if (state.heatmapLayer) { state.heatmapLayer.remove(); state.heatmapLayer = null; }
  if (!heatmap) return;
  const b = heatmap.bounds;
  state.heatmapLayer = L.imageOverlay(heatmap.dataUrl, [[b.south, b.west], [b.north, b.east]], { opacity: 0.85 });
  $('btnHeatmap').disabled = false;
  if (state.heatmapOn) state.heatmapLayer.addTo(map);
}

$('btnHeatmap').onclick = () => {
  if (!state.heatmapLayer) return;
  state.heatmapOn = !state.heatmapOn;
  if (state.heatmapOn) state.heatmapLayer.addTo(map); else state.heatmapLayer.remove();
  $('btnHeatmap').textContent = state.heatmapOn ? 'Heatmap ✓' : 'Heatmap';
};

// ---------- step 3: photos ----------
$('btnPhotos').onclick = () => $('photoInput').click();
$('photoInput').onchange = async (e) => {
  const files = [...e.target.files].slice(0, 12);
  if (!files.length) return;
  state.photos = files.map((file) => ({ file, url: URL.createObjectURL(file), verdict: null }));
  state.selectedPhoto = null;
  drawPhotoGrid();
  setStatus('photoStatus', `Analyzing ${files.length} photo(s)…`);

  const fd = new FormData();
  files.forEach((f) => fd.append('photos', f));
  try {
    const result = await api('/api/photos/classify', { method: 'POST', body: fd });
    result.photos.forEach((p) => { if (state.photos[p.index]) state.photos[p.index].verdict = p; });
    // Auto-select best render candidate
    const best = state.photos.findIndex((p) => p.verdict && p.verdict.is_good_render_candidate && !p.verdict.has_existing_cover);
    if (best >= 0) selectPhoto(best);
    drawPhotoGrid();
    const skips = result.photos.filter((p) => p.has_existing_cover).length;
    setStatus('photoStatus',
      `${result.simulated ? 'SIMULATED triage — ' : ''}${skips ? `${skips} photo(s) show existing cover → skip. ` : ''}` +
      (best >= 0 ? 'Best render candidate selected.' : 'Click a photo to choose the render shot.'));
  } catch (err) {
    setStatus('photoStatus', err.message, true);
  }
};

function drawPhotoGrid() {
  const grid = $('photoGrid');
  grid.innerHTML = '';
  state.photos.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'photo-card' + (state.selectedPhoto === i ? ' selected' : '');
    const v = p.verdict;
    const label = !v ? '…analyzing'
      : v.has_existing_cover ? `skip · has ${v.cover_type || 'cover'}`
      : v.is_good_render_candidate ? 'candidate ✓'
      : v.scene.replace(/_/g, ' ');
    card.innerHTML = `<img src="${p.url}" alt="" /><div class="verdict ${v && v.has_existing_cover ? 'skip' : v && v.is_good_render_candidate ? 'candidate' : ''}">${label}</div>`;
    card.title = v ? v.notes : '';
    card.onclick = () => { selectPhoto(i); drawPhotoGrid(); };
    grid.appendChild(card);
  });
}

function selectPhoto(i) {
  state.selectedPhoto = i;
  $('btnRender').disabled = false;
}

// ---------- step 4: render ----------
$('btnRender').onclick = async () => {
  const p = state.photos[state.selectedPhoto];
  if (!p) return;
  setStatus('renderStatus', 'Rendering the fix into their photo…');
  $('btnRender').disabled = true;
  try {
    const fd = new FormData();
    fd.append('photo', p.file);
    fd.append('style', $('renderStyle').value);
    const r = await api('/api/render', { method: 'POST', body: fd });
    if (r.simulated) {
      setStatus('renderStatus', r.error, true);
    } else {
      state.renderDataUrl = `data:${r.mimeType};base64,${r.base64}`;
      $('renderResult').innerHTML = `<img src="${state.renderDataUrl}" alt="pergola render" />`;
      setStatus('renderStatus', '✓ The fix, built into their actual photo.');
    }
  } catch (err) {
    setStatus('renderStatus', err.message, true);
  } finally {
    $('btnRender').disabled = false;
  }
};

// ---------- step 5: report ----------
$('btnReport').onclick = async () => {
  if (!state.sun) return;
  setStatus('reportStatus', 'Building heat report…');
  try {
    const address = state.address || $('address').value.trim() || 'Unknown address';
    const r = await api('/api/report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        lat: state.point ? state.point.lat : null,
        lng: state.point ? state.point.lng : null,
        sun: state.sun,
        weather: state.weather,
        renderImage: state.renderDataUrl,
      }),
    });
    $('qrBox').style.display = 'flex';
    $('qrImg').src = r.qrDataUrl;
    $('reportLink').href = r.url;
    $('postcardLink').href = `/postcard/${r.id}`;
    setStatus('reportStatus', `✓ Report ${r.id} ready.`);
    refreshLeads();
  } catch (err) {
    setStatus('reportStatus', err.message, true);
  }
};

// ---------- leads ----------
async function refreshLeads() {
  try {
    const leads = await api('/api/reports');
    const ul = $('leadList');
    if (!leads.length) return;
    ul.innerHTML = leads.slice(0, 15).map((l) =>
      `<li><a href="/r/${l.id}" target="_blank">${l.id}</a>` +
      `<span class="addr" title="${l.address}">${l.address}</span>` +
      `<span class="sun">${l.sunHours != null ? l.sunHours.toFixed(1) + 'h' : ''}${l.simulated ? '*' : ''}${l.tempF ? ' · ' + l.tempF + '°' : ''}</span></li>`
    ).join('');
  } catch (_) { /* server not ready */ }
}
