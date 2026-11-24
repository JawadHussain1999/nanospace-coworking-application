import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Form, FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Spinner } from 'reactstrap';
import { FiCheckCircle, FiDownload, FiEye, FiFileText, FiMail, FiPlus, FiRefreshCw, FiSearch, FiTrash2 } from 'react-icons/fi';
import DataTable, { StatusBadge } from '../shared/DataTable';
import AgreementAcceptanceForm from './AgreementAcceptanceForm';
import CustomerQuickCreateModal from '../customers/CustomerQuickCreateModal';
import { api, getApiCollection, getApiErrorMessage, getApiPayload, isApiEnabled, normalizeInventoryItem } from '../../services/api';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const isStaff = (role) => ['super_admin', 'branch_admin', 'reception_admin'].includes(String(role || '').toLowerCase());
const customerName = (customer) => customer.full_name || customer.fullName || customer.name || customer.email || 'Customer';
const documentTypeLabels = {
  aadhaar: 'Aadhaar card',
  pan: 'PAN card',
  certificate_of_incorporation: 'Certificate of Incorporation',
  other: 'Other supporting document',
};
const fileSize = (value) => {
  const size = Number(value) || 0;
  return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
};
const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(Number(value) || 0);
const defaultAgreementTerms = [
  'Monthly rent is payable between the 1st and 5th of each month. Applicable GST and taxes are additional.',
  'The allocated workspace shall be used for official business purposes and in compliance with NanoSpace rules.',
  'The client is responsible for damage to the premises, furniture, equipment, or other assets beyond normal wear and tear.',
  'The agreement is valid for 11 months from the start date and may be renewed by mutual consent.',
  'Rent may increase by 5% annually from the second year onward, subject to continuation of the agreement.',
  'A minimum of two months’ prior written notice is required to vacate or terminate the workspace arrangement.',
  'The security deposit is subject to the agreed terms and notice period.',
  'The client shall not sublet, transfer, or assign the allocated workspace without prior written consent from NanoSpace.',
  'Additional services or usage beyond agreed limits may incur extra charges as determined by NanoSpace management.',
  'This agreement is governed by the laws of India, with disputes subject to the jurisdiction of courts in Hyderabad, Telangana.',
].join('\n');

