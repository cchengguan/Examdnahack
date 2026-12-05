import { NextResponse } from "next/server";
import { getAuthenticatedServerSupabase } from "@/lib/server-supabase";
import { computeLeaderboard } from "@/lib/leaderboard-engine";
import {
  DEMO_ACHIEVEMENTS,
  DEMO_CLASSROOMS,
  DEMO_CURRENT_USER_ID,
  DEMO_FRIENDSHIPS,
  DEMO_PAPER_RECORDS,
  DEMO_PROFILES,
} from "@/lib/demo-store";
import type { LeaderboardPeriod, LeaderboardScope, PaperXpRecord } from "@/lib/types";

const VALID_SCOPES = new Set<LeaderboardScope>([
  "classroom",
  "school",
  "friends",
  "singapore",
]);
const VALID_PERIODS = new Set<LeaderboardPeriod>(["week", "month", "all_time"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scopeParam = (url.searchParams.get("scope") ?? "classroom") as LeaderboardScope;
  const periodParam = (url.searchParams.get("period") ?? "week") as LeaderboardPeriod;
  const classroomId = url.searchParams.get("classroomId");
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(
    50,
    Math.max(5, Number.parseInt(url.searchParams.get("pageSize") ?? "10", 10) || 10),
  );

  if (!VALID_SCOPES.has(scopeParam)) {
    return NextResponse.json({ error: "Invalid leaderboard scope." }, { status: 400 });
  }
  if (!VALID_PERIODS.has(periodParam)) {
    return NextResponse.json({ error: "Invalid leaderboard period." }, { status: 400 });
  }

  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!auth.configured) {
    // Local / demo mode (when Supabase env vars are not set)
    const callerXpHeader = Number.parseInt(
      request.headers.get("x-local-user-xp") ?? "0",
      10,
    );
    const localPapers: PaperXpRecord[] = [...DEMO_PAPER_RECORDS];
    if (Number.isFinite(callerXpHeader) && callerXpHeader > 0) {
      // Represent caller's real marked paper XP in local mode
      let remaining = callerXpHeader;
      let idx = 0;
      while (remaining > 0 && idx < 50) {
        const chunk = Math.min(100, remaining);
        localPapers.push({
          userId: DEMO_CURRENT_USER_ID,
          score: chunk,
          xpEarned: chunk,
          markedAt: new Date().toISOString(),
          contentHash: `local-${idx}`,
        });
        remaining -= chunk;
        idx += 1;
      }
    }

    const result = computeLeaderboard({
      scope: scopeParam,
      period: periodParam,
      callerUserId: DEMO_CURRENT_USER_ID,
      classroomId: classroomId || DEMO_CLASSROOMS[0]?.id,
      page,
      pageSize,
      profiles: DEMO_PROFILES,
      paperRecords: localPapers,
      classrooms: DEMO_CLASSROOMS,
      friendships: DEMO_FRIENDSHIPS,
      achievements: DEMO_ACHIEVEMENTS,
    });

    return NextResponse.json({ ...result, isDemoMode: true });
  }

  // Server-side Supabase RPC execution
  const { data, error } = await auth.supabase.rpc("get_leaderboard", {
    scope: scopeParam,
    period: periodParam,
    target_classroom_id: scopeParam === "classroom" && classroomId ? classroomId : null,
    page_num: page,
    page_size: pageSize,
  });

  if (error) {
    const isMissingMigration =
      error.code === "PGRST202" ||
      error.code === "42883" ||
      error.message.includes("Could not find the function") ||
      error.message.includes("schema cache");

    if (isMissingMigration) {
      // Graceful fallback using the signed-in user's real marked_papers XP until the SQL migration is run
      const [profileRes, papersRes] = await Promise.all([
        auth.supabase
          .from("profiles")
          .select("id,display_name")
          .eq("id", auth.user.id)
          .maybeSingle(),
        auth.supabase
          .from("marked_papers")
          .select("paper,created_at")
          .eq("user_id", auth.user.id),
      ]);

      const userDisplayName =
        (typeof profileRes.data?.display_name === "string" &&
          profileRes.data.display_name.trim()) ||
        (typeof auth.user.user_metadata?.display_name === "string" &&
          auth.user.user_metadata.display_name.trim()) ||
        auth.user.email?.split("@")[0] ||
        "ExamDNA Student";

      const userPapers: PaperXpRecord[] = (papersRes.data ?? []).map((row, idx) => {
        const paper = (row.paper ?? {}) as Record<string, unknown>;
        const score = Number(paper.score ?? 0);
        const xpEarned = Number(paper.xpEarned ?? score);
        return {
          userId: auth.user.id,
          score: Number.isFinite(score) ? score : 0,
          xpEarned: Number.isFinite(xpEarned) ? xpEarned : 0,
          markedAt:
            typeof paper.markedAt === "string"
              ? paper.markedAt
              : String(row.created_at ?? new Date().toISOString()),
          contentHash:
            typeof paper.contentHash === "string" ? paper.contentHash : `row-${idx}`,
        };
      });

      const fallbackProfiles = DEMO_PROFILES.map((p) =>
        p.id === DEMO_CURRENT_USER_ID
          ? {
              ...p,
              id: auth.user.id,
              displayName: userDisplayName,
              username: userDisplayName.toLowerCase().replace(/[^a-z0-9]+/g, "") || "student",
            }
          : p,
      );
      const fallbackClassrooms = DEMO_CLASSROOMS.map((c) => ({
        ...c,
        memberUserIds: c.memberUserIds.map((id) =>
          id === DEMO_CURRENT_USER_ID ? auth.user.id : id,
        ),
      }));
      const fallbackFriendships = DEMO_FRIENDSHIPS.map((f) => ({
        ...f,
        senderId: f.senderId === DEMO_CURRENT_USER_ID ? auth.user.id : f.senderId,
        recipientId: f.recipientId === DEMO_CURRENT_USER_ID ? auth.user.id : f.recipientId,
      }));

      const fallbackResult = computeLeaderboard({
        scope: scopeParam,
        period: periodParam,
        callerUserId: auth.user.id,
        classroomId: classroomId || fallbackClassrooms[0]?.id,
        page,
        pageSize,
        profiles: fallbackProfiles,
        paperRecords: [...DEMO_PAPER_RECORDS, ...userPapers],
        classrooms: fallbackClassrooms,
        friendships: fallbackFriendships,
        achievements: DEMO_ACHIEVEMENTS,
      });

      return NextResponse.json({
        ...fallbackResult,
        isDemoMode: true,
        emptyReason:
          fallbackResult.entries.length === 0
            ? fallbackResult.emptyReason
            : undefined,
      });
    }

    const status = error.message.toLowerCase().includes("belong to this classroom")
      ? 403
      : 400;
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json(data);
}
