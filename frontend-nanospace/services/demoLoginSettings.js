import { readDemoValue, writeDemoValue } from './demoStorage';

export const DEMO_LOGIN_ENABLED_KEY = 'nanospace_demo_login_enabled';

export function readDemoLoginEnabled() {
  try {
    const savedValue = readDemoValue(DEMO_LOGIN_ENABLED_KEY);
    return savedValue === null || savedValue === 'true';
  } catch (error) {
    console.error('Could not read the demo login setting:', error);
    return true;
  }
}

export function writeDemoLoginEnabled(enabled) {
  writeDemoValue(DEMO_LOGIN_ENABLED_KEY, String(enabled));
}
