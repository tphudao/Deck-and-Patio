// National Weather Service (api.weather.gov) — free, no key, US only.
// Supplies the postcard hook: "Saturday it hits 97°."
const NWS_HEADERS = { 'User-Agent': 'SunScout-demo/0.1 (patio lead-gen tool)', Accept: 'application/geo+json' };

async function getHotDay(lat, lng) {
  try {
    const pointRes = await fetch(`https://api.weather.gov/points/${lat.toFixed(4)},${lng.toFixed(4)}`, { headers: NWS_HEADERS });
    if (!pointRes.ok) throw new Error(`NWS points ${pointRes.status}`);
    const point = await pointRes.json();

    const fcRes = await fetch(point.properties.forecast, { headers: NWS_HEADERS });
    if (!fcRes.ok) throw new Error(`NWS forecast ${fcRes.status}`);
    const fc = await fcRes.json();

    const daytime = fc.properties.periods.filter((p) => p.isDaytime);
    if (!daytime.length) throw new Error('No daytime periods');

    // Prefer the upcoming Saturday (postcards land before the weekend);
    // fall back to the hottest day in the forecast window.
    const saturday = daytime.find((p) => new Date(p.startTime).getDay() === 6);
    const hottest = daytime.reduce((a, b) => (b.temperature > a.temperature ? b : a));
    const pick = saturday && saturday.temperature >= hottest.temperature - 4 ? saturday : hottest;

    return {
      source: 'NWS',
      dayName: pick.name.toLowerCase(),
      date: pick.startTime.slice(0, 10),
      tempF: pick.temperature,
      shortForecast: pick.shortForecast,
      simulated: false,
    };
  } catch (err) {
    // Non-US address or NWS hiccup — return a labeled placeholder so the
    // pipeline keeps moving. Never present simulated data as measured.
    return {
      source: 'simulated',
      dayName: 'saturday',
      date: null,
      tempF: 95,
      shortForecast: 'Sunny and hot (simulated)',
      simulated: true,
      error: String(err.message || err),
    };
  }
}

module.exports = { getHotDay };
