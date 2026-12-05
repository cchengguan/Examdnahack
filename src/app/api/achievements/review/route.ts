import { NextResponse } from "next/server";
import { getAuthenticatedServerSupabase } from "@/lib/server-supabase";

export async function GET(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!auth.configured) {
    return NextResponse.json({
      error: "Reviewer queue requires Supabase authentication with a teacher or admin role.",
      items: [],
    }, { status: 403 });
  }

  const { data: profile, error: profileError } = await auth.supabase
    .from("profiles")
    .select("role")
    .eq("id", auth.user.id)
    .single();

  if (profileError || !profile || !["teacher", "admin"].includes(profile.role)) {
    return NextResponse.json(
      { error: "Only authorised teachers or administrators can access the review queue." },
      { status: 403 },
    );
  }

  const { data, error } = await auth.supabase
    .from("achievements")
    .select(
      "id,user_id,title,event_name,description,awarding_org,year_awarded,category,medal_tier,verification_status,evidence_path,evidence_name,created_at",
    )
    .eq("source", "external")
    .in("verification_status", ["pending_review", "unverified"])
    .neq("user_id", auth.user.id)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ items: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!auth.configured) {
    return NextResponse.json(
      { error: "Verification requires an authorised teacher or admin Supabase account." },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const achievementId = typeof body.achievementId === "string" ? body.achievementId : "";
  const decision = typeof body.decision === "string" ? body.decision : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : null;

  if (!achievementId || !["verified", "rejected", "pending_review"].includes(decision)) {
    return NextResponse.json(
      { error: "Provide a valid achievementId and decision (verified, rejected, or pending_review)." },
      { status: 400 },
    );
  }

  const { data, error } = await auth.supabase.rpc("review_external_achievement", {
    target_achievement_id: achievementId,
    decision,
    notes,
  });

  if (error) {
    const status =
      error.message.includes("authorised") || error.message.includes("cannot verify their own")
        ? 403
        : 400;
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ achievement: data });
}
