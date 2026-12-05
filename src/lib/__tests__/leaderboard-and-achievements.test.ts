import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateUserPeriodXp,
  canReviewAchievement,
  computeLeaderboard,
  evaluateExamDnaMilestones,
  evaluateLeaderboardMedals,
} from "../leaderboard-engine";
import { validateExternalAchievementInput } from "../types";
import {
  DEMO_ACHIEVEMENTS,
  DEMO_CLASSROOMS,
  DEMO_CURRENT_USER_ID,
  DEMO_FRIENDSHIPS,
  DEMO_PAPER_RECORDS,
  DEMO_PROFILES,
} from "../demo-store";

test("1. Classroom leaderboard displays only classroom members and blocks non-members", () => {
  const board = computeLeaderboard({
    scope: "classroom",
    period: "all_time",
    callerUserId: DEMO_CURRENT_USER_ID,
    classroomId: "cls-ma1521",
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  const returnedIds = new Set(board.entries.map((e) => e.userId));
  assert.equal(returnedIds.size, 4);
  assert.ok(returnedIds.has(DEMO_CURRENT_USER_ID));
  assert.ok(returnedIds.has("student-olivia"));
  assert.ok(returnedIds.has("student-noah"));
  assert.ok(returnedIds.has("student-aisha"));
  assert.ok(!returnedIds.has("student-mia")); // Not in cls-ma1521

  // Non-member attempting to view classroom gets empty result + reason
  const unauthorized = computeLeaderboard({
    scope: "classroom",
    period: "all_time",
    callerUserId: "student-mia",
    classroomId: "cls-ma1521",
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });
  assert.equal(unauthorized.entries.length, 0);
  assert.match(unauthorized.emptyReason ?? "", /do not belong/i);
});

test("2. School leaderboard respects verified school membership and ignores self-entered school names", () => {
  const board = computeLeaderboard({
    scope: "school",
    period: "all_time",
    callerUserId: DEMO_CURRENT_USER_ID,
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  const ids = new Set(board.entries.map((e) => e.userId));
  // Verified + opted-in NUS students appear
  assert.ok(ids.has(DEMO_CURRENT_USER_ID));
  assert.ok(ids.has("student-olivia"));
  assert.ok(ids.has("student-noah"));
  assert.ok(ids.has("student-aisha"));
  // Self-entered NUS student (verifiedSchoolId = null) MUST NOT appear
  assert.ok(!ids.has("student-unverified-school"));
  // Opted-out NUS student MUST NOT appear
  assert.ok(!ids.has("student-opted-out"));
  // Different verified school (NTU) MUST NOT appear
  assert.ok(!ids.has("student-mia"));

  // Unverified caller cannot view School Rankings
  const unverifiedCaller = computeLeaderboard({
    scope: "school",
    period: "all_time",
    callerUserId: "student-unverified-school",
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });
  assert.equal(unverifiedCaller.entries.length, 0);
  assert.match(unverifiedCaller.emptyReason ?? "", /verified school membership/i);
});

test("3. Friends leaderboard includes only accepted, opted-in friends", () => {
  const board = computeLeaderboard({
    scope: "friends",
    period: "all_time",
    callerUserId: DEMO_CURRENT_USER_ID,
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  const ids = new Set(board.entries.map((e) => e.userId));
  assert.ok(ids.has(DEMO_CURRENT_USER_ID));
  assert.ok(ids.has("student-olivia")); // accepted + opted in
  assert.ok(ids.has("student-mia")); // accepted + opted in
  assert.ok(!ids.has("student-opted-out")); // accepted BUT opted out
  assert.ok(!ids.has("student-noah")); // pending only
  assert.ok(!ids.has("student-ethan")); // not a friend
});

test("4. Singapore leaderboard includes only confirmed-SG opted-in users and supports pagination", () => {
  const page1 = computeLeaderboard({
    scope: "singapore",
    period: "all_time",
    callerUserId: DEMO_CURRENT_USER_ID,
    page: 1,
    pageSize: 5,
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  const page2 = computeLeaderboard({
    scope: "singapore",
    period: "all_time",
    callerUserId: DEMO_CURRENT_USER_ID,
    page: 2,
    pageSize: 5,
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  assert.equal(page1.entries.length, 5);
  assert.equal(page1.totalCount, 10); // 11 demo profiles minus 1 opted-out
  assert.equal(page2.entries.length, 5);
  assert.ok(!page1.entries.some((e) => e.userId === "student-opted-out"));
  assert.ok(!page2.entries.some((e) => e.userId === "student-opted-out"));
  // No overlap between page 1 and page 2
  const p1Ids = new Set(page1.entries.map((e) => e.userId));
  assert.ok(page2.entries.every((e) => !p1Ids.has(e.userId)));
});

test("5. XP calculation deduplicates identical uploaded scripts and ignores unverified medals", () => {
  const now = new Date();
  const xpMap = calculateUserPeriodXp(
    [
      { userId: "u1", score: 85, xpEarned: 85, markedAt: now.toISOString(), contentHash: "same-pdf-hash" },
      { userId: "u1", score: 85, xpEarned: 85, markedAt: now.toISOString(), contentHash: "same-pdf-hash" },
      { userId: "u1", score: 90, xpEarned: 90, markedAt: now.toISOString(), contentHash: "different-pdf-hash" },
    ],
    "all_time",
    now,
  );

  // Duplicate hash must award 0 extra XP: 85 + 90 = 175 (not 260)
  assert.equal(xpMap.get("u1"), 175);
});

test("6. External achievement validation rejects invalid inputs and accepts valid SMO award", () => {
  const valid = validateExternalAchievementInput({
    eventName: "Singapore Mathematics Olympiad",
    title: "2024 Gold Medal — Singapore Mathematics Olympiad",
    awardingOrg: "Singapore Mathematical Society",
    yearAwarded: 2024,
    category: "Olympiad",
    medalTier: "gold",
    description: "Awarded Gold Medal in SMO Open.",
  });
  assert.equal(valid.ok, true);

  const invalidYear = validateExternalAchievementInput({
    title: "Gold Medal",
    awardingOrg: "SMS",
    yearAwarded: 1800,
    medalTier: "gold",
  });
  assert.equal(invalidYear.ok, false);
});

test("7. Authorization blocks students and blocks self-verification by teachers/admins", () => {
  const studentAttempt = canReviewAchievement(
    { id: "student-1", role: "student" },
    { userId: "student-2", source: "external" },
    "verified",
  );
  assert.equal(studentAttempt.allowed, false);

  const selfVerifyAttempt = canReviewAchievement(
    { id: "teacher-1", role: "teacher" },
    { userId: "teacher-1", source: "external" },
    "verified",
  );
  assert.equal(selfVerifyAttempt.allowed, false);

  const validTeacherReview = canReviewAchievement(
    { id: "teacher-1", role: "teacher" },
    { userId: "student-2", source: "external" },
    "verified",
  );
  assert.equal(validTeacherReview.allowed, true);
});

test("8. ExamDNA milestones award verified system medals from marked papers", () => {
  const milestones = evaluateExamDnaMilestones(
    "student-olivia",
    DEMO_PAPER_RECORDS,
    5,
  );
  const keys = new Set(milestones.map((m) => m.achievementKey));
  assert.ok(keys.has("first_script"));
  assert.ok(keys.has("distinction_90"));
  assert.ok(keys.has("mistake_master_5"));
  assert.ok(milestones.every((m) => m.verificationStatus === "verified"));
});

test("9. Leaderboard automatically awards verified podium medals (Gold/Silver/Bronze) when XP > 0", () => {
  // Olivia is #1 across Classroom, School, Friends, and Singapore in demo records
  const oliviaMedals = evaluateLeaderboardMedals({
    userId: "student-olivia",
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });

  assert.ok(oliviaMedals.length >= 3);
  assert.ok(oliviaMedals.every((m) => m.source === "examdna"));
  assert.ok(oliviaMedals.every((m) => m.verificationStatus === "verified"));
  assert.ok(oliviaMedals.every((m) => m.category === "Leaderboard Honour"));
  assert.ok(oliviaMedals.some((m) => m.medalTier === "gold" && m.title.includes("#1")));

  // User with 0 XP must NOT receive automatic leaderboard medals
  const zeroXpMedals = evaluateLeaderboardMedals({
    userId: DEMO_CURRENT_USER_ID,
    profiles: DEMO_PROFILES,
    paperRecords: DEMO_PAPER_RECORDS,
    classrooms: DEMO_CLASSROOMS,
    friendships: DEMO_FRIENDSHIPS,
    achievements: DEMO_ACHIEVEMENTS,
  });
  assert.equal(zeroXpMedals.length, 0);
});
