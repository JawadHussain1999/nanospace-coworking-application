import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { Alert } from 'reactstrap';
import AppLayout from '../components/layout/AppLayout';
import PageContent from '../components/records/PageContent';
import InvoiceBuilder from '../components/records/InvoiceBuilder';
import CustomerCreatePage from '../components/customers/CustomerCreatePage';
import { useAuth } from '../context/AuthContext';
import BookingExperience from '../components/bookings/BookingExperience';
import QuotationBuilder from '../components/quotations/QuotationBuilder';
import QuotationHistory from '../components/quotations/QuotationHistory';
import VisitorsManagement from '../components/visitors/VisitorsManagement';
import WorkspaceManagement from '../components/workspace/WorkspaceManagement';
import InventoryManagement from '../components/inventory/InventoryManagement';
import AttendanceManagement from '../components/attendance/AttendanceManagement';
import UserAccountsManagement from '../components/users/UserAccountsManagement';
import KycDocumentsManagement from '../components/customers/KycDocumentsManagement';
import BackupsManagement from '../components/settings/BackupsManagement';
import BulkImportManagement from '../components/settings/BulkImportManagement';
import OtherServicesDirectory from '../components/services/OtherServicesDirectory';
import AgreementManagement from '../components/agreements/AgreementManagement';
import { getMenuForRole } from '../utils/permissions';
import { isApiEnabled } from '../services/api';

export default function DynamicPage() {
  const [quotationRefresh, setQuotationRefresh] = useState(0);
  const router = useRouter();
  const { user, ready } = useAuth();
  const path = `/${Array.isArray(router.query.slug) ? router.query.slug.join('/') : ''}`;
  const menu = user ? getMenuForRole(user.role) : [];
  const canAccessQuotations = menu.some((group) => group.items.some((item) => item.path === '/quotations')) &&
    !['customer', 'employee'].includes(user?.role);
  const canAccessVisitors = menu.some((group) => group.items.some((item) => item.path === '/visitors'));
  const canAccessFinance = menu.some((group) => group.items.some((item) => item.path === '/finance'));
  const canCreateCustomer = menu.some((group) => group.items.some((item) => item.path === '/customers')) &&
    ['super_admin', 'branch_admin', 'reception_admin'].includes(user?.role);
  const canAccessOtherServices = menu.some((group) => group.items.some((item) => item.path === '/other-services'));
  const isOtherServicesDetail = path.startsWith('/other-services/');
  const isAllowedRoute = menu.some((group) => group.items.some((item) => item.path === path)) ||
    (isOtherServicesDetail && canAccessOtherServices) ||
    (path === '/quotations/new' && canAccessQuotations) ||
    (path === '/visitors/new' && canAccessVisitors) ||
    (path === '/finance/new' && canAccessFinance) ||
    (path === '/customers/new' && canCreateCustomer) ||
    (['/new-booking', '/in-person-booking', '/book-workspace'].includes(path) && ['super_admin', 'branch_admin', 'reception_admin', 'customer'].includes(user?.role));

  useEffect(() => {
    if (!ready || !router.isReady) return;
    if (!user) {
      router.replace('/');
      return;
    }
    if (!isAllowedRoute) router.replace('/dashboard');
  }, [isAllowedRoute, ready, router, user]);

  if (!ready || !user || !router.isReady || !isAllowedRoute) return null;

  if (['branch_admin', 'reception_admin'].includes(user.role) && !user.branch) {
    return <AppLayout><Alert color="warning">Your account has no branch assigned. Contact a Super Admin to configure your branch access.</Alert></AppLayout>;
  }

  const invoiceId = typeof router.query.invoiceId === 'string' ? router.query.invoiceId : '';
  const title = path === '/finance/new' ? (invoiceId ? 'Edit Invoice' : 'New Invoice') : path === '/customers/new' ? 'Add New Customer' : path.startsWith('/other-services') ? 'Other Services' : path.startsWith('/visitors') ? (path.endsWith('/new') ? 'New Visitor' : 'Visitors') : path.split('/')[1]?.replace(/-/g, ' ') || 'NanoSpace';
  let content;
  if (path === '/in-person-booking' || path === '/new-booking' || path === '/book-workspace') content = <BookingExperience user={user} />;
  else if (path === '/quotations' && canAccessQuotations) content = <QuotationHistory user={user} refreshToken={quotationRefresh} />;
  else if (path === '/quotations/new' && canAccessQuotations) content = <QuotationBuilder user={user} onSaved={() => setQuotationRefresh((current) => current + 1)} />;
  else if ((path === '/visitors' || path === '/visitors/new') && canAccessVisitors) content = <VisitorsManagement user={user} isNew={path === '/visitors/new'} />;
  else if (path === '/finance/new' && canAccessFinance) content = <InvoiceBuilder user={user} invoiceId={invoiceId} />;
  else if (path === '/customers/new' && canCreateCustomer) content = <CustomerCreatePage user={user} />;
  else if (path === '/workspace') content = <WorkspaceManagement user={user} />;
  else if (path === '/documents') content = <KycDocumentsManagement user={user} />;
  else if (path === '/inventory') content = <InventoryManagement user={user} />;
  else if (path === '/attendance') content = <AttendanceManagement user={user} />;
  else if (path === '/settings') content = <UserAccountsManagement user={user} />;
  else if (path === '/backups' && user.role === 'super_admin') content = <BackupsManagement />;
  else if (path === '/bulk-import') content = <BulkImportManagement user={user} />;
  else if (path === '/other-services' || isOtherServicesDetail) content = (
    <OtherServicesDirectory
      user={user}
      categorySlug={isOtherServicesDetail ? decodeURIComponent(path.slice('/other-services/'.length)) : ''}
    />
  );
  else if (path === '/agreements') content = isApiEnabled
    ? <AgreementManagement user={user} />
    : <PageContent path={path} user={user} />;
  else content = <PageContent key={path} path={path} user={user} />;

  return (
    <AppLayout>
      <Head><title>{title} | NanoSpace</title></Head>
      {content}
    </AppLayout>
  );
}
