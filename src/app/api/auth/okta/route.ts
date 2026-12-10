import { NextResponse } from "next/server";
import {
  createOktaTxCookie,
  createPkcePair,
  getOktaConfig,
  OKTA_TX_COOKIE,
  sanitizeNextPath,
} from "@/lib/okta";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const next = sanitizeNextPath(searchParams.get("next"), "/admin");

    const { clientId, issuer, redirectUri } = getOktaConfig();
    const redirectHost = new URL(redirectUri).host;
    const redirectOrigin = new URL(redirectUri).origin;
    const reqHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      ""
    ).split(",")[0].trim();

    if (
      reqHost &&
      !reqHost.startsWith("localhost") &&
      !reqHost.startsWith("127.0.0.1") &&
      reqHost.toLowerCase() !== redirectHost.toLowerCase()
    ) {
      return NextResponse.redirect(
        `${redirectOrigin}/api/auth/okta?next=${encodeURIComponent(next)}`
      );
    }

    const { codeVerifier, codeChallenge, state, nonce } = createPkcePair();

    const authUrl = new URL(`${issuer}/v1/authorize`);
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid profile email");
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");

    const txCookieValue = createOktaTxCookie({
      state,
      nonce,
      codeVerifier,
      next,
    });

    const response = NextResponse.redirect(authUrl.toString());
    response.cookies.set(OKTA_TX_COOKIE, txCookieValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 10, // 10 minutes
    });

    return response;
  } catch (err: any) {
    console.error("Okta OIDC initiation error:", err);
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
    const protocol = request.headers.get("x-forwarded-proto") || "https";
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || `${protocol}://${host}`;
    return NextResponse.redirect(`${siteUrl}/auth/auth-code-error`);
  }
}
