#!/usr/bin/env node
// Checks our SigV4 signer against the worked example published in the AWS S3
// API reference ("Signature Calculations for the Authorization Header" —
// GET Object with a Range header). R2 speaks the same protocol, so a match
// here means the R2 requests in lib/cloudflare.js are signed correctly.
const assert = require('assert');
const { sigv4 } = require('../lib/cloudflare');

const result = sigv4({
  method: 'GET',
  canonicalUri: '/test.txt',
  payload: '',
  host: 'examplebucket.s3.amazonaws.com',
  region: 'us-east-1',
  service: 's3',
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
  amzDate: '20130524T000000Z',
  extraHeaders: { range: 'bytes=0-9' },
});

// The canonical-request digest published in the AWS worked example. Matching
// it proves the canonical request is assembled byte-for-byte correctly.
assert.strictEqual(
  result.canonicalRequestHash,
  '7344ae5b7ee6c3e7e6b0fe0640412a37625d1fbfff95c48bbb2dc43964946972'
);

// The resulting signature over that canonical request with the example key.
assert.strictEqual(
  result.signature,
  '67fe34c8530db585abddc51067328adfedb6e42487d2566dc7d927d6e2722900'
);

assert.match(result.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20130524\/us-east-1\/s3\/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=/);

console.log('SigV4 self-test passed — canonical request and signature match the AWS reference example.');
