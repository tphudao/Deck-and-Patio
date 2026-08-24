// Report/lead persistence with two interchangeable backends:
//
//   local       — flat JSON file + PNGs on disk (default, zero setup)
//   cloudflare  — D1 for the records, R2 for the render images
//
// Which one runs is decided purely by env vars (see lib/config.js). Records
// and images are toggled independently: D1 without R2 keeps images on disk,
// which is fine for a single always-on box but not for ephemeral hosting.
//
// Every function is async so the two backends are drop-in for each other.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const cf = require('./cloudflare');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'reports.json');
const RENDER_DIR = path.join(DATA_DIR, 'renders');

const useD1 = () => config.cloudflare.recordsEnabled;
const useR2 = () => config.cloudflare.rendersEnabled;

const newId = () => crypto.randomBytes(5).toString('hex');
const renderKey = (id) => `renders/${id}.png`;
const safeId = (id) => String(id).replace(/[^a-f0-9]/g, '');

// ----------------------------------------------------------- local backend

function loadFile() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (_) {
    return {};
  }
}

function saveFile(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

// -------------------------------------------------------------- records API

async function createReport(data) {
  const report = { id: newId(), createdAt: new Date().toISOString(), ...data };

  if (useD1()) {
    await cf.ensureSchema();
    await cf.d1Query(
      `INSERT INTO reports (id, created_at, address, lat, lng, has_render, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        report.id,
        report.createdAt,
        report.address || null,
        report.lat ?? null,
        report.lng ?? null,
        report.hasRender ? 1 : 0,
        JSON.stringify(report),
      ]
    );
    return report;
  }

  const db = loadFile();
  db[report.id] = report;
  saveFile(db);
  return report;
}

async function getReport(id) {
  if (useD1()) {
    await cf.ensureSchema();
    const rows = await cf.d1Query('SELECT data FROM reports WHERE id = ?', [id]);
    return rows.length ? JSON.parse(rows[0].data) : null;
  }
  return loadFile()[id] || null;
}

async function updateReport(id, patch) {
  if (useD1()) {
    const current = await getReport(id);
    if (!current) return null;
    const next = { ...current, ...patch };
    await cf.d1Query(
      `UPDATE reports SET address = ?, lat = ?, lng = ?, has_render = ?, data = ? WHERE id = ?`,
      [
        next.address || null,
        next.lat ?? null,
        next.lng ?? null,
        next.hasRender ? 1 : 0,
        JSON.stringify(next),
        id,
      ]
    );
    return next;
  }

  const db = loadFile();
  if (!db[id]) return null;
  Object.assign(db[id], patch);
  saveFile(db);
  return db[id];
}

async function listReports() {
  if (useD1()) {
    await cf.ensureSchema();
    const rows = await cf.d1Query('SELECT data FROM reports ORDER BY created_at DESC LIMIT 500');
    return rows.map((r) => JSON.parse(r.data));
  }
  return Object.values(loadFile()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// -------------------------------------------------------------- renders API

async function putRender(id, buffer) {
  if (useR2()) {
    await cf.r2Put(renderKey(safeId(id)), buffer, 'image/png');
    return;
  }
  fs.mkdirSync(RENDER_DIR, { recursive: true });
  fs.writeFileSync(path.join(RENDER_DIR, `${safeId(id)}.png`), buffer);
}

// Returns a PNG Buffer, or null when there is no render for this report.
async function getRender(id) {
  if (useR2()) return cf.r2Get(renderKey(safeId(id)));

  const file = path.join(RENDER_DIR, `${safeId(id)}.png`);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

// Human-readable backend summary for the startup banner / setup script.
function describeBackend() {
  return {
    records: useD1() ? 'Cloudflare D1' : `local file (${path.relative(process.cwd(), DB_FILE)})`,
    renders: useR2()
      ? `Cloudflare R2 (${config.cloudflare.r2Bucket})`
      : `local dir (${path.relative(process.cwd(), RENDER_DIR)})`,
  };
}

module.exports = {
  createReport,
  getReport,
  updateReport,
  listReports,
  putRender,
  getRender,
  describeBackend,
  DATA_DIR,
};
