import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Server only: true when the signed-in session belongs to an admin. */
export async function isAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return false;
  const { data: profile } = await createAdminClient().from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  return profile?.role === "admin";
}
