import { Provider } from 'react-redux';
import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { makeStore } from '../store';
import { hydrateInventory } from '../store/slices/inventorySlice';
import { hydrateAttendance } from '../store/slices/attendanceSlice';
import { hydrateUserAccounts } from '../store/slices/userAccountsSlice';
import { hydrateWorkspace } from '../store/slices/workspaceSlice';
import { setDemoDataLoaded } from '../store/slices/appSlice';
import { readDemoJson, writeDemoJson } from '../services/demoStorage';
import { isApiEnabled } from '../services/api';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'react-datepicker/dist/react-datepicker.css';
import 'react-toastify/dist/ReactToastify.css';
import '../styles/globals.css';
import { AuthProvider } from '../context/AuthContext';
import { ToastContainer } from 'react-toastify';
import PWAInstallPrompt from '../components/shared/PWAInstallPrompt';

export default function App({ Component, pageProps }) {
  const [store] = useState(makeStore);
  return (
    <Provider store={store}>
      <AuthProvider>
        <Head>
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="theme-color" content="#111fc9" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-title" content="NanoSpace" />
          <meta name="apple-mobile-web-app-status-bar-style" content="default" />
          <link rel="manifest" href="/manifest.json" />
          <link rel="icon" type="image/png" href="/Favicon.png" />
          <link rel="apple-touch-icon" href="/Favicon.png" />
        </Head>
        <AppContent Component={Component} pageProps={pageProps} />
        <PWAInstallPrompt />
        <ToastContainer
          position="top-right"
          autoClose={3500}
          hideProgressBar={false}
          newestOnTop
          closeOnClick
          rtl={false}
          pauseOnFocusLoss
          draggable
          pauseOnHover
          theme="colored"
        />
      </AuthProvider>
    </Provider>
  );
}

function AppContent({ Component, pageProps }) {
  const router = useRouter();
  const dispatch = useDispatch();
  const inventory = useSelector((state) => state.inventory);
  const attendance = useSelector((state) => state.attendance);
  const userAccounts = useSelector((state) => state.userAccounts);
  const workspace = useSelector((state) => state.workspace);
  const demoDataLoaded = useSelector((state) => state.app.demoDataLoaded);
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    const disableAutocomplete = (node) => {
      if (!(node instanceof HTMLElement)) return;

      const forms = node.matches('form') ? [node] : [];
      forms.push(...node.querySelectorAll('form'));
      forms.forEach((form) => form.setAttribute('autocomplete', 'off'));

      node.querySelectorAll('input:not([type="hidden"]), textarea, select')
        .forEach((field) => field.setAttribute('autocomplete', 'off'));
      if (node.matches('input:not([type="hidden"]), textarea, select')) {
        node.setAttribute('autocomplete', 'off');
      }
    };

    disableAutocomplete(document.body);
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(disableAutocomplete);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let showLoaderTimeout;
    const handleRouteStart = (_url, { shallow } = {}) => {
      if (shallow) return;
      clearTimeout(showLoaderTimeout);
      showLoaderTimeout = setTimeout(() => setRouteLoading(true), 120);
    };
    const handleRouteEnd = () => {
      clearTimeout(showLoaderTimeout);
      setRouteLoading(false);
    };

    router.events.on('routeChangeStart', handleRouteStart);
    router.events.on('routeChangeComplete', handleRouteEnd);
    router.events.on('routeChangeError', handleRouteEnd);

    return () => {
      clearTimeout(showLoaderTimeout);
      router.events.off('routeChangeStart', handleRouteStart);
      router.events.off('routeChangeComplete', handleRouteEnd);
      router.events.off('routeChangeError', handleRouteEnd);
    };
  }, [router.events]);

  useEffect(() => {
    if (isApiEnabled) {
      dispatch(setDemoDataLoaded());
      return;
    }
    const loadArray = (key, isValid, hydrate) => {
      try {
        const savedValue = readDemoJson(key);
        if (savedValue === null) return;
        if (!Array.isArray(savedValue) || !savedValue.every((item) => item && isValid(item))) {
          throw new Error('Saved demo data has an invalid format.');
        }
        dispatch(hydrate(savedValue));
      } catch (error) {
        console.error(`Could not load ${key}:`, error);
      }
    };
    loadArray(
      'nanospace-inventory',
      (item) => typeof item.id === 'string' && typeof item.name === 'string' &&
        Number.isFinite(Number(item.rate)) && typeof item.unit === 'string',
      hydrateInventory,
    );
    loadArray(
      'nanospace-attendance',
      (item) => typeof item.id === 'string' && typeof item.email === 'string' &&
        typeof item.date === 'string' && typeof item.clockIn === 'string',
      hydrateAttendance,
    );
    loadArray(
      'nanospace-user-accounts',
      (item) => typeof item.email === 'string' && typeof item.name === 'string' &&
        ['super_admin', 'branch_admin', 'reception_admin', 'employee', 'customer'].includes(item.role) &&
        ['Active', 'Inactive'].includes(item.status),
      hydrateUserAccounts,
    );
    let savedWorkspace;
    try {
      savedWorkspace = readDemoJson('nanospace-workspace');
    } catch (error) {
      console.error('Could not read nanospace-workspace:', error);
    }
    if (savedWorkspace !== null) {
      try {
        if (!savedWorkspace || !Array.isArray(savedWorkspace.bookings) || !Array.isArray(savedWorkspace.quotations)) {
          throw new Error('Saved workspace data has an invalid format.');
        }
        dispatch(hydrateWorkspace(savedWorkspace));
      } catch (error) {
        console.error('Could not load nanospace-workspace:', error);
      }
    }
    dispatch(setDemoDataLoaded());
  }, [dispatch]);

  useEffect(() => {
    if (!demoDataLoaded || isApiEnabled) return;
    const values = [
      ['nanospace-inventory', inventory],
      ['nanospace-attendance', attendance],
      ['nanospace-user-accounts', userAccounts],
      ['nanospace-workspace', workspace],
    ];
    values.forEach(([key, value]) => {
      try {
        writeDemoJson(key, value);
      } catch (error) {
        console.error(`Could not save ${key}:`, error);
      }
    });
  }, [attendance, demoDataLoaded, inventory, userAccounts, workspace]);

  return (
    <>
      <Component {...pageProps} />
      {routeLoading && (
        <div className="page-transition-loader" role="status" aria-label="Loading page" aria-live="polite" aria-busy="true">
          <span className="page-transition-progress" aria-hidden="true" />
        </div>
      )}
    </>
  );
}
