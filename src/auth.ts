// Google ID token verification for the Worker (RS256 via Google's JWKS).

export interface GoogleIdentity {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}

interface Jwk {
  kid: string;
  n: string;
  e: string;
}

let cache: { keys: Jwk[]; fetchedAt: number } | null = null;

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(segment: string): any {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

async function googleKeys(): Promise<Jwk[]> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < 60 * 60 * 1000) return cache.keys;
  const response = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  const body = (await response.json()) as { keys: Jwk[] };
  cache = { keys: body.keys, fetchedAt: now };
  return body.keys;
}

/**
 * Verifies a Google ID token and returns the identity.
 * Outside production a token of the form "dev:<id>" is accepted for local testing.
 */
export async function verifyGoogleToken(
  idToken: string,
  clientId: string,
  environment: string,
): Promise<GoogleIdentity> {
  if (environment !== 'production' && idToken.startsWith('dev:')) {
    const sub = idToken.slice(4) || 'dev-player';
    return { sub, email: `${sub}@example.test`, name: sub };
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJson(headerB64);
  const payload = decodeJson(payloadB64);

  if (header.alg !== 'RS256') throw new Error('unexpected alg');
  if (clientId && payload.aud !== clientId) throw new Error('wrong audience');
  if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com') {
    throw new Error('wrong issuer');
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSeconds - 30) throw new Error('token expired');

  const keys = await googleKeys();
  const key = keys.find((k) => k.kid === header.kid) ?? keys[0];
  if (!key) throw new Error('no signing key');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: key.n, e: key.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(signatureB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) throw new Error('bad signature');

  return { sub: payload.sub, email: payload.email, name: payload.name, picture: payload.picture };
}

/** Schema names are derived from the Google subject, so they must be strictly sanitized. */
export function schemaForSub(sub: string): string {
  const cleaned = sub.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
  return `p_${cleaned}`.slice(0, 60);
}
