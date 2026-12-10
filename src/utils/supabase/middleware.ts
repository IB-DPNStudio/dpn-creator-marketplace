import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { OKTA_SESSION_COOKIE, requiresLocalTotpMfa } from '@/lib/okta'

export async function updateSession(request: NextRequest, customHeaders?: Headers) {
  const headersToForward = customHeaders || request.headers
  let supabaseResponse = NextResponse.next({
    request: {
      headers: headersToForward,
    },
  })

  const supabase = createServerClient(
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
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request: {
              headers: headersToForward,
            },
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // refreshing the auth token and getting user
  const { data: { user } } = await supabase.auth.getUser()

  // Enforce TOTP MFA only if the user hasn't already authenticated via Dentsu Okta SSO
  const oktaCookie = request.cookies.get(OKTA_SESSION_COOKIE)?.value
  const is2FARequired = requiresLocalTotpMfa(user, oktaCookie)

  if (is2FARequired) {
    // Exclude auth routes from intercept to prevent infinite loops
    if (!request.nextUrl.pathname.startsWith('/auth/')) {
      const { data: { session } } = await supabase.auth.getSession()
      const { data: mfa } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(session?.access_token)
      
      // If the user hasn't passed the TOTP challenge for this session (aal2)
      if (mfa?.currentLevel !== 'aal2') {
        const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host
        const protocol = request.headers.get('x-forwarded-proto') || 'https'
        const origin = `${protocol}://${host}`
        
        const redirectResponse = NextResponse.redirect(new URL('/auth/mfa', origin))
        
        // Preserve all cookies from supabaseResponse onto redirectResponse
        supabaseResponse.cookies.getAll().forEach((c) => {
          redirectResponse.cookies.set(c.name, c.value, c)
        })
        
        return redirectResponse
      }
    }
  }

  return supabaseResponse
}
