import type { Mail } from './mailer.js'

/** Names and addresses are user-supplied: escape them before putting them in HTML. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function layout(paragraphs: string[], action?: { label: string; url: string }): string {
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="background:#2f5d50;color:#ffffff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600;display:inline-block">${escapeHtml(action.label)}</a></p>
<p style="color:#6f685d;font-size:13px">Or paste this link into your browser:<br>${escapeHtml(action.url)}</p>`
    : ''
  return `<!doctype html><html><body style="margin:0;background:#f6f1e9;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#23201b">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-family:Georgia,serif;font-size:22px;font-weight:700;margin:0 0 24px">Booka</p>
${paragraphs.map((text) => `<p style="line-height:1.55;margin:0 0 12px">${text}</p>`).join('\n')}
${button}
<p style="color:#6f685d;font-size:13px;margin-top:32px">You received this because of activity on your Booka account.</p>
</div></body></html>`
}

export function verifyEmailMail(to: string, name: string, url: string): Mail {
  return {
    to,
    subject: 'Confirm your email for Booka',
    text: `Hi ${name},\n\nConfirm your email address for Booka by opening this link:\n${url}\n\nThe link expires in 24 hours. If you didn't ask for this, you can ignore this email.`,
    html: layout(
      [
        `Hi ${escapeHtml(name)},`,
        'Confirm this email address for your Booka account. The link expires in 24 hours.',
        "If you didn't ask for this, you can ignore this email.",
      ],
      { label: 'Confirm email', url },
    ),
  }
}

export function resetPasswordMail(to: string, name: string, url: string): Mail {
  return {
    to,
    subject: 'Reset your Booka password',
    text: `Hi ${name},\n\nSomeone (hopefully you) asked to reset your Booka password. Choose a new one here:\n${url}\n\nThe link expires in 1 hour and works once. If you didn't ask for this, ignore this email: your password stays the same.`,
    html: layout(
      [
        `Hi ${escapeHtml(name)},`,
        'Someone (hopefully you) asked to reset your Booka password. The link expires in 1 hour and works once.',
        "If you didn't ask for this, ignore this email: your password stays the same.",
      ],
      { label: 'Choose a new password', url },
    ),
  }
}

export function passwordChangedMail(to: string, name: string, appUrl: string): Mail {
  return {
    to,
    subject: 'Your Booka password was changed',
    text: `Hi ${name},\n\nYour Booka password was just changed and your other sign-ins were ended.\n\nIf this wasn't you, reset your password right away: ${appUrl}/forgot-password`,
    html: layout(
      [
        `Hi ${escapeHtml(name)},`,
        'Your Booka password was just changed and your other sign-ins were ended.',
        "If this wasn't you, reset your password right away.",
      ],
      { label: 'Reset password', url: `${appUrl}/forgot-password` },
    ),
  }
}

export function emailChangedMail(to: string, name: string, newEmail: string): Mail {
  return {
    to,
    subject: 'Your Booka email was changed',
    text: `Hi ${name},\n\nThe email on your Booka account was changed to ${newEmail}. You'll sign in with the new address from now on.\n\nIf this wasn't you, reply to this email or contact the site owner.`,
    html: layout([
      `Hi ${escapeHtml(name)},`,
      `The email on your Booka account was changed to <strong>${escapeHtml(newEmail)}</strong>. You'll sign in with the new address from now on.`,
      "If this wasn't you, contact the site owner.",
    ]),
  }
}
