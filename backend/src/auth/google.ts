import { logger } from '../logger.js'

type Fetch = typeof fetch

export interface GoogleSettings {
  clientId: string
  clientSecret: string
}

/** The parts of a Google profile Booka uses. */
export interface GoogleProfile {
  email: string
  name: string
}

/**
 * Google sign-in with the OAuth authorization-code flow. The server swaps the
 * code for an access token and reads the profile from Google's userinfo
 * endpoint over TLS, so no ID-token verification library is needed. Tests
 * pass a stub `fetch`.
 */
export function createGoogleAuth(settings: GoogleSettings, appUrl: string, fetchFn: Fetch = fetch) {
  const redirectUri = `${appUrl}/api/auth/google/callback`

  return {
    /** Where to send the browser to start signing in. */
    authorizeUrl(state: string): string {
      return (
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id: settings.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: 'openid email profile',
          state,
          prompt: 'select_account',
        }).toString()
      )
    },

    /** The signed-in Google user, or null if Google failed or the email isn't verified. */
    async profile(code: string): Promise<GoogleProfile | null> {
      try {
        const tokenResponse = await fetchFn('https://oauth2.googleapis.com/token', {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: settings.clientId,
            client_secret: settings.clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
          }).toString(),
        })
        if (!tokenResponse.ok) throw new Error(`token: HTTP ${tokenResponse.status}`)
        const { access_token: accessToken } = (await tokenResponse.json()) as {
          access_token?: unknown
        }
        if (typeof accessToken !== 'string') throw new Error('token: no access_token')

        const userResponse = await fetchFn('https://openidconnect.googleapis.com/v1/userinfo', {
          signal: AbortSignal.timeout(5000),
          headers: { authorization: `Bearer ${accessToken}` },
        })
        if (!userResponse.ok) throw new Error(`userinfo: HTTP ${userResponse.status}`)
        const user = (await userResponse.json()) as {
          email?: unknown
          email_verified?: unknown
          name?: unknown
        }
        if (typeof user.email !== 'string' || user.email_verified !== true) return null
        return { email: user.email, name: typeof user.name === 'string' ? user.name : '' }
      } catch (cause) {
        logger.warn('google sign-in failed', { error: cause })
        return null
      }
    },
  }
}

export type GoogleAuth = ReturnType<typeof createGoogleAuth>
