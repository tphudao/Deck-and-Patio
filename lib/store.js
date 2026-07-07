// Flat-file JSON persistence for generated reports/leads.
// Swap for a real DB when you outgrow it; the interface is 4 functions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'reports.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (_) {
    return {};
  }
}

function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function createReport(data) {
  const db = load();
  const id = crypto.randomBytes(5).toString('hex');
  db[id] = { id, createdAt: new Date().toISOString(), ...data };
  save(db);
  return db[id];
}

function getReport(id) {
  return load()[id] || null;
}

function updateReport(id, patch) {
  const db = load();
  if (!db[id]) return null;
  Object.assign(db[id], patch);
  save(db);
  return db[id];
}

function listReports() {
  return Object.values(load()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

module.exports = { createReport, getReport, updateReport, listReports, DATA_DIR };
