"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, AtSign, BookOpen, CalendarDays, Check, CheckCircle2, ChevronDown, Inbox, Mail, Search, Send, Users } from "lucide-react";
import { createNotice, sendNoticeBatch, sendTestNotice } from "@/actions/notices";
import { bookNoticeEmail } from "@/lib/emails";
import { MAX_TYPED_EMAILS, parseEmails, type Audience, type Student } from "@/lib/notice-shared";
import { Pill } from "./PageHeader";
import { StudentPicker } from "./StudentPicker";
import { btnPrimary, btnSecondary, card, inputCls, labelCls } from "./ui";

export type NoticeSummary = { id: string; book_title: string; subject: string; created_at: string; total: number; sent: number };
type Book = { id: string; title: string; students: number; emails: string[] };

const BLANK = "____";

const template = (title: string) => ({
  subject: `${title} की डिलीवरी में देरी`,
  message: `आपके द्वारा ऑर्डर की गई पुस्तक "${title}" की रिलीज़ में थोड़ी देरी हो रही है।

नई अनुमानित तारीख: ${BLANK}

आपका ऑर्डर सुरक्षित है, आपको कुछ करने की ज़रूरत नहीं है। पुस्तक भेजते ही आप My Orders में उसे ट्रैक कर सकेंगे।

असुविधा के लिए हमें खेद है।`,
});

const students = (n: number) => `${n} student${n === 1 ? "" : "s"}`;

const AUDIENCES: { id: Audience; label: string; hint: string; icon: typeof Users }[] = [
  { id: "book", label: "Waiting for a book", hint: "All of them, or only some", icon: BookOpen },
  { id: "students", label: "Choose students", hint: "From everyone who ordered", icon: Users },
  { id: "emails", label: "Type emails", hint: "Any address", icon: AtSign },
];

