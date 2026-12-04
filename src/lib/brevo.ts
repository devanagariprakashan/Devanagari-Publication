const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'

export type SendEmailArgs = {
  to: string | string[]
  subject: string
  html: string
  text?: string
  replyTo?: string
}

export type SendEmailResult = { ok: true; messageId?: string } | { ok: false; error: string }

let creditsOkUntil = 0

/**
 * When the daily limit is used up Brevo still accepts a send request and then silently drops the email,
 * so the remaining credits have to be checked first. If the check itself fails, sending is attempted.
 */
export async function hasEmailCredits(): Promise<boolean> {
  if (Date.now() < creditsOkUntil) return true
  const left = await emailCreditsLeft()
  if (left === null) return true
  // Remember the answer briefly only while there is plenty left.
  if (left > 50) creditsOkUntil = Date.now() + 60 * 1000
  return left > 0
}

/** Emails that can still be sent today, or null when Brevo does not say. */
export async function emailCreditsLeft(): Promise<number | null> {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) return null
  try {
    const res = await fetch('https://api.brevo.com/v3/account', {
      headers: { 'api-key': apiKey, accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { plan?: { type?: string; credits?: number; creditsType?: string }[] }
    const limits = (data.plan ?? []).filter((plan) => plan.creditsType === 'sendLimit' && plan.type !== 'sms')
    if (!limits.length) return null
    return Math.max(...limits.map((plan) => plan.credits ?? 0))
  } catch {
    return null
  }
}

export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const apiKey = process.env.BREVO_API_KEY
  const senderEmail = process.env.BREVO_SENDER_EMAIL
  const senderName = process.env.BREVO_SENDER_NAME || senderEmail

  if (!apiKey) return { ok: false, error: 'BREVO_API_KEY is not set' }
  if (!senderEmail) return { ok: false, error: 'BREVO_SENDER_EMAIL is not set' }

  const recipients = (Array.isArray(args.to) ? args.to : [args.to]).map((email) => ({ email }))

  if (!(await hasEmailCredits())) return { ok: false, error: 'No Brevo email credits left' }

  const res = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { email: senderEmail, name: senderName },
      to: recipients,
      subject: args.subject,
      htmlContent: args.html,
      ...(args.text ? { textContent: args.text } : {}),
      ...(args.replyTo ? { replyTo: { email: args.replyTo } } : {}),
    }),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    return { ok: false, error: `Brevo ${res.status}: ${body.slice(0, 300)}` }
  }

  const data = (await res.json().catch(() => ({}))) as { messageId?: string }
  return { ok: true, messageId: data.messageId }
}
