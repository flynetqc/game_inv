import crypto from 'node:crypto';

export const AUTH_COOKIE_NAME = 'geekshelf_session';
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 jours

export function getSitePassword() {
  return process.env.SITE_PASSWORD || '';
}

export function deriveSessionToken(password) {
  return crypto
    .createHmac('sha256', password)
    .update('geekshelf:session:v1')
    .digest('hex');
}

export function verifyPassword(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string' || !expected) {
    return false;
  }

  const candidateHash = crypto.createHash('sha256').update(candidate).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(candidateHash, expectedHash);
}

export function verifySessionCookie(cookieValue, expectedPassword) {
  if (
    typeof cookieValue !== 'string' ||
    !cookieValue ||
    typeof expectedPassword !== 'string' ||
    !expectedPassword
  ) {
    return false;
  }

  const expectedToken = deriveSessionToken(expectedPassword);
  const actualBuf = Buffer.from(cookieValue, 'utf8');
  const expectedBuf = Buffer.from(expectedToken, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function getAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: AUTH_COOKIE_MAX_AGE,
  };
}
