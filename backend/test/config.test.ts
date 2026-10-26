import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'
import { escapeHtml, verifyEmailMail } from '../src/email/templates.js'

const base = { DATABASE_URL: 'postgresql://localhost/x' }

describe('loadConfig', () => {
  it('uses development defaults', () => {
    const config = loadConfig(base)
    expect(config).toMatchObject({
      isProduction: false,
      secureCookies: false,
      appUrl: 'http://localhost:5173',
      rateLimits: true,
      email: { provider: 'console' },
    })
  })

  it('makes cookies secure in production and needs a public URL', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/APP_URL/)
    const onRender = loadConfig({
      ...base,
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: 'https://booka.onrender.com/',
    })
    expect(onRender).toMatchObject({ secureCookies: true, appUrl: 'https://booka.onrender.com' })
    const custom = loadConfig({
      ...base,
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: 'https://booka.onrender.com',
      APP_URL: 'https://booka.club',
    })
    expect(custom.appUrl).toBe('https://booka.club')
  })

  it('requires an API key for real email providers', () => {
    expect(() => loadConfig({ ...base, EMAIL_PROVIDER: 'resend' })).toThrow(/EMAIL_API_KEY/)
    expect(() => loadConfig({ ...base, EMAIL_PROVIDER: 'carrier-pigeon' })).toThrow(
      /EMAIL_PROVIDER/,
    )
    expect(
      loadConfig({ ...base, EMAIL_PROVIDER: 'Postmark', EMAIL_API_KEY: 'k' }).email.provider,
    ).toBe('postmark')
  })
})

describe('email templates', () => {
  it('escapes user-supplied names in HTML', () => {
    expect(escapeHtml(`<img src=x onerror="alert(1)">&'`)).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&#39;',
    )
    const mail = verifyEmailMail(
      'a@b.c',
      '<script>alert(1)</script>',
      'https://booka.test/verify-email?token=t',
    )
    expect(mail.html).not.toContain('<script>')
    expect(mail.text).toContain('https://booka.test/verify-email?token=t')
  })
})
