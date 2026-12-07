import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useDispatch, useSelector } from 'react-redux';
import { Alert, Badge, Button, Card, Col, Form, FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Row, Spinner } from 'reactstrap';
import { FiPlus, FiDownload, FiFilter, FiSearch, FiFileText, FiCheckCircle, FiClock, FiUsers, FiEdit2, FiTrash2, FiMessageCircle, FiCalendar, FiEye, FiCreditCard, FiPrinter, FiMail } from 'react-icons/fi';
import DataTable, { StatusBadge } from '../shared/DataTable';
import DeleteConfirmModal from '../shared/DeleteConfirmModal';
import DocumentPreviewModal from '../shared/DocumentPreviewModal';
import { showSuccess, showError } from '../../utils/toast';
import StatMetricCard from '../shared/StatMetricCard';
import { customers, BRANCHES } from '../../data/mockData';
import { demoRecordsByPath } from '../../data/demoRecords';
import { removeBooking, updateBooking } from '../../store/slices/workspaceSlice';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { getPaymentReminderUrl } from '../../utils/paymentReminders';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled } from '../../services/api';
import { createApiRecord, getApiRecords, removeApiRecord, updateApiRecord } from '../../services/apiRecords';
import ExistingBookingModal from '../bookings/ExistingBookingModal';
import CustomerQuickCreateModal from '../customers/CustomerQuickCreateModal';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';
const formatBookingDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};
const formatInvoiceMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(String(value ?? 0).replace(/[^\d.-]/g, '')) || 0);
const complaintCustomerName = (customer) =>
  customer.full_name || customer.fullName || customer.name || customer.customer_name || customer.email || 'Customer';
