import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, CardBody, Form, FormGroup, Input, Label, Spinner } from 'reactstrap';
import { FiCheck, FiDownload, FiFileText, FiUpload, FiX, FiTrash2, FiPlus, FiEye } from 'react-icons/fi';
import DataTable from '../shared/DataTable';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import DocumentPreviewModal from '../shared/DocumentPreviewModal';
import { customers as sampleCustomers } from '../../data/mockData';
import { demoCustomers } from '../../data/inventory';
import { useAppSelector } from '../../store/hooks';
import { deleteKycDocument, getKycDocuments, saveKycDocument, updateKycDocumentStatus } from '../../services/kycDocuments';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled, normalizeApiCustomer } from '../../services/api';
import { showSuccess, showError } from '../../utils/toast';
import CustomerQuickCreateModal from './CustomerQuickCreateModal';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const allowedFiles = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};
const maxFileSize = 10 * 1024 * 1024;
const documentTypes = ['Aadhar Card', 'PAN Card', 'Company Inc.'];
const reviewRoles = ['super_admin', 'branch_admin', 'reception_admin'];
const formatFileSize = (bytes) => bytes < 1024 * 1024
  ? `${Math.max(1, Math.round(bytes / 1024))} KB`
  : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const formatDate = (date) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(date));

export default function KycDocumentsManagement({ user }) {
  const dataChangeVersion = useDataChangeVersion();
  const userAccounts = useAppSelector((state) => state.userAccounts);
  const canReview = reviewRoles.includes(user.role);
  const isCustomer = user.role === 'customer';
  const isEmployee = user.role === 'employee';
  const isSelfService = isCustomer || isEmployee;
  const [documents, setDocuments] = useState([]);
  const [apiCustomers, setApiCustomers] = useState([]);
  const [createdCustomers, setCreatedCustomers] = useState([]);
  const [customerQuickCreateOpen, setCustomerQuickCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [documentType, setDocumentType] = useState(documentTypes[0]);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [file, setFile] = useState(null);
  const [notice, setNotice] = useState(null);
  const [docToDelete, setDocToDelete] = useState(null);
  const [previewDocument, setPreviewDocument] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const previewUrlRef = useRef('');
  const previewRequestRef = useRef(0);
  const fileInputRef = useRef(null);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const customerOptions = useMemo(() => {
    const candidates = [...(isApiEnabled ? apiCustomers : [
      ...demoCustomers,
      ...sampleCustomers.map((customer) => ({ ...customer, id: customer.email })),
      ...userAccounts.filter((account) => account.role === 'customer' && account.status === 'Active'),
    ]), ...createdCustomers];
    const uniqueCustomers = new Map();
    candidates.forEach((customer) => {
      const email = customer.email?.trim().toLowerCase();
      if (email && (user.role === 'super_admin' || (user.branch && customer.branch === user.branch))) {
        const name = customer.name?.trim();
        const branch = customer.branch || user.branch || 'Nanakramguda';
        const customerKey = `${name?.toLowerCase()}|${branch.toLowerCase()}`;
        uniqueCustomers.set(customerKey, {
          id: customer.id || customer._id || email,
          email,
          name,
          branch,
        });
      }
    });
    return [...uniqueCustomers.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [apiCustomers, createdCustomers, user.branch, user.role, userAccounts]);

  const currentCustomer = isSelfService
    ? { id: user.id || user.email, email: user.email.trim().toLowerCase(), name: user.name, branch: user.branch || '' }
    : customerOptions.find((customer) => customer.email === selectedCustomer);

  const visibleDocuments = useMemo(() => documents.filter((document) => {
    if (isCustomer) return document.customerEmail === user.email.trim().toLowerCase();
    if (isEmployee) return document.employeeEmail === user.email.trim().toLowerCase();
    return user.role === 'super_admin' || Boolean(user.branch && document.branch === user.branch);
  }), [documents, isCustomer, isEmployee, user.branch, user.email, user.role]);

  const refreshDocuments = async () => {
    if (!isApiEnabled) {
      setDocuments(normalizeDocuments(await getKycDocuments(), user));
      return;
    }
    try {
      const response = isCustomer
        ? await api.documents.customer(currentCustomer?.id || user.email)
        : isEmployee ? await api.documents.employee(user.id || user.email) : await api.documents.list(user.role === 'super_admin' ? undefined : { branch: user.branch });
      setDocuments(normalizeDocuments(getApiCollection(response), user));
    } catch (err) {
      console.error('Could not refresh documents:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const loadDocuments = async () => {
      if (!isApiEnabled) {
        try {
          const localDocuments = await getKycDocuments();
          if (active) setDocuments(normalizeDocuments(localDocuments, user));
        } catch (error) {
          console.error('Could not load demo KYC documents:', error);
          if (active) setNotice({ color: 'danger', text: 'Demo documents could not be loaded from this browser.' });
        } finally {
          if (active) setLoading(false);
        }
        return;
      }
      let docRecords = [];
      let custRecords = [];
      try {
        const docRes = isCustomer
          ? await api.documents.customer(user.id || user.email)
          : isEmployee ? await api.documents.employee(user.id || user.email) : await api.documents.list();
        docRecords = normalizeDocuments(getApiCollection(docRes), user);
      } catch (e) {
        console.error('Could not load documents from API:', e);
      }
      if (canReview) {
        try {
          const cRes = await api.customers.list(user.role === 'super_admin' ? undefined : { branch: user.branch });
          custRecords = getApiCollection(cRes).map(normalizeApiCustomer);
        } catch (_) {}
      }
      return { documents: docRecords, customers: custRecords };
    };
    loadDocuments()
      .then(({ documents: loadedDocuments, customers: loadedCustomers }) => {
        if (active) {
          setDocuments(loadedDocuments);
          if (loadedCustomers.length) setApiCustomers(loadedCustomers);
        }
      })
      .catch((error) => {
        console.error('Could not load KYC documents:', error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [canReview, dataChangeVersion, isCustomer, isEmployee, user, user.email, user.id]);

  const uploadDocument = async (event) => {
    event.preventDefault();
    if (!currentCustomer && !isSelfService) {
      setNotice({ color: 'warning', text: 'Choose the customer before uploading a document.' });
      return;
    }
    if (!file) {
      setNotice({ color: 'warning', text: 'Choose a PDF, PNG or JPEG file to upload.' });
      return;
    }
    const extension = file.name.split('.').pop()?.toLowerCase();
    const expectedType = allowedFiles[extension];
    if (!expectedType || (file.type && file.type !== expectedType)) {
      setNotice({ color: 'warning', text: 'Only PDF, PNG and JPEG documents are accepted.' });
      return;
    }
    if (file.size === 0 || file.size > maxFileSize) {
      setNotice({ color: 'warning', text: 'Choose a non-empty document smaller than 10 MB.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      if (isApiEnabled) {
        await api.documents.upload(file, {
          ...(isEmployee
            ? { employeeId: user.id || user.email, employeeEmail: user.email }
            : { customerId: currentCustomer.id || currentCustomer.email }),
          documentType,
          branch: currentCustomer?.branch || user.branch,
        });
      } else {
        await saveKycDocument({
          id: `DEMO-KYC-${Date.now()}`,
          documentType,
          fileName: file.name,
          mimeType: file.type || expectedType,
          size: file.size,
          uploadedAt: new Date().toISOString(),
          status: 'Pending',
          fileBlob: file,
          customerEmail: isEmployee ? null : currentCustomer.email,
          employeeEmail: isEmployee ? user.email : null,
          customerName: isEmployee ? user.name : currentCustomer.name,
          branch: currentCustomer?.branch || user.branch,
        });
      }
      await refreshDocuments();
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice({ color: 'success', text: 'KYC document uploaded and submitted for review.' }); showSuccess('KYC document uploaded successfully.');
    } catch (error) {
      console.error('Could not upload KYC document:', error);
      const _upErr = getApiErrorMessage(error, 'The document could not be saved. Please try again.'); setNotice({ color: 'danger', text: _upErr }); showError(_upErr);
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (document, status) => {
    setBusy(true);
    setNotice(null);
    try {
      if (isApiEnabled) {
        await api.documents.updateStatus(document.id, status);
      } else {
        await updateKycDocumentStatus(document.id, status, user.name);
      }
      await refreshDocuments();
      setNotice({ color: 'success', text: `Document ${status.toLowerCase()}.` }); showSuccess(`Document ${status.toLowerCase()} successfully.`);
    } catch (error) {
      console.error('Could not update KYC document status:', error);
      const _stErr = getApiErrorMessage(error, 'Document status could not be updated. Please try again.'); setNotice({ color: 'danger', text: _stErr }); showError(_stErr);
    } finally {
      setBusy(false);
    }
  };

  const downloadDocument = async (document) => {
    let blob = document.fileBlob;
    try {
      if (isApiEnabled) blob = await api.documents.download(document.id);
    } catch (error) {
      console.error('Download error:', error);
    }
    if (!blob) {
      setNotice({ color: 'danger', text: 'The document file is unavailable.' });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = document.fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const previewDocumentFile = async (document) => {
    const requestId = ++previewRequestRef.current;
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = '';
    setPreviewDocument(document);
    setPreviewUrl('');
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const blob = document.fileBlob || (isApiEnabled ? await api.documents.download(document.id) : null);
      if (requestId !== previewRequestRef.current) return;
      if (!blob) throw new Error('The document file is unavailable.');
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (error) {
      if (requestId !== previewRequestRef.current) return;
      console.error('Could not preview KYC document:', error);
      setPreviewError(getApiErrorMessage(error, 'The document could not be previewed.'));
    } finally {
      if (requestId === previewRequestRef.current) setPreviewLoading(false);
    }
  };

  const promptDeleteDocument = (doc) => {
    setDocToDelete(doc);
  };

  const confirmDeleteDocument = async () => {
    if (!docToDelete) return;
    const document = docToDelete;
    setBusy(true);
    setNotice(null);
    try {
      if (isApiEnabled) {
        await api.documents.remove(document.id);
      } else {
        await deleteKycDocument(document.id);
      }
      await refreshDocuments();
      setNotice({ color: 'success', text: 'Document deleted.' }); showSuccess('Document deleted successfully.');
      setDocToDelete(null);
    } catch (error) {
      console.error('Could not delete KYC document:', error);
      const _docDelErr = getApiErrorMessage(error, 'Could not delete document.'); setNotice({ color: 'danger', text: _docDelErr }); showError(_docDelErr);
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    ...(!isSelfService ? [{
      key: 'customerName',
      label: 'Customer',
      render: (_, doc) => (
        <>
          <strong>{doc.customerName}</strong>
          <small className="d-block text-secondary">{doc.branch}</small>
        </>
      ),
    }] : []),
    {
      key: 'documentType',
      label: 'Document',
      render: (v) => <><FiFileText className="me-2 text-primary" />{v}</>,
    },
    {
      key: 'fileName',
      label: 'File',
      render: (_, doc) => (
        <>
          {doc.fileName}
          <small className="d-block text-secondary">{formatFileSize(doc.size)}</small>
        </>
      ),
    },
    {
      key: 'uploadedAt',
      label: 'Uploaded',
      render: (v) => formatDate(v),
    },
    {
      key: 'status',
      label: 'Status',
      render: (v) => (
        <Badge color={v === 'Approved' ? 'success' : v === 'Rejected' ? 'danger' : 'warning'}>{v}</Badge>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, doc) => (
        <div className="d-flex gap-2">
          <Button color="light" size="sm" onClick={() => previewDocumentFile(doc)} aria-label={`Preview ${doc.fileName}`}><FiEye /></Button>
          <Button color="light" size="sm" onClick={() => downloadDocument(doc)} aria-label={`Download ${doc.fileName}`}><FiDownload /></Button>
          <Button color="light" size="sm" disabled={busy} onClick={() => promptDeleteDocument(doc)} aria-label={`Delete ${doc.fileName}`}><FiTrash2 /></Button>
          {canReview && doc.status === 'Pending' && (
            <>
              <Button color="success" size="sm" disabled={busy} onClick={() => changeStatus(doc, 'Approved')} aria-label={`Approve ${doc.fileName}`}><FiCheck /></Button>
              <Button color="danger" size="sm" disabled={busy} onClick={() => changeStatus(doc, 'Rejected')} aria-label={`Reject ${doc.fileName}`}><FiX /></Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="kyc-documents-management">
      <div className="page-heading-row">
        <div>
          <div className="eyebrow">NANOSPACE / CUSTOMER VERIFICATION</div>
          <h2>{isSelfService ? 'My Documents & KYC' : 'Documents & KYC'}</h2>
          <p>{isSelfService ? 'Upload your identity documents and track their verification status.' : 'Receive customer KYC files, download them and record the verification decision.'}</p>
        </div>
        <Badge color="light" className="text-dark">PDF, PNG, JPEG · 10 MB max</Badge>
      </div>

      {notice && <Alert color={notice.color} toggle={() => setNotice(null)}>{notice.text}</Alert>}

      <Card className="panel-card border-0 mb-4">
        <CardBody>
          <div className="panel-heading">
            <div><h3>Upload KYC document</h3><p>Upload and manage customer identity documents.</p></div>
            <FiUpload className="text-primary" />
          </div>
          <Form onSubmit={uploadDocument}>
            {!isSelfService && <FormGroup>
              <Label for="kyc-customer">Customer</Label>
              <Input id="kyc-customer" type="select" required value={selectedCustomer} onChange={(event) => setSelectedCustomer(event.target.value)}>
                <option value="">Choose a customer</option>
                {customerOptions.map((customer) => <option key={customer.email} value={customer.email}>{customer.name} · {customer.branch}</option>)}
              </Input>
              {canReview && (
                <Button type="button" size="sm" className="customer-quick-add-button" onClick={() => setCustomerQuickCreateOpen(true)}>
                  <FiPlus className="customer-quick-add-button-icon" />Add customer
                </Button>
              )}
            </FormGroup>}
            <div className="row g-3">
              <div className="col-md-5">
                <FormGroup>
                  <Label for="kyc-document-type">Document type</Label>
                  <Input id="kyc-document-type" type="select" value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
                    {documentTypes.map((type) => <option key={type}>{type}</option>)}
                  </Input>
                </FormGroup>
              </div>
              <div className="col-md-7">
                <FormGroup>
                  <Label for="kyc-file">Document file</Label>
                  <Input id="kyc-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" required innerRef={fileInputRef} onChange={(event) => setFile(event.target.files?.[0] || null)} />
                  <small className="text-secondary">Upload a PDF, PNG or JPEG file, up to 10 MB.</small>
                  {file && <div><Button type="button" color="link" size="sm" className="px-0" onClick={() => previewDocumentFile({ fileName: file.name, mimeType: file.type, fileBlob: file })}><FiEye className="me-1" />Preview selected file</Button></div>}
                </FormGroup>
              </div>
            </div>
            <Button color="primary" className="btn-primary-custom" type="submit" disabled={busy || loading}>
              {busy ? <Spinner size="sm" className="me-2" /> : <FiUpload className="me-2" />}
              Upload document
            </Button>
          </Form>
        </CardBody>
      </Card>

      <Card className="panel-card border-0">
        <div className="panel-toolbar"><div><h3>Submitted documents</h3><p>{visibleDocuments.length} documents · Verification status</p></div></div>
        {loading ? (
          <div className="text-center py-5"><Spinner color="primary" /></div>
        ) : (
          <DataTable
            columns={columns}
            rows={visibleDocuments}
            rowKey="id"
            pageSize={10}
            emptyMessage="No KYC documents have been submitted yet."
            itemLabel="documents"
          />
        )}
      </Card>

      <Alert color="light" className="small mt-3">Demo mode stores documents in this browser only. KYC files are sensitive: connect secure, access-controlled backend storage before production use.</Alert>
      <CustomerQuickCreateModal
        key={`${customerQuickCreateOpen}-${user.branch || ''}`}
        isOpen={customerQuickCreateOpen}
        onClose={() => setCustomerQuickCreateOpen(false)}
        user={user}
        branch={user.branch}
        onCreated={(customer) => {
          setCreatedCustomers((current) => [customer, ...current.filter((item) =>
            String(item.email || '').toLowerCase() !== String(customer.email || '').toLowerCase()
          )]);
          setSelectedCustomer(String(customer.email || '').trim().toLowerCase());
        }}
      />
      <DeleteConfirmModal
        isOpen={Boolean(docToDelete)}
        toggle={() => setDocToDelete(null)}
        onConfirm={confirmDeleteDocument}
        title="Are you sure you want to delete this document?"
        message={`Do you really want to delete "${docToDelete?.fileName || 'this file'}"? This action cannot be undone.`}
        confirmText="OK, Delete"
        cancelText="Cancel"
        busy={busy}
      />
      <DocumentPreviewModal
        isOpen={Boolean(previewDocument)}
        onClose={() => {
          previewRequestRef.current += 1;
          if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
          previewUrlRef.current = '';
          setPreviewUrl('');
          setPreviewLoading(false);
          setPreviewDocument(null);
        }}
        title={previewDocument?.documentType || previewDocument?.fileName}
        fileName={previewDocument?.fileName}
        mimeType={previewDocument?.mimeType || previewDocument?.mime_type}
        previewUrl={previewUrl}
        loading={previewLoading}
        error={previewError}
      />
    </div>
  );
}

function normalizeDocuments(documents, user) {
  return documents.map((document) => ({
    ...document,
    id: document.id || document._id,
    status: normalizeDocumentStatus(document.status),
    customerEmail: document.customerEmail || document.customer_email || document.email || (user.role === 'customer' ? user.email : null),
    employeeEmail: document.employeeEmail || document.employee_email || (user.role === 'employee' ? user.email : null),
    customerName: document.customerName || document.customer?.name || document.customer?.full_name || (user.role === 'customer' || user.role === 'employee' ? user.name : ''),
    branch: document.branch?.name || document.branch,
    fileName: document.fileName || document.originalName || document.name,
    uploadedAt: document.uploadedAt || document.createdAt,
    size: document.size || document.fileSize || 0,
  }));
}

function normalizeDocumentStatus(status) {
  const normalized = String(status || '').trim().toUpperCase();
  if (normalized === 'APPROVED') return 'Approved';
  if (normalized === 'REJECTED') return 'Rejected';
  return 'Pending';
}
