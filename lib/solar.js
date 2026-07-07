// Google Solar API integration — the "measured, not estimated" core.
//
// dataLayers:get returns GeoTIFF rasters computed from aerial DSM imagery.
// The hourlyShade layer for a month has 24 bands (one per hour of day);
// each pixel is a 32-bit integer bitmask where bit (d-1) set means the sun
// hits that pixel on day d of the month at that hour. From that we compute
// true hour-by-hour sun exposure at the exact clicked spot, plus a
// sun-hours-per-square-meter heatmap of the whole yard.
const GeoTIFF = require('geotiff');
const geokeysToProj4 = require('geotiff-geokeys-to-proj4');
const proj4 = require('proj4');
const { PNG } = require('pngjs');
const config = require('./config');

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const NO_DATA = -9999;

function popcount(v) {
  v = v - ((v >> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >> 2) & 0x33333333);
  return (((v + (v >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

async function fetchDataLayers(lat, lng, radiusMeters = 60) {
  const params = new URLSearchParams({
    'location.latitude': lat.toFixed(6),
    'location.longitude': lng.toFixed(6),
    radiusMeters: String(radiusMeters),
    view: 'FULL_LAYERS',
    requiredQuality: 'LOW',
    pixelSizeMeters: '0.5',
    key: config.googleKey,
  });
  const res = await fetch(`https://solar.googleapis.com/v1/dataLayers:get?${params}`);
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`Solar API: ${json.error ? json.error.message : res.status}`);
  }
  return json;
}

async function loadGeoTiff(url) {
  const res = await fetch(`${url}&key=${config.googleKey}`);
  if (!res.ok) throw new Error(`GeoTIFF download failed (${res.status})`);
  const tiff = await GeoTIFF.fromArrayBuffer(await res.arrayBuffer());
  const image = await tiff.getImage();
  const rasters = await image.readRasters();

  const projObj = geokeysToProj4.toProj4(image.getGeoKeys());
  const projection = proj4(projObj.proj4, 'WGS84');
  const cx = projObj.coordinatesConversionParameters.x;
  const cy = projObj.coordinatesConversionParameters.y;
  const [ox, oy] = image.getOrigin();
  const [rx, ry] = image.getResolution();
  const bbox = image.getBoundingBox();
  const sw = projection.forward([bbox[0] * cx, bbox[1] * cy]);
  const ne = projection.forward([bbox[2] * cx, bbox[3] * cy]);

  return {
    width: image.getWidth(),
    height: image.getHeight(),
    rasters,
    bounds: { south: sw[1], west: sw[0], north: ne[1], east: ne[0] },
    latLngToPixel(latQ, lngQ) {
      const p = projection.inverse([lngQ, latQ]); // -> CRS units
      const x = Math.round((p[0] / cx - ox) / rx);
      const y = Math.round((p[1] / cy - oy) / ry);
      return { x, y };
    },
  };
}

// Read hourly sun fractions at a pixel; walk outward a few pixels if we land
// on a no-data cell (clicks at the edge of coverage).
function hourlyAtPixel(shade, x, y, daysInMonth) {
  const dayMask = daysInMonth >= 31 ? 0x7fffffff : (1 << daysInMonth) - 1;
  const tryPixel = (px, py) => {
    if (px < 0 || py < 0 || px >= shade.width || py >= shade.height) return null;
    const idx = py * shade.width + px;
    if (shade.rasters[0][idx] === NO_DATA) return null;
    const hours = [];
    for (let h = 0; h < 24; h++) {
      hours.push(popcount(shade.rasters[h][idx] & dayMask) / daysInMonth);
    }
    return hours;
  };
  for (let r = 0; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const hours = tryPixel(x + dx, y + dy);
        if (hours) return hours;
      }
    }
  }
  return null;
}

// Warm colormap for sun-hours (0 -> cool slate, max -> hot red).
function sunColor(t) {
  const stops = [
    [0.0, [43, 60, 84]],
    [0.35, [214, 158, 46]],
    [0.6, [235, 118, 43]],
    [0.85, [214, 58, 38]],
    [1.0, [166, 24, 32]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const f = (t - t0) / (t1 - t0);
      return c0.map((c, k) => Math.round(c + (c1[k] - c) * f));
    }
  }
  return stops[stops.length - 1][1];
}

function buildHeatmapPng(shade, mask, daysInMonth) {
  const { width, height } = shade;
  const dayMask = daysInMonth >= 31 ? 0x7fffffff : (1 << daysInMonth) - 1;
  const png = new PNG({ width, height });
  const maxHours = 13; // colormap ceiling

  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (shade.rasters[0][i] === NO_DATA) {
      png.data[o + 3] = 0;
      continue;
    }
    let hours = 0;
    for (let h = 0; h < 24; h++) hours += popcount(shade.rasters[h][i] & dayMask) / daysInMonth;

    const isRoof = mask && mask.rasters[0][i] === 1;
    if (isRoof) {
      // Roofs aren't patio candidates — render slate so the yard reads hot.
      png.data[o] = 96; png.data[o + 1] = 106; png.data[o + 2] = 122; png.data[o + 3] = 150;
    } else {
      const [r, g, b] = sunColor(Math.min(hours / maxHours, 1));
      png.data[o] = r; png.data[o + 1] = g; png.data[o + 2] = b; png.data[o + 3] = 165;
    }
  }
  return PNG.sync.write(png);
}

async function analyzePoint(lat, lng, month) {
  const daysInMonth = DAYS_IN_MONTH[month];
  const layers = await fetchDataLayers(lat, lng);
  if (!layers.hourlyShadeUrls || !layers.hourlyShadeUrls[month]) {
    throw new Error('Solar API returned no hourly shade data for this location');
  }

  const [shade, mask] = await Promise.all([
    loadGeoTiff(layers.hourlyShadeUrls[month]),
    layers.maskUrl ? loadGeoTiff(layers.maskUrl).catch(() => null) : null,
  ]);

  const { x, y } = shade.latLngToPixel(lat, lng);
  const hourly = hourlyAtPixel(shade, x, y, daysInMonth);
  if (!hourly) throw new Error('Clicked point is outside Solar API coverage for this parcel');

  const heatmapPng = buildHeatmapPng(shade, mask, daysInMonth);

  return {
    simulated: false,
    source: 'Google Solar API',
    grid: '0.5m grid',
    imageryDate: layers.imageryDate || null,
    month,
    hourly, // 24 fractions: share of days this month the spot is in direct sun at that hour
    sunHours: +hourly.reduce((a, b) => a + b, 0).toFixed(1),
    heatmap: {
      dataUrl: `data:image/png;base64,${heatmapPng.toString('base64')}`,
      bounds: shade.bounds,
    },
  };
}

module.exports = { analyzePoint };
