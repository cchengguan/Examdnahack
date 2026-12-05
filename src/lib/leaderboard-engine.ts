import type {
  Achievement,
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
  LeaderboardScope,
  PaperXpRecord,
  UserProfile,
  VerificationStatus,
} from "./types";
import { getPeriodStart } from "./types";

export type ClassroomRecord = {
  id: string;
  name: string;
  moduleCode: string | null;
  inviteCode: string;
  memberUserIds: string[];
};

export type FriendshipRecord = {
  senderId: string;
  recipientId: string;
  status: "pending" | "accepted" | "declined";
};

export type ComputeLeaderboardInput = {
  scope: LeaderboardScope;
  period: LeaderboardPeriod;
  callerUserId: string;
  classroomId?: string | null;
  page?: number;
  pageSize?: number;
  now?: Date;
  profiles: UserProfile[];
  paperRecords: PaperXpRecord[];
  classrooms: ClassroomRecord[];
  friendships: FriendshipRecord[];
  achievements: Achievement[];
};

/**
 * Calculates verified XP for each user from marked_papers records.
 * - Uses existing 1 score point = 1 XP rule.
 * - Deduplicates identical uploaded scripts (by userId + contentHash) so repeated uploads cannot farm XP.
 * - External achievements (verified or unverified) NEVER modify leaderboard XP.
 */
export function calculateUserPeriodXp(
  paperRecords: PaperXpRecord[],
  period: LeaderboardPeriod,
  now = new Date(),
): Map<string, number> {
  const periodStart = getPeriodStart(period, now);
  const seenHashesByUser = new Map<string, Set<string>>();
  const xpByUser = new Map<string, number>();

  // Sort oldest-first so the original upload counts and any later duplicate hash yields 0 XP
  const sorted = [...paperRecords].sort(
    (a, b) => new Date(a.markedAt).getTime() - new Date(b.markedAt).getTime(),
  );

  for (const record of sorted) {
    if (record.contentHash) {
      let seen = seenHashesByUser.get(record.userId);
      if (!seen) {
        seen = new Set<string>();
        seenHashesByUser.set(record.userId, seen);
      }
      if (seen.has(record.contentHash)) {
        continue; // Duplicate file upload -> 0 XP
      }
      seen.add(record.contentHash);
    }

    const markedDate = new Date(record.markedAt);
    if (Number.isNaN(markedDate.getTime()) || markedDate.getTime() > now.getTime()) {
      continue;
    }
    if (periodStart && markedDate < periodStart) {
      continue;
    }

    const validXp = Math.max(0, Math.min(100, Math.trunc(record.xpEarned)));
    xpByUser.set(record.userId, (xpByUser.get(record.userId) ?? 0) + validXp);
  }

  return xpByUser;
}

