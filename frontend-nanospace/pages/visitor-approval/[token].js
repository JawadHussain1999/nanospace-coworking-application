import { useRouter } from 'next/router';
import VisitorApprovalPage from '../../components/visitors/VisitorApprovalPage';

export default function VisitorResponsePage() {
  const router = useRouter();
  const token = Array.isArray(router.query.token) ? router.query.token[0] : router.query.token;
  return router.isReady ? <VisitorApprovalPage token={token} /> : null;
}
