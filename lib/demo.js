// Keyless demo mode. Produces plausible, deterministic sun data so the whole
// pipeline can be exercised without a Google Solar API key. Everything from
// here is flagged simulated:true and the UI labels it SIMULATED.
const { PNG } = require('pngjs');

function hash(x) {
  let h = Math.sin(x * 12.9898) * 43758.5453;
  return h - Math.floor(h);
}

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

function simulatedAnalysis(lat, lng, month) {
  const seed = Math.abs(lat * 1000 + lng * 777 + month * 13);
  // Approximate daylight window by month (northern hemisphere bias is fine for a demo).
  const summer = [5, 6, 7].includes(month) ? 1 : [4, 8].includes(month) ? 0.7 : 0.4;
  const sunrise = Math.round(7 - summer);
  const sunset = Math.round(17 + 2.5 * summer);

  const hourly = [];
  for (let h = 0; h < 24; h++) {
    if (h < sunrise || h >= sunset) { hourly.push(0); continue; }
    // Mostly full sun with a deterministic "tree/fence shadow" dip.
    const dipHour = sunrise + Math.floor(hash(seed) * 3);
    const v = h === dipHour ? 0.4 + 0.3 * hash(seed + h) : 0.9 + 0.1 * hash(seed + h * 7);
    hourly.push(+Math.min(v, 1).toFixed(2));
  }

  // Painterly noise heatmap with a cool "house" block so the overlay reads right.
  const size = 220;
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      const inHouse = x > size * 0.3 && x < size * 0.7 && y > size * 0.25 && y < size * 0.6;
      if (inHouse) {
        png.data[o] = 96; png.data[o + 1] = 106; png.data[o + 2] = 122; png.data[o + 3] = 150;
        continue;
      }
      const n =
        0.62 +
        0.2 * Math.sin(x / 19 + seed) * Math.cos(y / 23 + seed) +
        0.18 * Math.sin((x + y) / 31);
      const [r, g, b] = sunColor(Math.max(0, Math.min(1, n)));
      png.data[o] = r; png.data[o + 1] = g; png.data[o + 2] = b; png.data[o + 3] = 165;
    }
  }
  const d = 0.00055; // ~60m box
  return {
    simulated: true,
    source: 'Simulated (add GOOGLE_MAPS_API_KEY for measured Solar API data)',
    grid: 'simulated grid',
    imageryDate: null,
    month,
    hourly,
    sunHours: +hourly.reduce((a, b) => a + b, 0).toFixed(1),
    heatmap: {
      dataUrl: `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`,
      bounds: { south: lat - d, west: lng - d / 0.75, north: lat + d, east: lng + d / 0.75 },
    },
  };
}

function simulatedClassification(files) {
  return files.map((f, i) => ({
    index: i,
    filename: f.originalname,
    scene: 'backyard_patio',
    has_existing_cover: false,
    cover_type: null,
    is_good_render_candidate: true,
    notes: 'Simulated triage — add ANTHROPIC_API_KEY for real vision analysis.',
    simulated: true,
  }));
}

module.exports = { simulatedAnalysis, simulatedClassification };