const complaintCustomerId = (customer) => customer.id || customer._id || customer.customer_id;
const getInvoicePaymentStatus = (invoice) => {
  const total = Number(invoice.total_amount ?? String(invoice.amount ?? 0).replace(/[^\d.-]/g, '')) || 0;
  const paid = Number(invoice.paid_amount ?? invoice.paidAmount ?? 0) || 0;
  if (total > 0 && paid >= total) return 'Paid';
  if (paid > 0) return 'Partially paid';
  if (invoice.due_date && new Date(`${String(invoice.due_date).slice(0, 10)}T23:59:59`) < new Date()) return 'Overdue';
  return 'Not paid';
};
const formatWorkspaceType = (value) => {
  const type = String(value || '').toUpperCase();
  if (type.includes('PRIVATE') || type.includes('CABIN')) return 'Private cabin';
  if (type.includes('CONFERENCE') || type.includes('MEETING') || type.includes('BOARDROOM')) return 'Conference / meeting room';
  if (type.includes('DEDICATED')) return 'Dedicated desk';
  if (type.includes('HOT')) return 'Hot desk';
  if (type.includes('OPEN')) return 'Open workspace';
  return type ? type.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—';
};
const customerMembershipOptions = ['Hot Desk', 'Dedicated Desk', 'Dedicated Member', 'Private Cabin', 'Private Office'];
const customerGstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i;
const customerPhonePattern = /^\d{7,15}$/;
const dataByPath = {
  '/quotations': { title: 'Quotations', desc: 'Create, share and track workspace proposals.', action: 'Create quotation', cols: [{key:'id',label:'Quote ID'},{key:'customer',label:'Customer'},{key:'branch',label:'Branch'},{key:'date',label:'Created date'},{key:'amount',label:'Amount'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/bookings': { title: 'Bookings', desc: 'Manage online and walk-in workspace bookings.', action: 'New booking', cols: [{key:'id',label:'Booking ID'},{key:'customer',label:'Customer'},{key:'company_name',label:'Company',form:false},{key:'customer_email',label:'Email',form:false},{key:'branch',label:'Branch'},{key:'workspace',label:'Workspace'},{key:'workspace_type',label:'Workspace type',form:false,render:(v)=>formatWorkspaceType(v)},{key:'plan_name',label:'Selected plan',form:false},{key:'seat_count',label:'Seats',form:false,render:(v)=>Number(v) > 0 ? Number(v) : '—'},{key:'date',label:'From date',render:(_,row)=>formatBookingDate(row.starts_at || row.date)},{key:'ends_at',label:'To date',form:false,render:(v)=>formatBookingDate(v)},{key:'amount',label:'Total amount'},{key:'advance_amount',label:'Advance paid',render:(v)=>`₹${Number(v || 0).toLocaleString('en-IN')}`},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/customers': { title: 'Customers', desc: 'Customer profiles, memberships and KYC status.', action: 'Add customer', cols: [{key:'name',label:'Customer'},{key:'email',label:'Email'},{key:'branch',label:'Branch'},{key:'plan',label:'Membership'},{key:'advance_amount',label:'Advance paid',render:(v)=>v === undefined || v === null || v === '' ? '₹0' : `₹${Number(v).toLocaleString('en-IN')}`},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/agreements': { title: 'Agreements', desc: 'Track agreements, renewals and signature status.', action: 'Create agreement', cols: [{key:'id',label:'Agreement ID'},{key:'customer',label:'Customer'},{key:'branch',label:'Branch'},{key:'date',label:'Start date'},{key:'amount',label:'Contract value'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/finance': { title: 'Invoices', desc: 'Manage invoices, payments and customer balances.', action: 'New Invoice', cols: [{key:'id',label:'Invoice'},{key:'date',label:'Date',render:(v)=>v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN',{month:'short',day:'numeric',year:'numeric'}) : '—'},{key:'due_date',label:'Due date',render:(v)=>v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN',{month:'short',day:'numeric',year:'numeric'}) : '—'},{key:'customer',label:'Customer'},{key:'amount',label:'Amount'},{key:'status',label:'Status'}], rows: [] },
  '/reminders': { title: 'Payments', desc: 'Review booking payments, confirm funds received, and follow up on balances.', action: 'Record payment', cols: [{key:'payment_number',label:'Payment ID'},{key:'customer',label:'Customer'},{key:'payment_method',label:'Method',render:(v)=>({ CASH: 'Cash at counter', ONLINE: 'Online / UPI', RAZORPAY: 'Online (Razorpay)' }[String(v || '').toUpperCase()] || v || '—')},{key:'branch',label:'Branch'},{key:'booking_id',label:'Booking',render:(v)=>v ? String(v).slice(0, 8).toUpperCase() : '—'},{key:'due',label:'Due date'},{key:'amount',label:'Amount'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/expenses': { title: 'Expenses', desc: 'Review branch operating costs and expense claims.', action: 'Add expense', cols: [{key:'id',label:'Expense ID'},{key:'category',label:'Category'},{key:'branch',label:'Branch'},{key:'date',label:'Date'},{key:'amount',label:'Amount'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/complaints': { title: 'Complaints & Support', desc: 'Track customer issues and resolution progress.', action: 'Raise complaint', cols: [{key:'id',label:'Ticket'},{key:'customer',label:'Customer'},{key:'branch',label:'Branch'},{key:'issue',label:'Issue'},{key:'date',label:'Created'},{key:'priority',label:'Priority'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/branches': { title: 'Branches', desc: 'Manage branch locations and their floor counts.', action: 'Add branch', cols: [{key:'name',label:'Branch'},{key:'code',label:'Branch code'},{key:'address',label:'Address'},{key:'floorCount',label:'Number of floors (including Ground Floor)'}], rows: [] },
  '/workspace': { title: 'Floor Studio', desc: 'Create and manage floor layouts for every branch and floor.', action: null, cols: [], rows: [] },
  '/employees': { title: 'Employees', desc: 'Manage team members and branch assignments.', action: 'Add employee', cols: [{key:'name',label:'Employee'},{key:'email',label:'Email'},{key:'branch',label:'Branch'},{key:'role',label:'Role'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/attendance': { title: 'Attendance', desc: 'Review attendance and working hours.', action: 'Export attendance', cols: [{key:'name',label:'Employee'},{key:'branch',label:'Branch'},{key:'date',label:'Date'},{key:'checkin',label:'Check in'},{key:'checkout',label:'Check out'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/leave': { title: 'Leave Management', desc: 'Review leave requests and balances.', action: 'Apply for leave', cols: [{key:'name',label:'Employee'},{key:'branch',label:'Branch'},{key:'type',label:'Leave type'},{key:'duration',label:'Duration',render:(v)=>({FULL_DAY:'Full day',FIRST_HALF:'First half',SECOND_HALF:'Second half'}[v] || v || 'Full day')},{key:'dates',label:'Dates'},{key:'days',label:'Days'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/payroll': { title: 'Payroll', desc: 'View salary statements and payroll processing.', action: 'Add payroll entry', cols: [{key:'name',label:'Employee'},{key:'branch',label:'Branch'},{key:'period',label:'Pay period'},{key:'amount',label:'Net salary'},{key:'date',label:'Pay date'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/reports': { title: 'Reports & Analytics', desc: 'Review revenue, bookings, expenses, occupancy, customers, employees and payroll reports.', action: 'Export report', cols: [{key:'report',label:'Report'},{key:'metric',label:'Metric'},{key:'current',label:'Current value'},{key:'branch',label:'Branch'},{key:'period',label:'Period'}], rows: [] },
  '/settings': { title: 'Users & Roles', desc: 'Manage user access and branch assignments.', action: 'Invite user', cols: [{key:'name',label:'Name'},{key:'email',label:'Email'},{key:'role',label:'Role'},{key:'branch',label:'Branch'},{key:'status',label:'Status',render:(v)=><StatusBadge status={v}/> }], rows: [] },
  '/analytics': { title: 'Analytics', desc: 'Business trends and branch performance at a glance.', action: 'Export analytics', cols: [{key:'metric',label:'Metric'},{key:'current',label:'Current month'},{key:'previous',label:'Previous month'},{key:'change',label:'Change'}], rows: [] },
  '/audit-logs': { title: 'Audit Logs', desc: 'Review recorded account and operational changes.', action: 'Export audit logs', cols: [{key:'createdAt',label:'Time'},{key:'actor',label:'User'},{key:'action',label:'Action'},{key:'entity',label:'Record'},{key:'branch',label:'Branch'}], rows: [] },
  '/book-workspace': { title: 'Book a Workspace', desc: 'Choose a branch and workspace type to request a booking.', action: 'Request booking', cols: [{key:'name',label:'Workspace'},{key:'branch',label:'Branch'},{key:'type',label:'Type'},{key:'price',label:'Starting price'},{key:'status',label:'Availability',render:(v)=><StatusBadge status={v}/> }], rows: [] }
};
export default function PageContent({ path, user }) {
 const dataChangeVersion = useDataChangeVersion();
 const router = useRouter();
 const dispatch = useDispatch();
 const workspace = useSelector((state) => state.workspace);
 const isSuperAdmin = String(user?.role || '').toLowerCase() === 'super_admin';
 const isAllBranches = (b) => !b || String(b).trim().toLowerCase() === 'all branches';
 const config = dataByPath[path] || dataByPath['/customers'];
 const [query, setQuery] = useState('');
 const [customerTab, setCustomerTab] = useState('active');
 const [branch, setBranch] = useState(() => isSuperAdmin ? 'All branches' : (user?.branch || 'All branches'));
 const [existingBookingOpen, setExistingBookingOpen] = useState(false);
 const [initialRecords] = useState(() => isApiEnabled
   ? { rows: [], notice: null }
   : readRecords(path, demoRecordsByPath[path] || config.rows));
 const [rows, setRows] = useState(initialRecords.rows);

 const customerCounts = useMemo(() => {
   if (path !== '/customers') return { active: 0, inactive: 0, total: 0 };
   let active = 0;
   let inactive = 0;
   rows.forEach((row) => {
     const isAll = isAllBranches(branch);
     const rowBranchStr = String(row.branch || '').trim().toLowerCase();
     const matchesBranch = isSuperAdmin
       ? (isAll || rowBranchStr === String(branch).trim().toLowerCase())
       : (!user?.branch || isAllBranches(user.branch) || rowBranchStr === String(user.branch).trim().toLowerCase());
     if (matchesBranch) {
       if (String(row.status || '').trim().toLowerCase() === 'active') {
         active += 1;
       } else {
         inactive += 1;
       }
     }
   });
   return { active, inactive, total: active + inactive };
 }, [branch, isSuperAdmin, path, rows, user?.branch]);
 const [loading, setLoading] = useState(isApiEnabled);
 const [saving, setSaving] = useState(false);
 const [modalOpen, setModalOpen] = useState(false);
 const [detailOpen, setDetailOpen] = useState(false);
 const [detailRecord, setDetailRecord] = useState(null);
 const [invoiceCustomers, setInvoiceCustomers] = useState([]);
 const [customerQuickCreateOpen, setCustomerQuickCreateOpen] = useState(false);
 const [customerQuickCreateTarget, setCustomerQuickCreateTarget] = useState('');
 const [invoiceCustomerLoading, setInvoiceCustomerLoading] = useState(false);
 const [complaintCustomers, setComplaintCustomers] = useState([]);
 const [complaintCustomerLoading, setComplaintCustomerLoading] = useState(false);
 const [invoiceDetailBusy, setInvoiceDetailBusy] = useState('');
 const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('All status');
 const [invoiceSort, setInvoiceSort] = useState('newest');
 const [invoiceDetailError, setInvoiceDetailError] = useState('');
 const [invoiceSearchText, setInvoiceSearchText] = useState('');
 const [invoiceItems, setInvoiceItems] = useState([{ key: 'invoice-item-1', description: '', quantity: '1', rate: '' }]);
 const [invoicePaymentMode, setInvoicePaymentMode] = useState('unpaid');
 const [invoiceTaxMode, setInvoiceTaxMode] = useState('CGST_SGST');
 const [invoiceTaxRate, setInvoiceTaxRate] = useState('18');
 const [customerDocuments, setCustomerDocuments] = useState([]);
 const [customerDocumentsCustomer, setCustomerDocumentsCustomer] = useState(null);
 const [customerDocumentsOpen, setCustomerDocumentsOpen] = useState(false);
 const [customerDocumentsLoading, setCustomerDocumentsLoading] = useState(false);
 const [customerDocumentsError, setCustomerDocumentsError] = useState('');
 const [downloadingDocumentId, setDownloadingDocumentId] = useState(null);
 const [previewDocument, setPreviewDocument] = useState(null);
 const [previewDocumentUrl, setPreviewDocumentUrl] = useState('');
 const [previewDocumentLoading, setPreviewDocumentLoading] = useState(false);
 const [previewDocumentError, setPreviewDocumentError] = useState('');
 const previewDocumentUrlRef = useRef('');
 const previewDocumentRequestRef = useRef(0);
 const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);
 const [settlingPaymentId, setSettlingPaymentId] = useState(null);
 const [calendarDate, setCalendarDate] = useState(new Date().toISOString().slice(0, 10));
 const [calendarRows, setCalendarRows] = useState([]);
 const [calendarOpen, setCalendarOpen] = useState(false);
 const [calendarLoading, setCalendarLoading] = useState(false);
 const calendarRequestRef = useRef(0);
 const [editingId, setEditingId] = useState(null);
 const [tableDetailRecord, setTableDetailRecord] = useState(null);
 const [recordToDelete, setRecordToDelete] = useState(null);
 const [form, setForm] = useState({});
 const [formErrors, setFormErrors] = useState({});
 const [gstinLookup, setGstinLookup] = useState({ status: 'idle', message: '', details: null });
 const [branchPaymentOpen, setBranchPaymentOpen] = useState(false);
 const [branchPaymentBranch, setBranchPaymentBranch] = useState(null);
 const [branchPaymentForm, setBranchPaymentForm] = useState({ keyId: '', keySecret: '' });
 const [branchPaymentConfigured, setBranchPaymentConfigured] = useState(false);
 const [branchPaymentLoading, setBranchPaymentLoading] = useState(false);
 const [branchPaymentSaving, setBranchPaymentSaving] = useState(false);
 const [branchPaymentError, setBranchPaymentError] = useState('');

 useEffect(() => () => {
   if (previewDocumentUrlRef.current) URL.revokeObjectURL(previewDocumentUrlRef.current);
 }, []);
 const [notice, setNotice] = useState(initialRecords.notice);
 const isManager = ['super_admin', 'branch_admin', 'reception_admin'].includes(user.role);
 const isReadOnlyRole = ['customer', 'employee'].includes(String(user?.role || '').toLowerCase());
 const isComplaintManager = ['super_admin', 'branch_admin', 'reception_admin'].includes(user.role);
 const recordCreateModalCopy = {
   '/branches': { heading: 'Branch Information', description: 'Location details and floor setup', tag: 'BRANCH' },
   '/employees': { heading: 'Employee Information', description: 'Team member details and branch assignment', tag: 'EMPLOYEE' },
   '/leave': { heading: 'Leave Request', description: 'Leave type, dates and request details', tag: 'LEAVE' },
   '/payroll': { heading: 'Payroll Information', description: 'Employee salary and pay period details', tag: 'PAYROLL' },
   '/reminders': { heading: 'Payment Information', description: 'Record a booking payment', tag: 'PAYMENT' },
 };
 const recordCreateModal = Boolean(recordCreateModalCopy[path]);
 const canCreate = (isManager && !['/reports', '/analytics', '/audit-logs'].includes(path)) || (user.role === 'customer' && ['/complaints', '/book-workspace'].includes(path)) || (user.role === 'employee' && path === '/leave');
 const canEdit = (isManager && !['/reports', '/analytics', '/audit-logs'].includes(path)) || (user.role === 'customer' && ['/complaints', '/bookings'].includes(path)) || (user.role === 'employee' && path === '/leave');
 const canDelete = isManager;

 useEffect(() => {
   if (path !== '/customers' || !modalOpen || editingId || !isApiEnabled) return undefined;
   const gstin = String(form.gstin || '').trim().toUpperCase();
   if (!customerGstinPattern.test(gstin)) return undefined;

   const controller = new AbortController();
   let active = true;
   const timeoutId = window.setTimeout(() => {
     setGstinLookup({ status: 'loading', message: '', details: null });
     api.customers.lookupGstin(gstin, { signal: controller.signal })
       .then((response) => {
         const details = response?.data || response;
         if (!details?.companyName) throw new Error('GSTIN lookup returned no registered company name.');
         if (!active) return;
         setForm((current) => ({ ...current, companyName: details.companyName }));
         setGstinLookup({ status: 'success', message: '', details });
       })
       .catch((error) => {
         if (!active || controller.signal.aborted) return;
         console.error('Could not look up customer GSTIN:', error);
         setGstinLookup({
           status: 'error',
           message: getApiErrorMessage(error, 'GSTIN details could not be loaded. Please try again or enter the company name manually.'),
           details: null,
         });
       });
   }, 350);

   return () => {
     active = false;
     window.clearTimeout(timeoutId);
     controller.abort();
   };
 }, [editingId, form.gstin, modalOpen, path]);

 useEffect(() => {
   if (isApiEnabled) return;
   try {
     writeDemoJson(`nanospace-records:${path}`, rows);
   } catch (error) {
     console.error(`Could not save records for ${path}:`, error);
   }
 }, [path, rows]);

 const refreshApiRecords = async () => {
   const isAll = isAllBranches(branch);
   const params = isSuperAdmin
     ? (!isAll ? { branch } : undefined)
     : (user?.branch && !isAllBranches(user.branch) ? { branch: user.branch } : undefined);
   const records = await getApiRecords(path, params, []);
   setRows(records);
 };
 const refreshAfterExistingBooking = async () => {
   try {
     await refreshApiRecords();
   } catch (error) {
     console.error('Existing booking saved, but the bookings list could not be refreshed:', error);
     setNotice({ color: 'warning', text: 'Booking saved, but the list could not refresh. Reload the page to see it.' });
   }
 };

 useEffect(() => {
   if (!isApiEnabled) return undefined;
   let active = true;
   const isAll = isAllBranches(branch);
   const params = isSuperAdmin
     ? (!isAll ? { branch } : undefined)
     : (user?.branch && !isAllBranches(user.branch) ? { branch: user.branch } : undefined);
   Promise.resolve()
     .then(() => {
       if (!active) return undefined;
       if (dataChangeVersion === 0) {
         setLoading(true);
         setRows([]);
         setNotice(null);
       }
       return getApiRecords(path, params, []);
     })
     .then((records) => {
       if (active) {
         setRows(records);
       }
     })
     .catch((error) => {
       console.error(`Could not load ${path} from API:`, error);
       if (active) setNotice({ color: 'danger', text: getApiErrorMessage(error, `${config.title} could not be loaded.`) });
     })
     .finally(() => { if (active) setLoading(false); });
   return () => { active = false; };
 }, [branch, config.rows, config.title, dataChangeVersion, isSuperAdmin, path, user?.branch, user?.role]);

 const workspaceRows = useMemo(() => {
   if (isApiEnabled) return [];
   if (path === '/bookings') return workspace.bookings
     .filter((booking) => user.role === 'super_admin' || booking.branch === user.branch)
     .map((booking) => ({
     _recordId: booking.id,
     id: booking.id,
     customer: booking.customerName,
     branch: booking.branch,
     workspace: booking.itemName,
     date: booking.date,
     amount: `₹${Number(booking.total).toLocaleString('en-IN')}`,
     status: booking.status,
   }));
   if (path === '/quotations' && user.role === 'customer') return workspace.quotations
     .filter((quotation) => quotation.customer === user.name)
     .map((quotation) => ({
       _recordId: quotation.id,
       id: quotation.id,
       customer: quotation.customer,
       branch: quotation.branch,
       date: quotation.date,
       amount: `₹${Number(quotation.amount).toLocaleString('en-IN')}`,
       status: quotation.status,
     }));
   return [];
 }, [path, user.branch, user.name, user.role, workspace.bookings, workspace.quotations]);

 const visibleRows = useMemo(() => [...workspaceRows, ...rows].filter((row) => {
   const searchTerm = path === '/finance' ? invoiceSearchText : query;
   const matchesSearch = !searchTerm || Object.values(row).some((value) => String(value).toLowerCase().includes(searchTerm.toLowerCase()));
   const isAll = isAllBranches(branch);
   const rowBranchStr = String(row.branch || '').trim().toLowerCase();
   const matchesBranch = isSuperAdmin
     ? (isAll || rowBranchStr === String(branch).trim().toLowerCase())
     : (!user?.branch || isAllBranches(user.branch) || rowBranchStr === String(user.branch).trim().toLowerCase());
   const matchesEmployeeRole = path !== '/employees' ||
     String(row.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_') === 'employee';
   const matchesScope = path === '/book-workspace' || (user?.role === 'customer'
     ? (!row.customer && !row.name) || row.customer === user?.name || row.name === user?.name
     : user?.role === 'employee'
       ? !row.name || row.name === user?.name
       : true);
   const matchesCustomerTab = path !== '/customers' || (
     customerTab === 'active'
       ? String(row.status || '').trim().toLowerCase() === 'active'
       : String(row.status || '').trim().toLowerCase() !== 'active'
   );
   return matchesSearch && matchesBranch && matchesEmployeeRole && matchesScope && matchesCustomerTab;
 }), [branch, customerTab, invoiceSearchText, isSuperAdmin, path, query, rows, user?.branch, user?.name, user?.role, workspaceRows]);
 const invoiceSubtotal = Number(invoiceItems.reduce((sum, item) =>
   sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.rate) || 0), 0).toFixed(2));
 const parsedInvoiceTaxRate = Number(invoiceTaxRate);
 const invoiceTax = Number((invoiceSubtotal * (Number.isFinite(parsedInvoiceTaxRate) ? parsedInvoiceTaxRate : 0) / 100).toFixed(2));
 const invoiceCgst = Number((invoiceTax / 2).toFixed(2));
 const invoiceSgst = Number((invoiceTax - invoiceCgst).toFixed(2));
 const invoiceTotal = Number((invoiceSubtotal + invoiceTax).toFixed(2));
 const invoicePaid = invoicePaymentMode === 'paid' ? invoiceTotal : 0;
 const invoiceCustomerName = (customer) => customer.full_name || customer.fullName || customer.name || customer.customer_name || customer.email || 'Customer';
 const invoiceCustomerId = (customer) => customer.id || customer._id || customer.customer_id;
 const invoiceTableRows = path === '/finance'
   ? [...visibleRows]
     .filter((invoice) => invoiceStatusFilter === 'All status' || getInvoicePaymentStatus(invoice) === invoiceStatusFilter)
     .sort((first, second) => invoiceSort === 'oldest'
       ? new Date(first.date || 0) - new Date(second.date || 0)
       : invoiceSort === 'amount-high'
         ? Number(second.total_amount || 0) - Number(first.total_amount || 0)
         : new Date(second.date || 0) - new Date(first.date || 0))
   : visibleRows;

 const makeEmptyForm = () => {
   if (path === '/leave') {
     const today = new Date();
     const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
     return {
       type: 'Casual Leave',
       startDate: localToday,
       endDate: localToday,
       duration: 'FULL_DAY',
       reason: '',
       status: 'Pending',
     };
   }
   if (path === '/finance') {
     return {
       customer: '',
       customerId: '',
       branch: user.branch || BRANCHES[0],
       date: new Date().toISOString().slice(0, 10),
       due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
       status: 'PENDING',
       notes: '',
     };
   }
   if (path === '/customers') {
     const customerForm = Object.fromEntries(config.cols.map(({ key }) => {
       if (key === 'branch') return [key, user.branch || BRANCHES[0]];
       if (key === 'status') return [key, customerTab === 'inactive' ? 'Inactive' : 'Active'];
       return [key, ''];
     }));
     return { ...customerForm, phone: '', companyName: '', gstin: '', panNumber: '' };
   }
   return Object.fromEntries(config.cols.map(({ key }) => {
     if (key === 'id') return [key, ''];
     if (key === 'floorCount') return [key, 1];
     if (key === 'branch') return [key, path === '/complaints' && isSuperAdmin ? BRANCHES[0] : (user.branch || BRANCHES[0])];
     if (key === 'role' && path === '/employees') return [key, 'employee'];
     if (key === 'customer' && user.role === 'customer') return [key, user.name];
     if (key === 'name' && ['customer', 'employee'].includes(user.role)) return [key, user.name];
     if (key === 'email') return [key, user.email];
     if (key === 'date' || key === 'uploaded' || key === 'updated') return [key, new Date().toLocaleDateString('en-IN')];
     if (key === 'priority' && path === '/complaints') return [key, 'MEDIUM'];
     if (key === 'status') return [key, path === '/customers' ? (customerTab === 'inactive' ? 'Inactive' : 'Active') : (path === '/leave' ? 'Pending' : path === '/complaints' ? 'OPEN' : 'Active')];
     return [key, ''];
   }));
 };

 const openAdd = () => {
   setEditingId(null);
   setFormErrors({});
   setGstinLookup({ status: 'idle', message: '', details: null });
   setForm(makeEmptyForm());
   setModalOpen(true);
   if (path === '/finance') {
     setInvoiceItems([{ key: `invoice-item-${Date.now()}`, description: '', quantity: '1', rate: '' }]);
     setInvoicePaymentMode('unpaid');
     setInvoiceTaxMode('CGST_SGST');
     setInvoiceTaxRate('18');
     setInvoiceCustomers(isApiEnabled ? [] : customers);
     if (isApiEnabled) {
       setInvoiceCustomerLoading(true);
       api.customers.list()
         .then((response) => {
           const loadedCustomers = getApiCollection(response);
           setInvoiceCustomers((current) => [
             ...current.filter((item) => !loadedCustomers.some((loaded) =>
               String(invoiceCustomerId(loaded)) === String(invoiceCustomerId(item))
             )),
             ...loadedCustomers,
           ]);
         })
         .catch((error) => {
           console.error('Could not load invoice customers:', error);
           setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Customers could not be loaded for the invoice.') });
         })
         .finally(() => setInvoiceCustomerLoading(false));
     }
   }
   if (path === '/complaints') {
     setComplaintCustomers(isApiEnabled ? [] : customers);
     if (isApiEnabled && isComplaintManager) {
       setComplaintCustomerLoading(true);
       api.customers.list()
         .then((response) => {
           const loadedCustomers = getApiCollection(response);
           setComplaintCustomers((current) => [
             ...current.filter((item) => !loadedCustomers.some((loaded) =>
               String(complaintCustomerId(loaded) || loaded.email) === String(complaintCustomerId(item) || item.email)
             )),
             ...loadedCustomers,
           ]);
         })
         .catch((error) => {
           console.error('Could not load complaint customers:', error);
           setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Customers could not be loaded for the complaint.') });
         })
         .finally(() => setComplaintCustomerLoading(false));
     }
   }
 };

 const openEdit = (row) => {
   setEditingId(row._recordId);
   setFormErrors({});
   setGstinLookup({ status: 'idle', message: '', details: null });
   const leaveDates = String(row.dates || '').split(/\s+to\s+/i);
   setForm({
     ...row,
     ...(path === '/leave'
       ? {
         startDate: row.start_date || leaveDates[0] || '',
         endDate: row.end_date || leaveDates[1] || leaveDates[0] || '',
         duration: row.duration || row.leave_duration || 'FULL_DAY',
       }
       : {}),
     ...(path === '/customers'
       ? { advance_amount: row.customer_advance_amount ?? row.advance_amount }
       : {}),
   });
   setModalOpen(true);
 };
 const openTableDetails = (row) => setTableDetailRecord(row);

 const saveRecord = async (event) => {
   event.preventDefault();
   const errors = {};
   const record = { ...form };
   if (path === '/leave') {
     const validDurations = ['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'];
     if (!record.startDate) errors.startDate = 'Select a start date.';
     if (!record.endDate) errors.endDate = 'Select an end date.';
     if (!validDurations.includes(record.duration)) errors.duration = 'Select a leave duration.';
     if (record.startDate && record.endDate && record.startDate > record.endDate) {
       errors.endDate = 'End date must be on or after the start date.';
     }
     if (record.duration !== 'FULL_DAY' && record.startDate !== record.endDate) {
       errors.endDate = 'Half-day leave must be requested for a single date.';
     }
     if (!String(record.reason || '').trim()) errors.reason = 'Enter a reason for your leave request.';
     if (record.startDate && record.endDate && record.startDate <= record.endDate) {
       const start = new Date(`${record.startDate}T00:00:00Z`);
       const end = new Date(`${record.endDate}T00:00:00Z`);
       record.days = record.duration === 'FULL_DAY'
         ? Math.round((end - start) / 86400000) + 1
         : 0.5;
       record.dates = record.startDate === record.endDate
         ? record.startDate
         : `${record.startDate} to ${record.endDate}`;
     }
     record.reason = String(record.reason || '').trim();
   }
   if (path === '/finance' && !editingId) {
     const selectedCustomer = invoiceCustomers.find((item) => String(invoiceCustomerId(item)) === String(form.customerId));
     if (!selectedCustomer) errors.customer = 'Select a customer for this invoice.';
     if (invoiceItems.some((item) => !String(item.description).trim())) errors.item = 'Enter a description for every invoice item.';
     if (invoiceItems.some((item) => !Number(item.quantity) || Number(item.quantity) <= 0)) errors.quantity = 'Enter a quantity greater than zero for every item.';
     if (invoiceItems.some((item) => !Number.isFinite(Number(item.rate)) || Number(item.rate) < 0 || item.rate === '')) errors.rate = 'Enter a valid unit price for every item.';
     if (!Number.isFinite(parsedInvoiceTaxRate) || parsedInvoiceTaxRate < 0 || parsedInvoiceTaxRate > 100) {
       errors.taxRate = 'Enter a GST rate between 0 and 100%.';
     }
     record.customer = selectedCustomer ? invoiceCustomerName(selectedCustomer) : '';
     record.customerId = form.customerId;
     record.branch = form.branch;
     record.dueDate = form.due_date;
     record.amount = invoiceTotal;
     record.totalAmount = invoiceTotal;
     record.subtotal = invoiceSubtotal;
     record.taxAmount = invoiceTax;
     record.taxRate = parsedInvoiceTaxRate;
     record.taxMode = invoiceTaxMode;
     record.paidAmount = invoicePaid;
     record.status = invoicePaid >= invoiceTotal && invoiceTotal > 0 ? 'PAID' : 'PENDING';
     const itemNotes = invoiceItems.map((item) =>
       `${item.description.trim()} × ${item.quantity} @ ${formatInvoiceMoney(item.rate)}`
     );
     const invoiceNotes = [
       form.paymentTerms ? `Payment terms: ${form.paymentTerms}` : '',
       ...itemNotes,
       form.notes.trim(),
     ].filter(Boolean);
     record.notes = invoiceNotes.join('\n\n');
   }
   config.cols.filter((col) => col.key !== 'id').forEach((col) => {
     const rawVal = record[col.key];
     const val = typeof rawVal === 'string' ? rawVal.trim() : rawVal;
     const requiredRecordField = ['name', 'customer', 'issue', 'category'].includes(col.key) &&
       !(path === '/leave' && col.key === 'name');
     if (requiredRecordField && (!val || val === '')) {
       errors[col.key] = `${col.label} is required.`;
     }
     if (path === '/branches' && col.key === 'code' && !val) {
       errors[col.key] = 'Branch code is required.';
     }
     if (path === '/branches' && col.key === 'floorCount' &&
       (!Number.isInteger(Number(val)) || Number(val) < 1)) {
       errors[col.key] = 'Enter a whole number of floors greater than zero.';
     }
     if (col.key === 'email') {
       if (!val) errors[col.key] = 'Email is required.';
       else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val))) errors[col.key] = 'Enter a valid email address.';
     }
     if (col.key === 'amount' && val) {
       const num = Number(String(val).replace(/[^\d.]/g, ''));
       if (!Number.isFinite(num) || num < 0) {
         errors[col.key] = 'Amount must be a valid positive number.';
       }
     }
   });
   if (path === '/customers' && !editingId) {
     if (!String(record.phone || '').trim()) errors.phone = 'Phone number is required.';
     else if (!customerPhonePattern.test(String(record.phone).trim())) {
       errors.phone = 'Enter a valid phone number using 7 to 15 digits only.';
     }
     if (record.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/i.test(String(record.gstin).trim())) {
       errors.gstin = 'Enter a valid 15-character GSTIN, or leave it blank.';
     }
     if (record.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(String(record.panNumber).trim())) {
       errors.panNumber = 'Enter a valid 10-character PAN, or leave it blank.';
     }
   }
   if (path === '/customers') {
     const advanceAmount = record.advance_amount === '' || record.advance_amount == null
       ? 0
       : Number(record.advance_amount);
     if (!Number.isFinite(advanceAmount) || advanceAmount < 0) {
       errors.advance_amount = 'Advance paid must be a non-negative amount.';
     } else {
       record.advance_amount = advanceAmount;
     }
   }
   if (Object.keys(errors).length > 0) {
     setFormErrors(errors);
     return;
   }
   setFormErrors({});
   if (path === '/branches') {
     record.floorCount = Number(record.floorCount);
     record.code = String(record.code || '').trim().toUpperCase();
   }

   const idColumn = config.cols.find((column) => column.key === 'id');
   if (idColumn && !record.id && !isApiEnabled) record.id = `NS-${Date.now()}`;
   record._recordId = editingId || String(record.id || `${path}-${Date.now()}`);
   if (isApiEnabled) {
     setSaving(true);
     try {
       let createdRecord = null;
       if (editingId) {
         const original = rows.find((row) => row._recordId === editingId) || {};
         const changes = Object.fromEntries(Object.entries(record).filter(([key, value]) =>
           key !== '_recordId' && JSON.stringify(value) !== JSON.stringify(original[key])
         ));
         if (!Object.keys(changes).length) {
           setModalOpen(false);
           setSaving(false);
           return;
         }
         await updateApiRecord(path, editingId, record, changes);
       }
       else if (path === '/finance') {
         createdRecord = await createApiRecord(path, {
           customerId: record.customerId,
           customer: record.customer,
           branch: record.branch,
           date: record.date,
           dueDate: record.dueDate,
           totalAmount: record.totalAmount,
           subtotal: record.subtotal,
           taxAmount: record.taxAmount,
           taxRate: record.taxRate,
           taxMode: record.taxMode,
           paidAmount: record.paidAmount,
           status: record.status,
           notes: record.notes,
         });
       } else if (path === '/complaints') {
         createdRecord = await createApiRecord(path, {
           ...record,
           customerId: record.customerId || undefined,
         });
       } else createdRecord = await createApiRecord(path, record);
       await refreshApiRecords();
       const createdLogin = !editingId && ['/customers', '/employees'].includes(path);
       const successMessage = editingId
         ? 'Record updated successfully.'
         : createdLogin
           ? createdRecord?.welcomeEmail?.sent
             ? `Record added. Welcome email sent to ${record.email} with user ID and secure password setup instructions.`
             : createdRecord?.welcomeEmail?.simulated
               ? 'Record added. Email delivery is simulated in this environment; configure SMTP to send the welcome email.'
               : createdRecord?.loginCreated || createdRecord?.welcomeEmail
                 ? 'Record added, but the welcome email could not be delivered. Check SMTP settings and resend password instructions.'
                 : 'Record added successfully.'
           : 'Record added successfully.';
       const emailFailed = !editingId && createdLogin && createdRecord?.welcomeEmail &&
         !createdRecord?.welcomeEmail?.sent && !createdRecord?.welcomeEmail?.simulated;
       setNotice({ color: emailFailed ? 'warning' : 'success', text: successMessage });
       if (emailFailed) showError(successMessage);
       else showSuccess(successMessage);
       setModalOpen(false);
     } catch (error) {
       console.error(`Could not save ${path} record:`, error);
       const _errMsg = getApiErrorMessage(error, 'Record could not be saved.'); setNotice({ color: 'danger', text: _errMsg }); showError(_errMsg);
     } finally {
       setSaving(false);
     }
     return;
   }
   if (path === '/bookings' && workspace.bookings.some((booking) => booking.id === editingId)) {
     dispatch(updateBooking({
       id: editingId,
       updates: {
         customerName: record.customer,
         branch: record.branch,
         itemName: record.workspace,
         date: record.date,
         total: Number(String(record.amount).replace(/[^\d.]/g, '')) || 0,
         status: record.status,
       },
     }));
   } else {
     setRows((current) => editingId
       ? current.map((row) => row._recordId === editingId ? record : row)
       : [record, ...current]);
   }
   setNotice({ color: 'success', text: editingId ? 'Record updated.' : 'Record added.' });
   setModalOpen(false);
 };

 const promptDelete = (record) => {
    setRecordToDelete(record);
  };

  const confirmDeleteRecord = async () => {
    if (!recordToDelete) return;
    const record = recordToDelete;
    if (isApiEnabled) {
      setSaving(true);
      try {
        await removeApiRecord(path, record._recordId);
        await refreshApiRecords();
        setNotice({ color: 'success', text: 'Record deleted.' }); showSuccess('Record deleted successfully.');
        setRecordToDelete(null);
      } catch (error) {
        console.error(`Could not delete ${path} record:`, error);
        const _delErr = getApiErrorMessage(error, 'Record could not be deleted.'); setNotice({ color: 'danger', text: _delErr }); showError(_delErr);
      } finally {
        setSaving(false);
      }
      return;
    }
    if (path === '/bookings' && workspace.bookings.some((booking) => booking.id === record._recordId)) {
      dispatch(removeBooking(record._recordId));
    } else {
      setRows((current) => current.filter((row) => row._recordId !== record._recordId));
    }
    setRecordToDelete(null);
    setNotice({ color: 'success', text: 'Record deleted.' });
  };

 const loadBookingCalendar = useCallback(async (selectedDate = calendarDate) => {
   const requestId = calendarRequestRef.current + 1;
   calendarRequestRef.current = requestId;
   setCalendarOpen(true);
   setCalendarLoading(true);
   setNotice(null);
   try {
     const params = {
       date: selectedDate,
       ...(user.role === 'super_admin' && branch !== 'All branches' ? { branch } : {}),
       ...(user.role !== 'super_admin' && user.branch ? { branch: user.branch } : {}),
     };
     const records = getApiCollection(await api.bookings.calendar(params));
     if (requestId !== calendarRequestRef.current) return;
     setCalendarRows(records.map((booking, index) => ({
       ...booking,
       id: booking.id || booking._id,
       customer: booking.customer?.name || booking.customer || booking.customerName,
       branch: booking.branch?.name || booking.branch || booking.branchName,
       workspace: booking.workspace?.name || booking.workspace || booking.itemName,
       date: booking.date || booking.startDate || selectedDate,
       amount: booking.amount ?? booking.total,
       _recordId: String(booking.id || booking._id || `calendar-${index}`),
     })));
   } catch (error) {
     if (requestId !== calendarRequestRef.current) return;
     console.error('Could not load booking calendar:', error);
     setNotice({ color: 'danger', text: getApiErrorMessage(error, 'Booking calendar could not be loaded.') });
   } finally {
     if (requestId === calendarRequestRef.current) setCalendarLoading(false);
   }
 }, [branch, calendarDate, user.branch, user.role]);

 useEffect(() => {
   if (!calendarOpen || dataChangeVersion === 0) return undefined;
   const refreshTimeout = window.setTimeout(() => { loadBookingCalendar(); }, 0);
   return () => window.clearTimeout(refreshTimeout);
 }, [calendarOpen, dataChangeVersion, loadBookingCalendar]);

 const exportCsv = () => {
   const headers = config.cols.map((column) => column.label);
   const csvRows = visibleRows.map((row) => config.cols.map((column) =>
     `"${String(row[column.key] ?? '').replace(/"/g, '""')}"`
   ).join(','));
   const csv = [headers.map((header) => `"${header.replace(/"/g, '""')}"`).join(','), ...csvRows].join('\r\n');
   const link = document.createElement('a');
   link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
   link.download = `${path.slice(1)}.csv`;
   link.click();
   window.setTimeout(() => URL.revokeObjectURL(link.href), 0);
 };

 const downloadInvoicePdf = async (invoice) => {
   const invoiceId = invoice._id || invoice._recordId || invoice.id;
   setDownloadingInvoiceId(invoiceId);
   try {
     const blob = await api.invoices.pdf(invoiceId, { responseType: 'blob' });
     const url = URL.createObjectURL(blob);
     const link = window.document.createElement('a');
     link.href = url;
     link.download = `${invoice.id || 'invoice'}.pdf`;
     link.click();
     window.setTimeout(() => URL.revokeObjectURL(url), 1000);
   } catch (error) {
     console.error('Could not download invoice:', error);
     showError(getApiErrorMessage(error, 'Invoice could not be downloaded.'));
   } finally {
     setDownloadingInvoiceId(null);
   }
 };

 const openInvoiceDetails = async (invoice) => {
   setDetailRecord(invoice);
   setDetailOpen(true);
   setInvoiceDetailError('');
   if (!isApiEnabled) return;
   try {
     const response = await api.invoices.detail(invoice._id || invoice._recordId || invoice.id);
     const payload = response?.data?.data || response?.data || response;
     setDetailRecord((current) => current?._recordId === invoice._recordId ? { ...current, ...payload } : current);
   } catch (error) {
     console.error('Could not load invoice details:', error);
     setInvoiceDetailError(getApiErrorMessage(error, 'Invoice details could not be loaded.'));
   }
 };

 const openInvoicePdf = async (mode) => {
   if (!detailRecord) return;
   const popup = mode === 'view' || mode === 'print' ? window.open('', '_blank') : null;
   if ((mode === 'view' || mode === 'print') && !popup) {
     setInvoiceDetailError('Allow pop-ups to open or print the invoice PDF.');
     return;
   }
   setInvoiceDetailBusy(mode);
   setInvoiceDetailError('');
   try {
     const blob = await api.invoices.pdf(detailRecord._id || detailRecord._recordId || detailRecord.id, { responseType: 'blob' });
     const url = URL.createObjectURL(blob);
     if (mode === 'view' || mode === 'print') {
       popup.opener = null;
       popup.location.href = url;
       if (mode === 'print') window.setTimeout(() => popup.print(), 1000);
       window.setTimeout(() => URL.revokeObjectURL(url), 60000);
     } else {
       const link = window.document.createElement('a');
       link.href = url;
       link.download = `${detailRecord.invoice_number || detailRecord.id || 'invoice'}.pdf`;
       link.click();
       window.setTimeout(() => URL.revokeObjectURL(url), 1000);
     }
   } catch (error) {
     popup?.close();
     console.error(`Could not ${mode} invoice PDF:`, error);
     setInvoiceDetailError(getApiErrorMessage(error, 'Invoice PDF could not be opened.'));
   } finally {
     setInvoiceDetailBusy('');
   }
 };

 const sendInvoiceWhatsApp = () => {
   if (!detailRecord) return;
   const url = getPaymentReminderUrl({
     customer: detailRecord.customer_name || detailRecord.customer,
     phone: detailRecord.customer_phone || detailRecord.phone,
     invoice: detailRecord.invoice_number || detailRecord.id,
     amount: formatInvoiceMoney(Math.max(0, Number(detailRecord.total_amount || 0) - Number(detailRecord.paid_amount || 0))),
     due: detailRecord.due_date || 'the due date',
   });
   if (!url) {
     setInvoiceDetailError('A valid customer phone number is required to send a WhatsApp reminder.');
     return;
   }
   window.open(url, '_blank', 'noopener,noreferrer');
 };

 const sendInvoiceEmail = async () => {
   if (!detailRecord) return;
   const invoiceId = detailRecord._id || detailRecord._recordId || detailRecord.id;
   setInvoiceDetailBusy('email');
   setInvoiceDetailError('');
   try {
     const response = await api.invoices.sendEmail(invoiceId);
     const payload = response?.data?.data || response?.data || response;
     showSuccess(`Invoice emailed to ${payload?.email || detailRecord.customer_email}.`);
   } catch (error) {
     console.error('Could not email invoice:', error);
     setInvoiceDetailError(getApiErrorMessage(error, 'Invoice email could not be sent.'));
   } finally {
     setInvoiceDetailBusy('');
   }
 };

 const confirmPaymentReceived = async (payment) => {
   const paymentId = payment._recordId || payment.id;
   setSettlingPaymentId(paymentId);
   try {
     await api.payments.confirmReceived(paymentId);
     await refreshApiRecords();
     showSuccess(`Payment ${payment.payment_number || ''} marked as received.`);
   } catch (error) {
     console.error('Could not confirm booking payment receipt:', error);
     showError(getApiErrorMessage(error, 'Payment receipt could not be confirmed.'));
   } finally {
     setSettlingPaymentId(null);
   }
 };

 const paymentActions = path === '/reminders' && isManager && isApiEnabled ? [{
   key: '_confirmReceived',
   label: 'Receipt',
   render: (_, row) => {
     if (!row.booking_id || String(row.status).toUpperCase() !== 'PENDING') {
       return <span className="text-secondary small">{row.payment_date ? 'Received' : '—'}</span>;
     }
     return (
       <Button
         color="success"
         size="sm"
         disabled={settlingPaymentId === (row._recordId || row.id)}
         onClick={() => confirmPaymentReceived(row)}
         aria-label={`Confirm payment received for ${row.payment_number || row.customer}`}
       >
         {settlingPaymentId === (row._recordId || row.id)
           ? <Spinner size="sm" />
           : <><FiCheckCircle className="me-1" />Confirm received</>}
       </Button>
     );
   },
 }, {
   key: '_whatsapp',
   label: 'WhatsApp',
   render: (_, row) => {
     const href = getPaymentReminderUrl(row);
     if (['COMPLETED', 'PAID', 'CANCELLED'].includes(String(row.status || '').toUpperCase())) {
       return <span className="text-secondary small">No payment due</span>;
     }
     return href
       ? <Button tag="a" href={href} target="_blank" rel="noopener noreferrer" color="success" size="sm" aria-label={`Send WhatsApp payment reminder to ${row.customer}`}><FiMessageCircle className="me-1" />Send</Button>
       : <Button color="light" size="sm" disabled title="Add a valid WhatsApp number to send a reminder"><FiMessageCircle className="me-1" />Unavailable</Button>;
   },
 }] : [];
 const toggleCustomerStatus = async (customerRecord) => {
   if (!isManager) return;
   const isCurrentlyActive = String(customerRecord.status || '').trim().toLowerCase() === 'active';
   const newStatus = isCurrentlyActive ? 'Inactive' : 'Active';
   const targetId = customerRecord._recordId;

   try {
     if (isApiEnabled) {
       setSaving(true);
       await updateApiRecord('/customers', targetId, customerRecord, { status: newStatus });
       await refreshApiRecords();
       showSuccess(`Customer marked as ${newStatus}.`);
     } else {
       setRows((current) => current.map((row) =>
         row._recordId === targetId ? { ...row, status: newStatus } : row
       ));
       showSuccess(`Customer marked as ${newStatus}.`);
     }
   } catch (error) {
     console.error('Could not toggle customer status:', error);
     showError(getApiErrorMessage(error, `Could not mark customer as ${newStatus}.`));
   } finally {
     setSaving(false);
   }
 };

 const openCustomerDocuments = async (customer) => {
   setCustomerDocuments([]);
   setCustomerDocumentsCustomer(customer);
   setCustomerDocumentsError('');
   setCustomerDocumentsOpen(true);
   setCustomerDocumentsLoading(true);
   try {
     const response = await api.documents.customer(customer._recordId || customer.id);
     setCustomerDocuments(getApiCollection(response).map((document) => ({
       ...document,
       id: document.id || document._id,
       fileName: document.fileName || document.file_name || document.name || 'Document',
       documentType: document.documentType || document.document_type || 'Other',
       size: Number(document.size ?? document.file_size ?? 0),
       uploadedAt: document.uploadedAt || document.created_at || document.createdAt,
       status: document.status || 'Pending',
     })));
   } catch (error) {
     console.error('Could not load customer documents:', error);
     setCustomerDocumentsError(getApiErrorMessage(error, 'Customer documents could not be loaded.'));
   } finally {
     setCustomerDocumentsLoading(false);
   }
 };

 useEffect(() => {
   if (!isApiEnabled || !customerDocumentsOpen || !customerDocumentsCustomer || dataChangeVersion === 0) return undefined;
   let active = true;
   api.documents.customer(customerDocumentsCustomer._recordId || customerDocumentsCustomer.id)
     .then((response) => {
       if (!active) return;
       setCustomerDocuments(getApiCollection(response).map((document) => ({
         ...document,
         id: document.id || document._id,
         fileName: document.fileName || document.file_name || document.name || 'Document',
         documentType: document.documentType || document.document_type || 'Other',
         size: Number(document.size ?? document.file_size ?? 0),
         uploadedAt: document.uploadedAt || document.created_at || document.createdAt,
         status: document.status || 'Pending',
       })));
     })
     .catch((error) => {
       console.error('Could not refresh customer documents:', error);
       if (active) setCustomerDocumentsError(getApiErrorMessage(error, 'Customer documents could not be refreshed.'));
     });
   return () => { active = false; };
 }, [customerDocumentsCustomer, customerDocumentsOpen, dataChangeVersion]);

 const downloadCustomerDocument = async (document) => {
   setDownloadingDocumentId(document.id);
   setCustomerDocumentsError('');
   try {
     const blob = await api.documents.download(document.id);
     const url = URL.createObjectURL(blob);
     const link = window.document.createElement('a');
     link.href = url;
     link.download = document.fileName;
     link.click();
     window.setTimeout(() => URL.revokeObjectURL(url), 1000);
   } catch (error) {
     console.error('Could not download customer document:', error);
     setCustomerDocumentsError(getApiErrorMessage(error, 'Document could not be downloaded.'));
   } finally {
     setDownloadingDocumentId(null);
   }
 };

 const previewCustomerDocument = async (document) => {
   const requestId = ++previewDocumentRequestRef.current;
   if (previewDocumentUrlRef.current) URL.revokeObjectURL(previewDocumentUrlRef.current);
   previewDocumentUrlRef.current = '';
   setPreviewDocument(document);
   setPreviewDocumentUrl('');
   setPreviewDocumentError('');
   setPreviewDocumentLoading(true);
   try {
     const blob = await api.documents.download(document.id);
     if (requestId !== previewDocumentRequestRef.current) return;
     const url = URL.createObjectURL(blob);
     previewDocumentUrlRef.current = url;
     setPreviewDocumentUrl(url);
   } catch (error) {
     if (requestId !== previewDocumentRequestRef.current) return;
     console.error('Could not preview customer document:', error);
     setPreviewDocumentError(getApiErrorMessage(error, 'Document could not be previewed.'));
   } finally {
     if (requestId === previewDocumentRequestRef.current) setPreviewDocumentLoading(false);
   }
 };

 const openBranchPaymentSettings = async (branchRecord) => {
   setBranchPaymentBranch(branchRecord);
   setBranchPaymentForm({ keyId: '', keySecret: '' });
   setBranchPaymentConfigured(false);
   setBranchPaymentError('');
   setBranchPaymentLoading(true);
   setBranchPaymentOpen(true);
   try {
     const response = await api.branches.paymentAccount(branchRecord._recordId || branchRecord.id);
     const account = response?.data?.data || response?.data || {};
     setBranchPaymentForm({ keyId: account.keyId || account.razorpay_key_id || '', keySecret: '' });
     setBranchPaymentConfigured(Boolean(account.configured));
   } catch (error) {
     console.error('Could not load branch payment settings:', error);
     setBranchPaymentError(getApiErrorMessage(error, 'Branch payment settings could not be loaded.'));
   } finally {
     setBranchPaymentLoading(false);
   }
 };

 const saveBranchPaymentSettings = async (event) => {
   event.preventDefault();
   setBranchPaymentError('');
   if (!branchPaymentForm.keyId.trim()) {
     setBranchPaymentError('Razorpay Key ID is required.');
     return;
   }
   if (!branchPaymentConfigured && !branchPaymentForm.keySecret.trim()) {
     setBranchPaymentError('Razorpay Key Secret is required for initial setup.');
     return;
   }
   setBranchPaymentSaving(true);
   try {
     await api.branches.updatePaymentAccount(branchPaymentBranch._recordId || branchPaymentBranch.id, branchPaymentForm);
     setBranchPaymentConfigured(true);
     setBranchPaymentForm((current) => ({ ...current, keySecret: '' }));
     showSuccess(`Razorpay payments configured for ${branchPaymentBranch.name}.`);
     setBranchPaymentOpen(false);
   } catch (error) {
     console.error('Could not save branch payment settings:', error);
     setBranchPaymentError(getApiErrorMessage(error, 'Razorpay settings could not be saved.'));
   } finally {
     setBranchPaymentSaving(false);
   }
 };

 const invoiceBaseColumns = path === '/finance' ? config.cols.map((column) => {
   if (column.key === 'id') return {
     ...column,
     render: (value, row) => <button type="button" className="invoice-number-link" onClick={() => openInvoiceDetails(row)}>{value}</button>,
   };
   if (column.key === 'status') return {
     ...column,
     render: (_, row) => <Badge className={`invoice-status-badge status-${getInvoicePaymentStatus(row).toLowerCase().replace(/\s+/g, '-')}`}>{getInvoicePaymentStatus(row)}</Badge>,
   };
   if (column.key === 'amount') return {
     ...column,
     render: (_, row) => (
       <div className="invoice-amount-cell">
         <strong>{formatInvoiceMoney(row.total_amount ?? row.amount)}</strong>
         {Number(row.paid_amount || 0) > 0 && <small>Paid: {formatInvoiceMoney(row.paid_amount)}</small>}
       </div>
     ),
   };
   if (column.key === 'customer') return {
     ...column,
     render: (_, row) => <div className="invoice-customer-cell"><strong>{row.customer_name || row.customer || '—'}</strong>{row.customer_email && <small>{row.customer_email}</small>}</div>,
   };
   return column;
 }) : config.cols;
 const columns = [...invoiceBaseColumns, ...(path === '/finance' && isApiEnabled ? [{
   key: '_invoiceDetails',
   label: 'Details',
   render: (_, row) => <Button color="light" size="sm" onClick={() => openInvoiceDetails(row)}><FiEye className="me-1" />View</Button>,
 }] : []), ...(path === '/finance' && isApiEnabled ? [{
   key: '_invoiceDownload',
   label: 'Invoice file',
   render: (_, row) => {
     const invoiceId = row._id || row._recordId || row.id;
     return (
       <Button
         color="light"
         size="sm"
         disabled={downloadingInvoiceId === invoiceId}
         onClick={() => downloadInvoicePdf(row)}
         aria-label={`Download invoice ${row.id}`}
       >
         {downloadingInvoiceId === invoiceId
           ? <Spinner size="sm" />
           : <><FiDownload className="me-1" /> PDF</>}
       </Button>
     );
   },
 }] : []), ...paymentActions, ...(path === '/branches' && user.role === 'super_admin' && isApiEnabled ? [{
   key: '_payments',
   label: 'Payments',
   render: (_, row) => (
     <Button color="light" size="sm" onClick={() => openBranchPaymentSettings(row)}>
       <FiCreditCard className="me-1" /> Configure Razorpay
     </Button>
   ),
 }] : []), ...(path === '/customers' && isApiEnabled ? [{
   key: '_documents',
   label: 'Documents',
   render: (_, row) => (
     <Button
       color="light"
       size="sm"
       onClick={() => openCustomerDocuments(row)}
       aria-label={`View documents for ${row.name || row.customer || row.email}`}
     >
       <FiEye className="me-1" /> View documents
     </Button>
   ),
 }] : []), ...(canEdit ? [{
   key: '_actions',
   label: 'Actions',
   render: (_, row) => <div className="d-flex align-items-center gap-2">
     {path === '/customers' && isManager && (
       <Button
         color={String(row.status || '').toLowerCase() === 'active' ? 'outline-warning' : 'outline-success'}
         size="sm"
         className="btn-status-toggle"
         disabled={saving}
         onClick={() => toggleCustomerStatus(row)}
         title={String(row.status || '').toLowerCase() === 'active' ? 'Click to mark customer as Inactive' : 'Click to mark customer as Active'}
       >
         {String(row.status || '').toLowerCase() === 'active' ? 'Deactivate' : 'Activate'}
       </Button>
     )}
     {isReadOnlyRole ? (
       <Button
         color="light"
         size="sm"
         onClick={() => openTableDetails(row)}
         aria-label={`View ${row[config.cols[0].key] || config.title} details`}
         title="View details"
       >
         <FiEye />
       </Button>
     ) : path === '/finance' ? (
       <Button
         color="light"
         size="sm"
         onClick={() => router.push(`/finance/new?invoiceId=${encodeURIComponent(row._id || row._recordId || row.id)}`)}
         aria-label={`Edit invoice ${row.invoice_number || row.id}`}
       >
         <FiEdit2 className="me-1" />Edit
       </Button>
     ) : (
       <Button color="light" size="sm" onClick={() => openEdit(row)} aria-label={`Edit ${row[config.cols[0].key]}`}><FiEdit2 /></Button>
     )}
     {canDelete && <Button color="light" size="sm" className="text-danger" onClick={() => promptDelete(row)} aria-label={`Delete ${row[config.cols[0].key]}`}><FiTrash2 /></Button>}
   </div>,
 }] : [])];

 const goToBooking = () => router.push('/new-booking');
 const metrics = path === '/customers' ? [
   { icon: FiUsers, label: 'Active Customers', value: customerCounts.active, hint: 'Currently active accounts', tone: 'green' },
   { icon: FiClock, label: 'Inactive Customers', value: customerCounts.inactive, hint: 'Inactive / pending accounts', tone: 'orange' },
   { icon: FiCheckCircle, label: 'Total Customers', value: customerCounts.total, hint: branch === 'All branches' ? 'Organization-wide' : branch, tone: 'blue' },
   { icon: FiFileText, label: customerTab === 'active' ? 'Active in Table' : 'Inactive in Table', value: visibleRows.length, hint: query ? 'Filtered by search' : 'Current tab view', tone: 'purple' },
 ] : path === '/finance' ? [
   { icon: FiFileText, label: 'Total invoices', value: visibleRows.length, hint: 'All invoice records', tone: 'blue' },
   { icon: FiCreditCard, label: 'Total amount', value: formatInvoiceMoney(visibleRows.reduce((sum, invoice) => sum + (Number(invoice.total_amount ?? String(invoice.amount || '').replace(/[^\d.-]/g, '')) || 0), 0)), hint: 'Invoice value', tone: 'purple' },
   { icon: FiCheckCircle, label: 'Paid invoices', value: visibleRows.filter((invoice) => getInvoicePaymentStatus(invoice) === 'Paid').length, hint: 'Fully settled', tone: 'green' },
   { icon: FiClock, label: 'Overdue', value: visibleRows.filter((invoice) => getInvoicePaymentStatus(invoice) === 'Overdue').length, hint: 'Past due date', tone: 'orange' },
   { icon: FiCalendar, label: 'This month', value: visibleRows.filter((invoice) => String(invoice.date || '').slice(0, 7) === new Date().toISOString().slice(0, 7)).length, hint: 'Issued this month', tone: 'blue' },
   { icon: FiEdit2, label: 'Drafts', value: visibleRows.filter((invoice) => String(invoice.status || '').toLowerCase() === 'draft').length, hint: 'Not sent', tone: 'orange' },
 ] : [
   { icon: FiFileText, label: 'Total records', value: visibleRows.length, hint: 'In this view', tone: 'blue' },
   { icon: FiCheckCircle, label: 'Active / completed', value: visibleRows.filter((row) => ['Active', 'Confirmed', 'Accepted', 'Completed'].includes(row.status)).length, hint: 'Current records', tone: 'green' },
   { icon: FiClock, label: 'Needs attention', value: visibleRows.filter((row) => ['Pending', 'Overdue', 'Draft'].includes(row.status)).length, hint: 'Follow-up required', tone: 'orange' },
   { icon: FiUsers, label: 'Access scope', value: user.role === 'super_admin' ? 'All branches' : '1 branch', hint: user.branch || 'Organization-wide', tone: 'purple' },
 ];

 return <>
   <div className="page-heading-row">
     <div><div className="eyebrow">NANOSPACE / MANAGEMENT</div><h2>{config.title}</h2><p>{config.desc}</p></div>
     <div className="heading-actions">
       {path === '/bookings' && isApiEnabled && <>
         {isManager && <Button color="light" className="btn-soft text-nowrap" onClick={() => setExistingBookingOpen(true)}><FiPlus className="me-2" />Record existing booking</Button>}
         <div className="booking-calendar-date-control">
           <FiCalendar aria-hidden="true" />
           <Input
             type="date"
             value={calendarDate}
             onChange={(event) => {
               const selectedDate = event.target.value;
               setCalendarDate(selectedDate);
               if (selectedDate) {
                 loadBookingCalendar(selectedDate);
               } else {
                 calendarRequestRef.current += 1;
                 setCalendarLoading(false);
                 setCalendarRows([]);
                 setCalendarOpen(false);
               }
             }}
             aria-label="Show bookings for date"
             className="heading-date-input"
           />
           {calendarLoading && <Spinner size="sm" aria-label="Loading bookings for selected date" />}
         </div>
       </>}
       <Button color="light" className="btn-soft text-nowrap" onClick={exportCsv}><FiDownload className="me-2" />Export CSV</Button>
       {canCreate && <Button color="primary" className="btn-primary-custom text-nowrap" onClick={path === '/bookings' || path === '/book-workspace' ? goToBooking : path === '/finance' ? () => router.push('/finance/new') : path === '/customers' ? () => router.push('/customers/new') : openAdd}><FiPlus className="me-2" />{config.action}</Button>}
     </div>
   </div>
   {notice && <Alert color={notice.color} toggle={() => setNotice(null)}>{notice.text}</Alert>}
   <Row className={`g-3 mb-4 ${path === '/finance' ? 'invoice-metrics-row' : ''}`}>{metrics.map((metric) => <Col sm="6" xl={path === '/finance' ? '2' : '3'} key={metric.label}><StatMetricCard {...metric} /></Col>)}</Row>
   <Card className={`panel-card border-0 ${path === '/finance' ? 'invoice-list-card' : ''}`}>
     {path === '/customers' && (
       <div className="customer-tabs-bar">
         <div className="customer-nav-tabs" role="tablist" aria-label="Customer status tabs">
           <button
             type="button"
             role="tab"
             aria-selected={customerTab === 'active'}
             className={`customer-tab-pill ${customerTab === 'active' ? 'active' : ''}`}
             onClick={() => setCustomerTab('active')}
           >
             <span className="customer-status-dot dot-active" />
             <span className="customer-tab-text">Active Customers</span>
             <span className={`customer-count-badge ${customerTab === 'active' ? 'badge-active' : ''}`}>
               {customerCounts.active}
             </span>
           </button>
           <button
             type="button"
             role="tab"
             aria-selected={customerTab === 'inactive'}
             className={`customer-tab-pill ${customerTab === 'inactive' ? 'active' : ''}`}
             onClick={() => setCustomerTab('inactive')}
           >
             <span className="customer-status-dot dot-inactive" />
             <span className="customer-tab-text">Inactive Customers</span>
             <span className={`customer-count-badge ${customerTab === 'inactive' ? 'badge-inactive' : ''}`}>
               {customerCounts.inactive}
             </span>
           </button>
         </div>
       </div>
     )}
     <div className="panel-toolbar">
       <div><h3>{path === '/customers' ? (customerTab === 'active' ? 'Active Customers' : 'Inactive Customers') : path === '/finance' ? 'Invoices' : `${config.title} list`}</h3><p>{invoiceTableRows.length} {invoiceTableRows.length === 1 ? 'invoice' : 'invoices'} available</p></div>
       <div className={`table-tools ${path === '/finance' ? 'invoice-table-tools' : ''}`}>
         <div className="table-search"><FiSearch size={16} /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={path === '/customers' ? `Search ${customerTab} customers...` : path === '/finance' ? 'Search invoices...' : 'Search records...'} bsSize="sm" aria-label={path === '/finance' ? 'Search invoices' : 'Search records'} /></div>
         {path === '/finance' && <>
           <Button color="primary" size="sm" className="btn-primary-custom" onClick={() => setInvoiceSearchText(query)}><FiSearch className="me-1" />Search</Button>
           <div className="filter-select"><FiFilter size={15} /><Input type="select" bsSize="sm" value={invoiceStatusFilter} onChange={(event) => setInvoiceStatusFilter(event.target.value)} aria-label="Filter invoices by payment status"><option>All status</option><option>Paid</option><option>Overdue</option><option>Not paid</option></Input></div>
           <Input className="invoice-sort-select" type="select" bsSize="sm" value={invoiceSort} onChange={(event) => setInvoiceSort(event.target.value)} aria-label="Sort invoices"><option value="newest">Created date: newest first</option><option value="oldest">Created date: oldest first</option><option value="amount-high">Amount: high to low</option></Input>
         </>}
         {user.role === 'super_admin' && <div className="filter-select"><FiFilter size={15} /><Input type="select" bsSize="sm" value={branch} onChange={(event) => setBranch(event.target.value)}><option>All branches</option>{BRANCHES.map((item) => <option key={item}>{item}</option>)}</Input></div>}
       </div>
     </div>
     {loading ? (
       <div className="text-center py-4">Loading {config.title.toLowerCase()}...</div>
     ) : (
       <DataTable
         columns={columns}
         rows={invoiceTableRows}
         rowKey="_recordId"
         emptyMessage={
           path === '/customers'
             ? (customerTab === 'active' ? 'No active customers match your search.' : 'No inactive customers match your search.')
             : 'No records match your search.'
         }
         pageSize={10}
         searchable={false}
       />
     )}
   </Card>
   {path === '/bookings' && calendarOpen && <Card className="panel-card border-0 mt-4">
     <div className="panel-toolbar"><div><h3>Bookings for {calendarDate}</h3><p>{calendarRows.length} calendar records.</p></div><Button color="light" size="sm" onClick={() => setCalendarOpen(false)}>Close</Button></div>
     <DataTable columns={config.cols} rows={calendarRows} rowKey="_recordId" emptyMessage="No bookings returned for this date." pageSize={10} />
   </Card>}

   {path === '/bookings' && isApiEnabled && isManager && existingBookingOpen && (
     <ExistingBookingModal
       isOpen={existingBookingOpen}
       onClose={() => setExistingBookingOpen(false)}
       onSaved={refreshAfterExistingBooking}
       user={user}
       selectedBranch={branch}
     />
   )}

   <Modal
     isOpen={modalOpen}
     toggle={() => setModalOpen(false)}
     centered
     size={path === '/complaints' && !editingId ? 'lg' : config.cols.filter((column) => column.key !== 'id' && column.form !== false).length >= 4 ? 'lg' : undefined}
     className={`${path === '/finance' && !editingId ? 'invoice-create-modal' : ''} ${path === '/complaints' && !editingId ? 'complaint-create-modal' : ''} ${recordCreateModal ? 'record-create-modal' : ''}`}
   >
     <ModalHeader
       toggle={() => setModalOpen(false)}
       className={`${path === '/complaints' && !editingId ? 'complaint-create-modal-header' : ''} ${recordCreateModal ? 'record-create-modal-header' : ''}`}
     >
       {path === '/complaints' && !editingId ? (
         <div className="complaint-create-modal-title">
           <span className="complaint-create-title-icon"><FiMessageCircle /></span>
           <div>
             <div className="complaint-create-title-line"><span>Raise Complaint</span><span className="customer-create-new-badge">NEW</span></div>
             <small>Tell us what happened and we’ll route it to the right team.</small>
           </div>
         </div>
       ) : recordCreateModal ? (
         <div className="user-account-modal-title">
           <span className="customer-create-title-icon"><FiFileText /></span>
           <div>
             <div className="customer-create-title-line">
               <span>{editingId ? `Edit ${config.title.toLowerCase()} record` : config.action}</span>
               {!editingId && <span className="customer-create-new-badge">NEW</span>}
             </div>
             <small>{recordCreateModalCopy[path].description}</small>
           </div>
         </div>
       ) : editingId ? `Edit ${config.title.toLowerCase()} record` : config.action}
     </ModalHeader>
     <ModalBody><Form
       onSubmit={saveRecord}
       noValidate
       className={`${recordCreateModal ? 'record-create-form' : config.cols.filter((column) => column.key !== 'id' && column.form !== false).length >= 4 ? 'modal-compact-form' : ''} ${path === '/complaints' && !editingId ? 'complaint-create-form' : ''}`}
     >
       {recordCreateModal && (
         <div className="customer-create-card-heading record-create-form-heading">
           <div className="customer-create-section-icon"><FiFileText /></div>
           <div>
             <h2>{recordCreateModalCopy[path].heading}</h2>
             <p>{recordCreateModalCopy[path].description}</p>
           </div>
           <span className="customer-create-section-tag">{recordCreateModalCopy[path].tag}</span>
         </div>
       )}
       {path === '/complaints' && !editingId ? (
         <div className="complaint-create-layout">
           <section className="customer-create-card">
             <div className="customer-create-card-heading">
               <div className="customer-create-section-icon"><FiMessageCircle /></div>
               <div><h2>Complaint Information</h2><p>Customer issue and support priority</p></div>
               <span className="customer-create-section-tag">SUPPORT TICKET</span>
             </div>
             <div className="customer-create-card-body">
               <div className="complaint-create-grid">
                 <div className="customer-create-field">
                   <label className="customer-create-label" htmlFor="complaint-customer">Customer <span className="required-star"> *</span></label>
                   {user.role === 'customer' ? (
                     <Input id="complaint-customer" value={form.customer || user.name || ''} readOnly />
                   ) : (
                     <>
                     <Input
                       id="complaint-customer"
                       type="select"
                       value={form.customerId || ''}
                       invalid={Boolean(formErrors.customer)}
                       disabled={complaintCustomerLoading}
                       onChange={(event) => {
                         const selectedCustomer = complaintCustomers.find((item) =>
                           String(complaintCustomerId(item)) === event.target.value ||
                           String(item.name || item.full_name || item.fullName) === event.target.value
                         );
                         setForm((current) => ({
                           ...current,
                           customerId: event.target.value,
                           customer: selectedCustomer ? complaintCustomerName(selectedCustomer) : '',
                         }));
                         if (formErrors.customer) setFormErrors((current) => ({ ...current, customer: null }));
                       }}
                     >
                       <option value="">{complaintCustomerLoading ? 'Loading customers...' : 'Select customer'}</option>
                       {complaintCustomers.map((item, index) => {
                         const value = complaintCustomerId(item) || item.name || item.full_name || item.email || `customer-${index}`;
                         return <option key={value} value={value}>{complaintCustomerName(item)}</option>;
                       })}
                     </Input>
                     {isComplaintManager && <Button
                       type="button"
                       size="sm"
                       className="customer-quick-add-button"
                       onClick={() => {
                         setCustomerQuickCreateTarget('complaint');
                         setCustomerQuickCreateOpen(true);
                       }}
                     >
                       <FiPlus className="customer-quick-add-button-icon" />Add customer
                     </Button>}
                     </>
                   )}
                   {formErrors.customer && <FormFeedback className="d-block">{formErrors.customer}</FormFeedback>}
                 </div>
                 <div className="customer-create-field">
                   <label className="customer-create-label" htmlFor="complaint-branch">Branch <span className="required-star"> *</span></label>
                   <Input
                     id="complaint-branch"
                     type="select"
                     value={form.branch || BRANCHES[0]}
                     disabled={!isSuperAdmin}
                     invalid={Boolean(formErrors.branch)}
                     onChange={(event) => setForm((current) => ({ ...current, branch: event.target.value }))}
                   >
                     {(isSuperAdmin ? BRANCHES : [user.branch || BRANCHES[0]]).map((item) => <option key={item}>{item}</option>)}
                   </Input>
                   {formErrors.branch && <FormFeedback>{formErrors.branch}</FormFeedback>}
                 </div>
                 <div className="customer-create-field">
                   <label className="customer-create-label" htmlFor="complaint-priority">Priority</label>
                   <Input
                     id="complaint-priority"
                     type="select"
                     value={form.priority || 'MEDIUM'}
                     onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}
                   >
                     {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((priority) => <option key={priority} value={priority}>{priority.charAt(0) + priority.slice(1).toLowerCase()}</option>)}
                   </Input>
                 </div>
                 <div className="customer-create-field complaint-create-issue-field">
                   <label className="customer-create-label" htmlFor="complaint-issue">Issue <span className="required-star"> *</span></label>
                   <Input
                     id="complaint-issue"
                     type="textarea"
                     rows="4"
                     value={form.issue || ''}
                     invalid={Boolean(formErrors.issue)}
                     maxLength="2000"
                     placeholder="Describe the issue you need help with..."
                     onChange={(event) => {
                       setForm((current) => ({ ...current, issue: event.target.value }));
                       if (formErrors.issue) setFormErrors((current) => ({ ...current, issue: null }));
                     }}
                   />
                   {formErrors.issue && <FormFeedback>{formErrors.issue}</FormFeedback>}
                 </div>
                 <div className="complaint-create-meta">
                   <span>Created <strong>{form.date || 'Today'}</strong></span>
                   <span>Status <strong className="complaint-create-open-status">Open on submission</strong></span>
                 </div>
               </div>
             </div>
           </section>
           <footer className="customer-create-footer complaint-create-footer">
             <span>We’ll follow up as soon as possible.</span>
             <div>
               <Button type="button" className="customer-create-cancel" onClick={() => setModalOpen(false)}>Cancel</Button>
               <Button type="submit" className="customer-create-save" disabled={saving || complaintCustomerLoading}>
                 {saving ? <><Spinner size="sm" /> Submitting...</> : <><FiMessageCircle /> Raise Complaint</>}
               </Button>
             </div>
           </footer>
         </div>
       ) : path === '/finance' && !editingId ? (
         <div className="invoice-create-layout">
           <Row className="g-3">
             <Col md="6" xl="4">
               <FormGroup>
                 <Label for="invoice-customer">Customer <span className="text-danger">*</span></Label>
                 <Input
                   id="invoice-customer"
                   type="select"
                   value={form.customerId || ''}
                   invalid={Boolean(formErrors.customer)}
                   disabled={invoiceCustomerLoading}
                   onChange={(event) => {
                     const selectedCustomer = invoiceCustomers.find((item) => String(invoiceCustomerId(item)) === event.target.value);
                     setForm((current) => ({ ...current, customerId: event.target.value, customer: selectedCustomer ? invoiceCustomerName(selectedCustomer) : '' }));
                     if (formErrors.customer) setFormErrors((current) => ({ ...current, customer: null }));
                   }}
                 >
                   <option value="">{invoiceCustomerLoading ? 'Loading customers...' : 'Select customer'}</option>
                   {invoiceCustomers.map((item) => <option key={invoiceCustomerId(item)} value={invoiceCustomerId(item)}>{invoiceCustomerName(item)}</option>)}
                 </Input>
                 {isManager && <Button
                   type="button"
                   size="sm"
                   className="customer-quick-add-button"
                   onClick={() => {
                     setCustomerQuickCreateTarget('invoice');
                     setCustomerQuickCreateOpen(true);
                   }}
                 >
                   <FiPlus className="customer-quick-add-button-icon" />Add customer
                 </Button>}
                 {formErrors.customer && <FormFeedback>{formErrors.customer}</FormFeedback>}
               </FormGroup>
             </Col>
             <Col md="3" xl="2"><FormGroup><Label>Invoice date</Label><Input type="date" value={form.date || ''} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} /></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Invoice number</Label><Input value="Generated on save" readOnly /></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Due date</Label><Input type="date" value={form.due_date || ''} onChange={(event) => setForm((current) => ({ ...current, due_date: event.target.value }))} required /></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Currency</Label><Input value="INR (₹)" readOnly /></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Payment terms</Label><Input type="select" value={form.paymentTerms || 'Cash'} onChange={(event) => setForm((current) => ({ ...current, paymentTerms: event.target.value }))}>{['Cash', 'Due on Receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60'].map((term) => <option key={term}>{term}</option>)}</Input></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Branch</Label><Input type="select" value={form.branch || user.branch || BRANCHES[0]} disabled={!isSuperAdmin} onChange={(event) => setForm((current) => ({ ...current, branch: event.target.value }))}>{(isSuperAdmin ? BRANCHES : [user.branch || BRANCHES[0]]).map((item) => <option key={item}>{item}</option>)}</Input></FormGroup></Col>
             <Col md="3" xl="2"><FormGroup><Label>Salesperson</Label><Input value={user.name || user.fullName || user.email || 'NanoSpace team'} readOnly /></FormGroup></Col>
             <Col xs="12"><FormGroup><Label>Notes</Label><Input type="textarea" rows="2" value={form.notes || ''} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Optional invoice notes..." /></FormGroup></Col>
           </Row>

           <div className="invoice-create-items">
             <div className="table-responsive">
               <table className="table align-middle mb-0">
                 <thead><tr><th>#</th><th>Product / description</th><th className="text-center">Quantity</th><th className="text-end">Unit price</th><th className="text-end">Total</th></tr></thead>
                 <tbody>
                   {invoiceItems.map((item, index) => (
                     <tr key={item.key}>
                       <td>{index + 1}</td>
                       <td>
                         <Input value={item.description} invalid={Boolean(formErrors.item)} placeholder="Enter item or service" onChange={(event) => { setInvoiceItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, description: event.target.value } : entry)); if (formErrors.item) setFormErrors((current) => ({ ...current, item: null })); }} />
                       </td>
                       <td className="text-center"><Input type="number" min="1" step="1" value={item.quantity} invalid={Boolean(formErrors.quantity)} onChange={(event) => { setInvoiceItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, quantity: event.target.value } : entry)); if (formErrors.quantity) setFormErrors((current) => ({ ...current, quantity: null })); }} aria-label={`Quantity for invoice item ${index + 1}`} /></td>
                       <td className="text-end"><Input type="number" min="0" step="0.01" value={item.rate} invalid={Boolean(formErrors.rate)} placeholder="0.00" onChange={(event) => { setInvoiceItems((current) => current.map((entry) => entry.key === item.key ? { ...entry, rate: event.target.value } : entry)); if (formErrors.rate) setFormErrors((current) => ({ ...current, rate: null })); }} aria-label={`Unit price for invoice item ${index + 1}`} /></td>
                       <td className="text-end"><strong>{formatInvoiceMoney((Number(item.quantity) || 0) * (Number(item.rate) || 0))}</strong></td>
                     </tr>
                   ))}
                 </tbody>
               </table>
             </div>
             <div className="invoice-create-item-actions"><Button color="light" type="button" onClick={() => setInvoiceItems((current) => [...current, { key: `invoice-item-${Date.now()}-${current.length}`, description: '', quantity: '1', rate: '' }])}><FiPlus /> Add line</Button><span>GST is added to the subtotal.</span></div>
           </div>

           <div className="invoice-create-summary">
             <section className="invoice-payment-section">
               <div className="invoice-payment-heading"><span className="invoice-payment-icon"><FiFileText /></span><div><strong>Payment at invoice creation</strong><small>Record an initial payment or leave the invoice unpaid.</small></div></div>
               <div className="invoice-tax-settings">
                 <FormGroup>
                   <Label for="invoice-tax-mode">Tax treatment</Label>
                   <Input
                     id="invoice-tax-mode"
                     type="select"
                     value={invoiceTaxMode}
                     onChange={(event) => setInvoiceTaxMode(event.target.value)}
                   >
                     <option value="CGST_SGST">Intra-state: CGST + SGST</option>
                   </Input>
                 </FormGroup>
                 <FormGroup>
                   <Label for="invoice-tax-rate">GST rate (%)</Label>
                   <Input
                     id="invoice-tax-rate"
                     type="number"
                     min="0"
                     max="100"
                     step="0.01"
                     value={invoiceTaxRate}
                     invalid={Boolean(formErrors.taxRate)}
                     onChange={(event) => {
                       setInvoiceTaxRate(event.target.value);
                       if (formErrors.taxRate) setFormErrors((current) => ({ ...current, taxRate: null }));
                     }}
                   />
                   {formErrors.taxRate && <FormFeedback>{formErrors.taxRate}</FormFeedback>}
                 </FormGroup>
               </div>
               <Label className="invoice-payment-label">Payment status</Label>
               <div className="invoice-payment-options">
                 {[['unpaid', 'Unpaid', 'No payment received'], ['paid', 'Fully paid', 'Complete payment']].map(([value, title, caption]) => (
                   <label className={`invoice-payment-option ${invoicePaymentMode === value ? 'selected' : ''}`} key={value}>
                     <Input type="radio" name="invoice-payment-status" value={value} checked={invoicePaymentMode === value} onChange={() => setInvoicePaymentMode(value)} />
                     <span><strong>{title}</strong><small>{caption}</small></span>
                   </label>
                 ))}
               </div>
               <small className="invoice-payment-help">A receipt can be recorded after the invoice is created.</small>
             </section>
             <section className="invoice-create-totals">
               <div><span>Sub total</span><strong>{formatInvoiceMoney(invoiceSubtotal)}</strong></div>
               <div><span>CGST ({(parsedInvoiceTaxRate || 0) / 2}%)</span><strong>{formatInvoiceMoney(invoiceCgst)}</strong></div>
               <div><span>SGST ({(parsedInvoiceTaxRate || 0) / 2}%)</span><strong>{formatInvoiceMoney(invoiceSgst)}</strong></div>
               <div className="invoice-grand-total"><span>Total</span><strong>{formatInvoiceMoney(invoiceTotal)}</strong></div>
               {invoicePaid > 0 && <div><span>Payment received</span><strong>{formatInvoiceMoney(invoicePaid)}</strong></div>}
               <div><span>Balance due</span><strong>{formatInvoiceMoney(invoiceTotal - invoicePaid)}</strong></div>
             </section>
           </div>
           <div className="modal-compact-form-actions d-flex justify-content-end gap-2 mt-3"><Button color="light" type="button" onClick={() => setModalOpen(false)}>Cancel</Button><Button color="primary" className="btn-primary-custom" type="submit" disabled={saving || invoiceCustomerLoading}>{saving ? 'Saving...' : 'Save invoice'}</Button></div>
         </div>
       ) : path === '/leave' ? (
         <div className="record-leave-fields">
             <FormGroup className="record-leave-field">
               <Label for="record-leave-type">Leave type</Label>
               <Input
                 id="record-leave-type"
                 type="select"
                 value={form.type || 'Casual Leave'}
                 onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}
               >
                 {['Casual Leave', 'Sick Leave', 'Earned Leave', 'Unpaid Leave', 'Other'].map((type) => (
                   <option key={type} value={type}>{type}</option>
                 ))}
               </Input>
             </FormGroup>
           <FormGroup className="record-leave-field">
               <Label for="record-leave-duration">Leave duration</Label>
               <Input
                 id="record-leave-duration"
                 type="select"
                 value={form.duration || 'FULL_DAY'}
                 invalid={Boolean(formErrors.duration)}
                 onChange={(event) => {
                   const duration = event.target.value;
                   setForm((current) => ({
                     ...current,
                     duration,
                     ...(duration !== 'FULL_DAY' ? { endDate: current.startDate } : {}),
                   }));
                   if (formErrors.duration) setFormErrors((current) => ({ ...current, duration: null }));
                 }}
               >
                 <option value="FULL_DAY">Full day</option>
                 <option value="FIRST_HALF">First half</option>
                 <option value="SECOND_HALF">Second half</option>
               </Input>
               {formErrors.duration && <FormFeedback>{formErrors.duration}</FormFeedback>}
             </FormGroup>
           <FormGroup className="record-leave-field">
               <Label for="record-leave-start-date">Start date</Label>
               <Input
                 id="record-leave-start-date"
                 type="date"
                 required
                 invalid={Boolean(formErrors.startDate)}
                 value={form.startDate || ''}
                 onChange={(event) => {
                   const startDate = event.target.value;
                   setForm((current) => ({
                     ...current,
                     startDate,
                     ...(current.duration !== 'FULL_DAY' ? { endDate: startDate } : {}),
                   }));
                   if (formErrors.startDate) setFormErrors((current) => ({ ...current, startDate: null }));
                 }}
               />
               {formErrors.startDate && <FormFeedback>{formErrors.startDate}</FormFeedback>}
             </FormGroup>
           <FormGroup className="record-leave-field">
               <Label for="record-leave-end-date">End date</Label>
               <Input
                 id="record-leave-end-date"
                 type="date"
                 required
                 min={form.startDate || undefined}
                 disabled={form.duration !== 'FULL_DAY'}
                 invalid={Boolean(formErrors.endDate)}
                 value={form.endDate || ''}
                 onChange={(event) => {
                   setForm((current) => ({ ...current, endDate: event.target.value }));
                   if (formErrors.endDate) setFormErrors((current) => ({ ...current, endDate: null }));
                 }}
               />
               {formErrors.endDate && <FormFeedback>{formErrors.endDate}</FormFeedback>}
               {form.duration !== 'FULL_DAY' && <small className="text-muted">Half-day leave applies to a single date.</small>}
             </FormGroup>
           <FormGroup className="record-leave-field record-leave-reason">
               <Label for="record-leave-reason">Reason</Label>
               <Input
                 id="record-leave-reason"
                 type="textarea"
                 rows="3"
                 required
                 maxLength="1000"
                 invalid={Boolean(formErrors.reason)}
                 value={form.reason || ''}
                 onChange={(event) => {
                   setForm((current) => ({ ...current, reason: event.target.value }));
                   if (formErrors.reason) setFormErrors((current) => ({ ...current, reason: null }));
                 }}
                 placeholder="Add a short reason for your leave request"
               />
               {formErrors.reason && <FormFeedback>{formErrors.reason}</FormFeedback>}
             </FormGroup>
         </div>
       ) : config.cols.filter((column) => column.key !== 'id' && column.form !== false).map((column) => {
         const key = column.key;
         const statusOnlyApi = isApiEnabled && ['/bookings', '/complaints', '/quotations'].includes(path);
         const locked = ((key === 'name' || key === 'customer' || key === 'email') && ['customer', 'employee'].includes(user.role)) ||
           (statusOnlyApi && key !== 'status');
         if (key === 'status') {
           const statusOptions = path === '/bookings'
             ? [
               { value: 'REQUESTED', label: 'Requested' },
               { value: 'CONFIRMED', label: 'Confirmed' },
               { value: 'CANCELLED', label: 'Cancelled' },
               { value: 'COMPLETED', label: 'Completed' },
             ]
             : (path === '/customers'
               ? ['Active', 'Inactive', 'Pending']
               : ['Pending', 'Active', 'Confirmed', 'Completed', 'Accepted', 'Sent', 'Draft', 'Overdue', 'Cancelled', 'Rejected']
             ).map((value) => ({ value, label: value }));
           return (
             <FormGroup key={key}>
               <Label for={`record-${key}`}>{column.label}</Label>
               <Input
                 id={`record-${key}`}
                 type="select"
                 value={form[key] || (path === '/customers' ? (customerTab === 'inactive' ? 'Inactive' : 'Active') : 'Pending')}
                 disabled={!isManager}
                 onChange={(event) => setForm({ ...form, [key]: event.target.value })}
               >
                 {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
               </Input>
             </FormGroup>
           );
         }
         if (key === 'floorCount') return <FormGroup key={key}>
           <Label for={`record-${key}`}>{column.label} <span className="text-danger">*</span></Label>
           <Input
             id={`record-${key}`}
             type="number"
             min="1"
             step="1"
             required
             invalid={Boolean(formErrors[key])}
             value={form[key] ?? 1}
             onChange={(event) => {
               setForm({ ...form, [key]: event.target.value });
               if (formErrors[key]) setFormErrors({ ...formErrors, [key]: null });
             }}
             />
             {formErrors[key] && <FormFeedback>{formErrors[key]}</FormFeedback>}
         </FormGroup>;
         if (key === 'role') return <FormGroup key={key}><Label for={`record-${key}`}>{column.label} {user.role === 'super_admin' && path !== '/employees' ? <Badge color="primary" className="ms-1">Editable</Badge> : null}</Label><Input id={`record-${key}`} type="select" value={form[key] || 'employee'} disabled={user.role !== 'super_admin' || path === '/employees'} onChange={(event) => setForm({ ...form, [key]: event.target.value })}>{path === '/employees' ? <option value="employee">Employee</option> : <><option value="super_admin">Super Admin</option><option value="branch_admin">Branch Admin</option><option value="reception_admin">Reception Admin</option><option value="employee">Employee</option><option value="customer">Customer</option></>}</Input></FormGroup>;
         if (path === '/customers' && key === 'plan') {
           const membershipOptions = form.plan && !customerMembershipOptions.includes(form.plan)
             ? [form.plan, ...customerMembershipOptions]
             : customerMembershipOptions;
           return (
             <FormGroup key={key}>
               <Label for="record-plan">{column.label}</Label>
               <Input
                 id="record-plan"
                 type="select"
                 value={form.plan ?? ''}
                 onChange={(event) => setForm({ ...form, plan: event.target.value })}
               >
                 <option value="">Select membership</option>
                 <option value="Non-member">No membership</option>
                 {membershipOptions.map((membership) => <option key={membership} value={membership}>{membership}</option>)}
               </Input>
             </FormGroup>
           );
         }
         if (path === '/customers' && key === 'advance_amount') {
           return (
             <FormGroup key={key}>
               <Label for="record-advance_amount">{column.label}</Label>
               <Input
                 id="record-advance_amount"
                 type="number"
                 min="0"
                 step="0.01"
                 invalid={Boolean(formErrors[key])}
                 value={form.advance_amount ?? ''}
                 onChange={(event) => {
                   setForm({ ...form, advance_amount: event.target.value });
                   if (formErrors[key]) setFormErrors({ ...formErrors, [key]: null });
                 }}
               />
               {formErrors[key] && <FormFeedback>{formErrors[key]}</FormFeedback>}
             </FormGroup>
           );
         }
         if (path === '/branches' && key === 'code') return <FormGroup key={key}>
           <Label for={`record-${key}`}>{column.label} <span className="text-danger">*</span></Label>
           <Input
             id={`record-${key}`}
             required
             maxLength="30"
             invalid={Boolean(formErrors[key])}
             value={form[key] ?? ''}
             onChange={(event) => {
               setForm({ ...form, [key]: event.target.value });
               if (formErrors[key]) setFormErrors({ ...formErrors, [key]: null });
             }}
           />
           {formErrors[key] && <FormFeedback>{formErrors[key]}</FormFeedback>}
         </FormGroup>;
         if (key === 'branch') return <FormGroup key={key}><Label for={`record-${key}`}>{column.label}</Label><Input id={`record-${key}`} type="select" value={form[key] || user.branch || BRANCHES[0]} disabled={user.role !== 'super_admin' || (path === '/bookings' && Boolean(editingId))} onChange={(event) => setForm({ ...form, [key]: event.target.value })}>{(user.role === 'super_admin' ? ['All branches', ...BRANCHES] : [user.branch || BRANCHES[0]]).map((value) => <option key={value}>{value}</option>)}</Input></FormGroup>;
         return <FormGroup key={key}>
           <Label for={`record-${key}`}>{column.label} {['name', 'customer', 'email'].includes(key) && <span className="text-danger">*</span>}</Label>
           <Input
             id={`record-${key}`}
             type={key === 'email' ? 'email' : 'text'}
             invalid={Boolean(formErrors[key])}
             maxLength="300"
             value={form[key] ?? ''}
             disabled={locked || (path === '/customers' && key === 'email' && Boolean(editingId))}
             onChange={(event) => {
               setForm({ ...form, [key]: event.target.value });
               if (formErrors[key]) setFormErrors({ ...formErrors, [key]: null });
             }}
           />
           {formErrors[key] && <FormFeedback>{formErrors[key]}</FormFeedback>}
           {path === '/customers' && key === 'email' && editingId && <small className="customer-create-hint">Email cannot be changed after account creation.</small>}
         </FormGroup>;
       })}
       {path === '/customers' && (
         <>
           <FormGroup>
             <Label for="record-phone">Phone number {!editingId && <span className="text-danger">*</span>}</Label>
             <Input
               id="record-phone"
               type="tel"
               inputMode="numeric"
               maxLength="15"
               required={!editingId}
               invalid={Boolean(formErrors.phone)}
               value={form.phone ?? ''}
               onChange={(event) => {
                 setForm({ ...form, phone: event.target.value.replace(/\D/g, '').slice(0, 15) });
                 if (formErrors.phone) setFormErrors({ ...formErrors, phone: null });
               }}
             />
             {formErrors.phone && <FormFeedback>{formErrors.phone}</FormFeedback>}
           </FormGroup>
           <FormGroup>
             <Label for="record-companyName">Company name <span className="text-muted">(optional)</span></Label>
             <Input id="record-companyName" value={form.companyName ?? ''} onChange={(event) => setForm({ ...form, companyName: event.target.value })} />
           </FormGroup>
           <FormGroup>
             <Label for="record-gstin">GSTIN <span className="text-muted">(optional)</span></Label>
             <Input
               id="record-gstin"
               maxLength="15"
               invalid={Boolean(formErrors.gstin)}
               value={form.gstin ?? ''}
               onChange={(event) => {
                 const gstin = event.target.value.toUpperCase();
                 const isValidGstin = customerGstinPattern.test(gstin);
                 setForm({ ...form, gstin });
                 setGstinLookup({
                   status: isValidGstin && !isApiEnabled ? 'unavailable' : 'idle',
                   message: isValidGstin && !isApiEnabled
                     ? 'GSTIN lookup requires API mode and a configured Surepass token.'
                     : '',
                   details: null,
                 });
                 if (formErrors.gstin) setFormErrors({ ...formErrors, gstin: null });
               }}
             />
             {formErrors.gstin && <FormFeedback>{formErrors.gstin}</FormFeedback>}
             {gstinLookup.status === 'loading' && (
               <div className="small text-secondary mt-2"><Spinner size="sm" className="me-2" />Verifying GSTIN...</div>
             )}
             {gstinLookup.status === 'success' && (
               <Alert color="success" className="mt-2 mb-0 py-2">
                 <strong>Registered name:</strong> {gstinLookup.details.companyName}
                 {gstinLookup.details.tradeName && <div>Trade name: {gstinLookup.details.tradeName}</div>}
                 {gstinLookup.details.status && <div>GSTIN status: {gstinLookup.details.status}</div>}
               </Alert>
             )}
             {['error', 'unavailable'].includes(gstinLookup.status) && (
               <Alert color="warning" className="mt-2 mb-0 py-2">{gstinLookup.message}</Alert>
             )}
           </FormGroup>
           <FormGroup>
             <Label for="record-panNumber">PAN number <span className="text-muted">(optional)</span></Label>
             <Input
               id="record-panNumber"
               maxLength="10"
               invalid={Boolean(formErrors.panNumber)}
               value={form.panNumber ?? ''}
               onChange={(event) => {
                 setForm({ ...form, panNumber: event.target.value.toUpperCase() });
                 if (formErrors.panNumber) setFormErrors({ ...formErrors, panNumber: null });
               }}
             />
             {formErrors.panNumber && <FormFeedback>{formErrors.panNumber}</FormFeedback>}
           </FormGroup>
         </>
       )}
       {recordCreateModal ? (
         <footer className="customer-create-footer record-create-form-footer">
           <span>Review the details before saving.</span>
           <div>
             <Button type="button" className="customer-create-cancel" onClick={() => setModalOpen(false)}>Cancel</Button>
             <Button type="submit" className="customer-create-save" disabled={saving}>
               {saving ? <Spinner size="sm" /> : <FiCheckCircle />}
               {saving ? 'Saving...' : 'Save Record'}
             </Button>
           </div>
         </footer>
       ) : (path !== '/finance' || editingId) && !(path === '/complaints' && !editingId) && <div className="modal-compact-form-actions d-flex justify-content-end gap-2"><Button color="light" type="button" onClick={() => setModalOpen(false)}>Cancel</Button><Button color="primary" className="btn-primary-custom" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save record'}</Button></div>}
     </Form></ModalBody>
   </Modal>
   <Modal
     isOpen={Boolean(tableDetailRecord)}
     toggle={() => setTableDetailRecord(null)}
     centered
     size="lg"
     className="record-view-modal"
   >
     {tableDetailRecord && (
       <>
         <ModalHeader toggle={() => setTableDetailRecord(null)}>
           {config.title} Details
         </ModalHeader>
         <ModalBody>
           <div className="invoice-detail-grid">
             {config.cols.filter((column) => column.key in tableDetailRecord).map((column) => {
               const value = tableDetailRecord[column.key];
               const renderedValue = column.render ? column.render(value, tableDetailRecord) : value;
               return (
                 <div key={column.key}>
                   <span>{column.label}</span>
                   <strong>{renderedValue ?? (value === '' || value == null ? '—' : String(value))}</strong>
                 </div>
               );
             })}
           </div>
         </ModalBody>
       </>
     )}
   </Modal>
   <Modal isOpen={detailOpen && path === '/finance'} toggle={() => setDetailOpen(false)} centered size="md" className="invoice-details-modal">
     {detailRecord && (
       <>
         <ModalHeader toggle={() => setDetailOpen(false)}>Invoice Details</ModalHeader>
         <ModalBody>
           {invoiceDetailError && <Alert color="danger" toggle={() => setInvoiceDetailError('')}>{invoiceDetailError}</Alert>}
           <div className="invoice-detail-grid">
             <div><span>Invoice Number</span><strong>{detailRecord.invoice_number || detailRecord.id || '—'}</strong></div>
             <div><span>Status</span><Badge className={`invoice-status-badge status-${getInvoicePaymentStatus(detailRecord).toLowerCase().replace(/\s+/g, '-')}`}>{getInvoicePaymentStatus(detailRecord)}</Badge></div>
             <div><span>Customer</span><strong>{detailRecord.customer_name || detailRecord.customer || '—'}</strong></div>
             <div><span>Invoice Amount</span><strong>{formatInvoiceMoney(detailRecord.total_amount ?? detailRecord.amount)}</strong></div>
             <div><span>Invoice Date</span><strong>{detailRecord.issue_date ? new Date(`${String(detailRecord.issue_date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</strong></div>
             <div><span>Due Date</span><strong>{detailRecord.due_date ? new Date(`${String(detailRecord.due_date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</strong></div>
             <div><span>Payment Status</span><strong>{Number(detailRecord.paid_amount || 0) > 0 ? `Paid ${formatInvoiceMoney(detailRecord.paid_amount)}` : 'Not paid'}</strong></div>
           </div>
           <div className="invoice-account-summary">
             <span>Customer Account Summary</span>
             <strong>Receivables: {formatInvoiceMoney(rows.filter((invoice) => (invoice.customer_id || invoice.customer) === (detailRecord.customer_id || detailRecord.customer)).reduce((sum, invoice) => sum + Math.max(0, Number(invoice.total_amount || 0) - Number(invoice.paid_amount || 0)), 0))}</strong>
             <small>Total invoiced {formatInvoiceMoney(rows.filter((invoice) => (invoice.customer_id || invoice.customer) === (detailRecord.customer_id || detailRecord.customer)).reduce((sum, invoice) => sum + (Number(invoice.total_amount || 0) || 0), 0))} · Total paid {formatInvoiceMoney(rows.filter((invoice) => (invoice.customer_id || invoice.customer) === (detailRecord.customer_id || detailRecord.customer)).reduce((sum, invoice) => sum + (Number(invoice.paid_amount || 0) || 0), 0))}</small>
           </div>
           <div className="invoice-created-by">
             <span className="invoice-created-avatar"><FiUsers /></span>
             <div><small>Created by</small><strong>{detailRecord.created_by_name || detailRecord.created_by || user.name || user.fullName || 'NanoSpace team'}</strong><small>{detailRecord.created_at ? new Date(detailRecord.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Invoice record'}</small></div>
           </div>
         </ModalBody>
         <ModalFooter className="invoice-detail-actions">
           <Button className="invoice-action-pdf" onClick={() => openInvoicePdf('view')} disabled={Boolean(invoiceDetailBusy)}><FiEye />View PDF</Button>
           <Button className="invoice-action-pdf" onClick={() => openInvoicePdf('download')} disabled={Boolean(invoiceDetailBusy)}><FiDownload />Download PDF</Button>
           <Button className="invoice-action-print" onClick={() => openInvoicePdf('print')} disabled={Boolean(invoiceDetailBusy)}><FiPrinter />Print</Button>
           <Button className="invoice-action-email" onClick={sendInvoiceWhatsApp}><FiMessageCircle />Send WhatsApp</Button>
           <Button
             className="invoice-action-email"
             onClick={sendInvoiceEmail}
             disabled={Boolean(invoiceDetailBusy) || !detailRecord.customer_email}
             title={!detailRecord.customer_email ? 'A customer email address is not available' : undefined}
           >
             {invoiceDetailBusy === 'email' ? <Spinner size="sm" /> : <FiMail />}
             {invoiceDetailBusy === 'email' ? 'Sending...' : 'Send Email'}
           </Button>
           <Button className="invoice-action-view" onClick={() => openInvoicePdf('view')} disabled={Boolean(invoiceDetailBusy)}><FiEye />View Invoice</Button>
         </ModalFooter>
       </>
     )}
   </Modal>
   <Modal isOpen={branchPaymentOpen} toggle={() => !branchPaymentSaving && setBranchPaymentOpen(false)} centered>
     <Form onSubmit={saveBranchPaymentSettings}>
       <ModalHeader toggle={() => !branchPaymentSaving && setBranchPaymentOpen(false)}>
         Razorpay · {branchPaymentBranch?.name || 'Branch'}
       </ModalHeader>
       <ModalBody>
         <p className="text-secondary small">
           Bookings for this branch will be paid into its Razorpay account. Secrets are encrypted and never returned to the browser.
         </p>
         <p className="text-secondary small">
           The server must have <code>RAZORPAY_CREDENTIALS_ENCRYPTION_KEY</code> configured before credentials can be saved.
         </p>
         {branchPaymentError && <Alert color="danger">{branchPaymentError}</Alert>}
         {branchPaymentLoading ? (
           <div className="text-center py-3"><Spinner size="sm" color="primary" /> Loading payment settings...</div>
         ) : (
           <>
             {branchPaymentConfigured && <Alert color="success">Razorpay is configured. Leave the secret blank to keep the current Key Secret.</Alert>}
             <FormGroup>
               <Label for="branch-razorpay-key-id">Razorpay Key ID</Label>
               <Input
                 id="branch-razorpay-key-id"
                 value={branchPaymentForm.keyId}
                 placeholder="rzp_test_..."
                 autoComplete="off"
                 onChange={(event) => setBranchPaymentForm((current) => ({ ...current, keyId: event.target.value }))}
               />
             </FormGroup>
             <FormGroup>
               <Label for="branch-razorpay-key-secret">Razorpay Key Secret</Label>
               <Input
                 id="branch-razorpay-key-secret"
                 type="password"
                 value={branchPaymentForm.keySecret}
                 placeholder={branchPaymentConfigured ? 'Leave blank to keep current secret' : 'Enter branch Key Secret'}
                 autoComplete="new-password"
                 onChange={(event) => setBranchPaymentForm((current) => ({ ...current, keySecret: event.target.value }))}
               />
             </FormGroup>
           </>
         )}
       </ModalBody>
       <ModalFooter>
         <Button color="light" type="button" disabled={branchPaymentSaving} onClick={() => setBranchPaymentOpen(false)}>Cancel</Button>
         <Button color="primary" className="btn-primary-custom" type="submit" disabled={branchPaymentLoading || branchPaymentSaving}>
           {branchPaymentSaving && <Spinner size="sm" className="me-2" />}
           {branchPaymentSaving ? 'Saving...' : 'Save payment settings'}
         </Button>
       </ModalFooter>
     </Form>
   </Modal>
   <Modal
     isOpen={customerDocumentsOpen}
     toggle={() => setCustomerDocumentsOpen(false)}
     centered
     size="lg"
   >
     <ModalHeader toggle={() => setCustomerDocumentsOpen(false)}>
       Documents · {customerDocumentsCustomer?.name || customerDocumentsCustomer?.customer || customerDocumentsCustomer?.email || 'Customer'}
     </ModalHeader>
     <ModalBody>
       {customerDocumentsError && <Alert color="danger">{customerDocumentsError}</Alert>}
       {customerDocumentsLoading ? (
         <div className="text-center py-4"><Spinner color="primary" /></div>
       ) : customerDocuments.length ? (
         <div className="table-responsive">
           <table className="table align-middle">
             <thead><tr><th>Document</th><th>File</th><th>Uploaded</th><th>Status</th><th /></tr></thead>
             <tbody>
               {customerDocuments.map((document) => (
                 <tr key={document.id}>
                   <td><FiFileText className="me-2 text-primary" />{document.documentType}</td>
                   <td>{document.fileName}<small className="d-block text-secondary">{formatDocumentSize(document.size)}</small></td>
                   <td>{document.uploadedAt ? new Date(document.uploadedAt).toLocaleDateString('en-IN') : '—'}</td>
                   <td><StatusBadge status={document.status} /></td>
                   <td className="text-end">
                     <Button
                       color="light"
                       size="sm"
                       className="me-2"
                       disabled={downloadingDocumentId === document.id}
                       onClick={() => previewCustomerDocument(document)}
                       aria-label={`Preview ${document.documentType}`}
                     >
                       <FiEye className="me-1" />Preview
                     </Button>
                     <Button
                       color="light"
                       size="sm"
                       disabled={downloadingDocumentId === document.id}
                       onClick={() => downloadCustomerDocument(document)}
                       aria-label={`Download ${document.documentType}`}
                     >
                       {downloadingDocumentId === document.id
                         ? <Spinner size="sm" />
                         : <><FiDownload className="me-1" /> Download</>}
                     </Button>
                   </td>
                 </tr>
               ))}
             </tbody>
           </table>
         </div>
       ) : (
         <div className="text-center text-secondary py-4">This customer has not uploaded any documents yet.</div>
       )}
     </ModalBody>
   </Modal>
   <DocumentPreviewModal
     isOpen={Boolean(previewDocument)}
     onClose={() => {
       previewDocumentRequestRef.current += 1;
       if (previewDocumentUrlRef.current) URL.revokeObjectURL(previewDocumentUrlRef.current);
       previewDocumentUrlRef.current = '';
       setPreviewDocumentUrl('');
       setPreviewDocumentLoading(false);
       setPreviewDocument(null);
     }}
     title={previewDocument?.documentType || previewDocument?.fileName}
     fileName={previewDocument?.fileName}
     mimeType={previewDocument?.mime_type || previewDocument?.mimeType}
     previewUrl={previewDocumentUrl}
     loading={previewDocumentLoading}
     error={previewDocumentError}
   />
   <CustomerQuickCreateModal
     key={`${customerQuickCreateOpen}-${form.branch || ''}`}
     isOpen={customerQuickCreateOpen}
     onClose={() => setCustomerQuickCreateOpen(false)}
     user={user}
     branch={form.branch}
     onCreated={(customer) => {
       if (customerQuickCreateTarget === 'invoice') {
         const customerId = invoiceCustomerId(customer);
         setInvoiceCustomers((current) => [customer, ...current.filter((item) =>
           String(invoiceCustomerId(item)) !== String(customerId)
         )]);
         setForm((current) => ({
           ...current,
           customerId: String(customerId || customer.email || ''),
           customer: invoiceCustomerName(customer),
         }));
       } else if (customerQuickCreateTarget === 'complaint') {
         const customerId = String(complaintCustomerId(customer) || customer.email || '');
         setComplaintCustomers((current) => [customer, ...current.filter((item) =>
           String(complaintCustomerId(item) || item.email) !== String(customerId)
         )]);
         setForm((current) => ({
           ...current,
           customerId,
           customer: complaintCustomerName(customer),
         }));
       }
     }}
   />
   <DeleteConfirmModal
      isOpen={Boolean(recordToDelete)}
      toggle={() => setRecordToDelete(null)}
      onConfirm={confirmDeleteRecord}
      title="Are you sure you want to delete this?"
      message={recordToDelete ? `Do you really want to delete this ${config.title?.toLowerCase() || 'record'} (${recordToDelete.name || recordToDelete.customer || recordToDelete.title || recordToDelete.id || 'selected item'})? This action cannot be undone.` : 'Do you really want to delete this record? This action cannot be undone.'}
      confirmText="OK, Delete"
      cancelText="Cancel"
      busy={saving}
    />
  </>;
}
function formatDocumentSize(bytes) {
 const size = Number(bytes) || 0;
 if (size < 1024) return `${size} B`;
 if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
 return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
function readRecords(path, defaults) {
 const initialRows = defaults.map((row, index) => ({ ...row, _recordId: String(row.id || `${path}-${index}`) }));
 try {
   const parsedRows = readDemoJson(`nanospace-records:${path}`);
   if (parsedRows === null) return { rows: initialRows, notice: null };
   if (!Array.isArray(parsedRows) || parsedRows.some((row) => !row || typeof row !== 'object' || typeof row._recordId !== 'string')) {
     throw new Error(`Saved records for ${path} have an invalid format.`);
   }
   return { rows: parsedRows, notice: null };
 } catch (error) {
   console.error(`Could not load records for ${path}:`, error);
   return { rows: initialRows, notice: { color: 'danger', text: 'Saved records could not be loaded. Showing the original demo data.' } };
 }
}
