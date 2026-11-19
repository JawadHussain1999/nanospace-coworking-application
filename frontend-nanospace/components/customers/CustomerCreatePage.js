import { useState } from 'react';
import { useRouter } from 'next/router';
import { Alert, Button, FormFeedback, Input, Spinner } from 'reactstrap';
import { FiArrowLeft, FiBriefcase, FiMail, FiPhone, FiUser } from 'react-icons/fi';
import { api, isApiEnabled } from '../../services/api';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { showError, showSuccess } from '../../utils/toast';
import { BRANCHES } from '../../data/mockData';

const customerMembershipOptions = ['Hot Desk', 'Dedicated Desk', 'Dedicated Member', 'Private Cabin', 'Private Office'];
const customerGstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i;
const customerPanPattern = /^[A-Z]{5}[0-9]{4}[A-Z]$/i;
const customerPhonePattern = /^\d{7,15}$/;

function Field({ label, children, required = false, hint, className = '' }) {
  return (
    <div className={`customer-create-field ${className}`}>
      <label className="customer-create-label">
        {label}{required && <span className="required-star"> *</span>}
      </label>
      {children}
      {hint && <small className="customer-create-hint">{hint}</small>}
    </div>
  );
}

export default function CustomerCreatePage({ user }) {
  const router = useRouter();
  const isSuperAdmin = user?.role === 'super_admin';
  const isManager = ['super_admin', 'branch_admin', 'reception_admin'].includes(user?.role);
  const defaultBranch = user?.branch || BRANCHES[0];
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    companyName: '',
    branch: defaultBranch,
    plan: '',
    advance_amount: '0',
    status: 'Active',
    gstin: '',
    panNumber: '',
  });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: '' }));
  };

  const saveCustomer = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    const name = form.name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    const advanceAmount = Number(form.advance_amount);
    const gstin = form.gstin.trim();
    const panNumber = form.panNumber.trim();

    if (!name) nextErrors.name = 'Customer name is required.';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) nextErrors.email = 'Enter a valid email address.';
    if (!phone) nextErrors.phone = 'Phone number is required.';
    else if (!customerPhonePattern.test(phone)) {
      nextErrors.phone = 'Enter a valid phone number using 7 to 15 digits only.';
    }
    if (!Number.isFinite(advanceAmount) || advanceAmount < 0) nextErrors.advance_amount = 'Advance paid must be a non-negative amount.';
    if (gstin && !customerGstinPattern.test(gstin)) nextErrors.gstin = 'Enter a valid 15-character GSTIN, or leave it blank.';
    if (panNumber && !customerPanPattern.test(panNumber)) nextErrors.panNumber = 'Enter a valid 10-character PAN, or leave it blank.';

    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    setNotice('');
    try {
      if (isApiEnabled) {
        const response = await api.customers.create({
          name,
          email,
          phone,
          companyName: form.companyName.trim(),
          branch: form.branch,
          plan: form.plan,
          advance_amount: advanceAmount,
          status: form.status,
          gstin: gstin.toUpperCase(),
          panNumber: panNumber.toUpperCase(),
        });
        const createdCustomer = response?.data || response;
        const welcomeEmail = createdCustomer?.welcomeEmail;
        const message = welcomeEmail?.sent
          ? `Customer added. Welcome email sent to ${email} with account setup instructions.`
          : welcomeEmail?.simulated
            ? 'Customer added. Email delivery is simulated in this environment; configure SMTP to send the welcome email.'
            : welcomeEmail
              ? 'Customer added, but the welcome email could not be delivered. Check SMTP settings.'
              : 'Customer added successfully.';
        setNotice(message);
        showSuccess(message);
      } else {
        let currentRecords = [];
        try {
          currentRecords = readDemoJson('nanospace-records:/customers') || [];
        } catch (error) {
          console.error('Could not read local customer records before saving:', error);
          throw new Error('Saved customer records could not be read. Please refresh and try again.');
        }
        const id = `NS-${Date.now()}`;
        const localRecord = {
          id,
          _recordId: id,
          name,
          email,
          phone,
          company: form.companyName.trim(),
          branch: form.branch,
          plan: form.plan,
          advance_amount: advanceAmount,
          status: form.status,
          gstin: gstin.toUpperCase(),
          pan_number: panNumber.toUpperCase(),
        };
        writeDemoJson('nanospace-records:/customers', [localRecord, ...currentRecords]);
        setNotice('Customer added successfully.');
      }
      if (!isApiEnabled) showSuccess('Customer added successfully.');
      await router.push('/customers');
    } catch (error) {
      console.error('Could not create customer:', error);
      showError(error?.response?.data?.error || error.message || 'Customer could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="customer-create-page" onSubmit={saveCustomer} noValidate>
      <header className="customer-create-header">
        <div className="customer-create-header-main">
          <Button type="button" className="customer-create-back" aria-label="Back to customers" onClick={() => router.push('/customers')}>
            <FiArrowLeft />
          </Button>
          <span className="customer-create-title-icon"><FiUser /></span>
          <div className="customer-create-heading">
            <div className="customer-create-title-line">
              <h1>Add New Customer</h1>
              <span className="customer-create-new-badge">NEW</span>
            </div>
            <p>Create a new customer for {user?.name || user?.fullName || user?.email || 'your branch'}</p>
          </div>
        </div>
        <span className="customer-create-setup"><FiUser /> Customer Setup</span>
      </header>

      {notice && <Alert color="success" className="customer-create-number-alert">{notice}</Alert>}

      <section className="customer-create-card">
        <div className="customer-create-card-heading">
          <div className="customer-create-section-icon"><FiUser /></div>
          <div><h2>Basic Information</h2><p>Customer identity and contact information</p></div>
          <span className="customer-create-section-tag">CUSTOMER PROFILE</span>
        </div>
        <div className="customer-create-card-body">
          <div className="customer-create-grid customer-create-grid-four">
            <Field label="Customer Name" required>
              <Input value={form.name} invalid={Boolean(errors.name)} onChange={(event) => updateForm('name', event.target.value)} placeholder="Enter customer name" maxLength="160" />
              {errors.name && <FormFeedback>{errors.name}</FormFeedback>}
            </Field>
            <Field label="Email" required>
              <div className="customer-create-input-icon">
                <FiMail />
                <Input type="email" value={form.email} invalid={Boolean(errors.email)} onChange={(event) => updateForm('email', event.target.value)} placeholder="customer@email.com" maxLength="255" />
              </div>
              {errors.email && <FormFeedback className="d-block">{errors.email}</FormFeedback>}
            </Field>
            <Field label="Phone" required>
              <div className="customer-create-input-icon">
                <FiPhone />
                <Input type="tel" inputMode="numeric" value={form.phone} invalid={Boolean(errors.phone)} onChange={(event) => updateForm('phone', event.target.value.replace(/\D/g, '').slice(0, 15))} placeholder="Phone number" maxLength="15" />
              </div>
              {errors.phone && <FormFeedback className="d-block">{errors.phone}</FormFeedback>}
            </Field>
            <Field label="Company Name">
              <div className="customer-create-input-icon">
                <FiBriefcase />
                <Input value={form.companyName} onChange={(event) => updateForm('companyName', event.target.value)} placeholder="Enter company name" maxLength="180" />
              </div>
            </Field>
          </div>
        </div>
      </section>

      <section className="customer-create-card customer-create-additional">
        <div className="customer-create-additional-heading">
          <div><h2>Additional Information</h2><p>Branch, membership and customer account details</p></div>
          <span className="customer-create-section-tag">ACCOUNT DETAILS</span>
        </div>
        <div className="customer-create-card-body">
          <div className="customer-create-grid customer-create-grid-four customer-create-extra-grid">
            <Field label="Branch">
              <Input type="select" value={form.branch} disabled={!isSuperAdmin} onChange={(event) => updateForm('branch', event.target.value)}>
                {(isSuperAdmin ? ['All branches', ...BRANCHES] : [defaultBranch]).map((value) => <option key={value}>{value}</option>)}
              </Input>
            </Field>
            <Field label="Membership">
              <Input type="select" value={form.plan} onChange={(event) => updateForm('plan', event.target.value)}>
                <option value="">Select membership</option>
                <option value="Non-member">No membership</option>
                {customerMembershipOptions.map((membership) => <option key={membership} value={membership}>{membership}</option>)}
              </Input>
            </Field>
            <Field label="Advance Paid" hint="Enter a non-negative amount">
              <div className="customer-create-balance">
                <span>INR</span>
                <Input type="number" min="0" step="0.01" value={form.advance_amount} invalid={Boolean(errors.advance_amount)} onChange={(event) => updateForm('advance_amount', event.target.value)} aria-label="Advance paid" />
              </div>
              {errors.advance_amount && <FormFeedback className="d-block">{errors.advance_amount}</FormFeedback>}
            </Field>
            <Field label="Status">
              <Input type="select" value={form.status} disabled={!isManager} onChange={(event) => updateForm('status', event.target.value)}>
                {['Active', 'Inactive', 'Pending'].map((status) => <option key={status}>{status}</option>)}
              </Input>
            </Field>
            <Field label="GSTIN" hint="Optional 15-character GSTIN">
              <Input value={form.gstin} invalid={Boolean(errors.gstin)} onChange={(event) => updateForm('gstin', event.target.value.toUpperCase())} placeholder="Enter GSTIN" maxLength="15" />
              {errors.gstin && <FormFeedback>{errors.gstin}</FormFeedback>}
            </Field>
            <Field label="PAN Number" hint="Optional 10-character PAN">
              <Input value={form.panNumber} invalid={Boolean(errors.panNumber)} onChange={(event) => updateForm('panNumber', event.target.value.toUpperCase())} placeholder="Enter PAN number" maxLength="10" />
              {errors.panNumber && <FormFeedback>{errors.panNumber}</FormFeedback>}
            </Field>
          </div>
        </div>
      </section>

      <footer className="customer-create-footer">
        <span>Review customer information before saving.</span>
        <div>
          <Button type="button" className="customer-create-cancel" onClick={() => router.push('/customers')}>Cancel</Button>
          <Button type="submit" className="customer-create-save" disabled={saving}>
            {saving ? <><Spinner size="sm" /> Saving...</> : <><FiUser /> Save Customer</>}
          </Button>
        </div>
      </footer>
    </form>
  );
}
