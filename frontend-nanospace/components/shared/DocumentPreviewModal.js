import { Alert, Button, Modal, ModalBody, ModalFooter, ModalHeader, Spinner } from 'reactstrap';

export default function DocumentPreviewModal({ isOpen, title, fileName, mimeType, previewUrl, loading = false, error = '', onClose }) {
  const resolvedMimeType = mimeType || '';
  const isPdf = resolvedMimeType === 'application/pdf' || /\.pdf$/i.test(fileName || '');
  const isImage = resolvedMimeType.startsWith('image/') || /\.(png|jpe?g)$/i.test(fileName || '');

  return (
    <Modal
      isOpen={isOpen}
      toggle={onClose}
      centered
      size="xl"
      className="document-preview-modal"
      contentClassName="document-preview-modal-content"
    >
      <ModalHeader toggle={onClose}>{title || fileName || 'Document preview'}</ModalHeader>
      <ModalBody className="document-preview-modal-body">
        {error && <Alert color="danger">{error}</Alert>}
        {loading ? (
          <div className="text-center py-5"><Spinner color="primary" /></div>
        ) : previewUrl && isPdf ? (
          <iframe
            src={previewUrl}
            title={fileName || 'PDF document preview'}
            className="document-preview-frame"
          />
        ) : previewUrl && isImage ? (
          <div className="document-preview-image-stage">
            <img src={previewUrl} alt={fileName || 'Document preview'} className="document-preview-image" />
          </div>
        ) : !error ? (
          <p className="text-secondary mb-0">This file type cannot be previewed in the browser.</p>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button color="secondary" onClick={onClose}>Close</Button>
      </ModalFooter>
    </Modal>
  );
}
