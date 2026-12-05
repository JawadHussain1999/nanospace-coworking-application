import { useEffect } from 'react';
import { DEMO_USERS } from '../data/mockData';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { logout as logoutAction, setReady, setUser } from '../store/slices/authSlice';
import { updateUserAccount } from '../store/slices/userAccountsSlice';
import { readDemoValue, writeDemoValue, removeDemoValue } from '../services/demoStorage';
import { API_TOKEN_KEY, AUTH_SESSION_EXPIRED_EVENT, DEMO_MODE_SESSION_KEY, api, getApiErrorMessage, getApiPayload, isApiEnabled, normalizeApiUser } from '../services/api';

// Compatibility adapter so existing UI components can keep using useAuth while Redux owns global auth state.
export function AuthProvider({ children }) {
  const dispatch = useAppDispatch();
  const userAccounts = useAppSelector((state) => state.userAccounts);

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    const handleExpiredSession = () => dispatch(logoutAction());
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiredSession);
    return () => window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpiredSession);
  }, [dispatch]);

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;
    const restoreApiSession = async () => {
      try {
        if (!readDemoValue(API_TOKEN_KEY)) return;
        const payload = getApiPayload(await api.auth.me());
        if (active) dispatch(setUser(normalizeUser(payload?.user || payload)));
      } catch (error) {
        console.error('Could not restore the API session:', error);
        removeDemoValue(API_TOKEN_KEY);
        if (active) dispatch(logoutAction());
      } finally {
        if (active) dispatch(setReady(true));
      }
    };
    restoreApiSession();
    return () => { active = false; };
  }, [dispatch]);

  useEffect(() => {
    if (isApiEnabled) return undefined;
    try {
      const saved = readDemoValue('nanospace_demo_user');
      if (saved) {
        const storedUser = JSON.parse(saved);
        const isIsolatedDemo = storedUser.isDemo === true ||
          window.sessionStorage.getItem(DEMO_MODE_SESSION_KEY) === 'true';
        const account = isIsolatedDemo
          ? DEMO_USERS.find((item) => item.email === storedUser.email)
          : userAccounts.find((item) => item.email === storedUser.email && item.status === 'Active');
        if (account) {
          dispatch(setUser({
            email: account.email,
            name: isIsolatedDemo ? 'Demo Account' : account.name,
            role: account.role,
            branch: account.branch === 'All branches' ? null : account.branch,
            ...(isIsolatedDemo ? { isDemo: true } : {}),
          }));
        } else {
          removeDemoValue('nanospace_demo_user');
          dispatch(logoutAction());
        }
      }
    } catch (error) {
      console.error('Could not restore the demo user session:', error);
      removeDemoValue('nanospace_demo_user');
    } finally {
      dispatch(setReady(true));
    }
  }, [dispatch, userAccounts]);

  return children;
}

