import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import {
  Alert,
  Button,
  Card,
  CardBody,
  Col,
  Form,
  FormGroup,
  Input,
  Label,
  Row,
  Spinner,
} from 'reactstrap';
import DatePicker from 'react-datepicker';
import { FiArrowLeft, FiCalendar, FiDownload, FiPlus, FiSearch, FiUsers } from 'react-icons/fi';
import DataTable, { StatusBadge } from '../shared/DataTable';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled } from '../../services/api';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { demoCustomers } from '../../data/inventory';
import { BRANCHES } from '../../data/mockData';
import { showSuccess } from '../../utils/toast';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const DEMO_VISITORS_KEY = 'nanospace-demo-visitors';
const VISIT_TYPES = [
  { value: 'CUSTOMER_CABIN', label: 'Visit to a customer cabin' },
  { value: 'SITE_VISIT', label: 'Site visit enquiry' },
  { value: 'CLEANING_SERVICE', label: 'Cleaning services' },
  { value: 'OTHER_SERVICES', label: 'Other services' },
];
const ALL_VISIT_TYPES = [{ value: 'all', label: 'All visit purposes' }, ...VISIT_TYPES];
const VISIT_TYPE_LABELS = Object.fromEntries(VISIT_TYPES.map(({ value, label }) => [value, label]));
const APPROVAL_STATUS_LABELS = {
  NOT_REQUIRED: 'Not required',
  PENDING: 'Pending approval',
  APPROVED: 'Allowed',
  DECLINED: 'Declined',
  EXPIRED: 'Approval expired',
};
const APPROVAL_STATUS_TONES = {
  PENDING: 'warning',
  APPROVED: 'success',
  DECLINED: 'danger',
  EXPIRED: 'danger',
};
const isSuperAdmin = (user) => String(user?.role || '').toLowerCase() === 'super_admin';

function getLocalDateTime() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function getCustomerName(customer) {
  return customer.full_name || customer.fullName || customer.name || customer.customer_name || 'Customer';
}

function getCustomerBranch(customer) {
  return customer.branch_name || customer.branch?.name || customer.branch || '';
}

