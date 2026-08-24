#!/usr/bin/env node
// One-shot Cloudflare connection check: verifies the credentials in .env,
// creates the D1 table if it is missing, and round-trips a test object
// through R2. Run it after filling in the CLOUDFLARE_* vars:
//
//   npm run cf:setup
const config = require('../lib/config');
const cf = require('../lib/cloudflare');

const ok = (msg) => console.log(`  ✅ ${msg}`);
const bad = (msg) => console.log(`  ❌ ${msg}`);
const skip = (msg) => console.log(`  ⏭  ${msg}`);

async function checkD1() {
  console.log('\nD1 (lead records)');
  if (!config.cloudflare.recordsEnabled) {
    skip('not configured — set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, CLOUDFLARE_D1_DATABASE_ID');
    return true;
  }
  try {
    await cf.ensureSchema();
    ok('connected; "reports" table exists');
    const rows = await cf.d1Query('SELECT COUNT(*) AS n FROM reports');
    ok(`${rows[0].n} report(s) currently stored`);
    return true;
  } catch (err) {
    bad(String(err.message || err));
    return false;
  }
}

async function checkR2() {
  console.log('\nR2 (render images)');
  if (!config.cloudflare.rendersEnabled) {
    skip('not configured — set CLOUDFLARE_R2_BUCKET, CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY');
    return true;
  }
  const key = `_healthcheck/${Date.now()}.txt`;
  try {
    await cf.r2Put(key, Buffer.from('sunscout ok'), 'text/plain');
    const back = await cf.r2Get(key);
    if (!back || back.toString() !== 'sunscout ok') throw new Error('read-back mismatch');
    ok(`bucket "${config.cloudflare.r2Bucket}" is writable and readable`);
    return true;
  } catch (err) {
    bad(String(err.message || err));
    return false;
  }
}

(async () => {
  console.log('Cloudflare storage check');
  console.log(`  account: ${config.cloudflare.accountId || '(unset)'}`);
  const results = [await checkD1(), await checkR2()];

  if (results.every(Boolean)) {
    console.log('\nAll configured services reachable. Start the app with `npm start`.\n');
  } else {
    console.log('\nSomething failed above — fix it and re-run `npm run cf:setup`.\n');
    process.exitCode = 1;
  }
})();
