'use client';

import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { DEFAULT_SETTINGS, fetchSettings, saveSettingsThunk } from '@/store/slices/settingsSlice';
import { setAlarmMuted } from '@/lib/notify';

export { DEFAULT_SETTINGS };

// The settings API rejects writes without a valid unlock session token. The
// token is issued by /api/settings-auth on verify and stashed in sessionStorage
// (per browser session) by the Settings page on unlock.
function getSettingsToken() {
  try {
    const t = sessionStorage.getItem('settingsToken');
    if (t) return t;
    const raw = localStorage.getItem('site_auth_session');
    return raw ? JSON.parse(raw)?.token || '' : '';
  } catch {
    return '';
  }
}

/**
 * Load + persist portfolio settings (Redis-backed via /api/settings).
 * Returns the merged settings, a saving flag, and save/reset helpers.
 */
export function usePortfolioSettings() {
  const dispatch = useDispatch();
  const { data: settings, loading, saving, error, loaded } = useSelector((s) => s.settings);

  const load = useCallback(async () => {
    await dispatch(fetchSettings(true));
  }, [dispatch]);

  useEffect(() => {
    if (!loaded) dispatch(fetchSettings());
  }, [dispatch, loaded]);

  useEffect(() => {
    if (loaded) setAlarmMuted(Number(settings?.alarmMuted) === 1);
  }, [loaded, settings?.alarmMuted]);

  const save = useCallback(async (next) => {
    const res = await dispatch(saveSettingsThunk(next));
    return saveSettingsThunk.fulfilled.match(res);
  }, [dispatch]);

  const reset = useCallback(async () => {
    try {
      const token = getSettingsToken();
      await fetch('/api/settings', {
        method: 'DELETE',
        headers: token ? { 'x-settings-token': token } : {},
      });
      await dispatch(fetchSettings(true));
      return true;
    } catch {
      return false;
    }
  }, [dispatch]);

  return { settings, loading, saving, error, save, reset, reload: load };
}
