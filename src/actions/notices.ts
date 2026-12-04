'use server'
import { revalidatePath } from 'next/cache'
import { emailCreditsLeft, sendEmail } from '@/lib/brevo'
import { bookNoticeEmail } from '@/lib/emails'
import { MAX_TYPED_EMAILS, ONE_EMAIL, parseEmails } from '@/lib/notice-shared'
import { isAdmin } from '@/lib/require-admin'
import { RESERVED_CREDITS, readAudience, waitingByBook } from '@/lib/student-notices'
import { createAdminClient } from '@/lib/supabase/admin'

// Small enough to finish within a server function's time limit.
const BATCH_SIZE = 20

export type NoticeResult = { error: string } | { success: true; message: string }
export type BatchResult = { error: string } | { success: true; sent: number; remaining: number; stopped?: string }

function readDraft(formData: FormData) {
  const field = (key: string) => String(formData.get(key) ?? '').trim()
  const draft = { subject: field('subject'), message: field('message') }
  if (!draft.subject || draft.subject.length > 150) return { error: 'Write a subject (up to 150 characters).' }
  if (draft.message.length < 10 || draft.message.length > 3000) return { error: 'Write a message (10 to 3000 characters).' }
  if (`${draft.subject} ${draft.message}`.includes('____')) return { error: 'Fill in the blank (____) before sending.' }
  return { draft }
}

// The addresses ticked or typed. null means none were named; an unreadable list is empty, never "everyone".
function namedEmails(formData: FormData): string[] | null {
  const raw = formData.get('recipients')
  if (raw === null) return null
  try {
    const list: unknown = JSON.parse(String(raw))
    if (!Array.isArray(list)) return []
    return list.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase())
  } catch {
    return []
  }
}

type Audience = { bookId: string; title: string; recipients: Map<string, string> }

// Who gets the notice, worked out from the orders rather than taken on the browser's word.
async function readRecipients(formData: FormData): Promise<Audience | { error: string }> {
  const audience = String(formData.get('audience') ?? '')
  const named = namedEmails(formData)
  const { students, books } = await readAudience()
  const pick = (from: (email: string) => string | undefined) =>
    new Map((named ?? []).flatMap((email) => {
      const name = from(email)
      return name === undefined ? [] : [[email, name] as const]
    }))

  if (audience === 'book') {
    const book = books.get(String(formData.get('bookId') ?? ''))
    if (!book) return { error: 'No student is waiting for this book.' }
    const recipients = named === null ? book.students : pick((email) => book.students.get(email))
    if (!recipients.size) return { error: 'Choose at least one student.' }
    return { bookId: book.bookId, title: book.title, recipients }
  }
  // An empty book id marks a custom email, which is not tied to a book being late.
  if (audience === 'students') {
    const recipients = pick((email) => students.get(email)?.name)
    if (!recipients.size) return { error: 'Choose at least one student.' }
    return { bookId: '', title: 'Chosen students', recipients }
  }
  if (audience === 'emails') {
    const { valid, invalid } = parseEmails((named ?? []).join(' '))
    if (invalid.length) return { error: 'One of the email addresses is not valid.' }
    if (!valid.length || valid.length > MAX_TYPED_EMAILS) return { error: `Type 1 to ${MAX_TYPED_EMAILS} email addresses.` }
    return { bookId: '', title: 'Typed addresses', recipients: new Map(valid.map((email) => [email, students.get(email)?.name ?? ''])) }
  }
  return { error: 'Choose who should get the email.' }
}

/** Sends the draft to one address typed by the admin, to see how it looks. */
export async function sendTestNotice(formData: FormData): Promise<NoticeResult> {
  if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
  const { draft, error } = readDraft(formData)
  if (!draft) return { error }
  const email = String(formData.get('testEmail') ?? '').trim()
  if (email.length > 254 || !ONE_EMAIL.test(email)) return { error: 'Enter one valid email address for the test.' }
  const mail = bookNoticeEmail({ name: 'Student', bookTitle: '', subject: draft.subject, message: draft.message })
  const result = await sendEmail({ to: email, ...mail })
  return result.ok ? { success: true, message: `Test email sent to ${email}.` } : { error: result.error }
}

