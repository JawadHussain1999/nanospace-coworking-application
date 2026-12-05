import { useEffect, useState } from 'react';
import Head from 'next/head';
import Image from 'next/image';
import { Alert, Button, Spinner } from 'reactstrap';
import { api, getApiErrorMessage, getApiPayload } from '../../services/api';

const formatVisitTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

export default function VisitorApprovalPage({ token }) {
  const [visitor, setVisitor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    api.visitorApproval.detail(token)
      .then((response) => {
        if (active) setVisitor(getApiPayload(response));
      })
      .catch((requestError) => {
        console.error('Could not load visitor approval request:', requestError);
        if (active) setError(getApiErrorMessage(requestError, 'This visitor approval link could not be opened.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  const respond = async (decision) => {
    setSubmitting(true);
    setError('');
    try {
      const response = await api.visitorApproval.respond(token, decision);
      const result = getApiPayload(response);
      setVisitor((current) => ({ ...current, status: result.status }));
    } catch (requestError) {
      console.error('Could not save visitor approval decision:', requestError);
      const currentStatus = requestError.response?.data?.data?.status;
      if (currentStatus) {
        setVisitor((current) => ({ ...current, status: currentStatus }));
      } else if (requestError.response?.status === 410) {
        setVisitor((current) => ({ ...current, status: 'EXPIRED' }));
      } else {
        setError(getApiErrorMessage(requestError, 'Your decision could not be saved. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resultMessage = {
    APPROVED: 'You approved this visitor. NanoSpace staff can now allow entry.',
    DECLINED: 'You declined this visitor. The visitor must not be admitted.',
    EXPIRED: 'This approval link has expired. Contact your NanoSpace branch for help.',
  }[visitor?.status];

  return (
    <div className="agreement-public-page">
      <Head><title>Visitor approval | NanoSpace</title></Head>
      <div className="agreement-public-topbar">
        <Image src="/nanospace-logo.png" alt="NanoSpace" width={154} height={40} priority />
        <span>Secure visitor approval</span>
      </div>
      <main className="agreement-public-card visitor-approval-card">
        <div className="eyebrow">NANOSPACE / VISITOR REQUEST</div>
        <h1>Review visitor request</h1>
        <p>Approve only if you recognize this visit. Entry is not allowed until you approve.</p>
        {loading ? (
          <div className="agreement-public-loading"><Spinner color="primary" /> Loading visitor request…</div>
        ) : error && !visitor ? (
          <Alert color="danger" className="agreement-public-result">{error}</Alert>
        ) : visitor ? (
          <>
            {error && <Alert color="danger">{error}</Alert>}
            <dl className="visitor-approval-details">
              <div><dt>Visitor</dt><dd>{visitor.visitor_name}</dd></div>
              {visitor.company_name && <div><dt>Company</dt><dd>{visitor.company_name}</dd></div>}
              <div><dt>Purpose</dt><dd>{visitor.visit_reason || '—'}</dd></div>
              <div><dt>Customer</dt><dd>{visitor.customer_name || '—'}</dd></div>
              <div><dt>NanoSpace branch</dt><dd>{visitor.branch_name || '—'}</dd></div>
              <div><dt>Visit time</dt><dd>{formatVisitTime(visitor.check_in_at)}</dd></div>
            </dl>
            {resultMessage ? (
              <Alert color={visitor.status === 'APPROVED' ? 'success' : 'warning'} className="agreement-public-result">
                {resultMessage}
              </Alert>
            ) : visitor.status === 'PENDING' ? (
              <div className="visitor-approval-actions">
                <Button color="danger" outline disabled={submitting} onClick={() => respond('DECLINED')}>
                  {submitting ? <Spinner size="sm" className="me-2" /> : null}Decline
                </Button>
                <Button color="primary" disabled={submitting} onClick={() => respond('APPROVED')}>
                  {submitting ? <Spinner size="sm" className="me-2" /> : null}Approve visitor
                </Button>
              </div>
            ) : (
              <Alert color="secondary" className="agreement-public-result">
                This request does not need customer approval.
              </Alert>
            )}
          </>
        ) : null}
      </main>
      <footer className="agreement-public-footer">NanoSpace Co-Working · Contact your branch if you need help with this request.</footer>
    </div>
  );
}
