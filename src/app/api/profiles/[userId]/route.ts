import { NextResponse } from "next/server";
import { getAuthenticatedServerSupabase } from "@/lib/server-supabase";
import {
  DEMO_ACHIEVEMENTS,
  DEMO_CURRENT_USER_ID,
  DEMO_FRIENDSHIPS,
  DEMO_PAPER_RECORDS,
  DEMO_PROFILES,
} from "@/lib/demo-store";
import { calculateUserPeriodXp } from "@/lib/leaderboard-engine";
import type { PublicProfileResponse } from "@/lib/types";

export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  if (!userId || userId.length > 80) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const auth = await getAuthenticatedServerSupabase(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!auth.configured) {
    const profile = DEMO_PROFILES.find((p) => p.id === userId);
    if (!profile) {
      return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
    }

    if (profile.id !== DEMO_CURRENT_USER_ID && !profile.profilePublic) {
      const privateResp: PublicProfileResponse = {
        userId: profile.id,
        displayName: profile.displayName,
        username: profile.username,
        isPrivate: true,
      };
      return NextResponse.json(privateResp);
    }

    const xpMap = calculateUserPeriodXp(DEMO_PAPER_RECORDS, "all_time");
    let friendshipStatus: PublicProfileResponse["friendshipStatus"] = "none";
    if (profile.id === DEMO_CURRENT_USER_ID) {
      friendshipStatus = "self";
    } else {
      const fr = DEMO_FRIENDSHIPS.find(
        (item) =>
          (item.senderId === DEMO_CURRENT_USER_ID && item.recipientId === profile.id) ||
          (item.recipientId === DEMO_CURRENT_USER_ID && item.senderId === profile.id),
      );
      if (fr?.status === "accepted") friendshipStatus = "friends";
      else if (fr?.status === "pending") {
        friendshipStatus =
          fr.senderId === DEMO_CURRENT_USER_ID ? "pending_sent" : "pending_received";
      }
    }

    const publicAchievements = DEMO_ACHIEVEMENTS.filter(
      (a) =>
        a.userId === profile.id &&
        (profile.id === DEMO_CURRENT_USER_ID || a.isPublic),
    ).map((a) => ({
      ...a,
      // Never expose private evidence filenames/paths on public profiles
      evidenceName: profile.id === DEMO_CURRENT_USER_ID ? a.evidenceName : null,
    }));

    const response: PublicProfileResponse = {
      userId: profile.id,
      displayName: profile.displayName,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      schoolName: profile.schoolName,
      verifiedSchoolName: profile.verifiedSchoolName,
      regionCode: profile.regionCode,
      regionVerified: profile.regionVerified,
      totalXp: xpMap.get(profile.id) ?? 0,
      friendshipStatus,
      achievements: publicAchievements,
      isPrivate: false,
    };

    return NextResponse.json(response);
  }

  const { data, error } = await auth.supabase.rpc("get_public_profile", {
    target_user_id: userId,
  });

  if (error) {
    const isMissingMigration =
      error.code === "PGRST202" ||
      error.code === "42883" ||
      error.message.includes("Could not find the function") ||
      error.message.includes("schema cache");

    if (isMissingMigration) {
      const demoMatch = DEMO_PROFILES.find((p) => p.id === userId);
      if (demoMatch) {
        const xpMap = calculateUserPeriodXp(DEMO_PAPER_RECORDS, "all_time");
        return NextResponse.json({
          userId: demoMatch.id,
          displayName: demoMatch.displayName,
          username: demoMatch.username,
          avatarUrl: demoMatch.avatarUrl,
          bio: demoMatch.bio,
          schoolName: demoMatch.schoolName,
          verifiedSchoolName: demoMatch.verifiedSchoolName,
          regionCode: demoMatch.regionCode,
          regionVerified: demoMatch.regionVerified,
          totalXp: xpMap.get(demoMatch.id) ?? 0,
          friendshipStatus: "none",
          achievements: DEMO_ACHIEVEMENTS.filter(
            (a) => a.userId === demoMatch.id && a.isPublic,
          ),
          isPrivate: false,
        } satisfies PublicProfileResponse);
      }
    }

    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
  }

  return NextResponse.json(data);
}
