import { useEffect, useRef, useState } from 'react';

function isIosDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

function isMobileDevice() {
  return /android|iphone|ipad|ipod|mobile/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
}

export default function PWAInstallPrompt() {
  const deferredPrompt = useRef(null);
  const [installAvailable, setInstallAvailable] = useState(false);
  const [iosDevice, setIosDevice] = useState(false);
  const [mobileDevice, setMobileDevice] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [installNotice, setInstallNotice] = useState('');

  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/service-worker.js')
        .catch((error) => console.error('NanoSpace offline support could not be enabled:', error));
    }

    if (isStandalone()) return undefined;
    const deviceDetectionTimer = window.setTimeout(() => {
      setIosDevice(isIosDevice());
      setMobileDevice(isMobileDevice());
    }, 0);

    const handleInstallPrompt = (event) => {
      event.preventDefault();
      deferredPrompt.current = event;
      setInstallAvailable(true);
    };
    const handleInstalled = () => {
      deferredPrompt.current = null;
      setInstallAvailable(false);
      setShowInstallHelp(false);
      setInstallNotice('');
    };

    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.clearTimeout(deviceDetectionTimer);
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const installApp = async () => {
    if (!deferredPrompt.current) {
      setInstallNotice('');
      setShowInstallHelp((visible) => !visible);
      return;
    }

    try {
      const promptEvent = deferredPrompt.current;
      deferredPrompt.current = null;
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'dismissed') {
        setInstallNotice('Chrome closed the install prompt, so NanoSpace was not installed.');
        setShowInstallHelp(true);
      }
    } catch (error) {
      console.error('NanoSpace could not complete the install prompt:', error);
      setInstallNotice('Chrome could not open the install prompt. Check that the site is installable and try again.');
      setShowInstallHelp(true);
    } finally {
      setInstallAvailable(false);
    }
  };

  if (!installAvailable && !mobileDevice) return null;

  return (
    <div className="pwa-install">
      {showInstallHelp && (
        <div className="pwa-install-help" id="pwa-install-help" role="dialog" aria-labelledby="pwa-install-title">
          <button
            className="pwa-install-close"
            type="button"
            aria-label="Close installation instructions"
            onClick={() => setShowInstallHelp(false)}
          >
            ×
          </button>
          <strong id="pwa-install-title">{installNotice ? 'Installation not completed' : iosDevice ? 'Add NanoSpace to your Home Screen' : 'Install the NanoSpace app'}</strong>
          <p>
            {installNotice || (iosDevice
              ? <>Tap the Share button in your browser, then choose <b>Add to Home Screen</b> and tap Add.</>
              : <>This browser has not made its direct install prompt available yet. Open NanoSpace in an up-to-date Chrome browser over HTTPS, then tap here again. If NanoSpace is already installed, open it from your Home Screen.</>)}
          </p>
        </div>
      )}
      <button
        className="pwa-install-button"
        type="button"
        aria-label={iosDevice
          ? 'Show how to add NanoSpace to your Home Screen'
          : installAvailable ? 'Install NanoSpace now' : 'Install the NanoSpace app'}
        aria-expanded={showInstallHelp}
        aria-controls={mobileDevice ? 'pwa-install-help' : undefined}
        title={iosDevice ? 'Add NanoSpace to your Home Screen' : 'Install NanoSpace'}
        onClick={installApp}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
          <rect x="6.25" y="2.25" width="11.5" height="19.5" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
          <path d="M12 7v7m0 0 2.5-2.5M12 14l-2.5-2.5M10 18h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <style jsx>{`
        .pwa-install {
          position: fixed;
          z-index: 1050;
          right: max(18px, env(safe-area-inset-right));
          bottom: max(18px, env(safe-area-inset-bottom));
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
        }
        .pwa-install-button {
          display: grid;
          width: 58px;
          height: 58px;
          padding: 0;
          place-items: center;
          border: 0;
          border-radius: 50%;
          background: #111fc9;
          color: #fff;
          box-shadow: 0 8px 24px #111fc94a, 0 0 0 3px #ffffffd9;
          cursor: pointer;
          transition: transform 160ms ease, box-shadow 160ms ease;
        }
        .pwa-install-button svg { width: 29px; height: 29px; }
        .pwa-install-button:hover { transform: translateY(-2px); box-shadow: 0 11px 28px #111fc957, 0 0 0 3px #ffffffd9; }
        .pwa-install-button:active { transform: scale(0.96); }
        .pwa-install-button:focus-visible, .pwa-install-close:focus-visible {
          outline: 3px solid #f3232d;
          outline-offset: 3px;
        }
        .pwa-install-help {
          position: relative;
          width: min(330px, calc(100vw - 36px));
          padding: 20px;
          border: 1px solid #e3e7f2;
          border-radius: 16px;
          background: #fff;
          color: #172044;
          box-shadow: 0 14px 40px #101b4426;
        }
        .pwa-install-help strong { display: block; padding-right: 20px; font-size: 15px; }
        .pwa-install-help p { margin: 8px 0 0; color: #626b83; font-size: 13px; line-height: 1.55; }
        .pwa-install-close {
          position: absolute;
          top: 10px;
          right: 12px;
          border: 0;
          background: transparent;
          color: #626b83;
          font-size: 23px;
          line-height: 1;
          cursor: pointer;
        }
        @media (max-width: 575px) {
          .pwa-install { right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom)); }
        }
      `}</style>
    </div>
  );
}
