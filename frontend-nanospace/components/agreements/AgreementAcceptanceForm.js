import { useState } from 'react';
import { Alert, Button, Form, FormGroup, Input, Label, Spinner } from 'reactstrap';
import { FiFileText, FiMapPin, FiPlus, FiTrash2, FiUploadCloud } from 'react-icons/fi';

const maxFileSize = 10 * 1024 * 1024;
const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const documentTypes = [
  { value: 'aadhaar', label: 'Aadhaar card' },
  { value: 'pan', label: 'PAN card' },
  { value: 'certificate_of_incorporation', label: 'Certificate of Incorporation' },
  { value: 'other', label: 'Other supporting document' },
];

export default function AgreementAcceptanceForm({
  agreement,
  onAccept,
  onReviewPdf,
  submitting = false,
}) {
  const [fullName, setFullName] = useState('');
  const [documents, setDocuments] = useState([{ type: '', file: null }]);
  const [consent, setConsent] = useState(false);
  const [location, setLocation] = useState('');
  const [coordinates, setCoordinates] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [error, setError] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);

  const captureLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Location services are not available in this browser. Enter your city or location manually.');
      return;
    }
    setLocationBusy(true);
    setLocation('');
    setCoordinates(null);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const detectedCoordinates = { latitude: coords.latitude, longitude: coords.longitude };
        setCoordinates(detectedCoordinates);
        try {
          const query = new URLSearchParams({
            format: 'jsonv2',
            lat: String(coords.latitude),
            lon: String(coords.longitude),
            zoom: '18',
            addressdetails: '1',
          });
          const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query.toString()}`, {
            headers: { Accept: 'application/json' },
          });
          if (!response.ok) throw new Error(`Address lookup returned HTTP ${response.status}.`);
          const result = await response.json();
          if (!result.display_name) throw new Error('No readable address was returned.');
          setLocation(result.display_name.slice(0, 240));
          setLocationError('');
        } catch (error) {
          console.error('Could not look up the detected signing address:', error);
          setLocationError('Your coordinates were detected, but the address could not be found. Enter the signing address below.');
        } finally {
          setLocationBusy(false);
        }
      },
      () => {
        setCoordinates(null);
        setLocationError('Location permission was not granted. Enter your city or location manually to continue.');
        setLocationBusy(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 },
    );
  };

  const updateDocument = (index, changes) => {
    setDocuments((current) => current.map((document, documentIndex) => (
      documentIndex === index ? { ...document, ...changes } : document
    )));
    setError('');
  };

  const handleFile = (index, file) => {
    if (!file) return;
    if (!allowedTypes.has(file.type) || file.size <= 0 || file.size > maxFileSize) {
      updateDocument(index, { file: null });
      setError('Choose a non-empty PDF, JPG or PNG file no larger than 10 MB.');
      return;
    }
    updateDocument(index, { file });
  };

  const addDocument = () => {
    setDocuments((current) => current.length < 5 ? [...current, { type: '', file: null }] : current);
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    const selectedDocuments = documents.filter((document) => document.file);
    if (fullName.trim().length < 2) {
      setError('Enter your full legal name.');
      return;
    }
    if (!selectedDocuments.length) {
      setError('Upload at least one supporting document before signing.');
      return;
    }
    if (selectedDocuments.some((document) => !document.type)) {
      setError('Choose a document type for each uploaded file.');
      return;
    }
    if (!consent) {
      setError('Confirm that you have reviewed and agree to the agreement.');
      return;
    }
    if (!location.trim()) {
      setError('Enter your signing address, or detect your location to fill it automatically.');
      return;
    }

    const formData = new FormData();
    formData.append('fullName', fullName.trim());
    formData.append('consent', 'true');
    formData.append('location', location.trim());
    if (coordinates) {
      formData.append('latitude', String(coordinates.latitude));
      formData.append('longitude', String(coordinates.longitude));
    }
    selectedDocuments.forEach(({ type, file }) => {
      formData.append('files', file);
      formData.append('documentTypes', type);
    });
    setError('');
    try {
      await onAccept(formData);
    } catch (submitError) {
      setError(submitError.message || 'The agreement could not be signed. Please try again.');
    }
  };

  return (
    <Form className="agreement-acceptance-form" onSubmit={submit}>
      <div className="agreement-review-summary">
        <div>
          <span>Agreement</span>
          <strong>{agreement.agreement_number}</strong>
        </div>
        <div>
          <span>Branch</span>
          <strong>{agreement.branch_name || agreement.branch || 'NanoSpace'}</strong>
        </div>
        <div>
          <span>Customer</span>
          <strong>{agreement.customer_name || 'Customer'}</strong>
        </div>
        <div>
          <span>Contract value</span>
          <strong>₹{Number(agreement.contract_value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
        </div>
      </div>
      <section className="agreement-review-terms">
        <div className="agreement-section-heading">
          <span className="agreement-section-icon"><FiFileText /></span>
          <div><h3>Agreement terms</h3><p>Review the service details and terms before signing.</p></div>
        </div>
        <div className="agreement-terms-content">
          <strong>{agreement.service_description || agreement.workspace_name || 'Coworking services'}</strong>
          <pre>{agreement.terms}</pre>
        </div>
        <Button type="button" color="light" className="agreement-review-pdf-button" onClick={onReviewPdf}>
          <FiFileText /> Review agreement PDF
        </Button>
      </section>

      <section className="agreement-sign-section">
        <div className="agreement-section-heading">
          <span className="agreement-section-icon agreement-signature-icon">01</span>
          <div><h3>Your electronic signature</h3><p>Enter your full legal name exactly as it appears on your ID.</p></div>
        </div>
        <FormGroup className="agreement-sign-field">
          <Label for="agreement-sign-full-name">Full legal name <span className="text-danger">*</span></Label>
          <Input
            id="agreement-sign-full-name"
            autoComplete="name"
            maxLength="160"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            required
            placeholder="Enter your full name"
          />
          <small className="text-muted">Your typed name will be recorded as your electronic signature.</small>
        </FormGroup>
      </section>

      <section className="agreement-sign-section agreement-documents-section">
        <div className="agreement-section-heading">
          <span className="agreement-section-icon agreement-documents-icon"><FiUploadCloud /></span>
          <div><h3>Identity & company documents</h3><p>Upload any one document below. Add more if needed (up to 5 files).</p></div>
          <span className="agreement-required-badge">At least 1 required</span>
        </div>
        <div className="agreement-document-list">
          {documents.map((document, index) => (
            <div className="agreement-document-row" key={index}>
              <FormGroup className="agreement-document-type">
                <Label for={`agreement-document-type-${index}`}>Document type</Label>
                <Input
                  id={`agreement-document-type-${index}`}
                  type="select"
                  value={document.type}
                  onChange={(event) => updateDocument(index, { type: event.target.value })}
                >
                  <option value="">Choose document</option>
                  {documentTypes.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Input>
              </FormGroup>
              <FormGroup className="agreement-document-file">
                <Label for={`agreement-document-file-${index}`}>Choose file</Label>
                <Input
                  id={`agreement-document-file-${index}`}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={(event) => handleFile(index, event.target.files?.[0])}
                />
                <small className={document.file ? 'agreement-file-name' : 'text-muted'}>
                  {document.file ? document.file.name : 'PDF, JPG or PNG · max 10 MB'}
                </small>
              </FormGroup>
              {documents.length > 1 && (
                <Button
                  type="button"
                  color="light"
                  className="agreement-remove-document"
                  aria-label={`Remove document ${index + 1}`}
                  onClick={() => setDocuments((current) => current.filter((_, documentIndex) => documentIndex !== index))}
                >
                  <FiTrash2 />
                </Button>
              )}
            </div>
          ))}
        </div>
        {documents.length < 5 && (
          <Button type="button" color="link" className="agreement-add-document" onClick={addDocument}>
            <FiPlus /> Add another document
          </Button>
        )}
      </section>

      <section className="agreement-sign-section">
        <div className="agreement-section-heading">
          <span className="agreement-section-icon agreement-location-icon"><FiMapPin /></span>
          <div><h3>Signing location</h3><p>Your location is recorded with the signature date and time.</p></div>
        </div>
        <FormGroup className="agreement-sign-field">
          <Label>Location <span className="text-danger">*</span></Label>
          <div className="agreement-location-controls">
            <Button type="button" color="light" onClick={captureLocation} disabled={locationBusy}>
              {locationBusy ? <Spinner size="sm" /> : <FiMapPin />}
              {locationBusy ? 'Finding your address…' : coordinates && location ? 'Address detected' : 'Detect my address'}
            </Button>
          </div>
          <Input
            className="mt-2"
            aria-label="Signing address"
            maxLength="240"
            placeholder={coordinates ? 'Address not found? Enter your signing address manually' : 'Address will be filled after location detection, or enter it manually'}
            value={location}
            onChange={(event) => setLocation(event.target.value)}
          />
          <small className="agreement-geocoding-attribution">
            Address lookup by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>.
          </small>
          {locationError && <div className="agreement-location-help">{locationError}</div>}
        </FormGroup>
      </section>

      <FormGroup check className="agreement-consent-check">
        <Input
          id="agreement-consent"
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          required
        />
        <Label check for="agreement-consent">
          I have reviewed this agreement, agree to its terms, and consent to submit my typed name as my electronic signature.
        </Label>
      </FormGroup>

      <Alert color="light" className="agreement-signing-timestamp">
        <FiFileText /> The signing date and time will be securely recorded when you submit.
      </Alert>
      {error && <Alert color="danger">{error}</Alert>}
      <div className="agreement-signing-actions">
        <Button type="submit" color="primary" disabled={submitting || locationBusy}>
          {submitting ? <><Spinner size="sm" /> Saving signature…</> : 'Agree and sign'}
        </Button>
      </div>
    </Form>
  );
}
