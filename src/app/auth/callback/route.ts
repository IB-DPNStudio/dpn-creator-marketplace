import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import {
  createOktaSessionCookie,
  getOktaConfig,
  OKTA_SESSION_COOKIE,
  OKTA_TX_COOKIE,
  requiresLocalTotpMfa,
  sanitizeNextPath,
  verifyOktaIdToken,
  verifyOktaTxCookie,
} from '@/lib/okta'
import { isSuperAdmin } from '@/utils/admin'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const oauthError = searchParams.get('error')
  const oauthErrorDesc = searchParams.get('error_description')
  const next = sanitizeNextPath(searchParams.get('next'), '/')

  // When behind a reverse proxy (like Nginx), request.url will be localhost:20000.
  // We must use x-forwarded headers to get the actual public domain.
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host')
  const protocol = request.headers.get('x-forwarded-proto') || 'https'
  const origin = `${protocol}://${host}`
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || origin).replace(/\/+$/, '')

  const cookieStore = await cookies()
  const oktaTxRaw = cookieStore.get(OKTA_TX_COOKIE)?.value

  const createSupabaseCallbackClient = () =>
    createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookieOptions: {
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
        },
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              )
            } catch {
              // The `setAll` method was called from a Server Component.
            }
          },
        },
      }
    )

  // Handle Okta OIDC Callback if an active Okta transaction cookie + state is present
  if (oktaTxRaw && (state || oauthError)) {
    try {
      if (oauthError) {
        console.error('Okta returned error:', oauthError, oauthErrorDesc)
        const loginErrResp = NextResponse.redirect(
          `${siteUrl}/login?okta_error=${encodeURIComponent(oauthErrorDesc || oauthError)}`
        )
        loginErrResp.cookies.delete(OKTA_TX_COOKIE)
        return loginErrResp
      }

      const tx = verifyOktaTxCookie(oktaTxRaw)
      if (!tx || !code || tx.state !== state) {
        throw new Error('Invalid or expired Okta state transaction.')
      }

      const { clientId, clientSecret, issuer, redirectUri } = getOktaConfig()

      // 1. Exchange authorization code for Okta tokens
      const tokenRes = await fetch(`${issuer}/v1/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
          code_verifier: tx.codeVerifier,
        }),
        cache: 'no-store',
      })

      if (!tokenRes.ok) {
        const errBody = await tokenRes.text()
        throw new Error(`Okta token exchange failed (${tokenRes.status}): ${errBody}`)
      }

      const tokenJson = await tokenRes.json()
      if (!tokenJson.id_token) {
        throw new Error('Okta token response did not include an id_token.')
      }

      // 2. Cryptographically verify ID token signature & claims (with userinfo fallback)
      const claims = await verifyOktaIdToken(tokenJson.id_token, tx.nonce, {
        accessToken: tokenJson.access_token,
      })

      // 3. Find or JIT-provision user in Supabase Auth + profiles
      const { createAdminClient } = await import('@/utils/supabase/server')
      const adminClient = createAdminClient()

      let { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: claims.email,
      })

      if (linkErr || !linkData?.properties?.hashed_token) {
        // User does not exist yet — provision via JIT
        const { error: createErr } = await adminClient.auth.admin.createUser({
          email: claims.email,
          email_confirm: true,
          user_metadata: {
            full_name: claims.name || claims.email.split('@')[0],
            sso_provider: 'okta',
          },
        })
        if (createErr) throw createErr

        const retry = await adminClient.auth.admin.generateLink({
          type: 'magiclink',
          email: claims.email,
        })
        if (retry.error || !retry.data?.properties?.hashed_token) {
          throw retry.error || new Error('Failed to generate Supabase session link for Okta user.')
        }
        linkData = retry.data
      }

      const supaUser = linkData.user
      if (!supaUser?.id) {
        throw new Error('Missing Supabase user ID after Okta link generation.')
      }

      // Ensure profile exists cleanly
      const { data: profile } = await adminClient
        .from('profiles')
        .select('role')
        .eq('id', supaUser.id)
        .maybeSingle()

      if (!profile) {
        await adminClient.from('profiles').insert({
          id: supaUser.id,
          role: isSuperAdmin(claims.email) ? 'super_admin' : 'general_user',
          full_name: claims.name || supaUser.user_metadata?.full_name || claims.email.split('@')[0],
          email: claims.email,
        })
      }

      // 4. Mint standard Supabase session cookies using SSR client
      const supabase = createSupabaseCallbackClient()
      const { error: otpErr } = await supabase.auth.verifyOtp({
        token_hash: linkData.properties.hashed_token,
        type: 'magiclink',
      })
      if (otpErr) throw otpErr

      // 5. Redirect cleanly and mark verified Okta session (bypasses Microsoft Authenticator)
      const targetPath = sanitizeNextPath(tx.next, '/admin')
      const response = NextResponse.redirect(`${siteUrl}${targetPath}`)
      response.cookies.delete(OKTA_TX_COOKIE)
      response.cookies.set(OKTA_SESSION_COOKIE, createOktaSessionCookie(supaUser.id), {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24,
      })
      return response
    } catch (err) {
      console.error('Okta OIDC callback error:', err)
      const errResp = NextResponse.redirect(`${siteUrl}/auth/auth-code-error`)
      errResp.cookies.delete(OKTA_TX_COOKIE)
      return errResp
    }
  }

  // Standard Supabase Auth callback (Magic Link / Google OAuth)
  if (code) {
    const supabase = createSupabaseCallbackClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { createAdminClient } = await import('@/utils/supabase/server')
        const adminClient = createAdminClient()

        const { data: profile } = await adminClient
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()

        if (!profile) {
          await adminClient.from('profiles').insert({
            id: user.id,
            role: 'general_user',
            full_name: user.user_metadata.full_name || user.email?.split('@')[0],
            email: user.email,
          })
        }

        // Standard non-Okta login: enforce TOTP MFA if flagged
        if (requiresLocalTotpMfa(user, null)) {
          const { data: mfa } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
          if (mfa?.currentLevel !== 'aal2') {
            const mfaResp = NextResponse.redirect(`${siteUrl}/auth/mfa`)
            mfaResp.cookies.delete(OKTA_SESSION_COOKIE)
            return mfaResp
          }
        }
      }
      const okResp = NextResponse.redirect(`${siteUrl}${next === '/' ? '' : next}`)
      okResp.cookies.delete(OKTA_SESSION_COOKIE)
      return okResp
    }
  }

  if (oauthError) {
    console.error('OAuth callback returned error without tx cookie:', oauthError, oauthErrorDesc)
    return NextResponse.redirect(
      `${siteUrl}/login?okta_error=${encodeURIComponent(oauthErrorDesc || oauthError)}`
    )
  }

  if (state && !oktaTxRaw) {
    console.error('Okta OIDC callback missing transaction cookie', {
      host,
      hasCode: Boolean(code),
    })
    return NextResponse.redirect(
      `${siteUrl}/login?okta_error=${encodeURIComponent(
        'Your SSO sign-in session expired or switched domains. Please click Sign in with Dentsu Okta (SSO) again.'
      )}`
    )
  }

  // return the user to an error page with instructions
  return NextResponse.redirect(`${siteUrl}/auth/auth-code-error`)
}
