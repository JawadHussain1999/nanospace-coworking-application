import { useEffect, useState } from 'react';
import Head from 'next/head';
import Image from 'next/image';
import { Alert, Spinner } from 'reactstrap';
import AgreementAcceptanceForm from './AgreementAcceptanceForm';
import { api, getApiErrorMessage, getApiPayload } from '../../services/api';

export default function AgreementAcceptancePage({ token }) {
  const [agreement, setAgreement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    api.agreementSigning.detail(token)
      .then((response) => {
        if (!active) return;
        const record = getApiPayload(response);
        if (record?.status === 'ACCEPTED') {
          setSuccess(`Agreement ${record.agreement_number} has already been accepted and saved.`);
        } else {
          setAgreement(record);
        }
      })
      .catch((requestError) => {
        console.error('Could not load agreement signing link:', requestError);
        if (active) setError(getApiErrorMessage(requestError, 'This agreement link could not be opened.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  const openPdf = async () => {
    const pdfWindow = window.open('', '_blank');
    if (!pdfWindow) {
      setError('Allow pop-ups to preview the agreement PDF.');
      return;
    }
    try {
      const pdf = await api.agreementSigning.pdf(token);
      const url = URL.createObjectURL(pdf);
      pdfWindow.opener = null;
      pdfWindow.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (requestError) {
      pdfWindow.close();
      console.error('Could not open agreement PDF:', requestError);
      setError(getApiErrorMessage(requestError, 'Agreement PDF could not be opened.'));
    }
  };

  const accept = async (formData) => {
    setSubmitting(true);
    setError('');
    try {
      const record = getApiPayload(await api.agreementSigning.accept(token, formData));
      setAgreement(null);
      setSuccess(`Agreement ${record.agreementNumber} was signed and saved successfully. A confirmation has been recorded.`);
    } catch (requestError) {
      console.error('Could not save customer agreement acceptance:', requestError);
      throw new Error(getApiErrorMessage(requestError, 'The agreement could not be signed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="agreement-public-page">
      <Head><title>Review agreement | NanoSpace</title></Head>
      <div className="agreement-public-topbar">
        <Image src="/nanospace-logo.png" alt="NanoSpace" width={154} height={40} priority />
        <span>Secure agreement review</span>
      </div>
      <main className="agreement-public-card">
        <div className="eyebrow">NANOSPACE / CUSTOMER AGREEMENT</div>
        <h1>Review your agreement</h1>
        <p>Review the agreement carefully before confirming your acceptance.</p>
        {loading ? (
          <div className="agreement-public-loading"><Spinner color="primary" /> Loading secure agreement…</div>
        ) : success ? (
          <Alert color="success" className="agreement-public-result">{success}</Alert>
        ) : error && !agreement ? (
          <Alert color="danger" className="agreement-public-result">{error}</Alert>
        ) : agreement ? (
          <>
            {error && <Alert color="danger">{error}</Alert>}
            <AgreementAcceptanceForm
              agreement={agreement}
              onAccept={accept}
              onReviewPdf={openPdf}
              submitting={submitting}
            />
          </>
        ) : null}
      </main>
      <footer className="agreement-public-footer">NanoSpace Co-Working · Please contact your branch if you need help with this agreement.</footer>
    </div>
  );
}