/** Saves the notice and its list of students. Nothing is emailed until sendNoticeBatch runs. */
export async function createNotice(formData: FormData): Promise<{ error: string } | { success: true; noticeId: string }> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const { draft, error } = readDraft(formData)
    if (!draft) return { error }
    const audience = await readRecipients(formData)
    if ('error' in audience) return audience

    const admin = createAdminClient()
    const noticeId = crypto.randomUUID()
    const { error: noticeError } = await admin
      .from('student_notices')
      .insert({ id: noticeId, book_id: audience.bookId, book_title: audience.title, subject: draft.subject, message: draft.message })
    if (noticeError) throw new Error(`Could not save the notice (is notices-migration.sql applied?): ${noticeError.message}`)
    const rows = [...audience.recipients].map(([email, name]) => ({ notice_id: noticeId, email, name }))
    const { error: rowsError } = await admin.from('student_notice_recipients').insert(rows)
    if (rowsError) {
      await admin.from('student_notices').delete().eq('id', noticeId)
      throw new Error(rowsError.message)
    }
    revalidatePath('/admin/notices')
    return { success: true, noticeId }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not create the notice.' }
  }
}

/** Emails the next few students who have not had this notice, one email each. */
export async function sendNoticeBatch(noticeId: string): Promise<BatchResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const admin = createAdminClient()
    const { data: notice, error } = await admin.from('student_notices').select('id,book_id,book_title,subject,message').eq('id', noticeId).maybeSingle()
    if (error) throw error
    if (!notice) return { error: 'Notice not found.' }

    const pending = async () => {
      const { count } = await admin
        .from('student_notice_recipients')
        .select('email', { count: 'exact', head: true })
        .eq('notice_id', notice.id)
        .is('sent_at', null)
      return count ?? 0
    }

    const credits = await emailCreditsLeft()
    const allowed = credits === null ? 0 : Math.min(BATCH_SIZE, credits - RESERVED_CREDITS)
    if (allowed <= 0) {
      const stopped =
        credits === null
          ? 'Could not check how many emails are left, so nothing was sent. Try again later.'
          : `Today's email limit is almost used up (${RESERVED_CREDITS} are kept for orders and sign-ups). Send the rest tomorrow.`
      return { success: true, sent: 0, remaining: await pending(), stopped }
    }

    // Students whose book has gone out since the notice was written must not be told it is late.
    const stillWaiting = notice.book_id ? (await waitingByBook()).get(notice.book_id)?.students : undefined
    const { data: next, error: nextError } = await admin
      .from('student_notice_recipients')
      .select('email,name')
      .eq('notice_id', notice.id)
      .is('sent_at', null)
      // Addresses that failed before go last, so they never block the others.
      .order('error', { nullsFirst: true })
      .order('email')
      .limit(allowed)
    if (nextError) throw nextError

    let sent = 0
    for (const student of next ?? []) {
      const row = () => admin.from('student_notice_recipients')
      if (notice.book_id && !stillWaiting?.has(student.email)) {
        await row().delete().eq('notice_id', notice.id).eq('email', student.email)
        continue
      }
      // Claimed first, so a second click or a second admin cannot email the same student twice.
      const { data: claimed } = await row()
        .update({ sent_at: new Date().toISOString(), error: null })
        .eq('notice_id', notice.id)
        .eq('email', student.email)
        .is('sent_at', null)
        .select('email')
      if (!claimed?.length) continue
      const mail = bookNoticeEmail({ name: student.name, bookTitle: notice.book_title, subject: notice.subject, message: notice.message })
      const result = await sendEmail({ to: student.email, ...mail }).catch(() => ({ ok: false as const, error: 'Email service unreachable' }))
      if (result.ok) sent++
      else await row().update({ sent_at: null, error: result.error.slice(0, 300) }).eq('notice_id', notice.id).eq('email', student.email)
    }

    const remaining = await pending()
    revalidatePath('/admin/notices')
    return { success: true, sent, remaining }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not send the notice.' }
  }
}
