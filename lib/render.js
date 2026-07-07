// "The fix, built into their actual photo" — composite a louvered pergola
// into the homeowner's real backyard photo with Gemini image editing.
const config = require('./config');

const STYLES = {
  louvered:
    'a modern dark-bronze aluminum louvered pergola (adjustable horizontal louvers, slim square posts)',
  gable: 'a solid-roof gable patio cover in dark bronze aluminum matching the house trim',
  cedar: 'a cedar wood pergola with open slat roof and chunky posts',
};

function buildPrompt(styleKey) {
  const structure = STYLES[styleKey] || STYLES.louvered;
  return (
    `Photorealistic edit of this real-estate photo: add ${structure} covering the patio / outdoor living area. ` +
    'Anchor the posts believably on the existing patio surface, match the photo\'s lighting and perspective, and cast soft realistic shade under the structure. ' +
    'Do not change anything else — same house, yard, fence, sky, and camera angle. The result must look like an unedited photo of the same home with the pergola installed.'
  );
}

async function renderPergola(imageBuffer, mimeType, styleKey = 'louvered') {
  if (!config.geminiKey) {
    return { simulated: true, error: 'Add GEMINI_API_KEY to generate photorealistic pergola renders.' };
  }

  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent',
    {
      method: 'POST',
      headers: { 'x-goog-api-key': config.geminiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inline_data: { mime_type: mimeType, data: imageBuffer.toString('base64') } },
              { text: buildPrompt(styleKey) },
            ],
          },
        ],
      }),
    }
  );
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`Gemini render failed: ${json.error ? json.error.message : res.status}`);
  }

  const parts = (json.candidates && json.candidates[0] && json.candidates[0].content
    ? json.candidates[0].content.parts
    : []) || [];
  const imgPart = parts.find((p) => p.inlineData || p.inline_data);
  if (!imgPart) throw new Error('Gemini returned no image (try a wider backyard photo)');

  const data = imgPart.inlineData || imgPart.inline_data;
  return {
    simulated: false,
    mimeType: data.mimeType || data.mime_type || 'image/png',
    base64: data.data,
  };
}

module.exports = { renderPergola, STYLES };
