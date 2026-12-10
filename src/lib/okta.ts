import crypto from "crypto";

export const OKTA_TX_COOKIE = "dpn_okta_tx";
export const OKTA_SESSION_COOKIE = "dpn_okta_session";

const OKTA_TX_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OKTA_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

let cachedJwks: { issuer: string; keys: any[]; fetchedAt: number } | null = null;

export function getOktaConfig() {
  const clientId = process.env.OKTA_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.OKTA_CLIENT_SECRET?.trim() || "";
  const issuer = (process.env.OKTA_ISSUER?.trim() || "").replace(/\/+$/, "");
  const redirectUri =
    process.env.OKTA_REDIRECT_URI?.trim() ||
    `${(process.env.NEXT_PUBLIC_SITE_URL || "https://dpnranker.com").replace(/\/+$/, "")}/auth/callback`;

  if (!clientId || !clientSecret || !issuer) {
    throw new Error("Missing Okta OIDC configuration environment variables.");
  }

  return { clientId, clientSecret, issuer, redirectUri };
}

function getSigningSecret(): string | null {
  return (
    process.env.OKTA_SESSION_SECRET?.trim() ||
    process.env.OKTA_CLIENT_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    null
  );
}

/**
 * Ensures post-login redirects remain strictly local to prevent open redirects.
 */
export function sanitizeNextPath(raw?: string | null, fallback = "/admin"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return fallback;
  }
  return raw;
}

export function createPkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  const state = crypto.randomBytes(24).toString("base64url");
  const nonce = crypto.randomBytes(24).toString("base64url");

  return { codeVerifier, codeChallenge, state, nonce };
}

function signPayload(payload: object): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("Missing signing secret for Okta session cookie.");
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyPayload<T extends { exp?: number }>(token?: string | null): T | null {
  if (!token) return null;
  const secret = getSigningSecret();
  if (!secret) return null;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(encoded)
      .digest("base64url");

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface OktaTxPayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  next: string;
  exp: number;
}

export function createOktaTxCookie(data: Omit<OktaTxPayload, "exp">): string {
  return signPayload({ ...data, exp: Date.now() + OKTA_TX_TTL_MS });
}

export function verifyOktaTxCookie(token?: string | null): OktaTxPayload | null {
  const payload = verifyPayload<OktaTxPayload>(token);
  if (!payload?.state || !payload?.nonce || !payload?.codeVerifier) return null;
  return payload;
}

export interface OktaSessionPayload {
  uid: string;
  provider: "okta";
  exp: number;
}

export function createOktaSessionCookie(userId: string): string {
  return signPayload({
    uid: userId,
    provider: "okta",
    exp: Date.now() + OKTA_SESSION_TTL_MS,
  });
}

export function verifyOktaSessionCookie(
  token: string | undefined | null,
  expectedUserId: string
): boolean {
  if (!expectedUserId) return false;
  const payload = verifyPayload<OktaSessionPayload>(token);
  return Boolean(
    payload &&
      payload.provider === "okta" &&
      payload.uid === expectedUserId
  );
}

/**
 * Returns true if the user still needs to complete local TOTP MFA (Microsoft Authenticator).
 * Users who authenticated cleanly through Dentsu Okta SSO already satisfied corporate MFA.
 */
export function requiresLocalTotpMfa(
  user: { id: string; email?: string | null; user_metadata?: Record<string, any> } | null | undefined,
  oktaSessionCookieValue?: string | null
): boolean {
  if (!user) return false;
  const is2FAFlagged =
    user.email?.toLowerCase().trim() === "ashwin.gangakhedkar@dentsu.com" ||
    user.user_metadata?.mfa_required === true;

  if (!is2FAFlagged) return false;

  if (verifyOktaSessionCookie(oktaSessionCookieValue, user.id)) {
    return false;
  }

  return true;
}

async function fetchOktaJwks(issuer: string, forceRefresh = false): Promise<any[]> {
  if (
    !forceRefresh &&
    cachedJwks &&
    cachedJwks.issuer === issuer &&
    Date.now() - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS
  ) {
    return cachedJwks.keys;
  }

  const res = await fetch(`${issuer}/v1/keys`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Failed to fetch Okta JWKS (${res.status})`);
  }
  const json = await res.json();
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedJwks = { issuer, keys, fetchedAt: Date.now() };
  return keys;
}

export interface VerifiedOktaClaims {
  sub: string;
  email: string;
  name?: string;
}

/**
 * Cryptographically verifies an Okta OIDC RS256 ID token against Okta's JWKS and standard claims.
 */
export async function verifyOktaIdToken(
  idToken: string,
  expectedNonce: string,
  options?: {
    issuer?: string;
    clientId?: string;
    jwksOverride?: any[];
    accessToken?: string;
  }
): Promise<VerifiedOktaClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid Okta ID token format.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported Okta ID token signing algorithm.");
  }

  const cfg =
    options?.issuer && options?.clientId
      ? { issuer: options.issuer.replace(/\/+$/, ""), clientId: options.clientId }
      : getOktaConfig();

  let jwk: any;
  if (options?.jwksOverride) {
    jwk = options.jwksOverride.find((k) => k.kid === header.kid);
  } else {
    let keys = await fetchOktaJwks(cfg.issuer, false);
    jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await fetchOktaJwks(cfg.issuer, true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
  }

  if (!jwk) {
    throw new Error("Matching Okta signing key not found in JWKS.");
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const isSignatureValid = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(sigB64, "base64url")
  );

  if (!isSignatureValid) {
    throw new Error("Invalid Okta ID token signature.");
  }

  if ((payload.iss || "").replace(/\/+$/, "") !== cfg.issuer) {
    throw new Error("Okta ID token issuer mismatch.");
  }

  const audValid = Array.isArray(payload.aud)
    ? payload.aud.includes(cfg.clientId)
    : payload.aud === cfg.clientId;
  if (!audValid) {
    throw new Error("Okta ID token audience mismatch.");
  }

  if (payload.nonce !== expectedNonce) {
    throw new Error("Okta ID token nonce mismatch.");
  }

  if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now() - 30_000) {
    throw new Error("Okta ID token has expired.");
  }

  let rawEmail =
    typeof payload.email === "string"
      ? payload.email
      : typeof payload.preferred_username === "string" && payload.preferred_username.includes("@")
      ? payload.preferred_username
      : "";
  let resolvedName = typeof payload.name === "string" ? payload.name.trim() : undefined;
  let emailVerified = payload.email_verified;

  // Fallback to Okta /v1/userinfo if email is omitted from ID token claims
  if (!rawEmail && options?.accessToken) {
    const uiRes = await fetch(`${cfg.issuer}/v1/userinfo`, {
      headers: { Authorization: `Bearer ${options.accessToken}` },
      cache: "no-store",
    });
    if (uiRes.ok) {
      const ui = await uiRes.json();
      rawEmail =
        typeof ui.email === "string"
          ? ui.email
          : typeof ui.preferred_username === "string" && ui.preferred_username.includes("@")
          ? ui.preferred_username
          : "";
      if (!resolvedName && typeof ui.name === "string") {
        resolvedName = ui.name.trim();
      }
      if (ui.email_verified !== undefined) {
        emailVerified = ui.email_verified;
      }
    }
  }

  if (!rawEmail) {
    throw new Error("Okta ID token does not include an email address.");
  }

  if (emailVerified === false) {
    throw new Error("Okta account email is not verified.");
  }

  return {
    sub: String(payload.sub || ""),
    email: rawEmail.toLowerCase().trim(),
    name: resolvedName,
  };
}
