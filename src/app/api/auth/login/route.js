import { NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  deriveSessionToken,
  getAuthCookieOptions,
  getSitePassword,
  verifyPassword,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const password = typeof body.password === 'string' ? body.password : '';
    const sitePassword = getSitePassword();

    if (!sitePassword) {
      return NextResponse.json({
        success: true,
        protectionEnabled: false,
      });
    }

    if (!verifyPassword(password, sitePassword)) {
      return NextResponse.json(
        { error: 'Mot de passe incorrect.' },
        { status: 401 }
      );
    }

    const token = deriveSessionToken(sitePassword);
    const response = NextResponse.json({ success: true });
    response.cookies.set(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    return response;
  } catch (error) {
    console.error('Erreur dans POST /api/auth/login:', error);
    return NextResponse.json(
      { error: 'Erreur lors de la connexion.' },
      { status: 500 }
    );
  }
}