export function useAuth() {
  const dispatch = useAppDispatch();
  const { user, ready } = useAppSelector((state) => state.auth);
  const userAccounts = useAppSelector((state) => state.userAccounts);
  const login = async (email, password, options = {}) => {
    if (options.mode === 'demo') {
      const demoAccount = DEMO_USERS.find((account) =>
        account.email.toLowerCase() === email.trim().toLowerCase() &&
        account.password === password
      );
      if (!demoAccount) return { ok: false, message: 'The interactive demo account is not available.' };
      const safeUser = {
        email: demoAccount.email,
        name: 'Demo Account',
        role: demoAccount.role,
        branch: demoAccount.branch || null,
        isDemo: true,
      };
      try {
        removeDemoValue(API_TOKEN_KEY);
        writeDemoValue('nanospace_demo_user', JSON.stringify(safeUser));
        if (isApiEnabled) {
          window.sessionStorage.setItem(DEMO_MODE_SESSION_KEY, 'true');
          return { ok: true, demoModeRestartRequired: true };
        }
        dispatch(setUser(safeUser));
        return { ok: true };
      } catch (error) {
        if (isApiEnabled) window.sessionStorage.removeItem(DEMO_MODE_SESSION_KEY);
        console.error('Could not start the isolated demo session:', error);
        return { ok: false, message: 'Could not start the demo in this browser.' };
      }
    }
    if (isApiEnabled && options.mode !== 'demo') {
      try {
        const payload = getApiPayload(await api.auth.login({ email: email.trim(), password }));
        const token = payload?.accessToken || payload?.access_token || payload?.token || payload?.jwt;
        const apiUser = payload?.user || payload?.account;
        if (!token || !apiUser) {
          return { ok: false, message: 'The login response must include a JWT token and user profile.' };
        }
        writeDemoValue(API_TOKEN_KEY, token);
        dispatch(setUser(normalizeUser(apiUser)));
        return { ok: true };
      } catch (error) {
        const isNetworkError = error?.code === 'ERR_NETWORK' || (!error?.response && error?.request);
        return {
          ok: false,
          message: isNetworkError
            ? `Cannot reach the NanoSpace API at ${process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:5000/api'}. Check that the backend is running and the API URL is correct.`
            : getApiErrorMessage(error, 'Could not sign in to the NanoSpace API.'),
        };
      }
    }
    const match = userAccounts.find((item) => item.email.toLowerCase() === email.trim().toLowerCase() && item.status === 'Active' && DEMO_USERS[0].password === password);
    if (!match) return { ok: false, message: 'Invalid email or password. Use one of the demo accounts.' };
    const safeUser = { email: match.email, name: match.name, role: match.role, branch: match.branch === 'All branches' ? null : match.branch };
    try {
      writeDemoValue('nanospace_demo_user', JSON.stringify(safeUser));
    } catch (error) {
      console.error('Could not save the demo sign-in session:', error);
      return { ok: false, message: 'Could not save your sign-in session in this browser.' };
    }
    dispatch(setUser(safeUser));
    return { ok: true };
  };
  const updateProfile = async (profile) => {
    if (!user) return { ok: false, message: 'You must be signed in to update your profile.' };
    const name = (profile.name || profile.fullName || '').trim();
    const email = (profile.email || '').trim().toLowerCase();
    if (email && email !== String(user.email || '').trim().toLowerCase()) {
      return { ok: false, message: 'Email address cannot be changed after account creation.' };
    }
    const avatar = profile.avatar !== undefined ? profile.avatar : (user.avatar || null);

    if (!name) return { ok: false, message: 'Full name is required.' };
    if (!email) return { ok: false, message: 'Email address is required.' };

    if (isApiEnabled) {
      try {
        const response = await api.auth.updateProfile({
          name,
          email,
          avatar,
          phone: profile.phone,
          companyName: profile.companyName,
          gstin: profile.gstin,
          panNumber: profile.panNumber,
          address: profile.address,
        });
        const payload = getApiPayload(response);
        const updatedUser = normalizeUser(payload?.user || payload);
        dispatch(setUser(updatedUser));
        return { ok: true, user: updatedUser };
      } catch (error) {
        console.error('Could not update profile via API:', error);
        return {
          ok: false,
          message: getApiErrorMessage(error, 'Could not save profile changes.'),
        };
      }
    }

    const account = userAccounts.find((item) => item.email.toLowerCase() === user.email.toLowerCase());
    if (userAccounts.some((item) => item.email.toLowerCase() === email && item.email.toLowerCase() !== user.email.toLowerCase())) {
      return { ok: false, message: 'That email address is already in use by another account.' };
    }
    const safeUser = { ...user, name, email, avatar, avatarUrl: avatar };
    try {
      writeDemoValue('nanospace_demo_user', JSON.stringify(safeUser));
    } catch (error) {
      console.error('Could not save profile changes:', error);
      return { ok: false, message: 'Could not save profile changes to storage.' };
    }
    if (account) {
      dispatch(updateUserAccount({
        previousEmail: account.email,
        account: { ...account, name, email, avatar },
      }));
    }
    dispatch(setUser(safeUser));
    return { ok: true, user: safeUser };
  };
  const sendOtp = async (email) => {
    try {
      const res = await api.auth.sendOtp({ email: email.trim().toLowerCase() });
      const payload = getApiPayload(res);
      return { ok: true, data: payload };
    } catch (error) {
      const isNetworkError = error?.code === 'ERR_NETWORK' || (!error?.response && error?.request);
      return {
        ok: false,
        message: isNetworkError
          ? 'Cannot reach the NanoSpace API. Check that the backend is running.'
          : getApiErrorMessage(error, 'Could not send verification code.'),
      };
    }
  };

  const loginWithOtp = async (email, otp) => {
    try {
      const res = await api.auth.loginOtp({ email: email.trim().toLowerCase(), otp: otp.trim() });
      const payload = getApiPayload(res);
      const token = payload?.accessToken || payload?.access_token || payload?.token || payload?.jwt;
      const apiUser = payload?.user || payload?.account;
      if (!token || !apiUser) {
        return { ok: false, message: 'The login response must include a JWT token and user profile.' };
      }
      writeDemoValue(API_TOKEN_KEY, token);
      dispatch(setUser(normalizeUser(apiUser)));
      return { ok: true };
    } catch (error) {
      const isNetworkError = error?.code === 'ERR_NETWORK' || (!error?.response && error?.request);
      return {
        ok: false,
        message: isNetworkError
          ? 'Cannot reach the NanoSpace API. Check that the backend is running.'
          : getApiErrorMessage(error, 'Could not verify code.'),
      };
    }
  };

  const logout = () => {
    let isDemoSession = false;
    try {
      isDemoSession = window.sessionStorage.getItem(DEMO_MODE_SESSION_KEY) === 'true';
    } catch (error) {
      console.error('Could not check the local demo mode setting:', error);
    }
    removeDemoValue('nanospace_demo_user');
    removeDemoValue(API_TOKEN_KEY);
    if (isDemoSession) {
      window.sessionStorage.removeItem(DEMO_MODE_SESSION_KEY);
      window.history.replaceState(null, '', '/');
      window.location.reload();
      return;
    }
    dispatch(logoutAction());
  };
  return { user, ready, login, loginWithOtp, sendOtp, logout, updateProfile };
}

function normalizeUser(user) {
  return normalizeApiUser(user);
}
