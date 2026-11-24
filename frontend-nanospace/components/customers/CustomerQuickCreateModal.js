import { useMemo, useState } from 'react';
import { Alert, Button, Col, Form, FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Row, Spinner } from 'reactstrap';
import { FiPlus, FiUser } from 'react-icons/fi';
import { BRANCHES } from '../../data/mockData';
import { api, getApiErrorMessage, getApiPayload, isApiEnabled, normalizeApiCustomer } from '../../services/api';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { showError, showSuccess } from '../../utils/toast';

const EMPTY_CUSTOMER = {
  name: '',
  email: '',
  phone: '',
  companyName: '',
  branch: '',
  plan: '',
  advance_amount: '0',
  gstin: '',
  panNumber: '',
};
const phonePattern = /^\d{7,15}$/;
const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i;
const panPattern = /^[A-Z]{5}[0-9]{4}[A-Z]$/i;
const membershipOptions = ['Hot Desk', 'Dedicated Desk', 'Dedicated Member', 'Private Cabin', 'Private Office'];

export default function CustomerQuickCreateModal({
  isOpen,
  onClose,
  onCreated,
  user,
  branch,
  branchId,
  availableBranches = BRANCHES,
}) {
  const isSuperAdmin = user?.role === 'super_admin';
  const defaultBranch = branch && branch !== 'All branches'
    ? branch
    : user?.branch && user.branch !== 'All branches'
      ? user.branch
      : BRANCHES[0];
  const [form, setForm] = useState({ ...EMPTY_CUSTOMER, branch: defaultBranch });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const branchOptions = useMemo(() => (
    isSuperAdmin
      ? [...new Set([defaultBranch, ...availableBranches].filter(Boolean))]
      : [defaultBranch]
  ), [availableBranches, defaultBranch, isSuperAdmin]);

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
    setNotice('');
  };

  const createCustomer = async (event) => {
    event.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();
    const advanceAmount = Number(form.advance_amount);
    const gstin = form.gstin.trim().toUpperCase();
    const panNumber = form.panNumber.trim().toUpperCase();
    const nextErrors = {};

    if (!name) nextErrors.name = 'Customer name is required.';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) nextErrors.email = 'Enter a valid email address.';
    if (!phone) nextErrors.phone = 'Phone number is required.';
    else if (!phonePattern.test(phone)) nextErrors.phone = 'Enter a phone number using 7 to 15 digits only.';
    if (!Number.isFinite(advanceAmount) || advanceAmount < 0) nextErrors.advance_amount = 'Advance paid must be a non-negative amount.';
    if (gstin && !gstinPattern.test(gstin)) nextErrors.gstin = 'Enter a valid 15-character GSTIN, or leave it blank.';
    if (panNumber && !panPattern.test(panNumber)) nextErrors.panNumber = 'Enter a valid 10-character PAN, or leave it blank.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setBusy(true);
    setNotice('');
    try {
      let customer;
      if (isApiEnabled) {
        const response = await api.customers.create({
          name,
          email,
          phone,
          companyName: form.companyName.trim(),
          branch: form.branch,
          branchId: branchId || undefined,
          plan: form.plan,
          advance_amount: advanceAmount,
          gstin,
          panNumber,
        });
        customer = normalizeApiCustomer(getApiPayload(response));
      } else {
        let currentRecords = [];
        try {
          currentRecords = readDemoJson('nanospace-records:/customers') || [];
        } catch (error) {
          console.error('Could not read local customer records:', error);
          throw new Error('Saved customer records could not be read. Please refresh and try again.');
        }
        const id = `NS-${Date.now()}`;
        customer = {
          id,
          _recordId: id,
          name,
          email,
          phone,
          company: form.companyName.trim(),
          branch: form.branch,
          plan: form.plan || 'Dedicated Member',
          advance_amount: advanceAmount,
          status: 'Active',
          gstin,
          pan_number: panNumber,
        };
        writeDemoJson('nanospace-records:/customers', [customer, ...currentRecords]);
      }

      onCreated(customer);
      showSuccess(`Customer ${name} created and selected.`);
      onClose();
    } catch (error) {
      console.error('Could not create customer from selector:', error);
      const message = error?.response?.data?.error || getApiErrorMessage(error, 'Customer could not be created.');
      setNotice(message);
      showError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} toggle={() => !busy && onClose()} centered size="lg" className="customer-quick-create-modal">
      <ModalHeader toggle={() => !busy && onClose()}>
        <div className="user-account-modal-title">
          <span className="customer-create-title-icon"><FiUser /></span>
          <div>
            <div className="customer-create-title-line">
              <span>Add Customer</span>
              <span className="customer-create-new-badge">NEW</span>
            </div>
            <small>Create and select a customer without leaving this page.</small>
          </div>
        </div>
      </ModalHeader>
      <Form onSubmit={createCustomer}>
        <ModalBody>
          {notice && <Alert color="danger">{notice}</Alert>}
          <section className="customer-create-card">
            <div className="customer-create-card-heading">
              <div className="customer-create-section-icon"><FiUser /></div>
              <div><h2>Customer Information</h2><p>Enter the customer&apos;s contact and membership details</p></div>
              <span className="customer-create-section-tag">CUSTOMER PROFILE</span>
            </div>
            <div className="customer-create-card-body">
              <Row className="g-3">
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-name">Customer name <span className="required-star">*</span></Label>
                    <Input id="quick-customer-name" value={form.name} maxLength="160" invalid={Boolean(errors.name)} onChange={(event) => updateForm('name', event.target.value)} autoComplete="name" />
                    {errors.name && <FormFeedback>{errors.name}</FormFeedback>}
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-email">Email <span className="required-star">*</span></Label>
                    <Input id="quick-customer-email" type="email" value={form.email} maxLength="255" invalid={Boolean(errors.email)} onChange={(event) => updateForm('email', event.target.value)} autoComplete="email" />
                    {errors.email && <FormFeedback>{errors.email}</FormFeedback>}
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-phone">Phone <span className="required-star">*</span></Label>
                    <Input id="quick-customer-phone" type="tel" inputMode="numeric" value={form.phone} maxLength="15" invalid={Boolean(errors.phone)} onChange={(event) => updateForm('phone', event.target.value.replace(/\D/g, '').slice(0, 15))} autoComplete="tel" />
                    {errors.phone && <FormFeedback>{errors.phone}</FormFeedback>}
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-company">Company name</Label>
                    <Input id="quick-customer-company" value={form.companyName} maxLength="180" onChange={(event) => updateForm('companyName', event.target.value)} autoComplete="organization" />
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-branch">Branch</Label>
                    <Input id="quick-customer-branch" type="select" value={form.branch} disabled={!isSuperAdmin} onChange={(event) => updateForm('branch', event.target.value)}>
                      {branchOptions.map((option) => <option key={option}>{option}</option>)}
                    </Input>
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-plan">Membership</Label>
                    <Input id="quick-customer-plan" type="select" value={form.plan} onChange={(event) => updateForm('plan', event.target.value)}>
                      <option value="">Select membership</option>
                      <option value="Non-member">No membership</option>
                      {membershipOptions.map((option) => <option key={option}>{option}</option>)}
                    </Input>
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-advance">Advance paid</Label>
                    <Input id="quick-customer-advance" type="number" min="0" step="0.01" value={form.advance_amount} invalid={Boolean(errors.advance_amount)} onChange={(event) => updateForm('advance_amount', event.target.value)} />
                    {errors.advance_amount && <FormFeedback>{errors.advance_amount}</FormFeedback>}
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-gstin">GSTIN</Label>
                    <Input id="quick-customer-gstin" value={form.gstin} maxLength="15" invalid={Boolean(errors.gstin)} onChange={(event) => updateForm('gstin', event.target.value.toUpperCase())} />
                    {errors.gstin && <FormFeedback>{errors.gstin}</FormFeedback>}
                  </FormGroup>
                </Col>
                <Col md="6">
                  <FormGroup className="mb-0">
                    <Label for="quick-customer-pan">PAN number</Label>
                    <Input id="quick-customer-pan" value={form.panNumber} maxLength="10" invalid={Boolean(errors.panNumber)} onChange={(event) => updateForm('panNumber', event.target.value.toUpperCase())} />
                    {errors.panNumber && <FormFeedback>{errors.panNumber}</FormFeedback>}
                  </FormGroup>
                </Col>
              </Row>
            </div>
          </section>
        </ModalBody>
        <ModalFooter className="customer-create-footer">
          <span>Customer will be selected after creation.</span>
          <div>
            <Button type="button" className="customer-create-cancel" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" className="customer-create-save" disabled={busy}>
              {busy ? <Spinner size="sm" /> : <FiPlus />}
              {busy ? 'Creating...' : 'Create and Select'}
            </Button>
          </div>
        </ModalFooter>
      </Form>
    </Modal>
  );
}