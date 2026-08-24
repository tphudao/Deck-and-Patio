# ☀ SunScout — patio & deck lead engine

Lead-gen demo tool for patio/deck builders. Type a prospect's address, click the
spot on the satellite where the patio is (or where the deck would go), and it:

1. **Measures the sun** — hour by hour, off Google Solar API's aerial-imagery
   shadow data (measured, not estimated). Full-day *sun-hours-per-square-meter*
   heatmap overlay of the whole yard.
2. **Pulls the weather hook** — free NWS forecast: *"Saturday it hits 97°."*
3. **Triages listing photos** — Claude vision skips homes that already have a
   covered patio and flags the best backyard shot.
4. **Renders the fix** — Gemini image editing composites a louvered pergola
   into the owner's *actual* backyard photo.
5. **Prints the postcard** — 9×6 print-ready postcard with the diagnosis line
   and a QR that opens a per-address heat report with your booking link.

Everything degrades gracefully: with **zero API keys** the whole flow runs on
clearly-labeled simulated data, so you can demo it right now.

## Quick start

```bash
npm install
cp .env.example .env   # optional — add keys as you get them
npm start              # http://localhost:3000
```

## API keys (all optional)

| Key | Enables | Where to get it |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Measured hourly shade + heatmap (Solar API) and better geocoding | Google Cloud Console — enable **Solar API** + **Geocoding API** |
| `ANTHROPIC_API_KEY` | Listing-photo triage (skip already-covered patios) | console.anthropic.com |
| `GEMINI_API_KEY` | Photorealistic pergola renders into the real photo | Google AI Studio |

Also set `BOOKING_URL` (your Calendly/booking page), `PUBLIC_BASE_URL` (your
deployed domain — baked into the postcard QR codes), and company branding vars.

## Workflow

```
address → geocode → satellite map → click patio spot
        → /api/analyze  = Solar API hourly-shade GeoTIFFs → sun hours + heatmap
                        + NWS forecast → "saturday hits 97°"
        → /api/photos/classify = Claude vision → skip covered / pick render shot
        → /api/render   = Gemini → pergola composited into their photo
        → /api/report   = saved lead + QR → /r/:id heat report → BOOKING_URL
                                          → /postcard/:id print-ready mailer
```

## How the sun measurement works

`dataLayers:get` (Solar API) returns GeoTIFF rasters derived from aerial DSM
imagery. The monthly *hourlyShade* layer has 24 bands — one per hour — and each
pixel is a 32-bit bitmask where bit *d* means "the sun hits this pixel on day
*d+1* of the month at this hour." We project the clicked lat/lng into the
raster, count bits per hour, and get the true fraction of days that spot is in
direct sun at each hour → daily sun hours. Summing across hours per pixel
produces the yard heatmap. No ML estimation involved; it's geometry from real
elevation data.

## Storing leads in Cloudflare (optional)

By default every lead lands in `data/` on the local disk, which is fine on your
own machine but disappears on most hosts (Render, Fly, Railway, Workers) when
the container restarts. Point the app at Cloudflare and leads survive: **D1**
(SQLite) holds the report records, **R2** holds the pergola render PNGs.

Both switch on independently via env vars — no code changes, no wrangler at
runtime. Skip R2 and renders stay on disk; skip both and nothing changes.

### 1. Create a Cloudflare account

Sign up at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up).
D1's and R2's free tiers cover this app comfortably (5 GB of D1 storage, 10 GB
of R2, and R2 charges no egress fees). R2 asks for a payment card at activation
even on the free tier.

### 2. Grab your account ID

Dashboard → pick your account → the **Account ID** is in the right-hand sidebar
(a 32-character hex string). That is `CLOUDFLARE_ACCOUNT_ID`.

### 3. Create the D1 database

Dashboard → **Storage & Databases** → **D1 SQL Database** → **Create** →
name it `sunscout`. Copy the **Database ID** shown on the database page into
`CLOUDFLARE_D1_DATABASE_ID`.

Or from the CLI: `npx wrangler d1 create sunscout` prints the same ID.

You do **not** need to create any tables — the app creates the `reports` table
on first use.

### 4. Create an API token for D1

**My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**:

- Permissions: **Account** → **D1** → **Edit**
- Account Resources: include the account from step 2

Create it and copy the token into `CLOUDFLARE_API_TOKEN`. Cloudflare shows the
value once — if you lose it, roll a new token.

### 5. Create the R2 bucket (for render images)

Dashboard → **R2 Object Storage** → **Create bucket** → name it `sunscout`
(that name goes in `CLOUDFLARE_R2_BUCKET`). Leave it **private**; the app
serves images through `/api/render-image/:id`, so the bucket never needs
public access.

Then **R2** → **API** → **Manage API tokens** → **Create API token** with
**Object Read & Write** scoped to that bucket. Copy the **Access Key ID** and
**Secret Access Key** into `CLOUDFLARE_R2_ACCESS_KEY_ID` and
`CLOUDFLARE_R2_SECRET_ACCESS_KEY`.

### 6. Fill in `.env` and verify

```bash
cp .env.example .env      # if you haven't already
# paste the five values from steps 2-5 into .env

npm run cf:setup
```

`cf:setup` creates the D1 table, counts the rows in it, and round-trips a test
object through R2. It prints a line per service, so a typo'd token or a
misnamed bucket shows up immediately instead of at the first real lead.

### 7. Start the app

```bash
npm start
```

The banner now reports where leads go:

```
Lead records:               Cloudflare D1
Render images:              Cloudflare R2 (sunscout)
```

Leads already sitting in `data/reports.json` are **not** migrated
automatically — the file stays on disk, and new leads go to D1 from here.

### Keeping the credentials safe

`.env` is gitignored — keep it that way; an API token in a commit is a token
you have to roll. On a host, set the same six variables as environment
variables / secrets in that platform's dashboard rather than shipping a `.env`.

## Notes

- Leads persist to `data/reports.json` by default, or to Cloudflare D1 + R2
  when the `CLOUDFLARE_*` vars are set (see above).
- NWS weather is US-only; elsewhere it falls back to a labeled placeholder.
- Solar API coverage is most of the US + parts of EU; uncovered parcels fall
  back to labeled simulated data instead of failing the demo.
- Nothing here is a construction survey — the report footer says so.
