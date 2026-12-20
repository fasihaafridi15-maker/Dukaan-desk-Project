'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { badRequest } = require('../utils/errors');
// Product images are PATHS to files that already exist in the website's images/ folder. Nothing is uploaded here.
async function assertImagesExist(paths, frontendRoot) {
  const imagesDir = path.resolve(frontendRoot, 'images') + path.sep;
  for (const p of paths) {
    const full = path.resolve(frontendRoot, p);
    if (!full.startsWith(imagesDir)) throw badRequest('Invalid image path');
    try { await fs.access(full); } catch { throw badRequest('Image file not found on the server', [{ field: 'images', message: `Not found: ${p}` }]); }
  }
}
module.exports = { assertImagesExist };
