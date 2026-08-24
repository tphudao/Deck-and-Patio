// Central env config. Every external service is optional — the app degrades
// to clearly-labeled simulated data so the full flow can be demoed keyless.
const fs = require('fs');
const path = require('path');

// Minimal .env loader (no dependency): KEY=VALUE lines, # comments.
try {
  const envFile = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8');
  for (const line of envFile.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
} catch (_) { /* no .env file — env vars only */ }

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),

  // Google Maps Platform key with Solar API + Geocoding API enabled.
  // Powers the measured (not estimated) hourly shade data.
  googleKey: process.env.GOOGLE_MAPS_API_KEY || '',

  // Anthropic key for listing-photo vision triage.
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',

  // Gemini key for the pergola-in-their-actual-photo render.
  geminiKey: process.env.GEMINI_API_KEY || '',

  // Where the QR / report CTA sends the homeowner.
  bookingUrl: process.env.BOOKING_URL || 'https://calendly.com/your-patio-company/estimate',

  // Public base URL used inside QR codes (set to your deployed domain).
  publicBaseUrl: process.env.PUBLIC_BASE_URL || '',

  // Your company branding on reports/postcards.
  companyName: process.env.COMPANY_NAME || 'Your Patio & Deck Co.',
  companyPhone: process.env.COMPANY_PHONE || '(555) 010-0199',

  // Cloudflare-hosted storage. Leave blank to keep everything on local disk.
  // Records (D1) and render images (R2) switch on independently, so you can
  // adopt one without the other.
  cloudflare: {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID || '',
    apiToken: process.env.CLOUDFLARE_API_TOKEN || '',
    d1DatabaseId: process.env.CLOUDFLARE_D1_DATABASE_ID || '',
    r2Bucket: process.env.CLOUDFLARE_R2_BUCKET || '',
    r2AccessKeyId: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || '',
    r2SecretAccessKey: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '',

    get recordsEnabled() {
      return Boolean(this.accountId && this.apiToken && this.d1DatabaseId);
    },
    get rendersEnabled() {
      return Boolean(this.accountId && this.r2Bucket && this.r2AccessKeyId && this.r2SecretAccessKey);
    },
  },
};
