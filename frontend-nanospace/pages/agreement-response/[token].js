import { useRouter } from 'next/router';
import AgreementAcceptancePage from '../../components/agreements/AgreementAcceptancePage';

export default function AgreementResponsePage() {
  const router = useRouter();
  const token = Array.isArray(router.query.token) ? router.query.token[0] : router.query.token;
  return router.isReady ? <AgreementAcceptancePage token={token} /> : null;
}