function formatCheckIn(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function getLocalDateValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDateValue(value) {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function escapeCsvValue(value) {
  const text = String(value ?? '');
  const safeText = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function getInitialForm(user) {
  return {
    visitorName: '',
    companyName: '',
    phone: '',
    email: '',
    visitType: 'CUSTOMER_CABIN',
    customerId: '',
    visitReason: '',
    branch: isSuperAdmin(user) ? '' : user?.branch || '',
    checkInAt: getLocalDateTime(),
    notes: '',
  };
}

function ApprovalStatusBadge({ status }) {
  const label = APPROVAL_STATUS_LABELS[status] || status || 'Not required';
  const tone = APPROVAL_STATUS_TONES[status] || 'secondary';
  return (
    <span className={`status-pill status-pill-${tone}`}>
      <span className="status-pill-dot" />
      <span className="status-pill-text">{label}</span>
    </span>
  );
}

export default function VisitorsManagement({ user, isNew = false }) {
  const router = useRouter();
  const dataChangeVersion = useDataChangeVersion();
  const [visitors, setVisitors] = useState([]);
  const [customers, setCustomers] = useState(isApiEnabled ? [] : demoCustomers);
  const [branchOptions, setBranchOptions] = useState(
    isApiEnabled ? [] : BRANCHES.map((name) => ({ id: name, name })),
  );
  const [branchFilter, setBranchFilter] = useState('All branches');
  const [visitTypeFilter, setVisitTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(isApiEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => getInitialForm(user));

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;
    api.branches.list()
      .then((branchesResponse) => {
        if (!active) return;
        const branches = getApiCollection(branchesResponse)
          .filter((branch) => branch.is_active !== false)
          .map((branch) => ({ id: branch.id, name: branch.name }));
        setBranchOptions(branches);
      })
      .catch((loadError) => {
        console.error('Could not load visitor branches:', loadError);
        if (active) setError(getApiErrorMessage(loadError, 'Branch options could not be loaded.'));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isNew || !isApiEnabled) return undefined;
    let active = true;
    api.customers.list()
      .then((response) => {
        if (active) setCustomers(getApiCollection(response));
      })
      .catch((loadError) => {
        console.error('Could not load visitor customer options:', loadError);
        if (active) setError(getApiErrorMessage(loadError, 'Customer options could not be loaded.'));
      });
    return () => { active = false; };
  }, [isNew]);

  useEffect(() => {
    if (isNew) return undefined;
    let active = true;
    if (!isApiEnabled) {
      try {
        const savedVisitors = readDemoJson(DEMO_VISITORS_KEY);
        Promise.resolve().then(() => {
          if (active) {
            setVisitors(Array.isArray(savedVisitors) ? savedVisitors : []);
            setError('');
          }
        });
      } catch (loadError) {
        console.error('Could not load local visitor records:', loadError);
        Promise.resolve().then(() => {
          if (active) setError('Visitor records could not be loaded from this browser.');
        });
      } finally {
        Promise.resolve().then(() => {
          if (active) setLoading(false);
        });
      }
      return () => { active = false; };
    }

    const params = isSuperAdmin(user) && branchFilter !== 'All branches'
      ? { branch: branchFilter }
      : undefined;
    api.visitors.list(params)
      .then((response) => {
        if (active) {
          setVisitors(getApiCollection(response));
          setError('');
        }
      })
      .catch((loadError) => {
        console.error('Could not load visitor records:', loadError);
        if (active) setError(getApiErrorMessage(loadError, 'Visitor records could not be loaded.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [branchFilter, dataChangeVersion, isNew, user]);

  const customerOptions = customers.filter((customer) => {
    if (isSuperAdmin(user) && !form.branch) return false;
    const branchName = getCustomerBranch(customer);
    return !form.branch || !branchName || branchName === form.branch;
  });
  const filteredVisitors = useMemo(() => visitors.filter((visitor) => {
    const matchesBranch = !isSuperAdmin(user)
      || branchFilter === 'All branches'
      || String(visitor.branch || '').toLowerCase() === branchFilter.toLowerCase();
    const matchesVisitType = visitTypeFilter === 'all'
      || String(visitor.visit_type || '').toUpperCase() === visitTypeFilter;
    const visitDate = getLocalDateValue(visitor.check_in_at || visitor.checkInAt);
    const matchesFromDate = !fromDate || (visitDate && visitDate >= fromDate);
    const matchesToDate = !toDate || (visitDate && visitDate <= toDate);
    const searchText = `${visitor.visitor_name || ''} ${visitor.company_name || ''} ${visitor.phone || ''} ${visitor.email || ''} ${visitor.customer_name || ''} ${visitor.visit_reason || ''}`
      .toLowerCase();
    return matchesBranch
      && matchesVisitType
      && matchesFromDate
      && matchesToDate
      && searchText.includes(search.trim().toLowerCase());
  }), [branchFilter, fromDate, search, toDate, user, visitors, visitTypeFilter]);
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  const exportVisitorsCsv = () => {
    const headers = [
      'Visitor ID',
      'Visitor',
      'Company',
      'Phone',
      'Email',
      'Visit purpose',
      'Visit details',
      'Entry approval',
      'Customer cabin',
      'Branch',
      'Visit time',
      'Recorded by',
      'Notes',
    ];
    const csvRows = filteredVisitors.map((visitor) => [
      visitor.id,
      visitor.visitor_name || visitor.visitorName,
      visitor.company_name || visitor.companyName,
      visitor.phone,
      visitor.email,
      VISIT_TYPE_LABELS[visitor.visit_type || visitor.visitType] || visitor.visit_type || visitor.visitType,
      visitor.visit_reason || visitor.visitReason,
      APPROVAL_STATUS_LABELS[visitor.approval_status || visitor.approvalStatus]
        || visitor.approval_status
        || visitor.approvalStatus
        || 'Not required',
      visitor.customer_name || visitor.customerName,
      visitor.branch,
      formatCheckIn(visitor.check_in_at || visitor.checkInAt),
      visitor.recorded_by || visitor.recordedBy,
      visitor.notes,
    ].map(escapeCsvValue).join(','));
    const csv = `\uFEFF${[headers.map(escapeCsvValue).join(','), ...csvRows].join('\r\n')}`;
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.href = url;
    link.download = `visitors-${fromDate}-to-${toDate}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const columns = [
    { key: 'visitor_name', label: 'Visitor' },
    { key: 'company_name', label: 'Company', render: (value) => value || '—' },
    {
      key: 'phone',
      label: 'Contact',
      render: (value, row) => (
        <div className="visitor-contact-cell">
          <span>{value || '—'}</span>
          {row.email && <small>{row.email}</small>}
        </div>
      ),
    },
    {
      key: 'visit_type',
      label: 'Visit purpose',
      render: (value) => <StatusBadge status={VISIT_TYPE_LABELS[value] || value} />,
    },
    { key: 'visit_reason', label: 'Visit details', render: (value) => value || '—' },
    {
      key: 'approval_status',
      label: 'Entry approval',
      render: (value) => <ApprovalStatusBadge status={value} />,
    },
    { key: 'customer_name', label: 'Customer cabin', render: (value) => value || '—' },
    { key: 'branch', label: 'Branch', render: (value) => value || '—' },
    { key: 'check_in_at', label: 'Visit time', render: formatCheckIn },
  ];

  const changeForm = (field) => (event) => {
    const { value } = event.target;
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === 'visitType' && value !== 'CUSTOMER_CABIN' ? { customerId: '', visitReason: '' } : {}),
    }));
  };

  const saveVisitor = async (event) => {
    event.preventDefault();
    setError('');
    const branch = branchOptions.find((option) => option.name === form.branch);
    const selectedCustomer = customers.find((customer) => String(customer.id || customer._id) === form.customerId);
    if (!form.branch || (isApiEnabled && !branch?.id)) {
      setError('Select a branch for this visitor.');
      return;
    }
    if (form.visitType === 'CUSTOMER_CABIN' && !form.customerId) {
      setError('Select the customer whose cabin the visitor is visiting.');
      return;
    }
    if (form.visitType === 'CUSTOMER_CABIN' && !form.visitReason.trim()) {
      setError('Enter the purpose of the customer-cabin visit.');
      return;
    }
    if (form.visitType === 'CUSTOMER_CABIN' && !isApiEnabled) {
      setError('Customer-cabin visits require live customer email approval and cannot be created in demo mode.');
      return;
    }

    const checkInDate = new Date(form.checkInAt);
    if (Number.isNaN(checkInDate.getTime())) {
      setError('Enter a valid check-in date and time.');
      return;
    }

    const record = {
      visitorName: form.visitorName.trim(),
      companyName: form.companyName.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      visitType: form.visitType,
      customerId: form.visitType === 'CUSTOMER_CABIN' ? form.customerId : null,
      visitReason: form.visitReason.trim(),
      branchId: branch?.id,
      branch: form.branch,
      checkInAt: checkInDate.toISOString(),
      notes: form.notes.trim(),
    };

    setSaving(true);
    try {
      if (isApiEnabled) {
        await api.visitors.create(record);
      } else {
        const localRecord = {
          ...record,
          id: `VIS-${Date.now()}`,
          visitor_name: record.visitorName,
          company_name: record.companyName,
          visit_type: record.visitType,
          customer_id: record.customerId,
          customer_name: record.customerId && selectedCustomer ? getCustomerName(selectedCustomer) : null,
          branch: form.branch,
          check_in_at: record.checkInAt,
          recorded_by: user?.name || user?.fullName || user?.email || 'NanoSpace team',
          created_at: new Date().toISOString(),
        };
        const existingVisitors = readDemoJson(DEMO_VISITORS_KEY);
        writeDemoJson(DEMO_VISITORS_KEY, [localRecord, ...(Array.isArray(existingVisitors) ? existingVisitors : [])]);
      }
      showSuccess(form.visitType === 'CUSTOMER_CABIN'
        ? 'Visitor saved. An approval request was emailed to the customer.'
        : form.visitType === 'SITE_VISIT'
          ? isApiEnabled
            ? 'Visitor saved and a thank-you email with the client registration link was sent.'
            : 'Demo visitor saved locally; no email was sent.'
        : 'Visitor entry saved successfully.');
      await router.push('/visitors');
    } catch (saveError) {
      console.error('Could not save visitor entry:', saveError);
      setError(getApiErrorMessage(saveError, 'Visitor entry could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  if (isNew) {
    return (
      <div className="quotation-builder visitor-management">
        <div className="quote-editor-header">
          <div className="quote-editor-title">
            <Button color="light" className="quotation-back-button" onClick={() => router.push('/visitors')} aria-label="Back to visitors">
              <FiArrowLeft />
            </Button>
            <div><h2>New Visitor</h2><span>Schedule a visit; customer-cabin guests need approval before entry.</span></div>
          </div>
          <span className="quote-editor-section-label">Visitor Entry</span>
        </div>
        {error && <Alert color="danger" toggle={() => setError('')}>{error}</Alert>}
        <div className="quote-editor">
          <Card className="quote-info-panel visitor-entry-panel border-0">
            <CardBody>
              <div className="section-heading">
                <span className="section-icon"><FiUsers /></span>
                <div><h3>Visitor details</h3><p>Enter the visitor’s details and select the purpose of their visit.</p></div>
              </div>
              <Form onSubmit={saveVisitor}>
                <Row className="g-3">
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-name">Visitor name <span className="required-star">*</span></Label>
                      <Input id="visitor-name" value={form.visitorName} onChange={changeForm('visitorName')} maxLength="160" required />
                    </FormGroup>
                  </Col>
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-company">Company</Label>
                      <Input id="visitor-company" value={form.companyName} onChange={changeForm('companyName')} maxLength="180" />
                    </FormGroup>
                  </Col>
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-phone">Phone number <span className="required-star">*</span></Label>
                      <Input id="visitor-phone" type="tel" value={form.phone} onChange={changeForm('phone')} maxLength="40" required />
                    </FormGroup>
                  </Col>
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-email">
                        Email {form.visitType === 'SITE_VISIT' && <span className="required-star">*</span>}
                      </Label>
                      <Input
                        id="visitor-email"
                        type="email"
                        value={form.email}
                        onChange={changeForm('email')}
                        maxLength="255"
                        required={form.visitType === 'SITE_VISIT'}
                      />
                      {form.visitType === 'SITE_VISIT' && (
                        <small className="text-muted">We’ll send a thank-you email with the client registration link.</small>
                      )}
                    </FormGroup>
                  </Col>
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-purpose">Visit purpose <span className="required-star">*</span></Label>
                      <Input id="visitor-purpose" type="select" value={form.visitType} onChange={changeForm('visitType')} required>
                        {VISIT_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                      </Input>
                    </FormGroup>
                  </Col>
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-branch">NanoSpace branch <span className="required-star">*</span></Label>
                      <Input id="visitor-branch" type="select" value={form.branch} onChange={changeForm('branch')} disabled={!isSuperAdmin(user)} required>
                        <option value="">Select a branch...</option>
                        {branchOptions.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
                      </Input>
                    </FormGroup>
                  </Col>
                  {form.visitType === 'CUSTOMER_CABIN' && (
                    <Col md="6">
                      <FormGroup>
                        <Label htmlFor="visitor-customer">Customer cabin <span className="required-star">*</span></Label>
                        <Input id="visitor-customer" type="select" value={form.customerId} onChange={changeForm('customerId')} required>
                          <option value="">Select a customer...</option>
                          {customerOptions.map((customer) => (
                            <option key={customer.id || customer._id || customer.email} value={customer.id || customer._id}>
                              {getCustomerName(customer)}{(customer.company_name || customer.company) ? ` — ${customer.company_name || customer.company}` : ''}
                            </option>
                          ))}
                        </Input>
                        {!form.branch && isSuperAdmin(user)
                          ? <small className="text-muted">Select a branch to view its customers.</small>
                          : !customerOptions.length && <small className="text-muted">No customers are available for this branch.</small>}
                      </FormGroup>
                    </Col>
                  )}
                  {form.visitType === 'CUSTOMER_CABIN' && (
                    <Col md="6">
                      <FormGroup>
                        <Label htmlFor="visitor-reason">Purpose of visit <span className="required-star">*</span></Label>
                        <Input
                          id="visitor-reason"
                          value={form.visitReason}
                          onChange={changeForm('visitReason')}
                          maxLength="500"
                          placeholder="For example, meeting with the customer"
                          required
                        />
                      </FormGroup>
                    </Col>
                  )}
                  <Col md="6">
                    <FormGroup>
                      <Label htmlFor="visitor-check-in">Visit date and time <span className="required-star">*</span></Label>
                      <Input id="visitor-check-in" type="datetime-local" value={form.checkInAt} onChange={changeForm('checkInAt')} required />
                    </FormGroup>
                  </Col>
                  <Col xs="12">
                    <FormGroup className="mb-0">
                      <Label htmlFor="visitor-notes">Notes</Label>
                      <Input id="visitor-notes" type="textarea" rows="3" value={form.notes} onChange={changeForm('notes')} maxLength="2000" placeholder="Optional visit details..." />
                    </FormGroup>
                  </Col>
                </Row>
                <div className="booking-actions visitor-entry-actions">
                  <Button type="button" color="light" onClick={() => router.push('/visitors')} disabled={saving}>Cancel</Button>
                  <Button type="submit" color="primary" className="btn-primary-custom" disabled={saving || (isApiEnabled && !branchOptions.length)}>
                    {saving ? <><Spinner size="sm" className="me-2" />Saving...</> : <><FiPlus className="me-2" />Save visitor</>}
                  </Button>
                </div>
              </Form>
            </CardBody>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="visitor-management">
      <div className="page-heading-row">
        <div>
          <div className="eyebrow">NANOSPACE / FRONT DESK</div>
          <h2>Visitors</h2>
          <p>Record and review visits to NanoSpace branches and customer cabins.</p>
        </div>
        <Button color="primary" className="quotation-new-button btn-primary-custom" onClick={() => router.push('/visitors/new')}>
          <FiPlus className="me-2" />New Visitor
        </Button>
      </div>
      <Card className="panel-card border-0 mt-4">
        <div className="panel-toolbar">
          <div>
            <h3>Visitor log</h3>
            <p>{filteredVisitors.length} {filteredVisitors.length === 1 ? 'visitor' : 'visitors'}</p>
          </div>
          <div className="visitor-table-tools">
            <div className="filter-select">
              <Input
                type="select"
                bsSize="sm"
                value={visitTypeFilter}
                onChange={(event) => setVisitTypeFilter(event.target.value)}
                aria-label="Filter visitors by visit purpose"
              >
                {ALL_VISIT_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </Input>
            </div>
            {isSuperAdmin(user) && (
              <div className="filter-select">
                <Input type="select" bsSize="sm" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} aria-label="Filter visitors by branch">
                  <option>All branches</option>
                  {branchOptions.map((branch) => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
                </Input>
              </div>
            )}
            <div className="visitor-search">
              <FiSearch size={15} />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} bsSize="sm" placeholder="Search visitors..." aria-label="Search visitors" />
            </div>
            <div className="visitor-date-filter">
              <div className="visitor-date-range-control">
                <FiCalendar className="visitor-date-range-icon" aria-hidden="true" />
                <DatePicker
                  id="visitor-date-range"
                  className="form-control form-control-sm visitor-date-range-input"
                  selectsRange
                  startDate={parseLocalDateValue(fromDate)}
                  endDate={parseLocalDateValue(toDate)}
                  onChange={(dates) => {
                    const [start, end] = dates;
                    setFromDate(getLocalDateValue(start));
                    setToDate(getLocalDateValue(end));
                  }}
                  dateFormat="MMM d, yyyy"
                  placeholderText="Select date range"
                  isClearable
                  showPopperArrow={false}
                  aria-label="Filter visitors by date range"
                />
              </div>
            </div>
            <Button
              color="light"
              className="btn-soft text-nowrap"
              onClick={exportVisitorsCsv}
              disabled={loading || !fromDate || !toDate || invalidDateRange || !filteredVisitors.length}
            >
              <FiDownload className="me-2" />Export CSV
            </Button>
          </div>
        </div>
        {invalidDateRange && (
          <div className="px-3 pt-2 small text-danger" role="alert">
            The start date must be on or before the end date.
          </div>
        )}
        {error && <Alert color="danger" className="m-3 mb-0" toggle={() => setError('')}>{error}</Alert>}
        {loading ? (
          <div className="text-center py-4"><Spinner size="sm" className="me-2" />Loading visitors...</div>
        ) : (
          <DataTable columns={columns} rows={filteredVisitors} rowKey="id" pageSize={10} emptyMessage="Create a visitor entry to see it listed here." itemLabel="visitors" searchable={false} />
        )}
      </Card>
    </div>
  );
}
