import { NextResponse } from 'next/server';
import {
  getAuth,
  verifyUsername,
  verifyPassword,
  setNewPassword,
  issueSession,
  verifySession,
  revokeSession,
} from '@/lib/settings-auth';

function resolveScope(raw) {
  return raw === 'settings' ? 'settings' : 'site';
}

// GET — reports whether auth is configured (and seeds defaults on first access).
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const scope = resolveScope(searchParams.get('scope'));
    await getAuth(scope);
    return NextResponse.json({ success: true, hasPassword: true });
  } catch (error) {
    console.error('settings-auth GET error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

// POST actions (with optional scope: 'site' | 'settings', default 'site'):
//   verify { scope?, username?, password, expiresAt? } → { success, token, expiresAt }
//   check  { scope?, token }                          → { success, valid }
//   change { scope?, currentPassword, newPassword, expiresAt? } → { success, token, expiresAt }
//   logout { scope?, token }                          → { success }
export async function POST(request) {
  try {
    const body = await request.json();
    const action = body?.action;
    const scope = resolveScope(body?.scope);

    if (action === 'verify') {
      const rec = await getAuth(scope);
      if (scope === 'site' && body.username !== undefined && !verifyUsername(body.username, rec)) {
        return NextResponse.json({ success: false, error: 'Invalid username or password' }, { status: 401 });
      }
      if (!verifyPassword(body.password, rec)) {
        return NextResponse.json(
          { success: false, error: scope === 'settings' ? 'Wrong password' : 'Invalid username or password' },
          { status: 401 },
        );
      }
      const { token, expiresAt } = await issueSession(body.expiresAt, scope);
      return NextResponse.json({ success: true, token, expiresAt });
    }

    if (action === 'check') {
      const valid = await verifySession(body?.token, scope);
      return NextResponse.json({ success: true, valid });
    }

    if (action === 'change') {
      const rec = await getAuth(scope);
      if (!verifyPassword(body.currentPassword, rec)) {
        return NextResponse.json({ success: false, error: 'Current password is wrong' }, { status: 401 });
      }
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 4) {
        return NextResponse.json({ success: false, error: 'New password must be at least 4 characters' }, { status: 400 });
      }
      await setNewPassword(newPassword, scope);
      const { token, expiresAt } = await issueSession(body.expiresAt, scope);
      return NextResponse.json({ success: true, token, expiresAt });
    }

    if (action === 'logout') {
      await revokeSession(body.token, scope);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    console.error('settings-auth POST error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
