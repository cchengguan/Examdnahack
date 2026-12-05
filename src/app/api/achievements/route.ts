import { NextResponse } from "next/server";
import { getAuthenticatedServerSupabase } from "@/lib/server-supabase";
import {
  MAX_PINNED_MEDALS,
  validateExternalAchievementInput,
  type Achievement,
} from "@/lib/types";
import {
  DEMO_ACHIEVEMENTS,
  DEMO_CLASSROOMS,
  DEMO_CURRENT_USER_ID,
  DEMO_FRIENDSHIPS,
  DEMO_PAPER_RECORDS,
  DEMO_PROFILES,
} from "@/lib/demo-store";
import {
  evaluateExamDnaMilestones,
  evaluateLeaderboardMedals,
} from "@/lib/leaderboard-engine";
import type { PaperXpRecord } from "@/lib/types";

function mapDbAchievement(row: Record<string, unknown>): Achievement {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    source: row.source === "examdna" ? "examdna" : "external",
    achievementKey: typeof row.achievement_key === "string" ? row.achievement_key : null,
    title: String(row.title ?? ""),
    eventName: typeof row.event_name === "string" ? row.event_name : null,
    description: String(row.description ?? ""),
    awardingOrg: String(row.awarding_org ?? ""),
    yearAwarded: Number(row.year_awarded ?? new Date().getFullYear()),
    category: String(row.category ?? "Academic"),
    medalTier: (["gold", "silver", "bronze", "other"].includes(String(row.medal_tier))
      ? String(row.medal_tier)
      : "other") as Achievement["medalTier"],
    verificationStatus: (["verified", "pending_review", "unverified", "rejected"].includes(
      String(row.verification_status),
    )
      ? String(row.verification_status)
      : "unverified") as Achievement["verificationStatus"],
    verifiedBy: typeof row.verified_by === "string" ? row.verified_by : null,
    verifiedAt: typeof row.verified_at === "string" ? row.verified_at : null,
    reviewNotes: typeof row.review_notes === "string" ? row.review_notes : null,
    hasEvidence: Boolean(row.evidence_path),
    evidenceName: typeof row.evidence_name === "string" ? row.evidence_name : null,
    isPublic: Boolean(row.is_public),
    isPinned: Boolean(row.is_pinned),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!auth.configured) {
    const demoLeaderMedals = evaluateLeaderboardMedals({
      userId: DEMO_CURRENT_USER_ID,
      profiles: DEMO_PROFILES,
      paperRecords: [
        ...DEMO_PAPER_RECORDS,
        {
          userId: DEMO_CURRENT_USER_ID,
          score: 95,
          xpEarned: 95,
          markedAt: new Date().toISOString(),
          contentHash: "demo-self-1",
        },
      ],
      classrooms: DEMO_CLASSROOMS,
      friendships: DEMO_FRIENDSHIPS,
      achievements: DEMO_ACHIEVEMENTS,
    });
    const baseDemo = DEMO_ACHIEVEMENTS.filter(
      (a) => a.userId === DEMO_CURRENT_USER_ID,
    );
    const existingKeys = new Set(baseDemo.map((a) => a.achievementKey).filter(Boolean));
    const combined = [
      ...baseDemo,
      ...demoLeaderMedals.filter((m) => !existingKeys.has(m.achievementKey)),
    ];
    return NextResponse.json({
      achievements: combined,
      isDemoMode: true,
    });
  }

  // Sync ExamDNA-earned & leaderboard podium achievements from verified marked_papers
  const { error: syncErr } = await auth.supabase.rpc("sync_examdna_achievements");

  const { data, error } = await auth.supabase
    .from("achievements")
    .select(
      "id,user_id,source,achievement_key,title,event_name,description,awarding_org,year_awarded,category,medal_tier,verification_status,verified_by,verified_at,review_notes,evidence_path,evidence_name,is_public,is_pinned,created_at",
    )
    .eq("user_id", auth.user.id)
    .order("is_pinned", { ascending: false })
    .order("year_awarded", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    const isMissingTable =
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      Boolean(syncErr && (syncErr.code === "PGRST202" || syncErr.message.includes("schema cache")));

    if (isMissingTable) {
      // Gracefully compute ExamDNA + leaderboard medals from the user's real marked_papers
      const { data: papersData } = await auth.supabase
        .from("marked_papers")
        .select("paper,created_at")
        .eq("user_id", auth.user.id);

      const userPapers: PaperXpRecord[] = (papersData ?? []).map((row, idx) => {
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
            typeof paper.contentHash === "string" ? paper.contentHash : `p-${idx}`,
        };
      });

      const milestoneMedals = evaluateExamDnaMilestones(auth.user.id, userPapers);
      const fallbackProfiles = DEMO_PROFILES.map((p) =>
        p.id === DEMO_CURRENT_USER_ID ? { ...p, id: auth.user.id } : p,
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
      const leaderboardMedals = evaluateLeaderboardMedals({
        userId: auth.user.id,
        profiles: fallbackProfiles,
        paperRecords: [...DEMO_PAPER_RECORDS, ...userPapers],
        classrooms: fallbackClassrooms,
        friendships: fallbackFriendships,
        achievements: milestoneMedals,
      });

      return NextResponse.json({
        achievements: [...leaderboardMedals, ...milestoneMedals],
        migrationNeeded: true,
      });
    }

    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    achievements: (data ?? []).map((row) =>
      mapDbAchievement(row as Record<string, unknown>),
    ),
  });
}

