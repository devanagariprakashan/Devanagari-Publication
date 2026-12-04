import { redirect } from "next/navigation";
import { NoticeManager, type NoticeSummary } from "@/components/admin/NoticeManager";
import { PageHeader, StatCards } from "@/components/admin/PageHeader";
import { BookOpen, MailCheck, Send, Users } from "lucide-react";
import { emailCreditsLeft } from "@/lib/brevo";
import { isAdmin } from "@/lib/require-admin";
import { RESERVED_CREDITS, readAudience } from "@/lib/student-notices";
import { createAdminClient } from "@/lib/supabase/admin";

async function recentNotices(): Promise<{ notices: NoticeSummary[]; error?: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("student_notices")
    .select("id,book_title,subject,created_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    console.error("Loading notices failed", error);
    return { notices: [], error: "Notices could not be loaded. Run notices-migration.sql in Supabase, then refresh." };
  }
  const count = async (noticeId: string, sentOnly: boolean) => {
    const query = admin.from("student_notice_recipients").select("email", { count: "exact", head: true }).eq("notice_id", noticeId);
    const { count: total } = await (sentOnly ? query.not("sent_at", "is", null) : query);
    return total ?? 0;
  };
  const notices = await Promise.all(
    (data ?? []).map(async (notice) => ({
      ...(notice as Omit<NoticeSummary, "total" | "sent">),
      total: await count(notice.id as string, false),
      sent: await count(notice.id as string, true),
    })),
  );
  return { notices };
}

export default async function NoticesPage() {
  // The service role is used below, so the page checks for itself as well as the layout.
  if (!(await isAdmin())) redirect("/admin/login");
  const [{ students, books: waiting }, { notices, error }, credits] = await Promise.all([readAudience(), recentNotices(), emailCreditsLeft()]);
  const books = [...waiting.values()]
    .map((book) => ({ id: book.bookId, title: book.title, students: book.students.size, emails: [...book.students.keys()] }))
    .sort((a, b) => b.students - a.students);
  const uniqueStudents = new Set([...waiting.values()].flatMap((book) => [...book.students.keys()])).size;

  // The "From" shown on every email, so not a secret.
  const sender = {
    email: process.env.BREVO_SENDER_EMAIL ?? "",
    name: process.env.BREVO_SENDER_NAME || process.env.BREVO_SENDER_EMAIL || "Devanagari Publications",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Notices"
        description="Email students: everyone waiting for a late book, a few you choose, or any address."
      />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
      <StatCards
        id="notices"
        items={[
          { label: "Students waiting", value: uniqueStudents, icon: Users, tone: "rose", sub: "Not yet sent their book" },
          { label: "Books pending", value: books.length, icon: BookOpen, tone: "amber", sub: "With students waiting" },
          {
            label: "Emails you can send today",
            value: credits === null ? "—" : Math.max(0, credits - RESERVED_CREDITS),
            icon: Send,
            tone: "blue",
            sub: credits === null ? "Could not check Brevo" : `${credits} left, ${RESERVED_CREDITS} kept for orders and sign-ups`,
          },
          { label: "Notice emails sent", value: notices.reduce((sum, n) => sum + n.sent, 0), icon: MailCheck, tone: "emerald", sub: "In the notices below" },
        ]}
      />
      <NoticeManager books={books} students={[...students.values()]} notices={notices} credits={credits} reserved={RESERVED_CREDITS} sender={sender} />
    </div>
  );
}
