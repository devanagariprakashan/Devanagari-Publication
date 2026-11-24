// Parsing/validation for the "new order" alert recipients (Admin > Settings > Order notifications).
// Stored comma-separated in admin_settings.order_notify_email (admin-only table).

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
export const MAX_NOTIFY_RECIPIENTS = 5;

/** Splits on commas, semicolons and newlines; lowercases and de-duplicates. Empty input is valid (alerts off). */
export function parseNotifyEmails(raw: string): { emails: string[]; error?: string } {
  const emails = [
    ...new Set(
      raw
        .split(/[,;\n]/)
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const bad = emails.find((email) => email.length > 254 || !EMAIL_RE.test(email));
  if (bad) return { emails: [], error: `"${bad.slice(0, 60)}" is not a valid email address.` };
  if (emails.length > MAX_NOTIFY_RECIPIENTS) {
    return { emails: [], error: `Add at most ${MAX_NOTIFY_RECIPIENTS} notification email addresses.` };
  }
  return { emails };
}
