'use client';

import { useEffect, useState, useCallback } from 'react';

const STORAGE_KEY = 'site_auth_session';
const MAX_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function getLocalNextSundayExpiryMs(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const daysUntilSunday = (7 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + daysUntilSunday);
  d.setHours(0, 0, 0, 0);
  return Math.min(d.getTime(), nowMs + MAX_WEEK_MS);
}

function readStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !Number.isFinite(Number(parsed?.expiresAt))) return null;
    if (Date.now() >= Number(parsed.expiresAt)) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { token: String(parsed.token), expiresAt: Number(parsed.expiresAt) };
  } catch {
    return null;
  }
}

export function saveSiteSession(token, expiresAt) {
  if (!token) return;
  const exp = Number.isFinite(Number(expiresAt)) ? Number(expiresAt) : getLocalNextSundayExpiryMs();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, expiresAt: exp }));
    sessionStorage.setItem('settingsToken', token);
    sessionStorage.setItem('settingsUnlocked', '1');
  } catch {
    // ignore storage errors
  }
}

export function clearSiteSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem('settingsToken');
    sessionStorage.removeItem('settingsUnlocked');
  } catch {
    // ignore storage errors
  }
}

export default function SiteAuthGate({ children }) {
  const [status, setStatus] = useState('checking'); // 'checking' | 'locked' | 'unlocked'
  const [username, setUsername] = useState('bala');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lockOut = useCallback(() => {
    clearSiteSession();
    setStatus('locked');
  }, []);

  useEffect(() => {
    let cancelled = false;

    const verifyExisting = async () => {
      const sess = readStoredSession();
      if (!sess) {
        if (!cancelled) lockOut();
        return;
      }

      try {
        const res = await fetch('/api/settings-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check', token: sess.token }),
        });
        const j = await res.json();
        if (cancelled) return;

        if (j?.success && j?.valid) {
          saveSiteSession(sess.token, sess.expiresAt);
          setStatus('unlocked');
        } else {
          lockOut();
        }
      } catch {
        // Keep unlocked if local session is still within expiry during transient offline error
        if (!cancelled) {
          saveSiteSession(sess.token, sess.expiresAt);
          setStatus('unlocked');
        }
      }
    };

    verifyExisting();

    const onLogout = () => lockOut();
    window.addEventListener('site-auth-logout', onLogout);

    // Re-check every minute so Sunday 00:00 expiry locks automatically
    const expiryTimer = setInterval(() => {
      const sess = readStoredSession();
      if (!sess) lockOut();
    }, 60_000);

    return () => {
      cancelled = true;
      window.removeEventListener('site-auth-logout', onLogout);
      clearInterval(expiryTimer);
    };
  }, [lockOut]);

  const handleLogin = async (e) => {
    e?.preventDefault();
    setError('');
    setBusy(true);
    try {
      const expiresAt = getLocalNextSundayExpiryMs();
      const res = await fetch('/api/settings-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          username: username.trim(),
          password,
          expiresAt,
        }),
      });
      const j = await res.json();
      if (j?.success && j?.token) {
        saveSiteSession(j.token, j.expiresAt || expiresAt);
        setPassword('');
        setStatus('unlocked');
      } else {
        setError(j?.error || 'Invalid username or password');
      }
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#0B0E11] flex items-center justify-center text-sm text-[#848E9C]">
        Checking session…
      </div>
    );
  }

  if (status === 'locked') {
    return (
      <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex items-center justify-center px-4">
        <div className="w-full max-w-sm bg-[#161A1E] border border-[#2B3139] rounded-2xl p-6 shadow-2xl">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-12 h-12 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/40 flex items-center justify-center text-xl mb-3">
              🔒
            </div>
            <h1 className="text-xl font-bold text-white">Sign In</h1>
            <p className="text-xs text-[#848E9C] mt-1">
              Session valid until next Sunday (max 1 week)
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-[#848E9C] mb-1">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="bala"
                className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg px-3 py-2 text-sm text-white outline-none transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#848E9C] mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoComplete="current-password"
                placeholder="Enter password"
                className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg px-3 py-2 text-sm text-white outline-none transition-colors"
              />
            </div>

            {error && (
              <p className="text-xs text-[#F6465D] bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-md px-2.5 py-1.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-[#F0B90B] hover:bg-[#F0B90B]/90 disabled:opacity-50 text-[#0B0E11] font-semibold text-sm transition-colors cursor-pointer"
            >
              {busy ? 'Signing in…' : 'Login'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return children;
}
