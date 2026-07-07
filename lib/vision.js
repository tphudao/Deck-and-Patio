// Listing-photo triage with Claude vision.
// Goal: skip homes that already have a covered patio/pergola (no lead value)
// and pick the best backyard photo to composite the pergola into.
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');
const { simulatedClassification } = require('./demo');

const client = config.anthropicKey ? new Anthropic({ apiKey: config.anthropicKey }) : null;

const SCHEMA = {
  type: 'object',
  properties: {
    photos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          scene: {
            type: 'string',
            enum: ['backyard_patio', 'backyard_other', 'front_exterior', 'interior', 'other'],
          },
          has_existing_cover: { type: 'boolean' },
          cover_type: {
            type: ['string', 'null'],
            enum: ['covered_porch', 'pergola', 'awning', 'gazebo', 'shade_sail', 'other', null],
          },
          is_good_render_candidate: { type: 'boolean' },
          notes: { type: 'string' },
        },
        required: ['index', 'scene', 'has_existing_cover', 'cover_type', 'is_good_render_candidate', 'notes'],
        additionalProperties: false,
      },
    },
  },
  required: ['photos'],
  additionalProperties: false,
};

const PROMPT = `You are triaging real-estate listing photos for a patio-cover sales pipeline.
For each numbered image, report:
- scene: what the photo shows.
- has_existing_cover: true only if the main outdoor living area already has permanent overhead shade (covered porch roof, pergola, awning, gazebo). Trees do not count.
- cover_type: the kind of existing cover, or null.
- is_good_render_candidate: true if this photo shows an uncovered patio/backyard area where a pergola could be photorealistically added (reasonably wide view, patio surface or obvious build spot visible).
- notes: one short sentence a salesperson can read.
Report every image by its index in order.`;

async function classifyPhotos(files) {
  if (!client) return { simulated: true, photos: simulatedClassification(files) };

  const content = [];
  files.forEach((f, i) => {
    content.push({ type: 'text', text: `Image ${i}: ${f.originalname}` });
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: f.mimetype, data: f.buffer.toString('base64') },
    });
  });
  content.push({ type: 'text', text: PROMPT });

  const response = await client.messages.create({
    model: 'claude-opus-4-8',
    max_tokens: 8000,
    thinking: { type: 'adaptive' },
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') {
    throw new Error('Vision model declined to analyze these images');
  }
  const text = response.content.find((b) => b.type === 'text');
  const parsed = JSON.parse(text.text);
  return {
    simulated: false,
    photos: parsed.photos.map((p) => ({
      ...p,
      filename: files[p.index] ? files[p.index].originalname : null,
    })),
  };
}

module.exports = { classifyPhotos };
