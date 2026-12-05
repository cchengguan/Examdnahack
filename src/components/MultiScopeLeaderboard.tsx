"use client";

import Link from "next/link";
import {
  Award,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Globe2,
  GraduationCap,
  Medal,
  Plus,
  Sparkles,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { DEMO_CLASSROOMS } from "@/lib/demo-store";
import {
  getPeriodLabel,
  type ClassroomSummary,
  type LeaderboardPeriod,
  type LeaderboardResponse,
  type LeaderboardScope,
} from "@/lib/types";
import UserAvatar from "./UserAvatar";

type MultiScopeLeaderboardProps = {
  localUserXp?: number;
  compact?: boolean;
};

const SCOPE_TABS: {
  id: LeaderboardScope;
  label: string;
  shortLabel: string;
  icon: typeof GraduationCap;
}[] = [
  { id: "classroom", label: "Classroom Rankings", shortLabel: "Classroom", icon: GraduationCap },
  { id: "school", label: "School Rankings", shortLabel: "School", icon: Building2 },
  { id: "friends", label: "Friends Rankings", shortLabel: "Friends", icon: Users },
  { id: "singapore", label: "Singapore Rankings", shortLabel: "Singapore", icon: Globe2 },
];

export default function MultiScopeLeaderboard({
  localUserXp = 0,
  compact = false,
}: MultiScopeLeaderboardProps) {
  const supabase = getSupabaseBrowserClient();
  const [scope, setScope] = useState<LeaderboardScope>("classroom");
  const [period, setPeriod] = useState<LeaderboardPeriod>("week");
  const [page, setPage] = useState(1);
  const pageSize = compact ? 6 : 10;

  const [classrooms, setClassrooms] = useState<ClassroomSummary[]>(
    supabase
      ? []
      : DEMO_CLASSROOMS.map((c) => ({
          id: c.id,
          name: c.name,
          moduleCode: c.moduleCode,
          inviteCode: c.inviteCode,
          role: "student",
        })),
  );
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>(
    supabase ? "" : DEMO_CLASSROOMS[0]?.id ?? "",
  );
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showXpHelp, setShowXpHelp] = useState(false);

  // Classroom create/join modal
  const [classroomModalOpen, setClassroomModalOpen] = useState(false);
  const [newClassName, setNewClassName] = useState("");
  const [newClassModule, setNewClassModule] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [classroomBusy, setClassroomBusy] = useState(false);
  const [classroomMsg, setClassroomMsg] = useState("");

  const loadClassrooms = useCallback(async () => {
    if (!supabase) return;
    const { data, error: fetchError } = await supabase
      .from("classrooms")
      .select("id,name,module_code,invite_code")
      .order("created_at", { ascending: false });

    if (fetchError) return;
    const mapped: ClassroomSummary[] = (data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      moduleCode: typeof row.module_code === "string" ? row.module_code : null,
      inviteCode: String(row.invite_code),
      role: "student",
    }));
    setClassrooms(mapped);
    setSelectedClassroomId((prev) => prev || mapped[0]?.id || "");
  }, [supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadClassrooms();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadClassrooms]);

  const fetchLeaderboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const headers: Record<string, string> = {};
      if (supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          setBoard(null);
          setLoading(false);
          return;
        }
        headers.Authorization = `Bearer ${session.access_token}`;
      } else {
        headers["x-local-user-xp"] = String(Math.max(0, Math.trunc(localUserXp)));
      }

      const params = new URLSearchParams({
        scope,
        period,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (scope === "classroom" && selectedClassroomId) {
        params.set("classroomId", selectedClassroomId);
      }

      const response = await fetch(`/api/leaderboard?${params.toString()}`, {
        headers,
      });
      const data = (await response.json()) as LeaderboardResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not load leaderboard.");
      }
      setBoard(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load leaderboard.");
    } finally {
      setLoading(false);
    }
  }, [localUserXp, page, pageSize, period, scope, selectedClassroomId, supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLeaderboard();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchLeaderboard]);

  async function handleCreateClassroom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newClassName.trim()) return;
    setClassroomBusy(true);
    setClassroomMsg("");

    try {
      if (!supabase) {
        const created: ClassroomSummary = {
          id: `cls-${crypto.randomUUID().slice(0, 8)}`,
          name: newClassName.trim(),
          moduleCode: newClassModule.trim().toUpperCase() || null,
          inviteCode: `CLS-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
          role: "teacher",
        };
        setClassrooms((prev) => [created, ...prev]);
        setSelectedClassroomId(created.id);
        setNewClassName("");
        setNewClassModule("");
        setClassroomMsg(`Created classroom "${created.name}" (${created.inviteCode}).`);
        return;
      }

      const { data, error: createErr } = await supabase.rpc("create_classroom", {
        requested_name: newClassName.trim(),
        requested_module_code: newClassModule.trim() || null,
      });
      if (createErr) throw createErr;
      const row = Array.isArray(data) ? data[0] : data;
      setNewClassName("");
      setNewClassModule("");
      setClassroomMsg(
        `Classroom created! Share invite code ${row?.invite_code ?? ""} with students.`,
      );
      await loadClassrooms();
      if (row?.classroom_id) setSelectedClassroomId(String(row.classroom_id));
    } catch (cause) {
      setClassroomMsg(
        cause instanceof Error ? cause.message : "Could not create classroom.",
      );
    } finally {
      setClassroomBusy(false);
    }
  }

  async function handleJoinClassroom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setClassroomBusy(true);
    setClassroomMsg("");

    try {
      if (!supabase) {
        setClassroomMsg(
          "In demo mode, sample classrooms are already joined. Connect Supabase to join live classrooms by code.",
        );
        return;
      }
      const { data: joinedId, error: joinErr } = await supabase.rpc("join_classroom", {
        requested_invite_code: joinCode.trim(),
      });
      if (joinErr) throw joinErr;
      setJoinCode("");
      setClassroomMsg("Joined classroom!");
      await loadClassrooms();
      if (typeof joinedId === "string") setSelectedClassroomId(joinedId);
      setClassroomModalOpen(false);
    } catch (cause) {
      setClassroomMsg(
        cause instanceof Error ? cause.message : "Could not join classroom.",
      );
    } finally {
      setClassroomBusy(false);
    }
  }

  const totalPages = board ? Math.max(1, Math.ceil(board.totalCount / board.pageSize)) : 1;
  const selectedClassroom = classrooms.find((c) => c.id === selectedClassroomId);

  return (
    <section
      className={`leaderboard-card multi-leaderboard-card ${compact ? "multi-leaderboard-compact" : ""}`}
      id="leaderboard"
      aria-label="Multi-scope leaderboard"
    >
      <div className="leaderboard-title-row">
        <div>
          <div className="section-kicker">SERVER-VERIFIED RANKINGS</div>
          <h2>
            <Trophy size={19} /> Leaderboard
          </h2>
        </div>

        <div className="leaderboard-header-controls">
          <div className="period-segmented" role="group" aria-label="Time period">
            {(["week", "month", "all_time"] as LeaderboardPeriod[]).map((p) => (
              <button
                key={p}
                type="button"
                className={`period-pill ${period === p ? "period-pill-active" : ""}`}
                onClick={() => {
                  setPeriod(p);
                  setPage(1);
                }}
              >
                {getPeriodLabel(p)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="How leaderboard XP is calculated"
            aria-expanded={showXpHelp}
            onClick={() => setShowXpHelp((v) => !v)}
          >
            <CircleHelp size={16} />
          </button>
        </div>
      </div>

      {/* 4 Selectable Scope Tabs */}
      <div className="leaderboard-tabs" role="tablist" aria-label="Leaderboard scopes">
        {SCOPE_TABS.map(({ id, shortLabel, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={scope === id}
            className={`leaderboard-tab ${scope === id ? "leaderboard-tab-active" : ""}`}
            onClick={() => {
              setScope(id);
              setPage(1);
            }}
          >
            <Icon size={14} />
            <span>{compact ? shortLabel : label}</span>
          </button>
        ))}
      </div>

      {showXpHelp && (
        <div className="xp-transparency-box" role="note">
          <strong>How ExamDNA XP &amp; Rankings work:</strong>
          <p>
            Rankings are computed server-side directly from verified marked practice papers (
            <strong>1 score point = 1 XP</strong>) for the selected period (
            <strong>{getPeriodLabel(period)}</strong>). Re-uploading identical PDFs awards{" "}
            <strong>0 XP</strong>, and unverified external medals never modify leaderboard XP.
          </p>
        </div>
      )}

      {/* Classroom switcher bar */}
      {scope === "classroom" && (
        <div className="classroom-bar">
          {classrooms.length > 0 ? (
            <label className="classroom-select-wrap">
              <span className="sr-only">Select classroom</span>
              <select
                value={selectedClassroomId}
                onChange={(e) => {
                  setSelectedClassroomId(e.target.value);
                  setPage(1);
                }}
              >
                {classrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.moduleCode ? `${cls.moduleCode} · ` : ""}
                    {cls.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="classroom-none-label">No classrooms joined yet</span>
          )}
          <button
            type="button"
            className="classroom-manage-btn"
            onClick={() => {
              setClassroomMsg("");
              setClassroomModalOpen(true);
            }}
          >
            <Plus size={13} /> Join / Create
          </button>
          {selectedClassroom && (
            <button
              type="button"
              className="classroom-code-chip"
              title="Copy classroom invite code"
              onClick={() => void navigator.clipboard?.writeText(selectedClassroom.inviteCode)}
            >
              <code>{selectedClassroom.inviteCode}</code>
              <Copy size={11} />
            </button>
          )}
        </div>
      )}

      {/* Scope context subtitle */}
      <div className="leaderboard-subtitle">
        {scope === "classroom" && (
          <>
            {board?.classroomName ? `${board.classroomName} · ` : ""}
            Only classroom members · {getPeriodLabel(period)} XP
          </>
        )}
        {scope === "school" && (
          <>
            {board?.schoolName ? `${board.schoolName} (Verified) · ` : "Verified School · "}
            Opted-in students · {getPeriodLabel(period)} XP
          </>
        )}
        {scope === "friends" && (
          <>You &amp; accepted opted-in friends · {getPeriodLabel(period)} XP</>
        )}
        {scope === "singapore" && (
          <>
            Opted-in ExamDNA users with a confirmed Singapore region ·{" "}
            {getPeriodLabel(period)} XP
          </>
        )}
      </div>

      {scope === "singapore" && (
        <p className="singapore-disclaimer">
          Note: Rankings reflect opted-in ExamDNA accounts with a confirmed Singapore region,
          not every student in Singapore.
        </p>
      )}

      {error && (
        <div className="community-message community-error" role="alert">
          {error}
        </div>
      )}

      {/* Leaderboard Entries */}
      <div
        className={`leaderboard-list ${loading && board ? "leaderboard-list-loading" : ""}`}
        role="tabpanel"
      >
        {loading && !board ? (
          <div className="leaderboard-empty-box">Loading rankings…</div>
        ) : !board || board.entries.length === 0 ? (
          <div className="leaderboard-empty-box">
            <Trophy size={22} />
            <strong>
              {scope === "classroom"
                ? "No classroom rankings to show yet"
                : scope === "school"
                  ? "Verified school membership required"
                  : scope === "friends"
                    ? "Connect with friends to compete"
                    : "Not enough participants yet"}
            </strong>
            <p>
              {board?.emptyReason ??
                "Mark a practice paper or invite peers to populate this leaderboard."}
            </p>
            <div className="leaderboard-empty-actions">
              {scope === "classroom" && (
                <button
                  type="button"
                  className="community-button community-button-primary"
                  onClick={() => setClassroomModalOpen(true)}
                >
                  <Plus size={14} /> Create or Join Classroom
                </button>
              )}
              {scope === "school" && (
                <Link className="community-button community-button-primary" href="/profile">
                  Verify School on Profile
                </Link>
              )}
              {scope === "friends" && (
                <Link className="community-button community-button-primary" href="/community">
                  Find Friends in Community
                </Link>
              )}
            </div>
          </div>
        ) : (
          board.entries.map((entry) => {
            const isTopThree = entry.rank >= 1 && entry.rank <= 3;
            return (
              <Link
                href={`/profile/${entry.userId}`}
                className={`leaderboard-row leaderboard-link-row ${
                  entry.isCurrentUser ? "current-user-row" : ""
                }`}
                key={entry.userId}
              >
                <div
                  className={`rank-number ${isTopThree ? `rank-${entry.rank}` : ""}`}
                  aria-label={`Rank ${entry.rank}`}
                >
                  {isTopThree ? (
                    <span className="podium-medal-icon" title={`#${entry.rank}`}>
                      <Medal size={14} />
                      <span>{entry.rank}</span>
                    </span>
                  ) : (
                    entry.rank
                  )}
                </div>

                <UserAvatar
                  name={entry.displayName}
                  avatarUrl={entry.avatarUrl}
                  size="md"
                />

                <div className="student-copy">
                  <div className="student-name-line">
                    <strong>
                      {entry.displayName}
                      {entry.isCurrentUser && (
                        <span className="you-pill">You</span>
                      )}
                    </strong>
                    {entry.verifiedBadges.length > 0 && (
                      <span
                        className="leaderboard-badges"
                        aria-label="Verified achievements"
                      >
                        {entry.verifiedBadges.slice(0, 2).map((badge) => (
                          <span
                            key={badge.id}
                            className={`lb-badge-dot lb-badge-${badge.medalTier}`}
                            title={`${badge.title} (${badge.yearAwarded}) · Verified`}
                          >
                            <Award size={10} />
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                  <span className="student-handle-line">
                    @{entry.username}
                    {entry.schoolShortName ? ` · ${entry.schoolShortName}` : ""}
                  </span>
                </div>

                <div className="points-copy">
                  <strong>{entry.totalXp.toLocaleString()}</strong>
                  <span>XP</span>
                </div>
              </Link>
            );
          })
        )}
      </div>

      {/* Pagination (especially for Singapore Rankings) */}
      {board && totalPages > 1 && (
        <nav className="leaderboard-pagination" aria-label="Leaderboard pagination">
          <button
            type="button"
            className="pagination-btn"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <span className="pagination-status">
            Page {page} of {totalPages} · {board.totalCount.toLocaleString()} ranked
          </span>
          <button
            type="button"
            className="pagination-btn"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next <ChevronRight size={14} />
          </button>
        </nav>
      )}

      {/* Current User Highlight Footer */}
      {board?.currentUserRank && (
        <div className="your-rank-footer">
          <div className="rank-footer-icon">
            <Sparkles size={15} />
          </div>
          <p>
            You&apos;re <strong>#{board.currentUserRank.rank}</strong> of{" "}
            <strong>{board.totalCount}</strong> with{" "}
            <strong>{board.currentUserRank.totalXp.toLocaleString()} XP</strong> (
            {getPeriodLabel(period).toLowerCase()}).
          </p>
          <Link href="/profile" className="footer-profile-link">
            Profile
          </Link>
        </div>
      )}

      {/* Classroom Create / Join Modal */}
      {classroomModalOpen && (
        <div
          className="examdna-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="classroom-modal-title"
        >
          <button
            type="button"
            className="examdna-modal-backdrop"
            aria-label="Close classroom modal"
            onClick={() => setClassroomModalOpen(false)}
          />
          <section className="examdna-modal-card">
            <header className="examdna-modal-header">
              <div>
                <span className="section-kicker">CLASSROOM RANKINGS</span>
                <h3 id="classroom-modal-title">Join or Create a Classroom</h3>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close modal"
                onClick={() => setClassroomModalOpen(false)}
              >
                <X size={18} />
              </button>
            </header>

            {classroomMsg && (
              <div className="community-message community-success" role="status">
                {classroomMsg}
              </div>
            )}

            <form className="community-form" onSubmit={handleJoinClassroom}>
              <label>
                Join with Classroom Invite Code
                <input
                  type="text"
                  placeholder="e.g. CLS-4AMATH01"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  required
                />
              </label>
              <button
                type="submit"
                className="community-button community-button-primary"
                disabled={classroomBusy}
              >
                Join Classroom
              </button>
            </form>

            <hr className="modal-divider" />

            <form className="community-form" onSubmit={handleCreateClassroom}>
              <label>
                Create a New Classroom
                <input
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Sec 4 A-Math Class 4E2"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  required
                />
              </label>
              <label>
                Course / Subject / Level (optional)
                <input
                  type="text"
                  maxLength={20}
                  placeholder="e.g. Sec 4 A-Math, H2 Math"
                  value={newClassModule}
                  onChange={(e) => setNewClassModule(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="community-button community-button-secondary"
                disabled={classroomBusy}
              >
                Create Classroom
              </button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
