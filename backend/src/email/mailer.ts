import type { AppConfig } from '../config.js'
import { logger } from '../logger.js'

export interface Mail {
  to: string
  subject: string
  text: string
  html: string
}

export interface Mailer {
  send(mail: Mail): Promise<void>
}

/** Collects mail in memory; used by tests to read the links that were "sent". */
export interface MemoryMailer extends Mailer {
  sent: Mail[]
}

export function createMemoryMailer(): MemoryMailer {
  const sent: Mail[] = []
  return {
    sent,
    async send(mail) {
      sent.push(mail)
    },
  }
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`Email provider responded ${response.status}: ${detail.slice(0, 300)}`)
  }
}

/**
 * Email delivery. Providers are called over plain HTTPS (no SDKs):
 *  - resend:   https://resend.com/docs/api-reference/emails/send-email
 *  - postmark: https://postmarkapp.com/developer/api/email-api
 *  - console:  logs instead of sending. In development the full message is
 *              printed so you can click links; in production only the
 *              recipient and subject are logged, because links are secrets.
 */
export function createMailer(config: AppConfig): Mailer {
  const { provider, apiKey, from } = config.email

  switch (provider) {
    case 'resend':
      return {
        send: (mail) =>
          post(
            'https://api.resend.com/emails',
            { authorization: `Bearer ${apiKey}` },
            { from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html },
          ),
      }
    case 'postmark':
      return {
        send: (mail) =>
          post(
            'https://api.postmarkapp.com/email',
            { 'x-postmark-server-token': apiKey ?? '' },
            {
              From: from,
              To: mail.to,
              Subject: mail.subject,
              TextBody: mail.text,
              HtmlBody: mail.html,
              MessageStream: 'outbound',
            },
          ),
      }
    case 'memory':
      return createMemoryMailer()
    case 'console':
      if (config.isProduction) {
        logger.warn(
          'EMAIL_PROVIDER is not configured: verification and password reset emails will NOT be delivered.',
        )
      }
      return {
        async send(mail) {
          if (config.isProduction) {
            logger.warn('email not sent (no provider)', { to: mail.to, subject: mail.subject })
            return
          }
          logger.info(`email (not sent, dev) to=${mail.to} subject="${mail.subject}"\n${mail.text}`)
        },
      }
  }
}

/** Send without letting a delivery failure break the request; failures are logged. */
export async function sendSafely(mailer: Mailer, mail: Mail): Promise<boolean> {
  try {
    await mailer.send(mail)
    return true
  } catch (error) {
    logger.error('email delivery failed', { subject: mail.subject, error })
    return false
  }
}
