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

## Notes

- Reports/leads persist to `data/reports.json` (flat file; swap in a DB later).
- NWS weather is US-only; elsewhere it falls back to a labeled placeholder.
- Solar API coverage is most of the US + parts of EU; uncovered parcels fall
  back to labeled simulated data instead of failing the demo.
- Nothing here is a construction survey — the report footer says so.
