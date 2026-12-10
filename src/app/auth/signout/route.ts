import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { OKTA_SESSION_COOKIE, OKTA_TX_COOKIE } from '@/lib/okta'

export async function POST(request: Request) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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
          }
        },
      },
    }
  )

  await supabase.auth.signOut()

  const host = request.headers.get('x-forwarded-host') || request.headers.get('host')
  const protocol = request.headers.get('x-forwarded-proto') || 'https'
  const origin = `${protocol}://${host}`
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || origin

  const response = NextResponse.redirect(`${siteUrl}/`, {
    status: 302,
  })
  response.cookies.delete(OKTA_SESSION_COOKIE)
  response.cookies.delete(OKTA_TX_COOKIE)
  return response
}
