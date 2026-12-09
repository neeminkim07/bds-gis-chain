const TYPES = {
  image: {
    'image/jpeg': { extension: '.jpg', matches: (data) => data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
    'image/png': { extension: '.png', matches: (data) => data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
    'image/webp': { extension: '.webp', matches: (data) => data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' },
  },
  document: {
    'application/pdf': { extension: '.pdf', matches: (data) => data.subarray(0, 5).toString('ascii') === '%PDF-' },
  },
};

function validateAttachment(kind, contentType, data) {
  const limit = kind === 'image' ? 10 * 1024 * 1024 : kind === 'document' ? 20 * 1024 * 1024 : 0;
  const type = TYPES[kind]?.[contentType];
  if (!type) throw Object.assign(new Error('Loại tệp không được hỗ trợ.'), { status: 400, code: 'INVALID_FILE_TYPE' });
  if (!data.length || data.length > limit) throw Object.assign(new Error(`Tệp phải có dung lượng từ 1 byte đến ${limit / (1024 * 1024)} MB.`), { status: 413, code: 'FILE_TOO_LARGE' });
  if (!type.matches(data)) throw Object.assign(new Error('Nội dung tệp không khớp với loại đã khai báo.'), { status: 400, code: 'INVALID_FILE_CONTENT' });
  return { extension: type.extension, contentType, limit };
}

module.exports = { validateAttachment };
