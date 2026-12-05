"use client";

import {
  Award,
  Check,
  FileUp,
  Pin,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  ACHIEVEMENT_CATEGORIES,
  MAX_PINNED_MEDALS,
  MEDAL_TIERS,
  type Achievement,
  type MedalTier,
  type UserRole,
} from "@/lib/types";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import InteractiveMedal3D from "./InteractiveMedal3D";

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EVIDENCE_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

type AchievementGalleryProps = {
  achievements: Achievement[];
  isOwner: boolean;
  userRole?: UserRole;
  userId?: string | null;
  accessToken?: string | null;
  onAchievementsChange?: (next: Achievement[]) => void;
};

type PendingReviewItem = {
  id: string;
  user_id: string;
  title: string;
  event_name: string | null;
  description: string;
  awarding_org: string;
  year_awarded: number;
  category: string;
  medal_tier: MedalTier;
  verification_status: string;
  evidence_name: string | null;
  created_at: string;
};

export default function AchievementGallery({
  achievements,
  isOwner,
  userRole = "student",
  userId = null,
  accessToken = null,
  onAchievementsChange,
}: AchievementGalleryProps) {
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // External submission form state
  const [eventName, setEventName] = useState("");
  const [title, setTitle] = useState("");
  const [awardingOrg, setAwardingOrg] = useState("");
  const [yearAwarded, setYearAwarded] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState<string>("Olympiad");
  const [medalTier, setMedalTier] = useState<MedalTier>("gold");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  // Reviewer queue state (only for teachers/admins)
  const isReviewer = isOwner && (userRole === "teacher" || userRole === "admin");
  const [reviewQueueOpen, setReviewQueueOpen] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<PendingReviewItem[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);

  const pinnedAchievements = achievements.filter((a) => a.isPinned);
  const examdnaAchievements = achievements.filter((a) => a.source === "examdna");
  const externalAchievements = achievements.filter((a) => a.source === "external");
  const canPinMore = pinnedAchievements.length < MAX_PINNED_MEDALS;

  function authHeaders(): Record<string, string> {
    return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  }

  async function handleTogglePublic(achievement: Achievement) {
    setError("");
    setNotice("");
    const nextPublic = !achievement.isPublic;

    try {
      const response = await fetch("/api/achievements", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ id: achievement.id, isPublic: nextPublic }),
      });
      const data = (await response.json()) as { error?: string; achievement?: Achievement };
      if (!response.ok) throw new Error(data.error ?? "Could not update visibility.");

      onAchievementsChange?.(
        achievements.map((item) =>
          item.id === achievement.id ? { ...item, isPublic: nextPublic } : item,
        ),
      );
      setNotice(
        nextPublic
          ? `"${achievement.title}" is now visible on your public profile.`
          : `"${achievement.title}" is now private (visible only to you).`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update visibility.");
    }
  }

  async function handleTogglePin(achievement: Achievement) {
    setError("");
    setNotice("");
    const nextPinned = !achievement.isPinned;
    if (nextPinned && !canPinMore) {
      setError(`You can pin up to ${MAX_PINNED_MEDALS} featured medals at a time.`);
      return;
    }

    try {
      const response = await fetch("/api/achievements", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ id: achievement.id, isPinned: nextPinned }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not update pinned medals.");

      onAchievementsChange?.(
        achievements.map((item) =>
          item.id === achievement.id ? { ...item, isPinned: nextPinned } : item,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update pinned medals.");
    }
  }

  async function handleDelete(achievement: Achievement) {
    if (achievement.source !== "external") return;
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/achievements?id=${encodeURIComponent(achievement.id)}`,
        {
          method: "DELETE",
          headers: authHeaders(),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not remove achievement.");

      onAchievementsChange?.(
        achievements.filter((item) => item.id !== achievement.id),
      );
      setNotice("External achievement removed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove achievement.");
    }
  }

  async function handleCreateExternal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      let evidencePath: string | null = null;
      let evidenceName: string | null = null;

      if (evidenceFile) {
        if (!ALLOWED_EVIDENCE_TYPES.has(evidenceFile.type)) {
          throw new Error("Supporting evidence must be a PDF, PNG, JPEG, or WebP file.");
        }
        if (evidenceFile.size > MAX_EVIDENCE_BYTES) {
          throw new Error("Supporting evidence must be 5 MB or smaller.");
        }

        evidenceName = evidenceFile.name;
        const supabase = getSupabaseBrowserClient();
        if (supabase && userId) {
          const ext = evidenceFile.name.split(".").pop()?.toLowerCase() || "pdf";
          const storagePath = `${userId}/${crypto.randomUUID()}.${ext}`;
          const { error: uploadError } = await supabase.storage
            .from("achievement-evidence")
            .upload(storagePath, evidenceFile, {
              contentType: evidenceFile.type,
              upsert: false,
            });
          if (uploadError) throw uploadError;
          evidencePath = storagePath;
        } else {
          // Local demo mode stores metadata only (never publicly exposed)
          evidencePath = `local/${crypto.randomUUID()}`;
        }
      }

      const response = await fetch("/api/achievements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          eventName: eventName.trim(),
          title: title.trim(),
          awardingOrg: awardingOrg.trim(),
          yearAwarded: Number.parseInt(yearAwarded, 10),
          category,
          medalTier,
          description: description.trim(),
          isPublic,
          evidencePath,
          evidenceName,
        }),
      });

      const data = (await response.json()) as {
        error?: string;
        achievement?: Achievement;
      };
      if (!response.ok || !data.achievement) {
        throw new Error(data.error ?? "Could not add achievement.");
      }

      onAchievementsChange?.([data.achievement, ...achievements]);
      setEventName("");
      setTitle("");
      setAwardingOrg("");
      setYearAwarded(String(new Date().getFullYear()));
      setDescription("");
      setEvidenceFile(null);
      setAddModalOpen(false);
      setNotice(
        data.achievement.verificationStatus === "pending_review"
          ? "External achievement added and marked Pending Review. Evidence is stored privately."
          : "External achievement added as Unverified. Unverified awards do not affect leaderboard XP.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit achievement.");
    } finally {
      setBusy(false);
    }
  }

  async function loadReviewQueue() {
    setReviewLoading(true);
    setError("");
    try {
      const response = await fetch("/api/achievements/review", {
        headers: authHeaders(),
      });
      const data = (await response.json()) as {
        error?: string;
        items?: PendingReviewItem[];
      };
      if (!response.ok) throw new Error(data.error ?? "Could not load review queue.");
      setReviewQueue(data.items ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load review queue.");
    } finally {
      setReviewLoading(false);
    }
  }

  async function submitReview(achievementId: string, decision: "verified" | "rejected") {
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/achievements/review", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({ achievementId, decision }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Review action failed.");
      setReviewQueue((current) => current.filter((item) => item.id !== achievementId));
      setNotice(
        decision === "verified"
          ? "External achievement verified."
          : "External achievement marked as not verified.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review action failed.");
    }
  }

  return (
    <section className="achievement-gallery-section" aria-label="Achievements collection">
      <div className="gallery-top-bar">
        <div>
          <span className="section-kicker">
            <Award size={13} /> ACHIEVEMENT COLLECTION
          </span>
          <h2>Interactive 3D Medal Showcase</h2>
          <p className="gallery-subtitle">
            Click or press Enter on any medal to flip it 180° and inspect verification details.
          </p>
        </div>

        <div className="gallery-top-actions">
          {isReviewer && (
            <button
              type="button"
              className="community-button community-button-secondary"
              onClick={() => {
                const next = !reviewQueueOpen;
                setReviewQueueOpen(next);
                if (next) void loadReviewQueue();
              }}
            >
              <ShieldCheck size={15} />
              {reviewQueueOpen ? "Close Reviewer Queue" : "Review Submissions"}
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              className="community-button community-button-primary"
              onClick={() => {
                setError("");
                setAddModalOpen(true);
              }}
            >
              <Plus size={15} /> Add External Achievement
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="community-message community-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="community-message community-success" role="status">
          {notice}
        </div>
      )}

      {isReviewer && reviewQueueOpen && (
        <section className="reviewer-queue-card" aria-label="Pending external achievement reviews">
          <div className="reviewer-queue-head">
            <div>
              <span className="section-kicker">AUTHORISED REVIEWER WORKFLOW</span>
              <h3>Pending External Achievements</h3>
            </div>
            <span className="community-pill">{reviewQueue.length} pending</span>
          </div>
          {reviewLoading ? (
            <p className="community-empty">Loading pending submissions…</p>
          ) : reviewQueue.length === 0 ? (
            <p className="community-empty">No external achievements awaiting review.</p>
          ) : (
            <div className="reviewer-queue-list">
              {reviewQueue.map((item) => (
                <div className="reviewer-queue-row" key={item.id}>
                  <div>
                    <strong>{item.title}</strong>
                    <span>
                      {item.awarding_org} · {item.year_awarded} · {item.medal_tier.toUpperCase()}
                      {item.evidence_name ? ` · Evidence: ${item.evidence_name}` : " · No evidence uploaded"}
                    </span>
                    {item.description && <p>{item.description}</p>}
                  </div>
                  <div className="reviewer-queue-actions">
                    <button
                      type="button"
                      className="community-button community-button-primary"
                      onClick={() => void submitReview(item.id, "verified")}
                    >
                      <Check size={14} /> Verify
                    </button>
                    <button
                      type="button"
                      className="community-button medal-delete-btn"
                      onClick={() => void submitReview(item.id, "rejected")}
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Pinned Featured Showcase */}
      {pinnedAchievements.length > 0 && (
        <div className="gallery-subsection gallery-pinned-strip">
          <div className="gallery-subsection-head">
            <h3>
              <Pin size={15} /> Featured Medals
            </h3>
            <span>
              {pinnedAchievements.length}/{MAX_PINNED_MEDALS} pinned
            </span>
          </div>
          <div className="medal-grid">
            {pinnedAchievements.map((achievement) => (
              <InteractiveMedal3D
                key={`pinned-${achievement.id}`}
                achievement={achievement}
                isOwner={isOwner}
                canPinMore={canPinMore}
                onTogglePublic={isOwner ? handleTogglePublic : undefined}
                onTogglePin={isOwner ? handleTogglePin : undefined}
                onDelete={isOwner ? handleDelete : undefined}
              />
            ))}
          </div>
        </div>
      )}

      {/* Section A: ExamDNA-earned achievements */}
      <div className="gallery-subsection">
        <div className="gallery-subsection-head">
          <h3>
            <Sparkles size={15} /> A. ExamDNA-Earned Achievements
          </h3>
          <span>{examdnaAchievements.length} verified</span>
        </div>
        {examdnaAchievements.length === 0 ? (
          <div className="gallery-empty-state">
            <Sparkles size={20} />
            <strong>No ExamDNA milestones unlocked yet</strong>
            <p>
              Mark practice papers and master skills in Mistake DNA to earn automatically verified
              ExamDNA medals.
            </p>
          </div>
        ) : (
          <div className="medal-grid">
            {examdnaAchievements.map((achievement) => (
              <InteractiveMedal3D
                key={achievement.id}
                achievement={achievement}
                isOwner={isOwner}
                canPinMore={canPinMore}
                onTogglePublic={isOwner ? handleTogglePublic : undefined}
                onTogglePin={isOwner ? handleTogglePin : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {/* Section B: External Academic & Extracurricular achievements */}
      <div className="gallery-subsection">
        <div className="gallery-subsection-head">
          <h3>
            <Award size={15} /> B. External Academic &amp; Extracurricular Achievements
          </h3>
          <span>{externalAchievements.length} listed</span>
        </div>
        {externalAchievements.length === 0 ? (
          <div className="gallery-empty-state">
            <Award size={20} />
            <strong>
              {isOwner
                ? "Showcase your Olympiads, awards, and honours"
                : "No public external achievements shared"}
            </strong>
            <p>
              {isOwner
                ? "Add external awards such as Singapore Mathematics Olympiad medals. External awards start as Unverified or Pending Review and never alter leaderboard XP."
                : "This student has not publicly shared any external achievements yet."}
            </p>
          </div>
        ) : (
          <div className="medal-grid">
            {externalAchievements.map((achievement) => (
              <InteractiveMedal3D
                key={achievement.id}
                achievement={achievement}
                isOwner={isOwner}
                canPinMore={canPinMore}
                onTogglePublic={isOwner ? handleTogglePublic : undefined}
                onTogglePin={isOwner ? handleTogglePin : undefined}
                onDelete={isOwner ? handleDelete : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {/* Add External Achievement Modal */}
      {addModalOpen && (
        <div
          className="examdna-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-achievement-modal-title"
        >
          <button
            type="button"
            className="examdna-modal-backdrop"
            aria-label="Close modal"
            onClick={() => setAddModalOpen(false)}
          />
          <section className="examdna-modal-card examdna-modal-wide">
            <header className="examdna-modal-header">
              <div>
                <span className="section-kicker">EXTERNAL ACHIEVEMENT SUBMISSION</span>
                <h3 id="add-achievement-modal-title">Add an External Achievement</h3>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close add achievement modal"
                onClick={() => setAddModalOpen(false)}
              >
                <X size={18} />
              </button>
            </header>

            <p className="modal-policy-note">
              External achievements are initially labelled <strong>Unverified</strong> (or{" "}
              <strong>Pending Review</strong> if you attach supporting evidence). Only authorised
              reviewers can verify external awards, and unverified awards never modify leaderboard XP.
            </p>

            <form className="community-form achievement-submit-form" onSubmit={handleCreateExternal}>
              <div className="achievement-form-grid">
                <label>
                  Competition or Event Name
                  <input
                    type="text"
                    required
                    maxLength={140}
                    placeholder="e.g. Singapore Mathematics Olympiad"
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                  />
                </label>
                <label>
                  Award Title
                  <input
                    type="text"
                    required
                    maxLength={140}
                    placeholder="e.g. 2024 Gold Medal — Singapore Mathematics Olympiad"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <label>
                  Awarding Organisation
                  <input
                    type="text"
                    required
                    maxLength={120}
                    placeholder="e.g. Singapore Mathematical Society"
                    value={awardingOrg}
                    onChange={(e) => setAwardingOrg(e.target.value)}
                  />
                </label>
                <label>
                  Award Year
                  <input
                    type="number"
                    required
                    min={1990}
                    max={2100}
                    value={yearAwarded}
                    onChange={(e) => setYearAwarded(e.target.value)}
                  />
                </label>
                <label>
                  Category
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    {ACHIEVEMENT_CATEGORIES.filter((c) => c !== "ExamDNA Milestone").map(
                      (cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label>
                  Medal Tier
                  <select
                    value={medalTier}
                    onChange={(e) => setMedalTier(e.target.value as MedalTier)}
                  >
                    {MEDAL_TIERS.map((tier) => (
                      <option key={tier.value} value={tier.value}>
                        {tier.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                Short Description
                <textarea
                  rows={3}
                  maxLength={600}
                  placeholder="Describe your achievement, division, or notable context…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <label className="evidence-upload-field">
                <span>
                  <FileUp size={14} /> Optional Supporting Evidence (PDF or Image, max 5 MB — kept
                  private)
                </span>
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                />
              </label>

              <label className="checkbox-inline-field">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                />
                <span>Showcase this medal on my public profile</span>
              </label>

              <div className="achievement-form-footer">
                <button
                  type="button"
                  className="community-button community-button-secondary"
                  onClick={() => setAddModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="community-button community-button-primary"
                  disabled={busy}
                >
                  {busy ? "Saving…" : "Add Achievement"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
