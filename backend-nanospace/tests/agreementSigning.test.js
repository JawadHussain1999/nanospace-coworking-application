const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSigningToken,
  hashSigningToken,
  validateSigningSubmission,
} = require('../src/utils/agreementSigning');

const pdf = {
  originalname: 'identity.pdf',
  mimetype: 'application/pdf',
  size: 1024,
};
const submissionDocumentType = ['aadhaar'];

test('signing links use random raw tokens and store only a matching hash', () => {
  const first = createSigningToken();
  const second = createSigningToken();

  assert.notEqual(first.token, second.token);
  assert.equal(first.tokenHash, hashSigningToken(first.token));
  assert.notEqual(first.tokenHash, first.token);
});

test('agreement signature requires a legal name, explicit consent, attachment, and location', () => {
  const valid = validateSigningSubmission({
    fullName: '  Jawad   Hussain ',
    consent: 'true',
    location: 'Hitech City, Hyderabad, Telangana, India',
    latitude: '17.385',
    longitude: '78.4867',
    documentTypes: submissionDocumentType,
  }, [pdf]);

  assert.deepEqual(valid.value, {
    fullName: 'Jawad Hussain',
    location: 'Hitech City, Hyderabad, Telangana, India',
    latitude: 17.385,
    longitude: 78.4867,
    documents: [{ file: pdf, documentType: 'aadhaar' }],
  });
  assert.match(validateSigningSubmission({
    fullName: 'Jawad', consent: 'false', location: 'Hyderabad', documentTypes: submissionDocumentType,
  }, [pdf]).error, /agree/);
  assert.match(validateSigningSubmission({ fullName: 'Jawad', consent: 'true' }, []).error, /Upload/);
  assert.match(validateSigningSubmission({
    fullName: 'Jawad', consent: 'true', documentTypes: submissionDocumentType,
  }, [pdf]).error, /location/);
  assert.match(validateSigningSubmission({
    fullName: 'Jawad',
    consent: 'true',
    latitude: '17.385',
    longitude: '78.4867',
    documentTypes: submissionDocumentType,
  }, [pdf]).error, /address/);
});

test('agreement signature accepts manual location when device location is unavailable', () => {
  const result = validateSigningSubmission({
    fullName: 'Customer Name',
    consent: 'true',
    location: 'Hyderabad, Telangana',
    documentTypes: submissionDocumentType,
  }, [pdf]);

  assert.equal(result.value.location, 'Hyderabad, Telangana');
  assert.equal(result.value.latitude, null);
  assert.equal(result.value.longitude, null);
});

test('agreement attachments reject unsupported file types and excessive sizes', () => {
  const submission = {
    fullName: 'Customer Name',
    consent: 'true',
    location: 'Hyderabad',
    documentTypes: submissionDocumentType,
  };
  assert.match(validateSigningSubmission(submission, [{
    originalname: 'identity.exe',
    mimetype: 'application/octet-stream',
    size: 100,
  }]).error, /PDF, JPG/);
  assert.match(validateSigningSubmission(submission, [{
    ...pdf,
    size: 11 * 1024 * 1024,
  }]).error, /10 MB/);
});

test('agreement signature requires a supported document type for each file', () => {
  const submission = { fullName: 'Customer Name', consent: 'true', location: 'Hyderabad' };
  assert.match(validateSigningSubmission({ ...submission, documentTypes: ['invalid'] }, [pdf]).error, /document type/);
  assert.match(validateSigningSubmission({ ...submission, documentTypes: [] }, [pdf]).error, /document type/);
});
