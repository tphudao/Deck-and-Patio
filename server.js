const path = require('path');
const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');

const config = require('./lib/config');
const { geocode } = require('./lib/geocode');
const { analyzePoint } = require('./lib/solar');
const { getHotDay } = require('./lib/weather');
const { classifyPhotos } = require('./lib/vision');
const { renderPergola, STYLES } = require('./lib/render');
const { simulatedAnalysis } = require('./lib/demo');
const store = require('./lib/store');

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));
// Serve Leaflet locally so the app has no runtime CDN dependency.
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 12 },
});

function baseUrl(req) {
  return config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
}

app.get('/api/config', (_req, res) => {
  res.json({
    hasSolar: Boolean(config.googleKey),
    hasVision: Boolean(config.anthropicKey),
    hasRender: Boolean(config.geminiKey),
    companyName: config.companyName,
    companyPhone: config.companyPhone,
    bookingUrl: config.bookingUrl,
    renderStyles: Object.keys(STYLES),
  });
});

app.post('/api/geocode', async (req, res) => {
  try {
    const { address } = req.body;
    if (!address) return res.status(400).json({ error: 'address required' });
    res.json(await geocode(address));
  } catch (err) {
    res.status(422).json({ error: String(err.message || err) });
  }
});

// Sun measurement at a clicked point + weather hook, in one call.
app.post('/api/analyze', async (req, res) => {
  const { lat, lng, month = 6 } = req.body;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'lat/lng required' });
  }
  const m = Math.min(11, Math.max(0, Math.round(month)));

  let sun;
  let solarError = null;
  if (config.googleKey) {
    try {
      sun = await analyzePoint(lat, lng, m);
    } catch (err) {
      solarError = String(err.message || err);
      sun = simulatedAnalysis(lat, lng, m);
      sun.source = `Simulated fallback — ${solarError}`;
    }
  } else {
    sun = simulatedAnalysis(lat, lng, m);
  }

  const weather = await getHotDay(lat, lng);
  res.json({ sun, weather, solarError });
});

app.post('/api/photos/classify', upload.array('photos', 12), async (req, res) => {
  try {
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'no photos uploaded' });
    res.json(await classifyPhotos(req.files));
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/render', upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'no photo uploaded' });
    const result = await renderPergola(req.file.buffer, req.file.mimetype, req.body.style);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// Persist a lead report; returns the shareable heat-report URL + QR for the postcard.
app.post('/api/report', async (req, res) => {
  try {
    const { address, lat, lng, sun, weather, renderImage, listingMeta } = req.body;
    if (!address || !sun) return res.status(400).json({ error: 'address and sun analysis required' });

    const report = await store.createReport({
      address,
      lat,
      lng,
      sun,
      weather: weather || null,
      listingMeta: listingMeta || null,
      hasRender: false,
    });

    if (renderImage && renderImage.startsWith('data:image/')) {
      const b64 = renderImage.slice(renderImage.indexOf(',') + 1);
      await store.putRender(report.id, Buffer.from(b64, 'base64'));
      await store.updateReport(report.id, { hasRender: true });
      report.hasRender = true;
    }

    const url = `${baseUrl(req)}/r/${report.id}`;
    const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 240 });
    res.json({ id: report.id, url, qrDataUrl });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/report/:id', async (req, res) => {
  const report = await store.getReport(req.params.id);
  if (!report) return res.status(404).json({ error: 'report not found' });
  const url = `${baseUrl(req)}/r/${report.id}`;
  res.json({
    ...report,
    reportUrl: url,
    qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 240 }),
    company: { name: config.companyName, phone: config.companyPhone, bookingUrl: config.bookingUrl },
  });
});

app.get('/api/reports', async (_req, res) => {
  try {
    const reports = await store.listReports();
    res.json(
      reports.map(({ id, createdAt, address, sun, weather, hasRender }) => ({
        id,
        createdAt,
        address,
        sunHours: sun ? sun.sunHours : null,
        simulated: sun ? sun.simulated : true,
        tempF: weather ? weather.tempF : null,
        hasRender,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/render-image/:id', async (req, res) => {
  try {
    const png = await store.getRender(req.params.id);
    if (!png) return res.status(404).end();
    res.type('png').send(png);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/r/:id', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'report.html')));
app.get('/postcard/:id', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'postcard.html')));

app.listen(config.port, () => {
  const backend = store.describeBackend();
  console.log(`SunScout running on http://localhost:${config.port}`);
  console.log(`  Lead records:               ${backend.records}`);
  console.log(`  Render images:              ${backend.renders}`);
  console.log(`  Solar API (measured sun):   ${config.googleKey ? 'ON' : 'off — simulated'}`);
  console.log(`  Claude vision (photo triage): ${config.anthropicKey ? 'ON' : 'off — simulated'}`);
  console.log(`  Gemini (pergola renders):   ${config.geminiKey ? 'ON' : 'off — disabled'}`);
});