export function computeLeaderboard(
  input: ComputeLeaderboardInput,
): LeaderboardResponse {
  const {
    scope,
    period,
    callerUserId,
    classroomId,
    profiles,
    paperRecords,
    classrooms,
    friendships,
    achievements,
    now = new Date(),
  } = input;

  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(50, Math.max(5, Math.trunc(input.pageSize ?? 10)));

  const caller = profiles.find((p) => p.id === callerUserId);
  if (!caller) {
    return {
      scope,
      period,
      entries: [],
      totalCount: 0,
      page,
      pageSize,
      emptyReason: "Sign in to view leaderboards.",
    };
  }

  let eligibleProfiles: UserProfile[] = [];
  let classroomName: string | null = null;
  let schoolName: string | null = null;
  let emptyReason: string | undefined;

  if (scope === "classroom") {
    const classroom = classrooms.find((c) => c.id === classroomId);
    if (!classroom) {
      return {
        scope,
        period,
        classroomId: null,
        entries: [],
        totalCount: 0,
        page,
        pageSize,
        emptyReason:
          "Join or create a classroom to view Classroom Rankings.",
      };
    }
    if (!classroom.memberUserIds.includes(callerUserId)) {
      return {
        scope,
        period,
        classroomId: classroom.id,
        entries: [],
        totalCount: 0,
        page,
        pageSize,
        emptyReason:
          "You do not belong to this classroom. Only classroom members can view its rankings.",
      };
    }
    classroomName = classroom.name;
    const memberSet = new Set(classroom.memberUserIds);
    eligibleProfiles = profiles.filter((p) => memberSet.has(p.id));
  } else if (scope === "school") {
    if (!caller.verifiedSchoolId) {
      return {
        scope,
        period,
        entries: [],
        totalCount: 0,
        page,
        pageSize,
        emptyReason:
          "School Rankings require a verified school membership. Self-entered school names are not treated as verified.",
      };
    }
    schoolName = caller.verifiedSchoolName ?? caller.schoolName;
    eligibleProfiles = profiles.filter(
      (p) =>
        p.verifiedSchoolId === caller.verifiedSchoolId &&
        p.leaderboardOptIn === true,
    );
  } else if (scope === "friends") {
    const acceptedFriendIds = new Set<string>();
    for (const fr of friendships) {
      if (fr.status !== "accepted") continue;
      if (fr.senderId === callerUserId) acceptedFriendIds.add(fr.recipientId);
      if (fr.recipientId === callerUserId) acceptedFriendIds.add(fr.senderId);
    }
    eligibleProfiles = profiles.filter(
      (p) =>
        p.leaderboardOptIn === true &&
        (p.id === callerUserId || acceptedFriendIds.has(p.id)),
    );
    if (eligibleProfiles.length <= 1) {
      emptyReason =
        "Add friends in Study Community to compare progress on Friends Rankings. Only accepted, opted-in friends appear here.";
    }
  } else if (scope === "singapore") {
    eligibleProfiles = profiles.filter(
      (p) =>
        p.leaderboardOptIn === true &&
        p.regionCode === "SG" &&
        p.regionVerified === true,
    );
    if (eligibleProfiles.length === 0) {
      emptyReason =
        "No opted-in accounts with a confirmed Singapore region are ranked yet.";
    }
  }

  const xpMap = calculateUserPeriodXp(paperRecords, period, now);

  const scored = eligibleProfiles.map((profile) => {
    const verifiedBadges = achievements
      .filter(
        (a) =>
          a.userId === profile.id &&
          a.isPublic &&
          a.verificationStatus === "verified",
      )
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.yearAwarded - a.yearAwarded;
      })
      .slice(0, 2)
      .map((a) => ({
        id: a.id,
        title: a.title,
        medalTier: a.medalTier,
        yearAwarded: a.yearAwarded,
      }));

    return {
      profile,
      totalXp: xpMap.get(profile.id) ?? 0,
      verifiedBadges,
    };
  });

  scored.sort((a, b) => {
    if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
    return a.profile.displayName.localeCompare(b.profile.displayName);
  });

  // Dense ranking (ties share rank)
  let currentRank = 0;
  let lastXp: number | null = null;
  const rankedEntries: LeaderboardEntry[] = scored.map((item, idx) => {
    if (lastXp === null || item.totalXp < lastXp) {
      currentRank = idx + 1;
      lastXp = item.totalXp;
    }
    return {
      userId: item.profile.id,
      displayName: item.profile.displayName,
      username: item.profile.username,
      avatarUrl: item.profile.avatarUrl,
      schoolShortName: item.profile.verifiedSchoolName
        ? abbreviateSchool(item.profile.verifiedSchoolName)
        : null,
      totalXp: item.totalXp,
      rank: currentRank,
      isCurrentUser: item.profile.id === callerUserId,
      verifiedBadges: item.verifiedBadges,
    };
  });

  const totalCount = rankedEntries.length;
  const startIdx = (page - 1) * pageSize;
  const pageEntries = rankedEntries.slice(startIdx, startIdx + pageSize);
  const callerEntry = rankedEntries.find((e) => e.isCurrentUser) ?? null;

  return {
    scope,
    period,
    classroomId: classroomId ?? null,
    classroomName,
    schoolName,
    entries: pageEntries,
    totalCount,
    page,
    pageSize,
    currentUserRank: callerEntry
      ? {
          userId: callerEntry.userId,
          displayName: callerEntry.displayName,
          username: callerEntry.username,
          totalXp: callerEntry.totalXp,
          rank: callerEntry.rank,
        }
      : null,
    emptyReason: totalCount === 0 ? emptyReason ?? "No participants in this leaderboard yet." : emptyReason,
  };
}

export function abbreviateSchool(name: string): string {
  const map: Record<string, string> = {
    "National University of Singapore": "NUS",
    "Nanyang Technological University": "NTU",
    "Singapore Management University": "SMU",
    "Singapore University of Technology and Design": "SUTD",
    "Singapore Institute of Technology": "SIT",
    "Raffles Institution": "RI",
    "Hwa Chong Institution": "HCI",
    "NUS High School of Math and Science": "NUSH",
    "Victoria Junior College": "VJC",
    "Dunman High School": "DHS",
  };
  return map[name] ?? name.slice(0, 12);
}

/**
 * Enforces reviewer authorization rules:
 * - Only teachers/admins can verify or reject external achievements.
 * - Nobody can verify their own external achievement.
 */
