import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { Alert, Button, Col, Form, FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Row, Spinner } from 'reactstrap';
import { FiArrowLeft, FiEdit2, FiPlus, FiSearch, FiTrash2 } from 'react-icons/fi';
import ReactDataTable from 'react-data-table-component';
import { BRANCHES, customers as demoCustomers } from '../../data/mockData';
import { demoRecordsByPath } from '../../data/demoRecords';
import { inventory as demoInventory } from '../../data/inventory';
import { api, getApiCollection, getApiErrorMessage, getApiPayload, isApiEnabled, normalizeApiCustomer, normalizeInventoryItem } from '../../services/api';
import { createApiRecord } from '../../services/apiRecords';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { showError, showSuccess } from '../../utils/toast';
import CustomerQuickCreateModal from '../customers/CustomerQuickCreateModal';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(value) || 0);

const getDateInputValue = (date) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
};

const getCustomerId = (customer) => customer.id || customer._id || customer.customer_id || customer.email;
const getCustomerName = (customer) => customer.name || customer.full_name || customer.fullName || customer.customer_name || customer.email || 'Customer';
const getCustomerCompany = (customer) => customer.company || customer.company_name || customer.companyName || '';

function createInvoiceLine() {
  return { key: `invoice-item-${Date.now()}-${Math.random()}`, description: '', quantity: '1', rate: '' };
}

function getInvoiceBranchPrefix(branch) {
  const normalizedBranch = String(branch || '').toLowerCase();
  if (normalizedBranch.includes('kphb')) return 'KPHB';
  if (normalizedBranch.includes('nanakramguda') || normalizedBranch === 'nng') return 'NNG';
  if (normalizedBranch.includes('jubilee') || normalizedBranch === 'jbls') return 'JBLS';
  if (normalizedBranch.includes('kokapet') || normalizedBranch === 'kkp') return 'KKP';
  return normalizedBranch.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase() || 'INV';
}

function getInitialInvoiceBranch(user) {
  const isSuperAdmin = String(user.role || '').toLowerCase() === 'super_admin';
  const userBranch = String(user.branch || '').trim();
  const matchedBranch = BRANCHES.find((branch) => branch.toLowerCase() === userBranch.toLowerCase());
  if (matchedBranch) return matchedBranch;
  return isSuperAdmin ? 'Nanakramguda' : userBranch || BRANCHES[0];
}

