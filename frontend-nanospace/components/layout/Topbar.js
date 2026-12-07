import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/router';
import Wave from 'react-wavify';
import {
  FiArrowUpRight,
  FiMenu,
  FiBell,
  FiChevronDown,
  FiLogOut,
  FiUser,
  FiClock,
  FiCalendar,
  FiCamera,
  FiUpload,
  FiTrash2,
  FiMoon,
  FiSun,
} from 'react-icons/fi';
import {
  Alert,
  Badge,
  Button,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  Form,
  FormGroup,
  Input,
  Label,
  Modal,
  ModalBody,
  ModalHeader,
  Spinner,
} from 'reactstrap';
import { getMenuForRole, ROLE_LABELS } from '../../utils/permissions';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled } from '../../services/api';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';
import UserAvatar from '../shared/UserAvatar';
import ConnectedNetwork from './ConnectedNetwork';
import { showSuccess, showError } from '../../utils/toast';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';

const subscribeToReducedMotion = (onChange) => {
  const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  mediaQuery.addEventListener('change', onChange);
  return () => mediaQuery.removeEventListener('change', onChange);
};
const getReducedMotionPreference = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const getServerReducedMotionPreference = () => false;
const DEFAULT_DEMO_NOTIFICATIONS = [
  { id: 'demo-notification-booking', title: 'New booking received', message: 'A workspace booking is ready to review.', read: false, createdAt: '2026-10-23T09:15:00' },
  { id: 'demo-notification-agreement', title: 'Agreement accepted by customer', message: 'A customer accepted an agreement that is ready to view.', read: false, createdAt: '2026-10-22T16:45:00' },
  { id: 'demo-notification-kyc', title: 'KYC document submitted', message: 'A customer submitted a document for review.', read: false, createdAt: '2026-10-22T15:15:00' },
  { id: 'demo-notification-payment', title: 'Payment received', message: 'A customer payment was recorded.', read: false, createdAt: '2026-10-22T14:30:00' },
];

function getNotificationDestination(notification, user) {
  const content = `${notification.title || notification.subject || ''} ${notification.message || notification.body || ''}`.toLowerCase();
  const routes = [
    { match: /\b(kyc|document|documents)\b/, path: '/documents', label: 'View documents' },
    { match: /\b(booking|reservation)\b/, path: '/bookings', label: 'View booking' },
    { match: /\bagreement\b/, path: '/agreements', label: 'View agreement' },
    { match: /\b(complaint|support ticket)\b/, path: '/complaints', label: 'View complaint' },
    { match: /\b(quotation|quote|proposal)\b/, path: '/quotations', label: 'View quotation' },
    { match: /\b(payment|reminder|balance)\b/, path: '/reminders', label: 'View payment' },
    { match: /\binvoice\b/, path: '/finance', fallbackPath: '/reminders', label: 'View invoice' },
    { match: /\b(attendance|clocked in|clocked out)\b/, path: '/attendance', label: 'View attendance' },
    { match: /\b(leave request|leave)\b/, path: '/leave', label: 'View leave request' },
    { match: /\b(payroll|salary)\b/, path: '/payroll', label: 'View payroll' },
    { match: /\b(customer|client)\b/, path: '/customers', label: 'View customer' },
  ];
  const availablePaths = new Set(
    getMenuForRole(user?.role).flatMap((group) => group.items.map((item) => item.path))
  );
  return routes
    .filter((route) => route.match.test(content))
    .map((route) => ({
      ...route,
      path: availablePaths.has(route.path) ? route.path : route.fallbackPath,
    }))
    .find((route) => route.path && availablePaths.has(route.path)) || null;
}

