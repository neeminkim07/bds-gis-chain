const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAttachment } = require('../src/propertyFiles');

test('accepts a PDF document with a matching file signature', () => {
  const result = validateAttachment('document', 'application/pdf', Buffer.from('%PDF-1.7'));
  assert.equal(result.extension, '.pdf');
  assert.equal(result.contentType, 'application/pdf');
});

test('rejects unsupported attachment type and mismatched file content', () => {
  assert.throws(() => validateAttachment('document', 'text/plain', Buffer.from('text')), /Loại tệp/);
  assert.throws(() => validateAttachment('image', 'image/png', Buffer.from('not a PNG')), /Nội dung tệp/);
});
