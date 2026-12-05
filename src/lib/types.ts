export type LeaderboardScope = "classroom" | "school" | "friends" | "singapore";
export type LeaderboardPeriod = "week" | "month" | "all_time";

export type MedalTier = "gold" | "silver" | "bronze" | "other";
export type AchievementSource = "examdna" | "external";
export type VerificationStatus =
  | "verified"
  | "pending_review"
  | "unverified"
  | "rejected";

export type UserRole = "student" | "teacher" | "admin";

export type VerifiedBadgeSummary = {
  id: string;
  title: string;
  medalTier: MedalTier;
  yearAwarded: number;
};

export type LeaderboardEntry = {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  schoolShortName: string | null;
  totalXp: number;
  rank: number;
  isCurrentUser: boolean;
  verifiedBadges: VerifiedBadgeSummary[];
};

export type LeaderboardResponse = {
  scope: LeaderboardScope;
  period: LeaderboardPeriod;
  classroomId?: string | null;
  classroomName?: string | null;
  schoolName?: string | null;
  entries: LeaderboardEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
  currentUserRank?: {
    userId: string;
    displayName: string;
    username: string;
    totalXp: number;
    rank: number;
  } | null;
  emptyReason?: string;
  isDemoMode?: boolean;
};

export type ClassroomSummary = {
  id: string;
  name: string;
  moduleCode: string | null;
  inviteCode: string;
  role: "teacher" | "student";
  memberCount?: number;
};

export type Achievement = {
  id: string;
  userId: string;
  source: AchievementSource;
  achievementKey?: string | null;
  title: string;
  eventName?: string | null;
  description: string;
  awardingOrg: string;
  yearAwarded: number;
  category: string;
  medalTier: MedalTier;
  verificationStatus: VerificationStatus;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  reviewNotes?: string | null;
  hasEvidence: boolean;
  evidenceName?: string | null;
  isPublic: boolean;
  isPinned: boolean;
  createdAt: string;
};

export type UserProfile = {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  bio: string;
  role: UserRole;
  schoolName: string | null;
  verifiedSchoolId: string | null;
  verifiedSchoolName: string | null;
  regionCode: string | null;
  regionVerified: boolean;
  leaderboardOptIn: boolean;
  profilePublic: boolean;
};

export type PublicProfileResponse = {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  bio?: string;
  schoolName?: string | null;
  verifiedSchoolName?: string | null;
  regionCode?: string | null;
  regionVerified?: boolean;
  totalXp?: number;
  friendshipStatus?: "self" | "friends" | "pending_sent" | "pending_received" | "none";
  achievements?: Achievement[];
  isPrivate: boolean;
};

export type PaperXpRecord = {
  userId: string;
  score: number;
  xpEarned: number;
  markedAt: string;
  contentHash?: string | null;
};

export const ACHIEVEMENT_CATEGORIES = [
  "Olympiad",
  "Academic",
  "Research",
  "Hackathon & Computing",
  "Extracurricular",
  "ExamDNA Milestone",
  "Leaderboard Honour",
] as const;

export const MEDAL_TIERS: { value: MedalTier; label: string }[] = [
  { value: "gold", label: "Gold Medal" },
  { value: "silver", label: "Silver Medal" },
  { value: "bronze", label: "Bronze Medal" },
  { value: "other", label: "Other / Distinction" },
];

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  pending_review: "Pending Review",
  unverified: "Unverified",
  rejected: "Not Verified",
};

export const MAX_PINNED_MEDALS = 3;

export function getPeriodStart(period: LeaderboardPeriod, now = new Date()): Date | null {
  if (period === "all_time") return null;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "week") {
    const dayOffset = (start.getDay() + 6) % 7; // Monday start
    start.setDate(start.getDate() - dayOffset);
    return start;
  }
  start.setDate(1);
  return start;
}

export function getPeriodLabel(period: LeaderboardPeriod): string {
  if (period === "week") return "This week";
  if (period === "month") return "This month";
  return "All time";
}

export function validateExternalAchievementInput(input: {
  title?: unknown;
  eventName?: unknown;
  awardingOrg?: unknown;
  yearAwarded?: unknown;
  description?: unknown;
  category?: unknown;
  medalTier?: unknown;
}): { ok: true; data: { title: string; eventName: string; awardingOrg: string; yearAwarded: number; description: string; category: string; medalTier: MedalTier } } | { ok: false; error: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const eventName = typeof input.eventName === "string" ? input.eventName.trim() : "";
  const awardingOrg = typeof input.awardingOrg === "string" ? input.awardingOrg.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() || "Academic" : "Academic";
  const yearNum = Number(input.yearAwarded);
  const medalTier = String(input.medalTier ?? "other") as MedalTier;

  if (title.length < 2 || title.length > 140) {
    return { ok: false, error: "Award title must be between 2 and 140 characters." };
  }
  if (eventName.length > 140) {
    return { ok: false, error: "Competition or event name must be 140 characters or fewer." };
  }
  if (awardingOrg.length < 2 || awardingOrg.length > 120) {
    return { ok: false, error: "Awarding organisation must be between 2 and 120 characters." };
  }
  if (!Number.isInteger(yearNum) || yearNum < 1990 || yearNum > 2100) {
    return { ok: false, error: "Award year must be a valid year between 1990 and 2100." };
  }
  if (description.length > 600) {
    return { ok: false, error: "Short description must be 600 characters or fewer." };
  }
  if (!["gold", "silver", "bronze", "other"].includes(medalTier)) {
    return { ok: false, error: "Select a valid medal tier (Gold, Silver, Bronze, or Other)." };
  }

  return {
    ok: true,
    data: {
      title,
      eventName: eventName || title,
      awardingOrg,
      yearAwarded: yearNum,
      description,
      category: category.slice(0, 60),
      medalTier,
    },
  };
}