export default function AgreementManagement({ user }) {
  const dataChangeVersion = useDataChangeVersion();
  const manager = isStaff(user?.role);
  const [agreements, setAgreements] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [inventoryBranchId, setInventoryBranchId] = useState('');
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [selectedItems, setSelectedItems] = useState([]);
  const [pendingProductIds, setPendingProductIds] = useState([]);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [multipleProductSelect, setMultipleProductSelect] = useState(true);
  const [loading, setLoading] = useState(isApiEnabled);
  const [saving, setSaving] = useState(false);
  const [acceptanceSaving, setAcceptanceSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [customerQuickCreateOpen, setCustomerQuickCreateOpen] = useState(false);
  const [acceptanceAgreement, setAcceptanceAgreement] = useState(null);
  const [previewAgreement, setPreviewAgreement] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [activeAgreement, setActiveAgreement] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const previewRequestRef = useRef(0);
  const termsEditVersion = useRef(0);
  const [notice, setNotice] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [invitationBusy, setInvitationBusy] = useState('');
  const [attachmentBusy, setAttachmentBusy] = useState('');
  const [downloadBusy, setDownloadBusy] = useState('');
  const [saveTermsForFuture, setSaveTermsForFuture] = useState(false);
  const [savingTermsDefault, setSavingTermsDefault] = useState(false);
  const initialBranchId = user?.branch_id || '';
  const [form, setForm] = useState({
    customerId: '',
    branchId: initialBranchId,
    serviceDescription: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    contractValue: '',
    depositAmount: '0',
    terms: defaultAgreementTerms,
  });

  const loadAgreements = useCallback(async () => {
    if (!isApiEnabled) return;
    setLoading(true);
    try {
      setAgreements(getApiCollection(await api.agreements.list()));
    } catch (error) {
      console.error('Could not load agreements:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreements could not be loaded.') });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(loadAgreements, 0);
    return () => window.clearTimeout(timer);
  }, [dataChangeVersion, loadAgreements]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const closeAgreementPreview = () => {
    previewRequestRef.current += 1;
    setPreviewAgreement(null);
    setPreviewUrl('');
    setPreviewLoading(false);
  };

  useEffect(() => {
    if (!manager || !isApiEnabled) return undefined;
    let active = true;
    Promise.all([api.customers.list(), api.branches.list()])
      .then(([customerResponse, branchResponse]) => {
        if (!active) return;
        const loadedBranches = getApiCollection(branchResponse).filter((branch) =>
          branch.is_active !== false && branch.isActive !== false
        );
        const loadedCustomers = getApiCollection(customerResponse);
        setBranches(loadedBranches);
        setCustomers(loadedCustomers);
        setForm((current) => ({
          ...current,
          branchId: loadedBranches.some((branch) => String(branch.id) === String(current.branchId))
            ? current.branchId
            : String(user?.role).toLowerCase() === 'super_admin'
              ? loadedBranches[0]?.id || ''
              : user?.branch_id || '',
        }));
      })
      .catch((error) => {
        console.error('Could not load agreement customers and branches:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Customers and branches could not be loaded.') });
      });
    return () => { active = false; };
  }, [manager, user?.branch_id, user?.role]);

  useEffect(() => {
    if (!manager || !form.branchId || !isApiEnabled) return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        setInventory([]);
        setInventoryBranchId('');
        setInventoryLoading(true);
      }
    });
    api.inventory.list({ branchId: form.branchId })
      .then((response) => {
        if (active) {
          setInventory(getApiCollection(response).map(normalizeInventoryItem).filter(Boolean));
          setInventoryBranchId(String(form.branchId));
        }
      })
      .catch((error) => {
        console.error('Could not load branch inventory for agreement:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Branch inventory could not be loaded.') });
      })
      .finally(() => {
        if (active) setInventoryLoading(false);
      });
    return () => { active = false; };
  }, [form.branchId, manager, dataChangeVersion]);

  useEffect(() => {
    if (!manager || !form.branchId) return undefined;
    let active = true;
    const editVersionAtStart = termsEditVersion.current;
    const applySavedTerms = (value) => {
      if (!active || termsEditVersion.current !== editVersionAtStart) return;
      setForm((current) => ({ ...current, terms: typeof value === 'string' ? value : defaultAgreementTerms }));
    };

    if (isApiEnabled) {
      api.agreements.getDefaults(form.branchId)
        .then((response) => applySavedTerms(getApiPayload(response)?.termsAndConditions))
        .catch((error) => {
          console.error('Could not load agreement terms defaults:', error);
          if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Saved agreement terms could not be loaded.') });
        });
    } else {
      Promise.resolve()
        .then(() => window.localStorage.getItem(`nanospace-agreement-terms:${form.branchId}`))
        .then(applySavedTerms)
        .catch((error) => {
          console.error('Could not load agreement terms defaults:', error);
          if (active) setNotice({ color: 'danger', text: 'Saved agreement terms could not be loaded from this browser.' });
        });
    }

    return () => { active = false; };
  }, [form.branchId, manager]);

  const saveAgreementTermsDefault = async (checked) => {
    setSaveTermsForFuture(checked);
    if (!checked) return;
    setSavingTermsDefault(true);
    try {
      if (isApiEnabled) {
        await api.agreements.saveDefaults(form.branchId, { termsAndConditions: form.terms });
      } else {
        window.localStorage.setItem(`nanospace-agreement-terms:${form.branchId}`, form.terms);
      }
      setNotice({ color: 'success', text: 'Agreement terms saved as the default for future agreements in this branch.' });
    } catch (error) {
      console.error('Could not save agreement terms defaults:', error);
      setSaveTermsForFuture(false);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement terms could not be saved as the default.') });
    } finally {
      setSavingTermsDefault(false);
    }
  };

  const branchOptions = useMemo(() => {
    const activeBranches = branches.filter((branch) => branch.is_active !== false && branch.isActive !== false);
    if (String(user?.role).toLowerCase() !== 'super_admin') {
      return activeBranches.filter((branch) => String(branch.id) === String(user?.branch_id));
    }
    return activeBranches;
  }, [branches, user?.branch_id, user?.role]);
  const selectedCustomers = useMemo(
    () => String(user?.role).toLowerCase() === 'super_admin'
      ? customers
      : customers.filter((customer) => String(customer.branch_id || '') === String(form.branchId)),
    [customers, form.branchId, user?.role],
  );
  const availableInventory = inventoryBranchId === String(form.branchId) ? inventory.filter((item) => item.status === 'Active') : [];
  const filteredProducts = availableInventory.filter((item) =>
    `${item.name} ${item.id} ${item.description || ''}`.toLowerCase().includes(productSearch.toLowerCase())
  );
  const sortedProducts = [...filteredProducts].sort((first, second) => String(first.name).localeCompare(String(second.name)));
  const agreementLines = selectedItems.map(({ product, quantity }) => {
    const lineSubtotal = Number((Number(product.rate) * Number(quantity)).toFixed(2));
    const taxPercent = Number(product.taxPercent) || 0;
    const taxAmount = Number((lineSubtotal * taxPercent / 100).toFixed(2));
    return {
      inventoryItemId: product.id,
      name: product.name,
      description: product.description,
      unit: product.unit,
      quantity: Number(quantity),
      unitRate: Number(product.rate),
      taxPercent,
      subtotal: lineSubtotal,
      taxAmount,
      total: Number((lineSubtotal + taxAmount).toFixed(2)),
    };
  });
  const subtotal = Number(agreementLines.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  const taxAmount = Number(agreementLines.reduce((sum, item) => sum + item.taxAmount, 0).toFixed(2));
  const totalAmount = Number((subtotal + taxAmount).toFixed(2));

  const toggleProduct = (product) => {
    setPendingProductIds((current) => {
      const alreadySelected = current.includes(String(product.id));
      if (alreadySelected) return current.filter((id) => id !== String(product.id));
      return multipleProductSelect ? [...current, String(product.id)] : [String(product.id)];
    });
  };

  const addSelectedProducts = () => {
    const products = pendingProductIds
      .map((id) => availableInventory.find((product) => String(product.id) === id))
      .filter(Boolean);
    if (!products.length) return;
    setSelectedItems((current) => {
      const byId = new Map(current.map((line) => [String(line.product.id), line]));
      products.forEach((product) => {
        if (!byId.has(String(product.id))) byId.set(String(product.id), { product, quantity: 1 });
      });
      return [...byId.values()];
    });
    setProductPickerOpen(false);
    setPendingProductIds([]);
  };

  const openCreate = () => {
    const branchId = user?.branch_id || branchOptions[0]?.id || '';
    setForm({
      customerId: '',
      branchId,
      serviceDescription: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      contractValue: '0',
      depositAmount: '0',
      terms: '',
    });
    setSelectedItems([]);
    setPendingProductIds([]);
    setProductSearch('');
    setSaveTermsForFuture(false);
    setFormErrors({});
    setCreateOpen(true);
  };

  const createAgreement = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!form.customerId) errors.customerId = 'Select a customer.';
    if (!form.branchId) errors.branchId = 'Select a branch.';
    if (!selectedItems.length) errors.items = 'Select at least one product or service.';
    if (selectedItems.some((line) => !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0)) {
      errors.items = 'Enter a quantity greater than zero for every selected product.';
    }
    if (form.serviceDescription.length > 500) errors.serviceDescription = 'Additional service details must be 500 characters or fewer.';
    if (!form.startDate) errors.startDate = 'Select a start date.';
    if (form.endDate && form.endDate < form.startDate) errors.endDate = 'End date cannot be before start date.';
    if (form.depositAmount === '' || !Number.isFinite(Number(form.depositAmount)) || Number(form.depositAmount) < 0) {
      errors.depositAmount = 'Enter a valid non-negative security deposit.';
    }
    if (!form.terms.trim()) errors.terms = 'Add the terms and conditions before creating the agreement.';
    setFormErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      const response = await api.agreements.create({
        ...form,
        contractValue: subtotal,
        depositAmount: Number(form.depositAmount),
        items: agreementLines,
      });
      const created = getApiPayload(response);
      setAgreements((current) => [created, ...current]);
      setCreateOpen(false);
      if (response?.invitation?.sent) {
        setNotice({ color: 'success', text: `Agreement ${created.agreement_number} saved and signing instructions emailed to ${created.customer_email}.` });
      } else if (response?.invitation?.pending) {
        setNotice({ color: 'success', text: `Agreement ${created.agreement_number} saved. Signing instructions are being sent to ${created.customer_email}.` });
      } else {
        setNotice({
          color: 'warning',
          text: `Agreement ${created.agreement_number} was saved as a draft, but the signing email was not sent: ${response?.invitation?.error || 'Check the SMTP configuration.'}`,
        });
      }
    } catch (error) {
      console.error('Could not create agreement:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement could not be created.') });
    } finally {
      setSaving(false);
    }
  };

  const sendInvitation = async (agreement) => {
    setInvitationBusy(agreement.id);
    try {
      await api.agreements.sendInvitation(agreement.id);
      setNotice({ color: 'success', text: `Signing invitation sent to ${agreement.customer_email}.` });
      await loadAgreements();
    } catch (error) {
      console.error('Could not send agreement invitation:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement invitation could not be sent.') });
    } finally {
      setInvitationBusy('');
    }
  };

  const reviewAgreement = async (agreement) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setPreviewAgreement(agreement);
    setPreviewUrl('');
    setPreviewLoading(true);
    try {
      const pdf = await api.agreements.pdf(agreement.id);
      if (requestId !== previewRequestRef.current) return;
      if (!(pdf instanceof Blob) || !pdf.size || (pdf.type && !pdf.type.includes('pdf'))) {
        throw new Error('The agreement preview did not return a valid PDF.');
      }
      setPreviewUrl(URL.createObjectURL(pdf));
    } catch (error) {
      if (requestId !== previewRequestRef.current) return;
      setPreviewAgreement(null);
      console.error('Could not load agreement preview:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement preview could not be opened.') });
    } finally {
      if (requestId === previewRequestRef.current) setPreviewLoading(false);
    }
  };

  const downloadAgreementPdf = async (agreement) => {
    setDownloadBusy(agreement.id);
    try {
      const pdf = await api.agreements.pdf(agreement.id);
      if (!(pdf instanceof Blob) || !pdf.size || (pdf.type && !pdf.type.includes('pdf'))) {
        throw new Error('The agreement download did not return a valid PDF.');
      }
      const url = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = url;
      link.download = `agreement-${agreement.agreement_number || agreement.id}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('Could not download agreement PDF:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement PDF could not be downloaded.') });
    } finally {
      setDownloadBusy('');
    }
  };

  const showAgreementDetails = async (agreement) => {
    setActiveAgreement(agreement);
    setAttachments([]);
    if (!agreement.customer_signed_at) return;
    setAttachmentLoading(true);
    try {
      setAttachments(getApiCollection(await api.agreements.attachments(agreement.id)));
    } catch (error) {
      console.error('Could not load agreement attachments:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement attachments could not be loaded.') });
    } finally {
      setAttachmentLoading(false);
    }
  };

  const downloadAttachment = async (attachment) => {
    if (!activeAgreement) return;
    setAttachmentBusy(attachment.id);
    try {
      const file = await api.agreements.attachment(activeAgreement.id, attachment.id);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.file_name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('Could not download agreement attachment:', error);
      setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Agreement attachment could not be downloaded.') });
    } finally {
      setAttachmentBusy('');
    }
  };

  const acceptAgreement = async (formData) => {
    if (!acceptanceAgreement) return;
    setAcceptanceSaving(true);
    try {
      const response = await api.agreements.accept(acceptanceAgreement.id, formData);
      const accepted = getApiPayload(response);
      setAcceptanceAgreement(null);
      setNotice({ color: 'success', text: `Agreement ${accepted.agreementNumber} signed and saved successfully.` });
      await loadAgreements();
    } finally {
      setAcceptanceSaving(false);
    }
  };

  const columns = [
    { key: 'agreement_number', label: 'Agreement' },
    { key: 'customer_name', label: 'Customer' },
    { key: 'branch_name', label: 'Branch' },
    {
      key: 'start_date',
      label: 'Start date',
      render: (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN') : '—',
    },
    {
      key: 'contract_value',
      label: 'Contract value',
      render: (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
    },
    { key: 'status', label: 'Status', render: (value) => <StatusBadge status={value} /> },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, agreement) => (
        <div className="agreement-row-actions">
          <Button type="button" color="light" className="agreement-action-review" size="sm" onClick={() => reviewAgreement(agreement)} disabled={previewLoading || Boolean(downloadBusy)}>
            {previewLoading && previewAgreement?.id === agreement.id ? <Spinner size="sm" /> : <FiEye />} Review
          </Button>
          <Button type="button" color="light" className="agreement-action-download" size="sm" onClick={() => downloadAgreementPdf(agreement)} disabled={Boolean(downloadBusy) || previewLoading}>
            {downloadBusy === agreement.id ? <Spinner size="sm" /> : <FiDownload />} Download
          </Button>
          {manager && agreement.status !== 'ACCEPTED' && (
            <Button type="button" color="light" className="agreement-action-invite" size="sm" onClick={() => sendInvitation(agreement)} disabled={Boolean(invitationBusy)}>
              {invitationBusy === agreement.id ? <Spinner size="sm" /> : <FiMail />}
              {agreement.status === 'SENT' ? 'Resend link' : 'Send signing link'}
            </Button>
          )}
          {!manager && agreement.status === 'SENT' && (
            <Button type="button" color="primary" className="agreement-action-sign" size="sm" onClick={() => setAcceptanceAgreement(agreement)}>
              <FiCheckCircle /> Review & sign
            </Button>
          )}
          {agreement.customer_signed_at && (
            <Button type="button" color="light" className="agreement-action-details" size="sm" onClick={() => showAgreementDetails(agreement)}>
              <FiFileText /> Signed details
            </Button>
          )}
        </div>
      ),
    },
  ];

  if (!isApiEnabled) {
    return (
      <div className="agreement-management-page">
        <Alert color="warning">Agreement invitations and customer signatures require API mode and a configured backend.</Alert>
      </div>
    );
  }

  return (
    <div className="agreement-management-page">
      <div className="page-heading-row">
        <div>
          <div className="eyebrow">NANOSPACE / AGREEMENTS</div>
          <h2>{manager ? 'Agreements' : 'My Agreements'}</h2>
          <p>Prepare, review and securely sign coworking agreements.</p>
        </div>
        {manager && <Button color="primary" className="btn-primary-custom" onClick={openCreate}><FiPlus /> Create agreement</Button>}
      </div>
      {notice && <Alert color={notice.color} toggle={() => setNotice(null)}>{notice.text}</Alert>}
      <Modal
        isOpen={Boolean(previewAgreement)}
        toggle={closeAgreementPreview}
        centered
        size="xl"
        className="record-create-modal agreement-preview-modal"
      >
        {previewAgreement && (
          <>
            <ModalHeader toggle={closeAgreementPreview} className="record-create-modal-header">
              <div className="user-account-modal-title">
                <span className="customer-create-title-icon"><FiFileText /></span>
                <div>
                  <div className="customer-create-title-line"><span>Review agreement</span></div>
                  <small>{previewAgreement.agreement_number} · {previewAgreement.customer_name || 'Customer'}</small>
                </div>
              </div>
            </ModalHeader>
            <ModalBody className="agreement-preview-body">
              {previewLoading ? (
                <div className="agreement-preview-loading"><Spinner color="primary" /> Preparing agreement preview…</div>
              ) : previewUrl ? (
                <iframe className="agreement-preview-frame" src={previewUrl} title={`Agreement ${previewAgreement.agreement_number} PDF`} />
              ) : (
                <Alert color="warning">The agreement preview is unavailable. Close this window and try again.</Alert>
              )}
            </ModalBody>
            <ModalFooter className="agreement-preview-footer">
              <Button type="button" color="light" onClick={() => downloadAgreementPdf(previewAgreement)} disabled={Boolean(downloadBusy)}>
                {downloadBusy === previewAgreement.id ? <Spinner size="sm" /> : <FiDownload />} Download PDF
              </Button>
              <Button type="button" color="light" onClick={closeAgreementPreview}>Close</Button>
            </ModalFooter>
          </>
        )}
      </Modal>
      <Card className="panel-card border-0">
        <div className="panel-toolbar">
          <div><h3>{manager ? 'Agreement register' : 'Agreements shared with you'}</h3><p>Customer acceptance records include a timestamp, signing location and required supporting documents.</p></div>
          <Button type="button" color="light" size="sm" onClick={loadAgreements} disabled={loading}><FiRefreshCw /> Refresh</Button>
        </div>
        {loading ? (
          <div className="text-center py-4"><Spinner size="sm" /> Loading agreements...</div>
        ) : (
          <DataTable columns={columns} rows={agreements} rowKey="id" emptyMessage="No agreements are available yet." />
        )}
      </Card>

      <Modal isOpen={createOpen} toggle={() => !saving && setCreateOpen(false)} centered size="xl" className="record-create-modal agreement-create-modal">
        <Form onSubmit={createAgreement}>
          <ModalHeader toggle={() => !saving && setCreateOpen(false)} className="record-create-modal-header">
            <div className="user-account-modal-title">
              <span className="customer-create-title-icon"><FiFileText /></span>
              <div>
                <div className="customer-create-title-line">
                  <span>Create customer agreement</span>
                  <span className="customer-create-new-badge">NEW</span>
                </div>
                <small>Prepare agreement terms and send a secure signing link.</small>
              </div>
            </div>
          </ModalHeader>
          <ModalBody>
            <div className="record-create-form agreement-create-form">
              <div className="customer-create-card-heading record-create-form-heading agreement-create-form-heading">
                <div className="customer-create-section-icon"><FiFileText /></div>
                <div>
                  <h2>Agreement Information</h2>
                  <p>Customer, service, dates, fees and signing terms</p>
                </div>
                <span className="customer-create-section-tag">AGREEMENT</span>
              </div>
              <div className="agreement-create-grid">
                {String(user?.role).toLowerCase() === 'super_admin' && (
                <FormGroup>
                  <Label for="agreement-branch">Branch <span className="text-danger">*</span></Label>
                  <Input
                    id="agreement-branch"
                    type="select"
                    value={form.branchId}
                    invalid={Boolean(formErrors.branchId)}
                    onChange={(event) => {
                      setForm((current) => ({ ...current, branchId: event.target.value }));
                      setSelectedItems([]);
                      setFormErrors((current) => ({ ...current, items: '' }));
                    }}
                  >
                    <option value="">Select a branch</option>
                    {branchOptions.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </Input>
                  {formErrors.branchId && <FormFeedback>{formErrors.branchId}</FormFeedback>}
                </FormGroup>
              )}
              <FormGroup>
                <Label for="agreement-customer">Customer <span className="text-danger">*</span></Label>
                <Input
                  id="agreement-customer"
                  type="select"
                  value={form.customerId}
                  invalid={Boolean(formErrors.customerId)}
                  onChange={(event) => setForm((current) => ({ ...current, customerId: event.target.value }))}
                >
                  <option value="">Select a customer</option>
                  {selectedCustomers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {[
                        customerName(customer),
                        customer.company_name,
                        customer.email,
                        String(user?.role).toLowerCase() === 'super_admin' && customer.branch_name
                          ? `Home: ${customer.branch_name}`
                          : '',
                      ].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </Input>
                {manager && (
                  <Button
                    type="button"
                    size="sm"
                    className="customer-quick-add-button"
                    disabled={!form.branchId}
                    onClick={() => setCustomerQuickCreateOpen(true)}
                  >
                    <FiPlus className="customer-quick-add-button-icon" />Add customer
                  </Button>
                )}
                {formErrors.customerId && <FormFeedback>{formErrors.customerId}</FormFeedback>}
              </FormGroup>
              <div className="agreement-field-wide agreement-products">
                <div className="d-flex align-items-center justify-content-between gap-2 flex-wrap">
                  <div>
                    <Label className="mb-1">Products / services <span className="text-danger">*</span></Label>
                    <div className="text-muted small">Items and prices are loaded from this branch’s inventory.</div>
                  </div>
                  <Button type="button" color="light" onClick={() => {
                    setPendingProductIds(selectedItems.map((line) => String(line.product.id)));
                    setProductPickerOpen(true);
                  }} disabled={inventoryLoading || !form.branchId}>
                    {inventoryLoading ? <Spinner size="sm" /> : <FiPlus />} Select products
                  </Button>
                </div>
                {formErrors.items && <div className="text-danger small mt-1">{formErrors.items}</div>}
                <div className="table-responsive mt-2">
                  <table className="table table-sm align-middle mb-0">
                    <thead><tr><th>Product / service</th><th>Unit price</th><th style={{ width: 110 }}>Quantity</th><th>Tax</th><th>Amount</th><th /></tr></thead>
                    <tbody>
                      {agreementLines.map((item, index) => (
                        <tr key={item.inventoryItemId}>
                          <td><strong>{item.name}</strong><small className="d-block text-muted">{item.unit}{item.description ? ` · ${item.description}` : ''}</small></td>
                          <td>{money(item.unitRate)}</td>
                          <td>
                            <Input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={selectedItems[index].quantity}
                              aria-label={`Quantity for ${item.name}`}
                              onChange={(event) => setSelectedItems((current) => current.map((line, lineIndex) =>
                                lineIndex === index ? { ...line, quantity: event.target.value } : line
                              ))}
                            />
                          </td>
                          <td>{item.taxPercent}%</td>
                          <td className="text-nowrap">{money(item.total)}</td>
                          <td>
                            <Button type="button" color="light" size="sm" aria-label={`Remove ${item.name}`} onClick={() =>
                              setSelectedItems((current) => current.filter((_, lineIndex) => lineIndex !== index))
                            }><FiTrash2 /></Button>
                          </td>
                        </tr>
                      ))}
                      {!agreementLines.length && <tr><td colSpan="6" className="text-center text-muted py-3">{inventoryLoading ? 'Loading branch products…' : 'Select products or services to add pricing.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="agreement-amount-summary">
                  <div><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
                  <div><span>GST / tax</span><strong>{money(taxAmount)}</strong></div>
                  <div className="agreement-amount-total"><span>Total incl. tax</span><strong>{money(totalAmount)}</strong></div>
                </div>
              </div>
              <FormGroup className="agreement-field-wide">
                <Label for="agreement-service">Additional workspace / service details <span className="text-muted">(optional)</span></Label>
                <Input
                  id="agreement-service"
                  maxLength="500"
                  value={form.serviceDescription}
                  invalid={Boolean(formErrors.serviceDescription)}
                  placeholder="Additional details to include in the agreement"
                  onChange={(event) => setForm((current) => ({ ...current, serviceDescription: event.target.value }))}
                />
                {formErrors.serviceDescription && <FormFeedback>{formErrors.serviceDescription}</FormFeedback>}
              </FormGroup>
              <FormGroup>
                <Label for="agreement-start-date">Start date <span className="text-danger">*</span></Label>
                <Input
                  id="agreement-start-date"
                  type="date"
                  value={form.startDate}
                  invalid={Boolean(formErrors.startDate)}
                  onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value }))}
                />
                {formErrors.startDate && <FormFeedback>{formErrors.startDate}</FormFeedback>}
              </FormGroup>
              <FormGroup>
                <Label for="agreement-end-date">End date <span className="text-muted">(optional)</span></Label>
                <Input
                  id="agreement-end-date"
                  type="date"
                  min={form.startDate}
                  value={form.endDate}
                  invalid={Boolean(formErrors.endDate)}
                  onChange={(event) => setForm((current) => ({ ...current, endDate: event.target.value }))}
                />
                {formErrors.endDate && <FormFeedback>{formErrors.endDate}</FormFeedback>}
              </FormGroup>
              <FormGroup>
                <Label for="agreement-deposit">Security deposit (INR)</Label>
                <Input
                  id="agreement-deposit"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.depositAmount}
                  invalid={Boolean(formErrors.depositAmount)}
                  onChange={(event) => setForm((current) => ({ ...current, depositAmount: event.target.value }))}
                />
                {formErrors.depositAmount && <FormFeedback>{formErrors.depositAmount}</FormFeedback>}
              </FormGroup>
                <FormGroup className="agreement-field-wide">
                  <Label for="agreement-terms">Terms and conditions <span className="text-danger">*</span></Label>
                  <Input
                    id="agreement-terms"
                    type="textarea"
                    rows="8"
                    maxLength="10000"
                    value={form.terms}
                    invalid={Boolean(formErrors.terms)}
                    disabled={savingTermsDefault}
                    placeholder="Enter the agreed service, payment, access, notice and other contract terms."
                    onChange={(event) => {
                      termsEditVersion.current += 1;
                      setSaveTermsForFuture(false);
                      setForm((current) => ({ ...current, terms: event.target.value }));
                    }}
                  />
                  {formErrors.terms && <FormFeedback>{formErrors.terms}</FormFeedback>}
                  <FormGroup check className="mt-2">
                    <Input
                      id="agreement-save-terms-default"
                      type="checkbox"
                      checked={saveTermsForFuture}
                      disabled={savingTermsDefault || !form.branchId}
                      onChange={(event) => saveAgreementTermsDefault(event.target.checked)}
                    />
                    <Label check for="agreement-save-terms-default">
                      {savingTermsDefault ? 'Saving terms…' : 'Save these terms for future agreements in this branch'}
                    </Label>
                  </FormGroup>
                </FormGroup>
              </div>
              <Alert color="info" className="agreement-create-notice">Saving creates a draft and emails the customer a secure signing link. The customer must attach documents, confirm consent, and enter their full name to sign. Ensure these agreement terms are reviewed before sending.</Alert>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button type="button" color="light" onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" color="primary" className="btn-primary-custom" disabled={saving}>
              {saving ? <><Spinner size="sm" /> Saving and emailing…</> : <><FiMail /> Save & email agreement</>}
            </Button>
          </ModalFooter>
        </Form>
      </Modal>
      <CustomerQuickCreateModal
        key={`${customerQuickCreateOpen}-${form.branchId}`}
        isOpen={customerQuickCreateOpen}
        onClose={() => setCustomerQuickCreateOpen(false)}
        user={user}
        branch={branchOptions.find((branch) => String(branch.id) === String(form.branchId))?.name}
        branchId={form.branchId}
        availableBranches={branches.map((branch) => branch.name).filter(Boolean)}
        onCreated={(customer) => {
          const agreementCustomer = {
            ...customer,
            branch_id: customer.branch_id || customer.branchId || form.branchId,
            full_name: customer.full_name || customer.name,
            company_name: customer.company_name || customer.company,
          };
          setCustomers((current) => [
            agreementCustomer,
            ...current.filter((item) => String(item.id) !== String(agreementCustomer.id)),
          ]);
          setForm((current) => ({ ...current, customerId: String(agreementCustomer.id) }));
          setFormErrors((current) => ({ ...current, customerId: '' }));
        }}
      />
      <Modal isOpen={productPickerOpen} toggle={() => setProductPickerOpen(false)} centered size="xl" className="quotation-product-picker">
        <ModalHeader toggle={() => setProductPickerOpen(false)}>
          <div className="product-picker-heading">
            <strong>Select agreement products</strong>
            <label className="product-picker-multiple">
              <Input
                type="checkbox"
                checked={multipleProductSelect}
                onChange={(event) => {
                  setMultipleProductSelect(event.target.checked);
                  if (!event.target.checked) setPendingProductIds((current) => current.slice(0, 1));
                }}
              />
              Multiple select
            </label>
          </div>
          <span className="product-picker-shortcuts">{branches.find((branch) => String(branch.id) === String(form.branchId))?.name || 'Selected branch'} inventory</span>
        </ModalHeader>
        <ModalBody>
          <div className="product-picker-table">
            <table className="table mb-0">
              <thead><tr><th>Product code</th><th>Product / service</th><th>Unit</th><th>Price</th><th>Tax</th><th>Action</th></tr></thead>
              <tbody>
                {sortedProducts.map((product) => {
                  const selected = pendingProductIds.includes(String(product.id));
                  return (
                    <tr key={product.id} className={selected ? 'is-selected' : ''}>
                      <td className="product-picker-code">{product.id}</td>
                      <td><strong>{product.name}</strong><small>{product.description || product.unit}</small></td>
                      <td>{product.unit}</td>
                      <td>{money(product.rate)}</td>
                      <td>{Number(product.taxPercent) || 0}%</td>
                      <td>
                        <label className="product-picker-select">
                          <Input type="checkbox" checked={selected} onChange={() => toggleProduct(product)} aria-label={`${selected ? 'Remove' : 'Select'} ${product.name}`} />
                          <span>{selected ? 'Selected' : 'Select'}</span>
                        </label>
                      </td>
                    </tr>
                  );
                })}
                {!sortedProducts.length && <tr><td colSpan="6" className="product-picker-empty">{inventoryLoading ? 'Loading products…' : 'No active products are available for this branch.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </ModalBody>
        <ModalFooter>
          <div className="product-picker-find">
            <Label for="agreement-product-search">Find</Label>
            <div className="product-picker-search">
              <FiSearch aria-hidden="true" />
              <Input id="agreement-product-search" value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Search products..." />
            </div>
          </div>
          <div className="product-picker-footer-actions">
            <span className="product-picker-count">{pendingProductIds.length} selected</span>
            <Button type="button" color="primary" className="btn-primary-custom" onClick={addSelectedProducts} disabled={!pendingProductIds.length}>Add selected</Button>
            <Button type="button" color="light" onClick={() => setProductPickerOpen(false)}>Cancel</Button>
          </div>
        </ModalFooter>
      </Modal>

      <Modal isOpen={Boolean(acceptanceAgreement)} toggle={() => !acceptanceSaving && setAcceptanceAgreement(null)} centered size="lg" className="record-create-modal agreement-sign-modal">
        {acceptanceAgreement && (
          <>
            <ModalHeader toggle={() => !acceptanceSaving && setAcceptanceAgreement(null)} className="record-create-modal-header">Review and sign agreement</ModalHeader>
            <ModalBody>
              <AgreementAcceptanceForm
                agreement={acceptanceAgreement}
                onAccept={acceptAgreement}
                onReviewPdf={() => openPdf(acceptanceAgreement)}
                submitting={acceptanceSaving}
              />
            </ModalBody>
          </>
        )}
      </Modal>

      <Modal isOpen={Boolean(activeAgreement)} toggle={() => setActiveAgreement(null)} centered size="lg" className="record-create-modal agreement-details-modal">
        {activeAgreement && (
          <>
            <ModalHeader toggle={() => setActiveAgreement(null)} className="record-create-modal-header">
              <div className="user-account-modal-title">
                <span className="customer-create-title-icon"><FiCheckCircle /></span>
                <div>
                  <div className="customer-create-title-line">
                    <span>Signed agreement details</span>
                    <span className="customer-create-new-badge">SIGNED</span>
                  </div>
                  <small>{activeAgreement.agreement_number} · Customer acceptance record</small>
                </div>
              </div>
            </ModalHeader>
            <ModalBody>
              <div className="record-create-form agreement-details-content">
                <div className="customer-create-card-heading record-create-form-heading">
                  <div className="customer-create-section-icon"><FiCheckCircle /></div>
                  <div><h2>Customer Acceptance</h2><p>Verified signing details and attached documents</p></div>
                  <span className="customer-create-section-tag">COMPLETED</span>
                </div>
                <div className="agreement-signature-details">
                  <div><span>Signed by</span><strong>{activeAgreement.customer_signed_name}</strong></div>
                  <div><span>Date & time</span><strong>{activeAgreement.customer_signed_at ? new Date(activeAgreement.customer_signed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded'}</strong></div>
                  <div><span>Signing address</span><strong>{activeAgreement.customer_sign_location || 'Not recorded'}</strong></div>
                  <div><span>Consent recorded</span><strong><Badge color={activeAgreement.customer_consented_at ? 'success' : 'secondary'}>{activeAgreement.customer_consented_at ? 'Confirmed' : 'Not recorded'}</Badge></strong></div>
                </div>
                <div className="agreement-details-documents">
                  <div className="agreement-details-documents-heading">
                    <div><h3>Supporting documents</h3><p>Documents submitted with this signature</p></div>
                    <span className="customer-create-section-tag">{attachments.length} FILE{attachments.length === 1 ? '' : 'S'}</span>
                  </div>
                  {attachmentLoading ? <div className="text-center py-3"><Spinner size="sm" /> Loading documents...</div> : (
                    attachments.length ? (
                      <div className="agreement-attachment-list">
                        {attachments.map((attachment) => (
                          <div className="agreement-attachment-row" key={attachment.id}>
                            <div>
                              <FiFileText />
                              <span>
                                <strong>{attachment.file_name}</strong>
                                <small>{documentTypeLabels[attachment.document_type] || 'Supporting document'} · {fileSize(attachment.file_size)}</small>
                              </span>
                            </div>
                            <Button type="button" color="light" size="sm" onClick={() => downloadAttachment(attachment)} disabled={Boolean(attachmentBusy)}>
                              {attachmentBusy === attachment.id ? <Spinner size="sm" /> : <FiDownload />} Download
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : <p className="agreement-details-empty">No attachments were found for this agreement.</p>
                  )}
                </div>
              </div>
            </ModalBody>
            <ModalFooter className="agreement-details-footer">
              <Button color="light" onClick={() => setActiveAgreement(null)}>Close</Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  );
}
