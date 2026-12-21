import { NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  getSitePassword,
  verifySessionCookie,
} from '@/lib/auth';

export function proxy(request) {
  const { pathname } = request.nextUrl;

  // Autoriser les fichiers statiques et les endpoints d'authentification
  if (
    pathname.startsWith('/_next/') ||
    pathname === '/favicon.ico' ||
    pathname === '/geekshelf-logo.png' ||
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/logout'
  ) {
    return NextResponse.next();
  }

  const sitePassword = getSitePassword();

  // Si SITE_PASSWORD n'est pas défini (ex: en local), laisser passer avec un avertissement unique
  if (!sitePassword) {
    if (!global._warnedMissingSitePassword) {
      global._warnedMissingSitePassword = true;
      console.warn(
        '[GeekShelf Auth] SITE_PASSWORD non défini : protection par mot de passe désactivée.'
      );
    }
    return NextResponse.next();
  }

  const cookieValue = request.cookies.get(AUTH_COOKIE_NAME)?.value || '';
  const isAuthenticated = verifySessionCookie(cookieValue, sitePassword);

  if (pathname === '/login') {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  if (!isAuthenticated) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Authentification requise.' },
        { status: 401 }
      );
    }

    const loginUrl = new URL('/login', request.url);
    if (pathname && pathname !== '/') {
      loginUrl.searchParams.set('from', pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|geekshelf-logo.png).*)'],
};
