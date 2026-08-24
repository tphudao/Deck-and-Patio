// Cloudflare storage transport: D1 (report records) over the REST API, and
// R2 (render PNGs) over the S3-compatible API with hand-rolled SigV4 signing.
//
// Both are plain HTTPS calls, so this works from the normal Node/Express
// server — no Workers runtime, no wrangler at runtime, no extra dependency.
const crypto = require('crypto');
const config = require('./config');

const D1_API = 'https://api.cloudflare.com/client/v4';

// ---------------------------------------------------------------- D1 (SQL)

// Runs one SQL statement with bound params; returns the result rows.
async function d1Query(sql, params = []) {
  const { accountId, apiToken, d1DatabaseId } = config.cloudflare;
  const res = await fetch(
    `${D1_API}/accounts/${accountId}/d1/database/${d1DatabaseId}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
    }
  );

  let json = {};
  try {
    json = await res.json();
  } catch (_) { /* non-JSON error body */ }

  if (!res.ok || !json.success) {
    const detail = (json.errors || []).map((e) => e.message).join('; ');
    throw new Error(`Cloudflare D1: ${detail || `HTTP ${res.status}`}`);
  }
  return (json.result && json.result[0] && json.result[0].results) || [];
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS reports (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  address    TEXT,
  lat        REAL,
  lng        REAL,
  has_render INTEGER NOT NULL DEFAULT 0,
  data       TEXT NOT NULL
)`;

let schemaReady = null;

// Idempotent; memoized so it costs one round trip per process.
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = d1Query(SCHEMA).catch((err) => {
      schemaReady = null; // let the next call retry
      throw err;
    });
  }
  return schemaReady;
}

// ------------------------------------------------------------- R2 (objects)

function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

function sha256hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// AWS SigV4. Pure function of its arguments so it can be checked against the
// published AWS test vectors (see scripts/sigv4-selftest.js).
function sigv4({ method, canonicalUri, payload, host, region, service, accessKeyId, secretAccessKey, amzDate, extraHeaders = {} }) {
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256hex(payload || '');

  // Signed header names must be lowercase and sorted.
  const headers = {};
  for (const [k, v] of Object.entries({
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  })) {
    headers[k.toLowerCase()] = String(v).trim();
  }
  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaderList = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '', // no query string
    canonicalHeaders,
    signedHeaderList,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256hex(canonicalRequest),
  ].join('\n');

  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), service),
    'aws4_request'
  );
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return {
    signature,
    canonicalRequestHash: sha256hex(canonicalRequest),
    headers: {
      ...headers,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaderList}, Signature=${signature}`,
    },
  };
}

// Signs a request against this account's R2 endpoint. Region is always "auto".
function signedHeaders(method, canonicalUri, payload, extraHeaders = {}) {
  const { accountId, r2AccessKeyId, r2SecretAccessKey } = config.cloudflare;
  return sigv4({
    method,
    canonicalUri,
    payload,
    host: `${accountId}.r2.cloudflarestorage.com`,
    region: 'auto',
    service: 's3',
    accessKeyId: r2AccessKeyId,
    secretAccessKey: r2SecretAccessKey,
    amzDate: new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''), // 20130524T000000Z
    extraHeaders,
  }).headers;
}

function objectUrl(key) {
  const { accountId, r2Bucket } = config.cloudflare;
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  return {
    url: `https://${accountId}.r2.cloudflarestorage.com/${r2Bucket}/${encoded}`,
    canonicalUri: `/${r2Bucket}/${encoded}`,
  };
}

async function r2Put(key, body, contentType = 'application/octet-stream') {
  const { url, canonicalUri } = objectUrl(key);
  const headers = signedHeaders('PUT', canonicalUri, body, { 'content-type': contentType });
  const res = await fetch(url, { method: 'PUT', headers, body });
  if (!res.ok) {
    throw new Error(`Cloudflare R2 put ${key}: HTTP ${res.status} ${await res.text()}`);
  }
}

// Returns a Buffer, or null when the object does not exist.
async function r2Get(key) {
  const { url, canonicalUri } = objectUrl(key);
  const headers = signedHeaders('GET', canonicalUri, '');
  const res = await fetch(url, { method: 'GET', headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Cloudflare R2 get ${key}: HTTP ${res.status} ${await res.text()}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

module.exports = { d1Query, ensureSchema, r2Put, r2Get, sigv4 };
