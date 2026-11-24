const crypto = require('crypto');

const allowedAttachmentTypes = new Map([
  ['application/pdf', new Set(['.pdf'])],
  ['image/jpeg', new Set(['.jpg', '.jpeg'])],
  ['image/png', new Set(['.png'])],
]);
const allowedDocumentTypes = new Set(['aadhaar', 'pan', 'certificate_of_incorporation', 'other']);

function createSigningToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
  };
}

function hashSigningToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function validateSigningSubmission(body = {}, files = []) {
  const fullName = String(body.fullName || '').trim().replace(/\s+/g, ' ');
  if (fullName.length < 2 || fullName.length > 160) {
    return { error: 'Enter your full legal name (2 to 160 characters).' };
  }
  if (!['true', '1', 'on'].includes(String(body.consent || '').toLowerCase())) {
    return { error: 'You must confirm that you have reviewed and agree to the agreement.' };
  }
  if (!Array.isArray(files) || files.length < 1 || files.length > 5) {
    return { error: 'Upload between 1 and 5 supporting documents before signing.' };
  }
  const documentTypes = Array.isArray(body.documentTypes)
    ? body.documentTypes
    : body.documentTypes ? [body.documentTypes] : [];
  if (documentTypes.length !== files.length || documentTypes.some((type) => !allowedDocumentTypes.has(String(type)))) {
    return { error: 'Choose a valid document type for each uploaded file.' };
  }
  for (const file of files) {
    const extension = file.originalname ? require('path').extname(file.originalname).toLowerCase() : '';
    if (!allowedAttachmentTypes.get(file.mimetype)?.has(extension) ||
        file.size <= 0 ||
        file.size > 10 * 1024 * 1024) {
      return { error: 'Attachments must be non-empty PDF, JPG, JPEG or PNG files no larger than 10 MB each.' };
    }
  }

  const latitudeValue = String(body.latitude ?? '').trim();
  const longitudeValue = String(body.longitude ?? '').trim();
  const hasLatitude = latitudeValue !== '';
  const hasLongitude = longitudeValue !== '';
  if (hasLatitude !== hasLongitude) {
    return { error: 'Location coordinates are incomplete. Capture your location again or enter it manually.' };
  }
  let latitude = null;
  let longitude = null;
  if (hasLatitude && hasLongitude) {
    latitude = Number(latitudeValue);
    longitude = Number(longitudeValue);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return { error: 'Location coordinates are invalid.' };
    }
  }

  const manualLocation = String(body.location || '').trim();
  if (!manualLocation) {
    return { error: 'Enter the signing address or detect your location to fill it automatically.' };
  }
  if (manualLocation.length > 240) {
    return { error: 'Location must be 240 characters or fewer.' };
  }

  return {
    value: {
      fullName,
      location: manualLocation,
      latitude,
      longitude,
      documents: files.map((file, index) => ({
        file,
        documentType: String(documentTypes[index]),
      })),
    },
  };
}

module.exports = {
  createSigningToken,
  hashSigningToken,
  validateSigningSubmission,
};