export function canReviewAchievement(
  reviewer: Pick<UserProfile, "id" | "role">,
  achievement: Pick<Achievement, "userId" | "source">,
  decision: VerificationStatus,
): { allowed: true } | { allowed: false; reason: string } {
  if (reviewer.role !== "teacher" && reviewer.role !== "admin") {
    return {
      allowed: false,
      reason: "Only authorised teachers or administrators can verify external achievements.",
    };
  }
  if (achievement.source !== "external") {
    return {
      allowed: false,
      reason: "ExamDNA-earned achievements are automatically verified by the system.",
    };
  }
  if (achievement.userId === reviewer.id) {
    return {
      allowed: false,
      reason: "Users cannot verify their own external awards.",
    };
  }
  if (!["verified", "rejected", "pending_review"].includes(decision)) {
    return {
      allowed: false,
      reason: "Invalid verification decision.",
    };
  }
  return { allowed: true };
}

/**
 * Evaluates which ExamDNA-earned achievements a student qualifies for based on their marked papers.
 */
export function evaluateExamDnaMilestones(
  userId: string,
  paperRecords: PaperXpRecord[],
  masteredSkillsCount = 0,
): Achievement[] {
  const userPapers = paperRecords.filter((p) => p.userId === userId);
  const totalXp = calculateUserPeriodXp(userPapers, "all_time").get(userId) ?? 0;
  const maxScore = userPapers.reduce((m, p) => Math.max(m, p.score), 0);
  const year = new Date().getFullYear();
  const earned: Achievement[] = [];

  if (userPapers.length >= 1) {
    earned.push({
      id: `examdna-first-script-${userId}`,
      userId,
      source: "examdna",
      achievementKey: "first_script",
      title: "First Script Marked",
      eventName: "ExamDNA Practice Studio",
      description:
        "Completed your first AI-marked practice paper and unlocked Mistake DNA diagnostics.",
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "ExamDNA Milestone",
      medalTier: "bronze",
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (userPapers.length >= 5) {
    earned.push({
      id: `examdna-consistent-scholar-${userId}`,
      userId,
      source: "examdna",
      achievementKey: "consistent_scholar_5",
      title: "Consistent Scholar",
      eventName: "ExamDNA Weekly Practice",
      description: "Completed 5 unique marked practice scripts across your modules.",
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "ExamDNA Milestone",
      medalTier: "silver",
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (maxScore >= 90) {
    earned.push({
      id: `examdna-distinction-${userId}`,
      userId,
      source: "examdna",
      achievementKey: "distinction_90",
      title: "Distinction Performer",
      eventName: "ExamDNA Academic Excellence",
      description: "Achieved a verified paper score of 90/100 or higher.",
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "ExamDNA Milestone",
      medalTier: "gold",
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (totalXp >= 500) {
    earned.push({
      id: `examdna-xp-500-${userId}`,
      userId,
      source: "examdna",
      achievementKey: "xp_milestone_500",
      title: "500 XP Trailblazer",
      eventName: "ExamDNA XP Progression",
      description: "Accumulated 500+ verified XP from marked practice scripts.",
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "ExamDNA Milestone",
      medalTier: "silver",
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (masteredSkillsCount >= 5) {
    earned.push({
      id: `examdna-mastery-5-${userId}`,
      userId,
      source: "examdna",
      achievementKey: "mistake_master_5",
      title: "Mistake DNA Master",
      eventName: "ExamDNA Mistake-to-Mastery",
      description: "Mastered 5 personalized transfer-practice skills from your Mistake DNA.",
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "ExamDNA Milestone",
      medalTier: "gold",
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: new Date().toISOString(),
    });
  }

  return earned;
}

/**
 * Automatically awards verified ExamDNA leaderboard podium medals based on a user's
 * real rank across Classroom, School, Friends, and Singapore leaderboards.
 * Only awarded when the user has earned XP > 0.
 */
export function evaluateLeaderboardMedals(input: {
  userId: string;
  profiles: UserProfile[];
  paperRecords: PaperXpRecord[];
  classrooms: ClassroomRecord[];
  friendships: FriendshipRecord[];
  achievements: Achievement[];
}): Achievement[] {
  const { userId, profiles, paperRecords, classrooms, friendships, achievements } = input;
  const xpMap = calculateUserPeriodXp(paperRecords, "all_time");
  if ((xpMap.get(userId) ?? 0) <= 0) return [];

  const year = new Date().getFullYear();
  const nowIso = new Date().toISOString();
  const medals: Achievement[] = [];

  const tierForRank = (rank: number): Achievement["medalTier"] =>
    rank === 1 ? "gold" : rank === 2 ? "silver" : rank === 3 ? "bronze" : "other";

  // 1. Classroom leaderboards
  for (const cls of classrooms) {
    if (!cls.memberUserIds.includes(userId)) continue;
    const board = computeLeaderboard({
      scope: "classroom",
      period: "all_time",
      callerUserId: userId,
      classroomId: cls.id,
      profiles,
      paperRecords,
      classrooms,
      friendships,
      achievements,
    });
    const rank = board.currentUserRank?.rank;
    if (rank && rank <= 3) {
      medals.push({
        id: `lb-cls-${cls.id}-rank-${rank}-${userId}`,
        userId,
        source: "examdna",
        achievementKey: `leaderboard_cls_${cls.id}_rank_${rank}`,
        title: `Classroom #${rank} — ${cls.name}`,
        eventName: `${cls.name} Leaderboard`,
        description: `Automatically awarded for placing #${rank} in ${cls.name}.`,
        awardingOrg: "ExamDNA",
        yearAwarded: year,
        category: "Leaderboard Honour",
        medalTier: tierForRank(rank),
        verificationStatus: "verified",
        hasEvidence: false,
        isPublic: true,
        isPinned: false,
        createdAt: nowIso,
      });
    }
  }

  // 2. Verified School leaderboard
  const schoolBoard = computeLeaderboard({
    scope: "school",
    period: "all_time",
    callerUserId: userId,
    profiles,
    paperRecords,
    classrooms,
    friendships,
    achievements,
  });
  if (schoolBoard.currentUserRank && schoolBoard.currentUserRank.rank <= 3) {
    const rank = schoolBoard.currentUserRank.rank;
    const schoolLabel = schoolBoard.schoolName ?? "Verified School";
    medals.push({
      id: `lb-school-rank-${rank}-${userId}`,
      userId,
      source: "examdna",
      achievementKey: `leaderboard_school_rank_${rank}`,
      title: `School Leaderboard #${rank}`,
      eventName: `${schoolLabel} Rankings`,
      description: `Automatically awarded for placing #${rank} among verified ${schoolLabel} students on ExamDNA.`,
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "Leaderboard Honour",
      medalTier: tierForRank(rank),
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: nowIso,
    });
  }

  // 3. Friends leaderboard (requires at least 2 participants)
  const friendsBoard = computeLeaderboard({
    scope: "friends",
    period: "all_time",
    callerUserId: userId,
    profiles,
    paperRecords,
    classrooms,
    friendships,
    achievements,
  });
  if (
    friendsBoard.totalCount >= 2 &&
    friendsBoard.currentUserRank &&
    friendsBoard.currentUserRank.rank <= 3
  ) {
    const rank = friendsBoard.currentUserRank.rank;
    medals.push({
      id: `lb-friends-rank-${rank}-${userId}`,
      userId,
      source: "examdna",
      achievementKey: `leaderboard_friends_rank_${rank}`,
      title: `Friends Leaderboard #${rank}`,
      eventName: "ExamDNA Friends Rankings",
      description: `Automatically awarded for placing #${rank} among your accepted ExamDNA study friends.`,
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "Leaderboard Honour",
      medalTier: tierForRank(rank),
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: nowIso,
    });
  }

  // 4. Singapore leaderboard (Top 3 Gold/Silver/Bronze, Top 10 Honour)
  const sgBoard = computeLeaderboard({
    scope: "singapore",
    period: "all_time",
    callerUserId: userId,
    profiles,
    paperRecords,
    classrooms,
    friendships,
    achievements,
  });
  if (sgBoard.currentUserRank && sgBoard.currentUserRank.rank <= 10) {
    const rank = sgBoard.currentUserRank.rank;
    medals.push({
      id: `lb-sg-rank-${rank <= 3 ? rank : "top10"}-${userId}`,
      userId,
      source: "examdna",
      achievementKey: `leaderboard_sg_${rank <= 3 ? `rank_${rank}` : "top10"}`,
      title: rank <= 3 ? `Singapore Leaderboard #${rank}` : "Singapore Leaderboard Top 10",
      eventName: "ExamDNA Singapore Rankings",
      description: `Automatically awarded for reaching #${rank} on the ExamDNA Singapore Leaderboard.`,
      awardingOrg: "ExamDNA",
      yearAwarded: year,
      category: "Leaderboard Honour",
      medalTier: tierForRank(rank),
      verificationStatus: "verified",
      hasEvidence: false,
      isPublic: true,
      isPinned: false,
      createdAt: nowIso,
    });
  }

  return medals;
}