function Step({ number, title, hint, children }: { number: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className={`${card} p-5 sm:p-6`}>
      <div className="mb-4 flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{number}</span>
        <div>
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          {hint && <p className="text-xs text-gray-500">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Searchable dropdown, so the list stays usable however many books are waiting. */
function BookPicker({ books, value, onChange, disabled }: { books: Book[]; value: string; onChange: (book: Book) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = books.find((b) => b.id === value);
  const matches = books.filter((b) => b.title.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  useEffect(() => {
    if (open) root.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const toggle = () => {
    setQuery("");
    setActive(Math.max(0, books.findIndex((b) => b.id === value)));
    setOpen((current) => !current);
  };

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const choose = (book: Book) => {
    onChange(book);
    close();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => Math.min(Math.max(current + step, 0), Math.max(matches.length - 1, 0)));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (matches[active]) choose(matches[active]);
    } else if (event.key === "Escape") {
      close();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60 ${
          open || selected ? "border-brand-500" : "border-gray-300 hover:border-gray-400"
        }`}
      >
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${selected ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-600"}`}>
          <BookOpen className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-semibold ${selected ? "text-gray-900" : "text-gray-500"}`}>
            {selected ? selected.title : "Choose a book"}
          </span>
          <span className="block text-xs text-gray-500">
            {selected ? `${selected.students} waiting` : `${books.length} book${books.length === 1 ? "" : "s"} with students waiting`}
          </span>
        </span>
        <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-20 mt-2 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl">
          <div className="relative border-b border-gray-100 p-2">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              placeholder="Search book..."
              aria-label="Search book"
              className={`${inputCls} pl-9`}
            />
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto p-1.5">
            {matches.map((b, index) => (
              <li key={b.id} role="option" aria-selected={b.id === value}>
                <button
                  type="button"
                  tabIndex={-1}
                  data-active={index === active}
                  onClick={() => choose(b)}
                  onMouseEnter={() => setActive(index)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${index === active ? "bg-brand-50" : ""}`}
                >
                  <span className={`min-w-0 flex-1 text-sm ${b.id === value ? "font-semibold text-brand-600" : "text-gray-900"}`}>{b.title}</span>
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs tabular-nums text-gray-600">
                    <Users className="h-3 w-3" /> {b.students}
                  </span>
                  <Check className={`h-4 w-4 shrink-0 text-brand-600 ${b.id === value ? "" : "invisible"}`} />
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="px-3 py-6 text-center text-sm text-gray-500">No book found.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

type Sender = { name: string; email: string };

/** Looks like the opened message in an inbox. The body is the very HTML students are sent. */
function EmailPreview({ sender, bookTitle, subject, message }: { sender: Sender; bookTitle: string; subject: string; message: string }) {
  const [html, setHtml] = useState("");
  const [height, setHeight] = useState(420);
  const frame = useRef<HTMLIFrameElement>(null);

  // Waits for a pause in typing, so the frame doesn't flicker on every key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setHtml(
        bookNoticeEmail({ name: "[नाम]", bookTitle, subject: subject || "Subject", message: message || "Your message appears here." }).html,
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [bookTitle, subject, message]);

  const fit = () => {
    const body = frame.current?.contentDocument?.body;
    if (body) setHeight(body.scrollHeight);
  };

  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className={`${card} overflow-hidden`}>
      <div className="space-y-3 border-b border-gray-100 p-4">
        <p className="text-base font-semibold leading-snug text-gray-900 [overflow-wrap:anywhere]">{subject || "Subject"}</p>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
            {sender.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-gray-900">{sender.name}</p>
            {sender.email && <p className="truncate text-xs text-gray-500">&lt;{sender.email}&gt;</p>}
            <p className="text-xs text-gray-500">to [student]</p>
          </div>
          <span className="shrink-0 text-xs text-gray-400">now</span>
        </div>
      </div>
      {/* No scripts can run in the frame; same-origin only lets the page read its height. */}
      <iframe
        ref={frame}
        title="Email preview"
        sandbox="allow-same-origin"
        srcDoc={html}
        onLoad={fit}
        style={{ height }}
        className="block w-full border-0 bg-[#f5f5f4]"
      />
    </div>
  );
}

export function NoticeManager({
  books,
  students: everyone,
  notices,
  credits,
  reserved,
  sender,
}: {
  books: Book[];
  students: Student[];
  notices: NoticeSummary[];
  credits: number | null;
  reserved: number;
  sender: Sender;
}) {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience>("book");
  const [bookId, setBookId] = useState("");
  const [onlySome, setOnlySome] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  // True while the fields still hold the untouched book draft, which is safe to replace.
  const [isDraft, setIsDraft] = useState(false);
  const [date, setDate] = useState({ value: "", text: "" });
  const [testEmail, setTestEmail] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const book = books.find((b) => b.id === bookId);
  const waiting = new Set(book?.emails);
  const choices = audience === "book" ? everyone.filter((s) => waiting.has(s.email)) : everyone;
  const chosen = choices.filter((s) => picked.has(s.email)).map((s) => s.email);
  const addresses = parseEmails(typed);

  const picking = audience === "students" || (audience === "book" && onlySome);
  const count =
    audience === "emails" ? addresses.valid.length : audience === "book" && !book ? 0 : picking ? chosen.length : (book?.students ?? 0);
  const people = audience === "emails" ? `${count} address${count === 1 ? "" : "es"}` : students(count);
  const recipientsReady =
    count > 0 && (audience !== "emails" || (!addresses.invalid.length && count <= MAX_TYPED_EMAILS));

  const canSendToday = credits === null ? null : Math.max(0, credits - reserved);
  const hasBlank = `${subject} ${message}`.includes(BLANK);
  const written = Boolean(subject.trim() && message.trim().length >= 10 && !hasBlank);
  const needsBook = audience === "book" && !book;

  const draft = () => {
    const form = new FormData();
    form.set("audience", audience);
    form.set("bookId", bookId);
    form.set("subject", subject);
    form.set("message", message);
    if (audience === "emails") form.set("recipients", JSON.stringify(addresses.valid));
    else if (picking) form.set("recipients", JSON.stringify(chosen));
    return form;
  };

  const edited = () => {
    setConfirming(false);
    setStatus(null);
  };

  const fill = (title: string | null) => {
    const next = title === null ? { subject: "", message: "" } : template(title);
    setSubject(next.subject);
    setMessage(next.message);
    setIsDraft(title !== null);
    setDate({ value: "", text: "" });
  };

  const chooseAudience = (next: Audience) => {
    if (next === audience) return;
    edited();
    setAudience(next);
    setPicked(new Set());
    // The "book is late" draft only belongs to the book choice; anything the admin wrote is kept.
    if (next !== "book" && isDraft) fill(null);
    else if (next === "book" && book && !subject && !message) fill(book.title);
  };

  const chooseBook = (next: Book) => {
    edited();
    setBookId(next.id);
    setPicked(new Set());
    fill(next.title);
  };

  const pick = (next: Set<string>) => {
    edited();
    setPicked(next);
  };

  // Writes the picked date into the blank, or over the date picked before.
  const chooseDate = (value: string) => {
    edited();
    const text = value
      ? new Date(`${value}T00:00:00`).toLocaleDateString("hi-IN", { day: "numeric", month: "long", year: "numeric" })
      : BLANK;
    setMessage((current) => current.replace(date.text || BLANK, () => text));
    setDate({ value, text: value ? text : "" });
  };

  // Sends in small batches until everyone has it or the day's limit is reached.
  const deliver = async (noticeId: string) => {
    let sent = 0;
    for (;;) {
      const result = await sendNoticeBatch(noticeId);
      if ("error" in result) {
        setStatus({ text: `Sent ${sent}. ${result.error}`, failed: true });
        break;
      }
      sent += result.sent;
      const done = result.stopped || result.remaining === 0 || result.sent === 0;
      setStatus({
        text: `Sent ${sent}, ${result.remaining} left.${result.stopped ? ` ${result.stopped}` : done ? "" : " Keep this page open..."}`,
        failed: Boolean(result.stopped),
      });
      if (done) break;
    }
    router.refresh();
  };

  const sendAll = () => {
    setConfirming(false);
    setStatus({ text: "Preparing..." });
    startTransition(async () => {
      const created = await createNotice(draft());
      if ("error" in created) {
        setStatus({ text: created.error, failed: true });
        return;
      }
      setBookId("");
      setPicked(new Set());
      setOnlySome(false);
      setTyped("");
      fill(null);
      await deliver(created.noticeId);
    });
  };

  const sendTest = () => {
    setConfirming(false);
    setStatus({ text: "Sending test..." });
    startTransition(async () => {
      const form = draft();
      form.set("testEmail", testEmail);
      const result = await sendTestNotice(form);
      setStatus("error" in result ? { text: result.error, failed: true } : { text: result.message });
      // A test uses one email too, so the count at the top is read again.
      router.refresh();
    });
  };

  const statusBanner = status && (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-xl border p-4 text-sm font-medium ${
        status.failed ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"
      }`}
    >
      {status.failed ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
      <span>{status.text}</span>
    </div>
  );

  return (
    <>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-5">
          <Step number={1} title="Who should get it?" hint="One email goes to each person, however many orders they have.">
            <div className="grid gap-2 sm:grid-cols-3">
              {AUDIENCES.map(({ id, label, hint, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={audience === id}
                  onClick={() => chooseAudience(id)}
                  disabled={pending}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60 ${
                    audience === id ? "border-brand-500 bg-brand-50" : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <Icon className={`h-5 w-5 shrink-0 ${audience === id ? "text-brand-600" : "text-gray-400"}`} />
                  <span>
                    <span className="block text-sm font-semibold text-gray-900">{label}</span>
                    <span className="block text-xs text-gray-500">{hint}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-3">
              {audience === "book" &&
                (books.length === 0 ? (
                  <p className="rounded-lg bg-gray-50 p-4 text-center text-sm text-gray-500">No student is waiting for any book.</p>
                ) : (
                  <BookPicker books={books} value={bookId} onChange={chooseBook} disabled={pending} />
                ))}
              {audience === "book" && book && (
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-700">
                  {[false, true].map((some) => (
                    <label key={String(some)} className="flex cursor-pointer items-center gap-2">
                      <input type="radio" name="notice-scope" checked={onlySome === some} disabled={pending} onChange={() => { edited(); setOnlySome(some); }} className="accent-brand-600" />
                      {some ? "Only the students I choose" : `All ${students(book.students)}`}
                    </label>
                  ))}
                </div>
              )}
              {picking && (audience === "students" || book) && (
                <StudentPicker key={`${audience}-${bookId}`} students={choices} picked={picked} onChange={pick} disabled={pending} />
              )}
              {audience === "emails" && (
                <div>
                  <label className={labelCls} htmlFor="notice-emails">Email addresses</label>
                  <textarea
                    id="notice-emails"
                    value={typed}
                    rows={4}
                    disabled={pending}
                    onChange={(e) => { setTyped(e.target.value); edited(); }}
                    placeholder="one@example.com, two@example.com"
                    className={`${inputCls} mt-1`}
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    Separate them with commas, spaces or new lines. {addresses.valid.length} added (up to {MAX_TYPED_EMAILS}).
                  </p>
                  {addresses.invalid.length > 0 && (
                    <p className="mt-1 text-xs font-medium text-red-600 [overflow-wrap:anywhere]">Not valid: {addresses.invalid.slice(0, 5).join(", ")}</p>
                  )}
                </div>
              )}
            </div>
          </Step>

          <Step number={2} title="Write the message" hint={audience === "book" ? "A Hindi draft is filled in when you choose a book. Change it as you like." : "Write anything you want to tell them."}>
            <fieldset disabled={pending || needsBook} className="space-y-4 disabled:opacity-50">
              {audience === "book" && (
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="w-full sm:max-w-xs">
                    <label className={labelCls} htmlFor="notice-date">New expected date</label>
                    <div className="relative mt-1">
                      <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input id="notice-date" type="date" value={date.value} onChange={(e) => chooseDate(e.target.value)} className={`${inputCls} pl-9`} />
                    </div>
                  </div>
                  <button type="button" onClick={() => { edited(); fill(null); }} className={btnSecondary}>Write my own message</button>
                </div>
              )}
              <div>
                <label className={labelCls} htmlFor="notice-subject">Subject</label>
                <input id="notice-subject" value={subject} maxLength={150} onChange={(e) => { setSubject(e.target.value); setIsDraft(false); edited(); }} className={`${inputCls} mt-1`} />
              </div>
              <div>
                <div className="flex items-baseline justify-between">
                  <label className={labelCls} htmlFor="notice-message">Message</label>
                  <span className="text-xs tabular-nums text-gray-400">{message.length} / 3000</span>
                </div>
                <textarea id="notice-message" value={message} rows={9} maxLength={3000} onChange={(e) => { setMessage(e.target.value); setIsDraft(false); edited(); }} className={`${inputCls} mt-1 leading-relaxed`} />
                <p className="mt-1 text-xs text-gray-500">&quot;नमस्ते [name]&quot; is added at the top. Add your phone or WhatsApp number so students can reach you.</p>
              </div>
              {hasBlank && (
                <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-xs font-medium text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {audience === "book" ? "Pick the new date, or replace" : "Replace"} {BLANK} {audience === "book" ? "yourself, " : ""}before sending.
                </p>
              )}
            </fieldset>
          </Step>

          <Step number={3} title="Test, then send" hint="Check the test email in your inbox (and spam) before sending to students.">
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
              <label className={labelCls} htmlFor="notice-test-email">Test email (goes only to this address)</label>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <input
                  id="notice-test-email"
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={`${inputCls} sm:max-w-xs`}
                  disabled={pending}
                />
                <button type="button" onClick={sendTest} disabled={pending || !written || !testEmail.trim()} className={btnSecondary}>
                  <Mail className="mr-2 h-4 w-4" /> Send test
                </button>
              </div>
            </div>

            {canSendToday !== null && count > canSendToday && (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs font-medium text-amber-800">
                {canSendToday > 0
                  ? `Today ${canSendToday} of ${people} will get it. Send the rest later from "Sent notices".`
                  : `Today's email limit is used up. You can save this notice by sending now, then use "Send remaining" tomorrow.`}
              </p>
            )}

            <div className="mt-4">
              {confirming && recipientsReady ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-500 bg-brand-50 p-4">
                  <p className="text-sm font-semibold text-gray-900">
                    Email {people}{audience === "book" && book ? ` about "${book.title}"` : ""}? Sent emails cannot be taken back.
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setConfirming(false)} className={btnSecondary}>Cancel</button>
                    <button type="button" onClick={sendAll} disabled={pending} className={btnPrimary}>Yes, send</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirming(true)} disabled={pending || !written || !recipientsReady} className={`${btnPrimary} w-full py-3 sm:w-auto sm:px-8`}>
                  <Send className="mr-2 h-4 w-4" />
                  {pending ? "Please wait..." : count ? `Send to ${people}` : "Send email"}
                </button>
              )}
            </div>
          </Step>

          {statusBanner}
        </div>

        <aside className="xl:sticky xl:top-24">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Email preview</p>
          <EmailPreview sender={sender} bookTitle={book?.title ?? ""} subject={subject} message={message} />
        </aside>
      </div>

      <div className={card}>
        <div className="border-b border-gray-200 px-6 py-4">
          <h2 className="text-base font-semibold text-gray-900">Sent notices</h2>
        </div>
        {notices.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-gray-500">
            <Inbox className="mx-auto mb-2 h-6 w-6 text-gray-300" />
            Nothing sent yet.
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {notices.map((notice) => {
              const left = notice.total - notice.sent;
              return (
                <li key={notice.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="text-sm font-semibold text-gray-900">{notice.subject}</p>
                    <p className="text-xs text-gray-500">
                      {notice.book_title} · {new Date(notice.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  </div>
                  <div className="w-44">
                    <div className="mb-1 flex justify-between text-xs tabular-nums text-gray-500">
                      <span>{notice.sent} of {notice.total} sent</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                      <div className={`h-full rounded-full ${left ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${notice.total ? (notice.sent / notice.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                  {left > 0 ? (
                    <button type="button" disabled={pending} onClick={() => { setStatus({ text: "Sending..." }); startTransition(() => deliver(notice.id)); }} className={btnSecondary}>
                      Send remaining ({left})
                    </button>
                  ) : (
                    <Pill tone="green">Completed</Pill>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