export function TopbarLiveClock() {
  const [time, setTime] = useState(null);

  useEffect(() => {
    const initialUpdate = setTimeout(() => setTime(new Date()), 0);
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => {
      clearTimeout(initialUpdate);
      clearInterval(interval);
    };
  }, []);

  if (!time) {
    return (
      <div className="topbar-clock-pill">
        <div className="topbar-clock-live-badge">
          <span className="live-dot-pulse" />
          <span className="live-text-tag">LIVE</span>
        </div>
        <div className="topbar-clock-digits">
          <FiClock className="topbar-clock-icon" size={14} />
          <span>--:--:-- --</span>
        </div>
      </div>
    );
  }

  const timeStr = time.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  const dateStr = time.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="topbar-clock-pill" title="Current system time (12-hour format)">
      <div className="topbar-clock-live-badge">
        <span className="live-dot-pulse" />
        <span className="live-text-tag">LIVE</span>
      </div>
      <div className="topbar-clock-digits">
        <FiClock className="topbar-clock-icon" size={14} />
        <span>{timeStr}</span>
      </div>
      <span className="topbar-clock-sep">•</span>
      <div className="topbar-clock-calendar">
        <FiCalendar className="topbar-calendar-icon" size={13} />
        <span>{dateStr}</span>
      </div>
    </div>
  );
}

