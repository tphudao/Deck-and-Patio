// Address -> lat/lng. Google Geocoding when a key is present (better rooftop
// accuracy), otherwise OpenStreetMap Nominatim (free, rate-limited, fine for demos).
const config = require('./config');

async function geocode(address) {
  if (config.googleKey) {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${config.googleKey}`;
    const res = await fetch(url);
    const json = await res.json();
    if (json.status === 'OK' && json.results.length) {
      const r = json.results[0];
      return {
        lat: r.geometry.location.lat,
        lng: r.geometry.location.lng,
        formatted: r.formatted_address,
        provider: 'google',
      };
    }
    throw new Error(`Geocoding failed: ${json.status}${json.error_message ? ' — ' + json.error_message : ''}`);
  }

  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'SunScout-demo/0.1 (patio lead-gen tool)' } });
  const json = await res.json();
  if (!json.length) throw new Error('Address not found');
  return {
    lat: parseFloat(json[0].lat),
    lng: parseFloat(json[0].lon),
    formatted: json[0].display_name,
    provider: 'nominatim',
  };
}

module.exports = { geocode };