export async function POST(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const validation = validateExternalAchievementInput(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const evidencePath =
    typeof body.evidencePath === "string" && body.evidencePath.trim()
      ? body.evidencePath.trim()
      : null;
  const evidenceName =
    typeof body.evidenceName === "string" && body.evidenceName.trim()
      ? body.evidenceName.trim().slice(0, 200)
      : null;
  const isPublic = Boolean(body.isPublic);

  // External achievements are NEVER automatically verified.
  const initialStatus = evidencePath ? "pending_review" : "unverified";

  if (!auth.configured) {
    const created: Achievement = {
      id: crypto.randomUUID(),
      userId: DEMO_CURRENT_USER_ID,
      source: "external",
      title: validation.data.title,
      eventName: validation.data.eventName,
      description: validation.data.description,
      awardingOrg: validation.data.awardingOrg,
      yearAwarded: validation.data.yearAwarded,
      category: validation.data.category,
      medalTier: validation.data.medalTier,
      verificationStatus: initialStatus,
      hasEvidence: Boolean(evidencePath || evidenceName),
      evidenceName,
      isPublic,
      isPinned: false,
      createdAt: new Date().toISOString(),
    };
    return NextResponse.json({ achievement: created, isDemoMode: true }, { status: 201 });
  }

  // Enforce evidence path belongs to caller's folder
  if (evidencePath && !evidencePath.startsWith(`${auth.user.id}/`)) {
    return NextResponse.json(
      { error: "Invalid evidence storage path." },
      { status: 403 },
    );
  }

  const { data, error } = await auth.supabase
    .from("achievements")
    .insert({
      user_id: auth.user.id,
      source: "external",
      title: validation.data.title,
      event_name: validation.data.eventName,
      description: validation.data.description,
      awarding_org: validation.data.awardingOrg,
      year_awarded: validation.data.yearAwarded,
      category: validation.data.category,
      medal_tier: validation.data.medalTier,
      verification_status: initialStatus,
      evidence_path: evidencePath,
      evidence_name: evidenceName,
      is_public: isPublic,
      is_pinned: false,
    })
    .select(
      "id,user_id,source,achievement_key,title,event_name,description,awarding_org,year_awarded,category,medal_tier,verification_status,verified_by,verified_at,review_notes,evidence_path,evidence_name,is_public,is_pinned,created_at",
    )
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json(
    { achievement: mapDbAchievement(data as Record<string, unknown>) },
    { status: 201 },
  );
}

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!id) {
    return NextResponse.json({ error: "Achievement ID is required." }, { status: 400 });
  }

  // Explicitly ignore any attempt to self-verify via PATCH
  if ("verificationStatus" in body || "verifiedBy" in body) {
    return NextResponse.json(
      { error: "Users cannot modify verification status directly." },
      { status: 403 },
    );
  }

  const updates: Record<string, unknown> = {};
  if (typeof body.isPublic === "boolean") updates.is_public = body.isPublic;
  if (typeof body.isPinned === "boolean") updates.is_pinned = body.isPinned;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  if (!auth.configured) {
    return NextResponse.json({ updated: true, id, updates, isDemoMode: true });
  }

  if (updates.is_pinned === true) {
    const { count } = await auth.supabase
      .from("achievements")
      .select("id", { count: "exact", head: true })
      .eq("user_id", auth.user.id)
      .eq("is_pinned", true)
      .neq("id", id);

    if ((count ?? 0) >= MAX_PINNED_MEDALS) {
      return NextResponse.json(
        { error: `You can pin up to ${MAX_PINNED_MEDALS} featured medals at a time.` },
        { status: 400 },
      );
    }
  }

  const { data, error } = await auth.supabase
    .from("achievements")
    .update(updates)
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select(
      "id,user_id,source,achievement_key,title,event_name,description,awarding_org,year_awarded,category,medal_tier,verification_status,verified_by,verified_at,review_notes,evidence_path,evidence_name,is_public,is_pinned,created_at",
    )
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({
    achievement: mapDbAchievement(data as Record<string, unknown>),
  });
}

export async function DELETE(request: Request) {
  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Achievement ID is required." }, { status: 400 });
  }

  if (!auth.configured) {
    return NextResponse.json({ deleted: true, id, isDemoMode: true });
  }

  const { error } = await auth.supabase
    .from("achievements")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .eq("source", "external");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ deleted: true, id });
}