export default function Topbar({ user, darkMode, onToggleTheme, onMenu, onLogout, onSaveProfile }) {
  const dataChangeVersion = useDataChangeVersion();
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotionPreference,
    getServerReducedMotionPreference,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profile, setProfile] = useState({
    name: user?.name || '',
    email: user?.email || '',
    avatar: user?.avatar || user?.avatarUrl || null,
  });
  const [profileError, setProfileError] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [notifications, setNotifications] = useState(() => {
    if (isApiEnabled) return [];
    try {
      const saved = readDemoJson('nanospace-demo-notifications');
      return Array.isArray(saved) ? saved : DEFAULT_DEMO_NOTIFICATIONS;
    } catch (error) {
      console.error('Could not load demo notifications:', error);
      return DEFAULT_DEMO_NOTIFICATIONS;
    }
  });
  const [notificationError, setNotificationError] = useState('');
  const [notificationsLoading, setNotificationsLoading] = useState(isApiEnabled);
  const router = useRouter();
  const pathSegment = router.asPath.split(/[?#]/)[0].split('/')[1] || 'dashboard';
  const title = pathSegment.replace(/-/g, ' ').replace(/^./, (character) => character.toUpperCase());
  const unreadCount = notifications.filter((notification) => !notification.read && !notification.isRead).length;

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;

    const loadNotifications = async (isBackgroundPoll = false) => {
      try {
        const response = await api.notifications.list();
        if (!active) return;
        const rawList = getApiCollection(response);
        const mapped = rawList.map((notification) => ({
          ...notification,
          id: notification.id || notification._id,
          read: Boolean(notification.read_at || notification.read || notification.isRead),
          createdAt: notification.created_at || notification.createdAt,
        }));

        if (isBackgroundPoll) {
          setNotifications((prev) => {
            const prevIds = new Set(prev.map((n) => n.id));
            const newOnes = mapped.filter((n) => !prevIds.has(n.id) && !n.read);
            if (newOnes.length > 0) {
              const newest = newOnes[0];
              showSuccess(`🔔 ${newest.title || 'New notification'}`);
            }
            return mapped;
          });
        } else {
          setNotifications(mapped);
        }
      } catch (error) {
        if (!isBackgroundPoll) {
          console.error('Could not load notifications:', error);
          if (active) setNotificationError(getApiErrorMessage(error, 'Notifications could not be loaded.'));
        }
      } finally {
        if (active && !isBackgroundPoll) setNotificationsLoading(false);
      }
    };

    loadNotifications(dataChangeVersion > 0);

    // Auto-poll every 12 seconds so Super Admin and Branch Admin see bookings live
    const pollTimer = setInterval(() => {
      loadNotifications(true);
    }, 12000);

    return () => {
      active = false;
      clearInterval(pollTimer);
    };
  }, [dataChangeVersion, user?.id]);

  const openProfile = () => {
    setProfile({
      name: user?.name || '',
      email: user?.email || '',
      avatar: user?.avatar || user?.avatarUrl || null,
    });
    setProfileError('');
    setProfileModalOpen(true);
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      showError('Please select a valid image file (PNG, JPG, WEBP, GIF).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      showError('Image size must be less than 5MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      setProfile((prev) => ({ ...prev, avatar: event.target.result }));
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = () => {
    setProfile((prev) => ({ ...prev, avatar: null }));
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileSaving(true);
    setProfileError('');
    try {
      const res = await onSaveProfile(profile);
      if (res && res.ok === false) {
        const msg = res.message || 'Could not save profile changes.';
        setProfileError(msg);
        showError(msg);
        return;
      }
      showSuccess('Profile updated successfully!');
      setProfileModalOpen(false);
    } catch (err) {
      console.error('Error saving profile:', err);
      const msg = getApiErrorMessage(err, 'Failed to update profile.');
      setProfileError(msg);
      showError(msg);
    } finally {
      setProfileSaving(false);
    }
  };

  const markNotificationRead = async (notification) => {
    if (notification.read) return;
    if (!isApiEnabled) {
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, read: true } : item));
      return;
    }
    try {
      await api.notifications.markRead(notification.id);
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, read: true } : item));
    } catch (error) {
      console.error('Could not mark notification as read:', error);
      setNotificationError(getApiErrorMessage(error, 'Notification could not be updated.'));
    }
  };

  const markAllNotificationsRead = async () => {
    if (!isApiEnabled) {
      setNotifications((current) => current.map((item) => ({ ...item, read: true })));
      return;
    }
    try {
      await api.notifications.markAllRead();
      setNotifications((current) => current.map((item) => ({ ...item, read: true })));
    } catch (error) {
      console.error('Could not mark notifications as read:', error);
      setNotificationError(getApiErrorMessage(error, 'Notifications could not be updated.'));
    }
  };

  const deleteNotification = async (notification) => {
    if (!isApiEnabled) {
      setNotifications((current) => current.filter((item) => item.id !== notification.id));
      return;
    }
    try {
      await api.notifications.remove(notification.id);
      setNotifications((current) => current.filter((item) => item.id !== notification.id));
    } catch (error) {
      console.error('Could not delete notification:', error);
      setNotificationError(getApiErrorMessage(error, 'Notification could not be deleted.'));
    }
  };

  const openNotification = (notification) => {
    const destination = getNotificationDestination(notification, user);
    if (!destination) return;
    markNotificationRead(notification);
    setNotificationsOpen(false);
    router.push(destination.path);
  };

  useEffect(() => {
    if (isApiEnabled || notifications.length === 0) return;
    try {
      writeDemoJson('nanospace-demo-notifications', notifications);
    } catch (error) {
      console.error('Could not save demo notifications:', error);
    }
  }, [notifications]);

  return (
    <>
      <header className="topbar">
        {!prefersReducedMotion && (
          <div className="topbar-waves" aria-hidden="true">
            <ConnectedNetwork className="topbar-network-art" />
            <Wave
              className="topbar-wave"
              fill="url(#topbar-wave-gradient)"
              options={{ height: 24, amplitude: 8, speed: 0.08, points: 4 }}
            >
              <defs>
                <linearGradient id="topbar-wave-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#2588ff" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#9e4bff" stopOpacity="0.42" />
                </linearGradient>
              </defs>
            </Wave>
          </div>
        )}
        <button className="icon-button mobile-menu" onClick={onMenu} aria-label="Open navigation"><FiMenu size={21} /></button>
        <div className="topbar-heading">
          <h1>{title}</h1>
        </div>
        <div className="topbar-actions">
          <div className="topbar-timings">
            <TopbarLiveClock />
          </div>
          <button
            type="button"
            className="icon-button theme-toggle-button"
            onClick={onToggleTheme}
            aria-label={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
            title={`Switch to ${darkMode ? 'light' : 'dark'} mode`}
          >
            {darkMode ? <FiSun size={18} /> : <FiMoon size={18} />}
          </button>
          <Dropdown isOpen={notificationsOpen} toggle={() => setNotificationsOpen(!notificationsOpen)}>
            <DropdownToggle
              tag="button"
              className={`icon-button notification-button ${unreadCount > 0 ? 'has-unread' : ''}`}
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
              aria-haspopup="true"
            >
              <FiBell size={18} />
              {unreadCount > 0 && (
                <span className="notification-count-badge" aria-hidden="true">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </DropdownToggle>
            <DropdownMenu end className="shadow-lg border-0 notification-menu p-0">
              <div className="notification-menu-header px-3 py-2 fw-semibold d-flex align-items-center justify-content-between border-bottom">
                <span className="notification-menu-heading d-flex align-items-center gap-2">
                  <FiBell size={15} className="text-primary" />
                  <span>Notifications</span>
                  {unreadCount > 0 && <Badge color="danger" pill style={{ fontSize: '11px' }}>{unreadCount} new</Badge>}
                </span>
                {unreadCount > 0 && (
                  <Button color="link" size="sm" className="p-0 text-decoration-none small" onClick={markAllNotificationsRead}>
                    Mark all read
                  </Button>
                )}
              </div>
              <div className="notification-list-scroll">
                {notificationError && <div className="px-3 py-2 small text-danger">{notificationError}</div>}
                {notificationsLoading && <div className="px-3 py-3 text-center small text-muted"><Spinner size="sm" className="me-2" />Loading notifications...</div>}
                {notifications.map((notification) => {
                  const destination = getNotificationDestination(notification, user);
                  const notifDateStr = notification.createdAt
                    ? new Date(notification.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })
                    : '';

                  return (
                    <div
                      key={notification.id}
                      className={`notification-item-card p-3 border-bottom ${!notification.read ? 'unread-bg' : ''}`}
                      role={destination ? 'link' : undefined}
                      tabIndex={destination ? 0 : undefined}
                      aria-label={destination
                        ? `${notification.title || notification.subject || 'Notification'} — ${destination.label}`
                        : undefined}
                      onClick={destination ? () => openNotification(notification) : undefined}
                      onKeyDown={destination ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          openNotification(notification);
                        }
                      } : undefined}
                    >
                      <div className="notification-card-heading d-flex align-items-start justify-content-between gap-2 mb-1">
                        <strong className="notification-card-title text-dark">
                          {notification.title || notification.subject || 'Notification'}
                        </strong>
                        {!notification.read && <Badge color="primary" pill className="notification-new-badge" style={{ fontSize: '10.5px', padding: '2px 6px' }}>New</Badge>}
                      </div>
                      <div className="small text-muted notification-card-message mb-2">
                        {notification.message || notification.body}
                      </div>
                      <div className="notification-card-footer d-flex align-items-center justify-content-between mt-2 pt-1 border-top border-light">
                        {notifDateStr && (
                          <span className="notification-card-date d-inline-flex align-items-center gap-1 text-primary fw-medium">
                            <FiClock size={12} />
                            <span>{notifDateStr}</span>
                          </span>
                        )}
                        <div className="notification-card-actions d-flex align-items-center gap-2">
                          {destination && (
                            <Button
                              color="link"
                              size="sm"
                              className="notification-action notification-open-action p-0 text-decoration-none small fw-semibold"
                              onClick={(event) => {
                                event.stopPropagation();
                                openNotification(notification);
                              }}
                            >
                              <FiArrowUpRight aria-hidden="true" />
                              {destination.label}
                            </Button>
                          )}
                          <Button
                            color="link"
                            size="sm"
                            className="notification-action notification-dismiss-action p-0 text-decoration-none small"
                            onClick={(event) => {
                              event.stopPropagation();
                              deleteNotification(notification);
                            }}
                            title="Dismiss notification"
                          >
                            Dismiss
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {isApiEnabled && !notificationsLoading && !notifications.length && (
                  <div className="px-3 py-4 small text-muted text-center">
                    <FiBell size={24} className="d-block mx-auto mb-2 opacity-50" />
                    No notifications yet. When a booking is made, Super Admin and Branch Admin will be notified here with date and time.
                  </div>
                )}
              </div>
            </DropdownMenu>
          </Dropdown>
          <div className="topbar-divider" />
          <Dropdown isOpen={profileOpen} toggle={() => setProfileOpen(!profileOpen)}>
            <DropdownToggle tag="button" className="profile-toggle">
              <UserAvatar user={user} size={36} className="profile-avatar-topbar" />
              <span className="profile-info">
                <strong>{user?.name || 'Admin'}</strong>
                <small>{user?.isDemo ? 'Demo account' : ROLE_LABELS[user?.role] || user?.role}</small>
              </span>
              <FiChevronDown size={14} className="profile-chevron" />
            </DropdownToggle>
            <DropdownMenu end className="shadow-lg border-0 profile-menu-dropdown">
              <DropdownItem onClick={openProfile}><FiUser className="me-2" />My profile</DropdownItem>
              <DropdownItem divider />
              <DropdownItem onClick={onLogout} className="text-danger"><FiLogOut className="me-2" />Sign out</DropdownItem>
            </DropdownMenu>
          </Dropdown>
        </div>
      </header>

      {/* My Profile Modal with Optional Picture Upload & Drawback Picture */}
      <Modal isOpen={profileModalOpen} toggle={() => !profileSaving && setProfileModalOpen(false)} centered size="lg" className="profile-edit-modal">
        <ModalHeader toggle={() => !profileSaving && setProfileModalOpen(false)}>My Profile</ModalHeader>
        <ModalBody>
          <Form onSubmit={saveProfile} className="profile-edit-form modal-compact-form">
            {profileError && <Alert color="danger" className="profile-edit-error mb-3">{profileError}</Alert>}
            {/* Profile Avatar Upload / Preview */}
            <div className="profile-avatar-upload-card text-center mb-4">
              <div className="profile-avatar-frame position-relative d-inline-block">
                <UserAvatar
                  src={profile.avatar}
                  name={profile.name}
                  size={92}
                  className="profile-modal-avatar"
                />
                <label
                  htmlFor="profile-avatar-file-input"
                  className="profile-avatar-cam-badge"
                  title="Upload profile picture"
                >
                  <FiCamera size={15} />
                </label>
                <input
                  id="profile-avatar-file-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="d-none"
                  onChange={handleAvatarChange}
                />
              </div>

              <div className="profile-avatar-actions d-flex align-items-center justify-content-center gap-2 mt-3">
                <label
                  htmlFor="profile-avatar-file-input"
                  className="btn btn-sm btn-outline-primary mb-0 cursor-pointer d-inline-flex align-items-center gap-1"
                >
                  <FiUpload size={13} />
                  <span>{profile.avatar ? 'Change photo' : 'Upload photo'}</span>
                </label>
                {profile.avatar && (
                  <Button
                    color="light"
                    size="sm"
                    type="button"
                    className="text-danger border d-inline-flex align-items-center gap-1"
                    onClick={handleRemoveAvatar}
                    title="Remove custom photo and use default profile picture"
                  >
                    <FiTrash2 size={13} />
                    <span>Remove</span>
                  </Button>
                )}
              </div>

              <div className="profile-avatar-caption mt-2">
                {profile.avatar ? (
                  <span className="text-success fw-medium">✓ Custom photo uploaded</span>
                ) : (
                  <span className="text-muted">Upload optional — default picture shown</span>
                )}
              </div>
            </div>

            <FormGroup className="profile-name-field">
              <Label for="profile-name">Full name</Label>
              <Input
                id="profile-name"
                required
                maxLength="100"
                value={profile.name}
                onChange={(event) => setProfile({ ...profile, name: event.target.value })}
                placeholder="Enter your full name"
              />
            </FormGroup>
            <FormGroup className="profile-email-field">
              <Label for="profile-email">Email address</Label>
              <Input
                id="profile-email"
                type="email"
                required
                value={user?.isDemo ? 'demo@example.com' : profile.email}
                disabled
                aria-describedby="profile-email-locked"
                placeholder="Enter your email"
              />
              <small id="profile-email-locked" className="customer-create-hint">
                {user?.isDemo ? 'Demo account email; no personal email is used.' : 'Email cannot be changed after account creation.'}
              </small>
            </FormGroup>
            <FormGroup className="profile-role-field">
              <Label>Role</Label>
              <Input value={user.isDemo ? `Demo Account · ${ROLE_LABELS[user.role] || user.role}` : ROLE_LABELS[user.role] || user.role} disabled />
            </FormGroup>
            <FormGroup className="profile-branch-field">
              <Label>Branch</Label>
              <Input value={user.branch || 'All branches'} disabled />
            </FormGroup>
            <div className="profile-edit-actions modal-compact-form-actions d-flex justify-content-end gap-2 mt-4">
              <Button color="light" type="button" disabled={profileSaving} onClick={() => setProfileModalOpen(false)}>
                Cancel
              </Button>
              <Button color="primary" className="btn-primary-custom" type="submit" disabled={profileSaving}>
                {profileSaving ? (
                  <>
                    <Spinner size="sm" className="me-2" />
                    Saving...
                  </>
                ) : (
                  'Save profile'
                )}
              </Button>
            </div>
          </Form>
        </ModalBody>
      </Modal>

    </>
  );
}
