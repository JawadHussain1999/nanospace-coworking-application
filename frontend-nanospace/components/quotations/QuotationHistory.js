import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import { useSelector } from 'react-redux';
import { Alert, Badge, Button, Card, Input, Modal, ModalBody, ModalFooter, ModalHeader, Spinner } from 'reactstrap';
import { FiCheckCircle, FiDownload, FiEye, FiFilter, FiMail, FiPlus, FiPrinter } from 'react-icons/fi';
import DataTable, { StatusBadge } from '../shared/DataTable';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled } from '../../services/api';
import { BRANCHES } from '../../data/mockData';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const money = (amount) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(amount) || 0);

export default function QuotationHistory({ user, refreshToken = 0 }) {
  const dataChangeVersion = useDataChangeVersion();
  const router = useRouter();
  const isSuperAdmin = String(user?.role || '').toLowerCase() === 'super_admin';
  const isAllBranches = (b) => !b || String(b).trim().toLowerCase() === 'all branches';
  const [branch, setBranch] = useState('All branches');
  const localQuotations = useSelector((state) => state.workspace.quotations);
  const [apiQuotations, setApiQuotations] = useState([]);
  const [loading, setLoading] = useState(isApiEnabled);
  const [notice, setNotice] = useState('');
  const [activeQuotation, setActiveQuotation] = useState(null);
  const [actionBusy, setActionBusy] = useState('');
  const quotations = isApiEnabled
    ? apiQuotations
    : localQuotations.map((quotation) => ({
      ...quotation,
      quotationId: quotation.quotation_number || quotation.id,
    }));
  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;
    const isAll = isAllBranches(branch);
    const params = isSuperAdmin
      ? (!isAll ? { branch } : undefined)
      : (user.branch && !isAllBranches(user.branch) ? { branch: user.branch } : undefined);
    api.quotations.list(params)
      .then((response) => {
        if (!active) return;
        const updatedQuotations = getApiCollection(response).map((quotation) => ({
          ...quotation,
          id: quotation.id || quotation._id,
          quotationId: quotation.quotation_number || quotation.id || quotation._id,
        }));
        setApiQuotations(updatedQuotations);
        setActiveQuotation((current) => {
          if (!current) return current;
          const updated = updatedQuotations.find((quotation) => quotation.id === current.id);
          return updated ? { ...current, ...updated } : current;
        });
      })
      .catch((error) => {
        console.error('Could not load quotations:', error);
        if (active) setNotice(getApiErrorMessage(error, 'Quotations could not be loaded.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [dataChangeVersion, refreshToken, branch, user.branch, user.role, isSuperAdmin]);
  const isAll = isAllBranches(branch);
  const records = quotations.filter((quotation) => {
    if (isSuperAdmin) {
      return isAll || String(quotation.branch || '').trim().toLowerCase() === String(branch).trim().toLowerCase();
    }
    return !user.branch || isAllBranches(user.branch) || String(quotation.branch || '').trim().toLowerCase() === String(user.branch).trim().toLowerCase();
  });
  const quoteItems = useMemo(() => {
    if (!activeQuotation) return [];
    if (Array.isArray(activeQuotation.items)) return activeQuotation.items;
    if (typeof activeQuotation.items === 'string') {
      try {
        const parsedItems = JSON.parse(activeQuotation.items);
        return Array.isArray(parsedItems) ? parsedItems : [];
      } catch (error) {
        console.error('Could not read quotation items:', error);
        return [];
      }
    }
    return [];
  }, [activeQuotation]);
  const activeQuoteNumber = activeQuotation?.quotation_number || activeQuotation?.quotationId || activeQuotation?.id;
  const showPdf = async (mode) => {
    if (!activeQuotation?.id || !isApiEnabled) {
      setNotice('Quotation PDF is available after this quotation has been saved to the server.');
      return;
    }
    const pdfWindow = mode === 'view' || mode === 'print' ? window.open('', '_blank') : null;
    if ((mode === 'view' || mode === 'print') && !pdfWindow) {
      setNotice('Allow pop-ups to open or print the quotation PDF.');
      return;
    }
    setActionBusy(mode);
    try {
      const blob = await api.quotations.pdf(activeQuotation.id);
      const url = URL.createObjectURL(blob);
      if ((mode === 'view' || mode === 'print') && pdfWindow) {
        pdfWindow.opener = null;
        pdfWindow.location.href = url;
        if (mode === 'print') window.setTimeout(() => pdfWindow.print(), 1000);
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${activeQuoteNumber}.pdf`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      pdfWindow?.close();
      console.error(`Could not ${mode} quotation PDF:`, error);
      setNotice(getApiErrorMessage(error, 'Quotation PDF could not be opened.'));
    } finally {
      setActionBusy('');
    }
  };
  const sendQuotationEmail = async () => {
    if (!activeQuotation?.id) return;
    setActionBusy('email');
    try {
      const response = await api.quotations.sendEmail(activeQuotation.quotation_number || activeQuotation.id);
      const record = response?.data || response;
      const sentCount = Number(record?.email_sent_count) || (Number(activeQuotation.email_sent_count) || 0) + 1;
      setActiveQuotation((current) => ({ ...current, status: record?.status || 'SENT', email_sent_count: sentCount }));
      setApiQuotations((current) => current.map((quote) => (
        quote.id === activeQuotation.id ? { ...quote, status: record?.status || 'SENT', email_sent_count: sentCount } : quote
      )));
      setNotice(`Email sent successfully ${sentCount}. Quotation ${activeQuoteNumber} sent to the customer.`);
    } catch (error) {
      console.error('Could not send quotation email:', error);
      setNotice(getApiErrorMessage(error, 'Quotation email could not be sent.'));
    } finally {
      setActionBusy('');
    }
  };
  const markAccepted = async () => {
    if (!activeQuotation?.id) return;
    setActionBusy('accepted');
    try {
      const response = await api.quotations.updateStatus(activeQuotation.id, 'ACCEPTED');
      const updatedQuote = response?.data || response;
      setActiveQuotation((current) => ({ ...current, ...updatedQuote, status: 'ACCEPTED' }));
      setApiQuotations((current) => current.map((quote) => (
        quote.id === activeQuotation.id ? { ...quote, ...updatedQuote, status: 'ACCEPTED' } : quote
      )));
      setNotice(`Quotation ${activeQuoteNumber} marked as accepted.`);
    } catch (error) {
      console.error('Could not mark quotation accepted:', error);
      setNotice(getApiErrorMessage(error, 'Quotation status could not be updated.'));
    } finally {
      setActionBusy('');
    }
  };
  const columns = [
    { key: 'quotationId', label: 'Quotation ID', render: (id, row) => <button type="button" className="quote-details-link" onClick={() => setActiveQuotation(row)}>{id}</button> },
    { key: 'customer', label: 'Customer' },
    { key: 'branch', label: 'Branch' },
    { key: 'date', label: 'Created', render: (date) => new Date(date).toLocaleDateString('en-IN') },
    { key: 'amount', label: 'Amount', render: (amount) => money(amount) },
    { key: 'status', label: 'Status', render: (status) => <StatusBadge status={status} /> },
    { key: 'details', label: 'Details', render: (_, row) => <Button color="primary" outline size="sm" onClick={() => setActiveQuotation(row)}><FiEye className="me-1" />View details</Button> },
  ];

  return (
    <div className="quotation-history-page">
      <div className="page-heading-row">
        <div>
          <div className="eyebrow">NANOSPACE / SALES</div>
          <h2>Quotations</h2>
          <p>Review and manage customer quotations.</p>
        </div>
        <Button color="primary" className="quotation-new-button btn-primary-custom" onClick={() => router.push('/quotations/new')}>
          <FiPlus className="me-2" />New Quote
        </Button>
      </div>
      <Card className="panel-card border-0 mt-4">
      <div className="panel-toolbar">
        <div>
          <h3>Quotes</h3>
          <p>{records.length} quotations</p>
        </div>
        {isSuperAdmin && (
          <div className="table-tools">
            <div className="filter-select">
              <FiFilter size={15} />
              <Input
                type="select"
                bsSize="sm"
                value={branch}
                onChange={(event) => setBranch(event.target.value)}
                aria-label="Filter quotations by branch"
              >
                <option>All branches</option>
                {BRANCHES.map((item) => <option key={item}>{item}</option>)}
              </Input>
            </div>
          </div>
        )}
      </div>
      {notice && <Alert color="danger" className="m-3 mb-0">{notice}</Alert>}
      {loading ? (
        <div className="text-center py-4"><Spinner size="sm" className="me-2" />Loading quotations...</div>
      ) : (
        <DataTable columns={columns} rows={records} rowKey="id" pageSize={10} emptyMessage="Save a quotation draft to see it listed here." itemLabel="quotations" />
      )}
      <Modal isOpen={Boolean(activeQuotation)} toggle={() => setActiveQuotation(null)} centered size="lg" className="quotation-details-modal">
        {activeQuotation && (
          <>
            <ModalHeader toggle={() => setActiveQuotation(null)}>Quote Details</ModalHeader>
            <ModalBody>
              {notice && (
                <Alert color={/could not|allow pop-ups/i.test(notice) ? 'danger' : 'success'} toggle={() => setNotice('')}>
                  {notice}
                </Alert>
              )}
              <div className="quotation-detail-grid">
                <div><span>Quote Number</span><strong>{activeQuoteNumber || '—'}</strong></div>
                <div><span>Status</span><Badge color="light" className="quote-detail-status">{String(activeQuotation.status || 'Draft').toUpperCase()}</Badge></div>
                <div><span>Customer</span><strong>{activeQuotation.customer_name || activeQuotation.customer || '—'}</strong></div>
                <div><span>Quote Amount</span><strong>{money(activeQuotation.total_amount ?? activeQuotation.amount)}</strong></div>
                <div><span>Quote Date</span><strong>{activeQuotation.created_at || activeQuotation.date ? new Date(activeQuotation.created_at || activeQuotation.date).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</strong></div>
                <div><span>Expiry date</span><strong>{activeQuotation.valid_until ? new Date(`${String(activeQuotation.valid_until).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</strong></div>
                <div><span>Reference #</span><strong>{activeQuotation.reference_number || activeQuotation.referenceNumber || 'N/A'}</strong></div>
              </div>
              <div className="quotation-detail-items">
                <h6>Item conversion details</h6>
                <div className="table-responsive">
                  <table className="table align-middle mb-0">
                    <thead><tr><th>Item</th><th className="text-end">Quoted</th><th className="text-end">To DC</th><th className="text-end">To Invoice</th><th className="text-end">Remaining</th></tr></thead>
                    <tbody>
                      {quoteItems.length ? quoteItems.map((item, index) => (
                        <tr key={item.inventoryItemId || item.id || `${item.name}-${index}`}>
                          <td>{item.name || item.description || 'Item'}</td>
                          <td className="text-end">{item.quantity || item.qty || 1}</td>
                          <td className="text-end conversion-dc">0</td>
                          <td className="text-end conversion-invoice">0</td>
                          <td className="text-end conversion-remaining">{item.quantity || item.qty || 1}</td>
                        </tr>
                      )) : <tr><td colSpan="5" className="text-center">No line items were included.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </ModalBody>
            <ModalFooter className="quotation-detail-actions">
              <div className="quotation-detail-action-grid">
                <Button className="action-view" onClick={() => showPdf('view')} disabled={Boolean(actionBusy)}><FiEye />View PDF</Button>
                <Button className="action-print" onClick={() => showPdf('print')} disabled={Boolean(actionBusy)}><FiPrinter />Print PDF</Button>
                <Button className="action-download" onClick={() => showPdf('download')} disabled={Boolean(actionBusy)}><FiDownload />Download PDF</Button>
                <Button className="action-email" onClick={sendQuotationEmail} disabled={Boolean(actionBusy) || !isApiEnabled}><FiMail />{Number(activeQuotation.email_sent_count) > 0 ? `Email sent successfully ${activeQuotation.email_sent_count}` : 'Send Email'}</Button>
              {isApiEnabled && activeQuotation.status !== 'ACCEPTED' && (
                <Button className="action-accepted" onClick={markAccepted} disabled={Boolean(actionBusy)}><FiCheckCircle />Mark as Accepted</Button>
              )}
              </div>
            </ModalFooter>
          </>
        )}
      </Modal>
      </Card>
    </div>
  );
}