function getLocalInvoiceNumber(branch) {
  const prefix = getInvoiceBranchPrefix(branch);
  const savedInvoices = readDemoJson('nanospace-records:/finance');
  const invoices = Array.isArray(savedInvoices) && savedInvoices.length
    ? savedInvoices
    : demoRecordsByPath['/finance'];
  const sequencePattern = new RegExp(`^${prefix}-INV-(\\d+)$`, 'i');
  const latest = (Array.isArray(invoices) ? invoices : []).reduce((max, invoice) => {
    const number = invoice.invoice_number || invoice.id || invoice._recordId || '';
    const match = String(number).match(sequencePattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-INV-${String(latest + 1).padStart(2, '0')}`;
}

export default function InvoiceBuilder({ user, invoiceId = '' }) {
  const dataChangeVersion = useDataChangeVersion();
  const router = useRouter();
  const isSuperAdmin = String(user.role || '').toLowerCase() === 'super_admin';
  const canCreateCustomers = ['super_admin', 'branch_admin', 'reception_admin'].includes(String(user.role || '').toLowerCase());
  const [customers, setCustomers] = useState(() => isApiEnabled
    ? []
    : demoCustomers.map((customer) => ({ ...customer, id: getCustomerId(customer) })));
  const [apiBranches, setApiBranches] = useState([]);
  const [customerQuickCreateOpen, setCustomerQuickCreateOpen] = useState(false);
  const [customersLoading, setCustomersLoading] = useState(isApiEnabled);
  const [saving, setSaving] = useState(false);
  const [loadedInvoiceId, setLoadedInvoiceId] = useState('');
  const [failedInvoiceId, setFailedInvoiceId] = useState('');
  const [existingPaidAmount, setExistingPaidAmount] = useState(0);
  const [notice, setNotice] = useState(null);
  const [invoiceNumber, setInvoiceNumber] = useState(() => isApiEnabled
    ? ''
    : `${getInvoiceBranchPrefix(getInitialInvoiceBranch(user))}-INV-01`);
  const [errors, setErrors] = useState({});
  const [items, setItems] = useState([createInvoiceLine()]);
  const [inventoryItems, setInventoryItems] = useState(() => isApiEnabled
    ? []
    : demoInventory.map(normalizeInventoryItem).filter((item) => item?.status === 'Active'));
  const [inventorySearch, setInventorySearch] = useState('');
  const [pendingProducts, setPendingProducts] = useState([]);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [multipleSelect, setMultipleSelect] = useState(true);
  const [inventorySort, setInventorySort] = useState('id');
  const [activeInvoiceItemKey, setActiveInvoiceItemKey] = useState(null);
  const [paymentMode, setPaymentMode] = useState('unpaid');
  const [taxMode, setTaxMode] = useState('CGST_SGST');
  const [taxRate, setTaxRate] = useState('18');
  const [form, setForm] = useState(() => {
    const today = new Date();
    const due = new Date(today);
    due.setDate(due.getDate() + 7);
    return {
      customerId: '',
      date: getDateInputValue(today),
      dueDate: getDateInputValue(due),
      paymentTerms: 'Due on Receipt',
      branch: getInitialInvoiceBranch(user),
      notes: '',
    };
  });
  const isEditing = Boolean(invoiceId);
  const invoiceLoading = isEditing && loadedInvoiceId !== invoiceId;
  const invoiceLoadFailed = isEditing && failedInvoiceId === invoiceId;

  const branchOptions = isSuperAdmin
    ? (apiBranches.length ? apiBranches : BRANCHES)
    : [getInitialInvoiceBranch(user)];
  const selectedCustomer = customers.find((customer) => String(getCustomerId(customer)) === String(form.customerId));
  const subtotal = useMemo(() => Number(items.reduce((sum, item) =>
    sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0), 0).toFixed(2)), [items]);
  const parsedTaxRate = Number(taxRate);
  const tax = Number((subtotal * (Number.isFinite(parsedTaxRate) ? parsedTaxRate : 0) / 100).toFixed(2));
  const cgst = Number((tax / 2).toFixed(2));
  const sgst = Number((tax - cgst).toFixed(2));
  const total = Number((subtotal + tax).toFixed(2));
  const paidAmount = paymentMode === 'paid'
    ? total
    : paymentMode === 'partial'
      ? Math.min(existingPaidAmount, total)
      : 0;
  const filteredInventory = inventoryItems.filter((item) =>
    item.status === 'Active'
    && `${item.name || ''} ${item.id} ${item.description || ''}`.toLowerCase().includes(inventorySearch.toLowerCase())
  );
  const sortedInventory = [...filteredInventory].sort((first, second) => {
    if (inventorySort === 'name') return String(first.name || '').localeCompare(String(second.name || ''));
    if (inventorySort === 'rate') return Number(first.rate) - Number(second.rate);
    return String(first.id).localeCompare(String(second.id));
  });

  useEffect(() => {
    let active = true;
    if (invoiceId) return undefined;
    if (!isApiEnabled) {
      Promise.resolve().then(() => {
        if (active) setInvoiceNumber(getLocalInvoiceNumber(form.branch));
      });
      return () => { active = false; };
    }

    api.invoices.nextNumber({ branch: form.branch })
      .then((response) => {
        if (active) {
          const number = response?.data?.invoiceNumber || response?.invoiceNumber;
          if (number) setInvoiceNumber(number);
        }
      })
      .catch((error) => {
        console.error('Could not load the next invoice number:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Invoice number could not be generated for this branch.') });
      });

    return () => { active = false; };
  }, [dataChangeVersion, form.branch, invoiceId]);

  useEffect(() => {
    if (!invoiceId || !router.isReady) return undefined;
    let active = true;
    const loadInvoice = async () => {
      try {
        let invoice;
        if (isApiEnabled) {
          invoice = getApiPayload(await api.invoices.detail(invoiceId));
        } else {
          const storedInvoices = readDemoJson('nanospace-records:/finance');
          const localInvoices = Array.isArray(storedInvoices) && storedInvoices.length
            ? storedInvoices
            : demoRecordsByPath['/finance'];
          invoice = localInvoices.find((item) =>
            [item._recordId, item._id, item.id, item.invoice_number]
              .some((value) => String(value || '') === String(invoiceId))
          );
          if (!invoice) throw new Error('The saved invoice could not be found in this browser.');
        }
        if (!invoice) throw new Error('Invoice details were not returned.');
        if (!active) return;
        setFailedInvoiceId('');

        const invoiceItems = Array.isArray(invoice.items) ? invoice.items : [];
        const rawNotes = String(invoice.notes || '');
        const paymentTermsMatch = rawNotes.match(/^Payment terms:\s*(.+?)(?:\r?\n\r?\n|$)/i);
        const notes = paymentTermsMatch
          ? rawNotes.slice(paymentTermsMatch[0].length).trim()
          : rawNotes;
        const branch = invoice.branch_name || invoice.branch || form.branch;
        const paid = Number(invoice.paid_amount ?? invoice.paidAmount ?? 0) || 0;
        const totalAmount = Number(invoice.total_amount ?? invoice.totalAmount ?? 0) || 0;
        const matchingCustomer = customers.find((customer) =>
          String(getCustomerId(customer)) === String(invoice.customer_id || invoice.customerId || '') ||
          getCustomerName(customer).toLowerCase() === String(invoice.customer_name || invoice.customer || '').toLowerCase()
        );

        setInvoiceNumber(invoice.invoice_number || invoice.id || invoiceId);
        setExistingPaidAmount(paid);
        setPaymentMode(paid >= totalAmount && totalAmount > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid');
        setTaxMode('CGST_SGST');
        setTaxRate(String(invoice.tax_rate ?? (Number(invoice.subtotal) > 0
          ? Number((Number(invoice.tax_amount || 0) / Number(invoice.subtotal) * 100).toFixed(2))
          : 18)));
        setForm({
          customerId: String(invoice.customer_id || invoice.customerId || invoice.customer?.id || getCustomerId(matchingCustomer) || ''),
          date: String(invoice.date || invoice.issue_date || '').slice(0, 10),
          dueDate: String(invoice.due_date || invoice.dueDate || '').slice(0, 10),
          paymentTerms: paymentTermsMatch?.[1]?.trim() || 'Due on Receipt',
          branch,
          notes,
        });
        setItems(invoiceItems.length
          ? invoiceItems.map((item, index) => ({
            key: `invoice-item-${invoiceId}-${index}`,
            productId: item.inventoryItemId || item.inventory_item_id || item.productId || '',
            name: item.name || item.description || '',
            description: item.description || '',
            quantity: String(item.quantity ?? 1),
            rate: String(item.unitRate ?? item.unit_rate ?? item.rate ?? ''),
            taxPercent: Number(item.taxPercent ?? item.tax_percent ?? 0),
          }))
          : [{
            ...createInvoiceLine(),
            name: 'Invoice items',
            rate: String(totalAmount),
          }]);
      } catch (error) {
        console.error('Could not load invoice for editing:', error);
        if (active) {
          setFailedInvoiceId(invoiceId);
          setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Invoice could not be loaded for editing.') });
        }
      } finally {
        if (active) setLoadedInvoiceId(invoiceId);
      }
    };
    loadInvoice();
    return () => { active = false; };
  }, [customers, form.branch, invoiceId, router.isReady]);

  useEffect(() => {
    let active = true;
    if (!isApiEnabled) return undefined;

    api.customers.list()
      .then((response) => {
        if (active) {
          const loadedCustomers = getApiCollection(response).map(normalizeApiCustomer);
          setCustomers((current) => [
            ...current.filter((item) => !loadedCustomers.some((loaded) =>
              String(getCustomerId(loaded)) === String(getCustomerId(item))
            )),
            ...loadedCustomers,
          ]);
        }
      })
      .catch((error) => {
        console.error('Could not load invoice customers:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Customers could not be loaded for the invoice.') });
      })
      .finally(() => { if (active) setCustomersLoading(false); });

    return () => { active = false; };
  }, [dataChangeVersion]);

  useEffect(() => {
    if (!isApiEnabled || !isSuperAdmin) return undefined;
    let active = true;
    api.branches.list()
      .then((response) => {
        const branches = getApiCollection(response).filter((branch) =>
          branch.is_active !== false && branch.isActive !== false
        );
        const names = branches.map((branch) => branch.name || branch.branchName || branch.branch_name).filter(Boolean);
        if (!active) return;
        setApiBranches(names);
        setForm((current) => names.some((name) => name.toLowerCase() === current.branch.toLowerCase())
          ? current
          : { ...current, branch: names[0] || current.branch });
      })
      .catch((error) => {
        console.error('Could not load active invoice branches:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Branches could not be loaded for the invoice.') });
      });
    return () => { active = false; };
  }, [dataChangeVersion, isSuperAdmin]);

  useEffect(() => {
    let active = true;
    if (!isApiEnabled) return undefined;

    api.branches.list()
      .then(async (branchResponse) => {
        const branchRecord = getApiCollection(branchResponse).find((item) =>
          String(item.name || item.branchName || item.branch_name || '').toLowerCase() === form.branch.toLowerCase()
        );
        if (!branchRecord) throw new Error(`Branch "${form.branch}" could not be found.`);
        return api.inventory.list({ branchId: branchRecord.id || branchRecord._id });
      })
      .then((response) => {
        if (active) {
          setInventoryItems(getApiCollection(response)
            .map(normalizeInventoryItem)
            .filter((item) => item?.status === 'Active'));
        }
      })
      .catch((error) => {
        console.error('Could not load invoice inventory:', error);
        if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Products could not be loaded for the invoice.') });
      });

    return () => { active = false; };
  }, [dataChangeVersion, form.branch]);

  const updateForm = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === 'branch') {
      setItems([createInvoiceLine()]);
      setPendingProducts([]);
      setActiveInvoiceItemKey(null);
    }
    if (errors[key]) setErrors((current) => ({ ...current, [key]: null }));
  };

  const updateItem = (key, field, value) => {
    setItems((current) => current.map((item) => item.key === key ? { ...item, [field]: value } : item));
    if (errors.item || errors.quantity || errors.rate) {
      setErrors((current) => ({ ...current, item: null, quantity: null, rate: null }));
    }
  };

  const openProductPicker = (item) => {
    setActiveInvoiceItemKey(item.key);
    setPendingProducts(item.productId
      ? inventoryItems.filter((product) => String(product.id) === String(item.productId))
      : []);
    setInventorySearch('');
    setProductPickerOpen(true);
  };

  const addSelectedProducts = () => {
    if (!pendingProducts.length) return;
    const selectedLines = pendingProducts.map((product, index) => ({
      key: index === 0 ? activeInvoiceItemKey : createInvoiceLine().key,
      productId: product.id,
      name: product.name || product.description || '',
      description: product.description || '',
      quantity: '1',
      rate: String(product.rate),
      taxPercent: Number(product.taxPercent) || 0,
    }));
    setItems((current) => {
      const targetIndex = current.findIndex((item) => item.key === activeInvoiceItemKey);
      if (targetIndex < 0) return current;

      const target = current[targetIndex];
      selectedLines[0].quantity = target.quantity;
      if (String(selectedLines[0].productId) === String(target.productId)) {
        selectedLines[0].name = target.name;
        selectedLines[0].description = target.description;
        selectedLines[0].rate = target.rate;
      }
      const next = [...current];
      next.splice(targetIndex, 1, ...selectedLines);
      return next;
    });
    setErrors((current) => ({ ...current, item: null, quantity: null, rate: null }));
    setProductPickerOpen(false);
  };

  const saveInvoice = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!selectedCustomer) nextErrors.customerId = 'Select a customer for this invoice.';
    if (!form.date) nextErrors.date = 'Enter the invoice date.';
    if (!form.dueDate) nextErrors.dueDate = 'Enter the due date.';
    if (form.date && form.dueDate && form.dueDate < form.date) nextErrors.dueDate = 'Due date cannot be before the invoice date.';
    if (!isEditing && items.some((item) => !item.productId)) nextErrors.item = 'Select a product for every invoice line.';
    if (items.some((item) => !String(item.name || '').trim())) nextErrors.item = 'Enter a product name for every invoice line.';
    if (items.some((item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0)) nextErrors.quantity = 'Enter a quantity greater than zero for every item.';
    if (items.some((item) => item.rate === '' || !Number.isFinite(Number(item.rate)) || Number(item.rate) < 0)) nextErrors.rate = 'Enter a valid non-negative unit price for every item.';
    if (!Number.isFinite(parsedTaxRate) || parsedTaxRate < 0 || parsedTaxRate > 100) nextErrors.taxRate = 'Enter a GST rate between 0 and 100%.';
    if (total <= 0) nextErrors.item = 'Invoice total must be greater than zero.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    setSaving(true);

    const notes = [
      `Payment terms: ${form.paymentTerms}`,
      form.notes.trim(),
    ].filter(Boolean).join('\n\n');
    const record = {
      customerId: getCustomerId(selectedCustomer),
      customer: getCustomerName(selectedCustomer),
      branch: form.branch,
      date: form.date,
      dueDate: form.dueDate,
      subtotal,
      taxAmount: tax,
      taxRate: parsedTaxRate,
      taxMode,
      totalAmount: total,
      paidAmount,
      status: paidAmount >= total ? 'PAID' : 'PENDING',
      items: items.filter((item) => item.productId).map((item) => ({
        inventoryItemId: item.productId,
        quantity: Number(item.quantity),
        name: item.name.trim(),
        description: item.description,
        unitRate: Number(item.rate),
        taxPercent: parsedTaxRate,
      })),
      notes,
    };

    try {
      let createdInvoice;
      if (isApiEnabled && isEditing) {
        createdInvoice = getApiPayload(await api.invoices.update(invoiceId, record));
      } else if (isApiEnabled) {
        createdInvoice = await createApiRecord('/finance', record);
      } else if (isEditing) {
        const storedInvoices = readDemoJson('nanospace-records:/finance');
        const currentInvoices = Array.isArray(storedInvoices) && storedInvoices.length
          ? storedInvoices
          : demoRecordsByPath['/finance'];
        const existingInvoice = currentInvoices.find((invoice) =>
          [invoice._recordId, invoice._id, invoice.id, invoice.invoice_number]
            .some((value) => String(value || '') === String(invoiceId))
        );
        if (!existingInvoice) throw new Error('The saved invoice could not be found in this browser.');
        createdInvoice = {
          ...existingInvoice,
          ...record,
          id: existingInvoice.id || existingInvoice.invoice_number || invoiceId,
          invoice_number: existingInvoice.invoice_number || existingInvoice.id || invoiceId,
          _recordId: existingInvoice._recordId || existingInvoice.id || invoiceId,
          date: record.date,
          issue_date: record.date,
          due_date: record.dueDate,
          total_amount: total,
          subtotal,
          tax_amount: tax,
          tax_rate: record.taxRate,
          tax_mode: taxMode,
          paid_amount: paidAmount,
          customer_name: record.customer,
          amount: money(total),
        };
        writeDemoJson('nanospace-records:/finance', currentInvoices.map((invoice) =>
          [invoice._recordId, invoice._id, invoice.id, invoice.invoice_number]
            .some((value) => String(value || '') === String(invoiceId))
            ? createdInvoice
            : invoice
        ));
      } else {
        const invoiceNumber = getLocalInvoiceNumber(form.branch);
        setInvoiceNumber(invoiceNumber);
        const localInvoice = {
          ...record,
          id: invoiceNumber,
          invoice_number: invoiceNumber,
          _recordId: invoiceNumber,
          date: record.date,
          due_date: record.dueDate,
          total_amount: total,
          paid_amount: paidAmount,
          customer_name: record.customer,
          amount: money(total),
        };
        const storedInvoices = readDemoJson('nanospace-records:/finance');
        const currentInvoices = Array.isArray(storedInvoices) && storedInvoices.length
          ? storedInvoices
          : demoRecordsByPath['/finance'];
        writeDemoJson('nanospace-records:/finance', [localInvoice, ...currentInvoices]);
        createdInvoice = localInvoice;
      }

      const assignedNumber = createdInvoice?.invoice_number || createdInvoice?.id || invoiceNumber;
      showSuccess(`Invoice ${assignedNumber} ${isEditing ? 'updated' : 'created'} successfully.`);
      await router.push('/finance');
    } catch (error) {
      console.error(`Could not ${isEditing ? 'update' : 'create'} invoice:`, error);
      const message = getApiErrorMessage(error, `Invoice could not be ${isEditing ? 'updated' : 'created'}.`);
      setNotice({ color: 'danger', text: message });
      showError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="quotation-builder invoice-builder">
      <div className="quote-editor-header">
        <div className="quote-editor-title">
          <Button color="light" className="quotation-back-button" onClick={() => router.push('/finance')} aria-label="Back to invoices">
            <FiArrowLeft />
          </Button>
          <div><h2>{isEditing ? 'Edit Invoice' : 'Create Invoice'}</h2><span>{isEditing ? 'Update the saved invoice details' : 'Prepare an invoice for your customer'}</span></div>
        </div>
        <span className="quote-editor-section-label">Invoice Entry</span>
      </div>

      {notice && <Alert color={notice.color} toggle={() => setNotice(null)}>{notice.text}</Alert>}
      {invoiceLoading && <div className="text-center py-4"><Spinner color="primary" /> Loading invoice...</div>}

      {!invoiceLoading && !invoiceLoadFailed && <Form onSubmit={saveInvoice} noValidate>
        <div className="quote-editor">
          <section className="quote-info-panel">
            <Row className="g-2">
              <Col md="6" xl="4">
                <FormGroup>
                  <Label for="invoice-route-customer">Customer <span className="text-danger">*</span></Label>
                  <Input
                    id="invoice-route-customer"
                    type="select"
                    value={form.customerId}
                    invalid={Boolean(errors.customerId)}
                    disabled={customersLoading}
                    onChange={(event) => updateForm('customerId', event.target.value)}
                  >
                    <option value="">{customersLoading ? 'Loading customers...' : 'Choose a customer...'}</option>
                    {customers.map((customer) => (
                      <option key={getCustomerId(customer)} value={getCustomerId(customer)}>
                        {getCustomerName(customer)}{getCustomerCompany(customer) ? ` — ${getCustomerCompany(customer)}` : ''}
                        {isSuperAdmin && customer.branch ? ` · Home: ${customer.branch}` : ''}
                      </option>
                    ))}
                  </Input>
                  {canCreateCustomers && (
                    <Button
                      type="button"
                      size="sm"
                      className="customer-quick-add-button"
                      disabled={customersLoading}
                      onClick={() => setCustomerQuickCreateOpen(true)}
                    >
                      <FiPlus className="customer-quick-add-button-icon" />Add customer
                    </Button>
                  )}
                  {errors.customerId && <FormFeedback>{errors.customerId}</FormFeedback>}
                </FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup><Label for="invoice-route-number">Invoice #</Label><Input id="invoice-route-number" value={invoiceNumber || 'Generating...'} readOnly /></FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup>
                  <Label for="invoice-route-date">Invoice date</Label>
                  <Input id="invoice-route-date" type="date" value={form.date} invalid={Boolean(errors.date)} onChange={(event) => updateForm('date', event.target.value)} />
                  {errors.date && <FormFeedback>{errors.date}</FormFeedback>}
                </FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup>
                  <Label for="invoice-route-due-date">Due date</Label>
                  <Input id="invoice-route-due-date" type="date" value={form.dueDate} invalid={Boolean(errors.dueDate)} onChange={(event) => updateForm('dueDate', event.target.value)} />
                  {errors.dueDate && <FormFeedback>{errors.dueDate}</FormFeedback>}
                </FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup><Label>Salesperson</Label><Input value={user.name || user.fullName || user.email || 'NanoSpace team'} readOnly /></FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup>
                  <Label for="invoice-route-branch">Branch</Label>
                  <Input id="invoice-route-branch" type="select" value={form.branch} disabled={!isSuperAdmin} onChange={(event) => updateForm('branch', event.target.value)}>
                    {branchOptions.map((branch) => <option key={branch}>{branch}</option>)}
                  </Input>
                </FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup><Label>Currency</Label><Input value="INR (₹)" readOnly /></FormGroup>
              </Col>
              <Col md="3" xl="2">
                <FormGroup>
                  <Label for="invoice-route-terms">Payment terms</Label>
                  <Input id="invoice-route-terms" type="select" value={form.paymentTerms} onChange={(event) => updateForm('paymentTerms', event.target.value)}>
                    {['Due on Receipt', 'Cash', 'Net 15', 'Net 30', 'Net 45', 'Net 60'].map((term) => <option key={term}>{term}</option>)}
                  </Input>
                </FormGroup>
              </Col>
              <Col xs="12">
                <FormGroup className="mb-1">
                  <Label for="invoice-route-notes">Notes</Label>
                  <Input id="invoice-route-notes" type="textarea" rows="2" value={form.notes} placeholder="Optional notes for your customer..." onChange={(event) => updateForm('notes', event.target.value)} />
                </FormGroup>
              </Col>
            </Row>
          </section>

          <section className="quote-lines-section">
            <div className="quote-entry-lines">
              <div className="table-responsive">
                <table className="table align-middle mb-0">
                  <colgroup>
                    <col className="quote-col-number" />
                    <col className="quote-col-product" />
                    <col className="quote-col-quantity" />
                    <col className="quote-col-price" />
                    <col className="quote-col-total" />
                    <col className="quote-col-action" />
                  </colgroup>
                  <thead>
                    <tr><th>#</th><th>Product / description</th><th className="text-center">Quantity</th><th className="text-end">Unit price</th><th className="text-end">Line total</th><th aria-label="Actions" /></tr>
                  </thead>
                  <tbody>
                    {items.map((item, index) => (
                      <tr key={item.key}>
                        <td>{index + 1}</td>
                        <td>
                          <Input
                            value={item.name || ''}
                            maxLength="180"
                            invalid={Boolean(errors.item)}
                            placeholder="Select a product"
                            aria-label={`Product name for invoice item ${index + 1}`}
                            onChange={(event) => updateItem(item.key, 'name', event.target.value)}
                          />
                          {item.description && item.description !== item.name && <small className="d-block text-muted mt-1">{item.description}</small>}
                          <Button type="button" color="light" className="quote-add-line invoice-select-product" onClick={() => openProductPicker(item)}>
                            <FiPlus /> {item.productId ? 'Change product' : 'Select product'}
                          </Button>
                        </td>
                        <td className="text-center">
                          <Input type="number" min="0.01" step="any" value={item.quantity} invalid={Boolean(errors.quantity)} aria-label={`Quantity for invoice item ${index + 1}`} onChange={(event) => updateItem(item.key, 'quantity', event.target.value)} />
                        </td>
                        <td className="text-end">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.rate}
                            invalid={Boolean(errors.rate)}
                            aria-label={`Unit price for invoice item ${index + 1}`}
                            onChange={(event) => updateItem(item.key, 'rate', event.target.value)}
                          />
                        </td>
                        <td className="text-end"><strong>{money((Number(item.quantity) || 0) * (Number(item.rate) || 0))}</strong></td>
                        <td>
                          <Button type="button" color="link" className="quote-entry-remove" aria-label={`Remove invoice item ${index + 1}`} disabled={items.length === 1} onClick={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}>
                            <FiTrash2 />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <Button color="light" className="quote-add-line" type="button" onClick={() => {
              const newLine = createInvoiceLine();
              setItems((current) => [...current, newLine]);
            }}>
              <FiPlus /> Add line
            </Button>
            {(errors.item || errors.quantity) && <div className="invoice-builder-error">{errors.item || errors.quantity}</div>}
          </section>

          <section className="quote-bottom-panel">
            <div className="quote-terms-fields invoice-builder-payment">
              <fieldset className="invoice-payment-status">
                <legend>Payment status</legend>
                {[
                  ['unpaid', 'Unpaid'],
                  ['paid', 'Paid'],
                  ...(isEditing && existingPaidAmount > 0 && existingPaidAmount < total
                    ? [['partial', 'Keep existing payment']]
                    : []),
                ].map(([value, label]) => (
                  <label key={value} className={paymentMode === value ? 'is-selected' : ''}>
                    <Input
                      type="radio"
                      name="invoice-payment-status"
                      value={value}
                      checked={paymentMode === value}
                      onChange={() => setPaymentMode(value)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="quote-tax-settings">
                <FormGroup>
                  <Label for="invoice-builder-tax-mode">Tax treatment</Label>
                  <Input
                    id="invoice-builder-tax-mode"
                    type="select"
                    value={taxMode}
                    onChange={(event) => setTaxMode(event.target.value)}
                  >
                    <option value="CGST_SGST">Intra-state: CGST + SGST</option>
                  </Input>
                </FormGroup>
                <FormGroup>
                  <Label for="invoice-builder-tax-rate">GST rate (%)</Label>
                  <Input
                    id="invoice-builder-tax-rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={taxRate}
                    invalid={Boolean(errors.taxRate)}
                    onChange={(event) => {
                      setTaxRate(event.target.value);
                      if (errors.taxRate) setErrors((current) => ({ ...current, taxRate: null }));
                    }}
                  />
                  {errors.taxRate && <FormFeedback>{errors.taxRate}</FormFeedback>}
                </FormGroup>
              </div>
              {selectedCustomer && <div className="invoice-builder-customer-note"><strong>{getCustomerName(selectedCustomer)}</strong><span>{[getCustomerCompany(selectedCustomer), selectedCustomer.email, selectedCustomer.phone].filter(Boolean).join(' · ')}</span></div>}
            </div>
            <div className="quote-total-panel">
              <div><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
              <div><span>CGST ({(parsedTaxRate || 0) / 2}%)</span><strong>{money(cgst)}</strong></div>
              <div><span>SGST ({(parsedTaxRate || 0) / 2}%)</span><strong>{money(sgst)}</strong></div>
              <div className="quote-total-grand"><span>Total</span><strong>{money(total)}</strong></div>
              <div><span>Payment received</span><strong>{money(paidAmount)}</strong></div>
              <div><span>Balance due</span><strong>{money(Math.max(0, total - paidAmount))}</strong></div>
            </div>
          </section>

          <footer className="quote-action-footer">
            <Button color="light" type="button" onClick={() => router.push('/finance')}>Cancel</Button>
            <Button color="primary" className="btn-primary-custom" type="submit" disabled={saving || customersLoading}>
              {saving
                ? <><Spinner size="sm" /> {isEditing ? 'Updating invoice...' : 'Creating invoice...'}</>
                : isEditing
                  ? <><FiEdit2 /> Update invoice</>
                  : <><FiPlus /> Create invoice</>}
            </Button>
          </footer>
        </div>
      </Form>}
      <CustomerQuickCreateModal
        key={`${customerQuickCreateOpen}-${form.branch}`}
        isOpen={customerQuickCreateOpen}
        onClose={() => setCustomerQuickCreateOpen(false)}
        user={user}
        branch={form.branch}
        onCreated={(customer) => {
          setCustomers((current) => [customer, ...current.filter((item) =>
            String(getCustomerId(item)) !== String(getCustomerId(customer))
          )]);
          updateForm('customerId', String(getCustomerId(customer)));
        }}
      />
      <Modal
        isOpen={productPickerOpen}
        toggle={() => setProductPickerOpen(false)}
        centered
        size="xl"
        className="quotation-product-picker"
      >
        <ModalHeader toggle={() => setProductPickerOpen(false)}>
          <div className="product-picker-heading">
            <strong>Select product</strong>
            <a href="/inventory" target="_blank" rel="noreferrer" className="product-picker-create">
              <FiPlus /> Create new item
            </a>
            <label className="product-picker-multiple">
              <Input
                type="checkbox"
                checked={multipleSelect}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setMultipleSelect(enabled);
                  if (!enabled) setPendingProducts((current) => current.slice(0, 1));
                }}
              />
              Multiple select
            </label>
          </div>
          <span className="product-picker-shortcuts">Select products, then confirm to add them to the invoice.</span>
        </ModalHeader>
        <ModalBody>
          <div className="product-picker-table">
            <ReactDataTable
              className="product-picker-react-table"
              keyField="id"
              columns={[
              { name: 'Product code', selector: (product) => product.id, sortable: true, width: '150px' },
              {
                name: 'Product name',
                selector: (product) => product.name || product.description || 'Product',
                sortable: true,
                grow: 2,
                cell: (product) => (
                  <div className="product-picker-react-name">
                    <strong>{product.name || product.description || 'Product'}</strong>
                    <small>{product.description || product.unit}</small>
                  </div>
                ),
              },
              {
                name: 'Available qty',
                selector: (product) => product.quantity ?? product.availableQuantity ?? product.available_quantity ?? product.stock ?? '',
                cell: (product) => {
                  const available = product.quantity ?? product.availableQuantity ?? product.available_quantity ?? product.stock;
                  return available == null ? '—' : `${available} ${product.unit || ''}`;
                },
                width: '140px',
              },
              {
                name: 'Average',
                selector: (product) => Number(product.averageRate ?? product.average_rate ?? product.averagePrice ?? product.average_price ?? product.costPrice ?? product.cost_price) || 0,
                cell: (product) => {
                  const average = product.averageRate ?? product.average_rate ?? product.averagePrice ?? product.average_price ?? product.costPrice ?? product.cost_price;
                  return average == null ? '—' : money(average);
                },
                width: '120px',
              },
              { name: 'Selling price', selector: (product) => Number(product.rate) || 0, cell: (product) => money(product.rate), width: '135px' },
              ]}
              data={sortedInventory}
              selectableRows
              selectableRowsSingle={!multipleSelect}
              selectableRowsHighlight
              selectableRowSelected={(product) => pendingProducts.some((item) => String(item.id) === String(product.id))}
              onSelectedRowsChange={({ selectedRows }) => {
                if (!multipleSelect) {
                  setPendingProducts(selectedRows);
                  return;
                }
                const visibleIds = new Set(sortedInventory.map((product) => String(product.id)));
                setPendingProducts((current) => Array.from(new Map([
                  ...current.filter((product) => !visibleIds.has(String(product.id))),
                  ...selectedRows,
                ].map((product) => [String(product.id), product])).values()));
              }}
              noDataComponent={inventoryItems.length ? 'No active products match your search.' : 'No active products are available.'}
              dense
              highlightOnHover
              customStyles={{
                tableWrapper: { style: { overflow: 'visible' } },
                headRow: { style: { minHeight: '38px', borderBottomWidth: '1px', backgroundColor: '#f5f7fa' } },
                headCells: { style: { padding: '7px 8px', color: '#5e6d82', fontSize: '0.64rem', fontWeight: 750, textTransform: 'uppercase' } },
                rows: { style: { minHeight: '48px', fontSize: '0.72rem' } },
                cells: { style: { padding: '5px 8px', color: '#283950' } },
                noData: { style: { minHeight: '100px', color: '#728198', fontSize: '0.75rem' } },
              }}
            />
          </div>
        </ModalBody>
        <ModalFooter>
          <div className="product-picker-find">
            <Label for="invoice-product-picker-search">Find</Label>
            <div className="product-picker-search">
              <FiSearch aria-hidden="true" />
              <Input
                id="invoice-product-picker-search"
                autoFocus
                value={inventorySearch}
                onChange={(event) => setInventorySearch(event.target.value)}
                placeholder="Search products..."
              />
            </div>
          </div>
          <div className="product-picker-footer-actions">
            <label htmlFor="invoice-product-picker-sort">Sort by</label>
            <Input id="invoice-product-picker-sort" type="select" value={inventorySort} onChange={(event) => setInventorySort(event.target.value)}>
              <option value="id">Product code</option>
              <option value="name">Product name</option>
              <option value="rate">Selling price</option>
            </Input>
            <span className="product-picker-count">{pendingProducts.length} selected</span>
            <Button type="button" color="primary" className="btn-primary-custom" onClick={addSelectedProducts} disabled={!pendingProducts.length}>OK</Button>
            <Button type="button" color="light" onClick={() => setProductPickerOpen(false)}>Cancel</Button>
          </div>
        </ModalFooter>
      </Modal>
    </div>
  );
}
