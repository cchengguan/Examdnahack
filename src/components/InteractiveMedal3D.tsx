"use client";

import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Code2,
  Eye,
  EyeOff,
  FileCheck2,
  FlaskConical,
  HelpCircle,
  Medal,
  Pin,
  PinOff,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { VERIFICATION_LABELS, type Achievement } from "@/lib/types";

type InteractiveMedal3DProps = {
  achievement: Achievement;
  isOwner?: boolean;
  canPinMore?: boolean;
  onTogglePublic?: (achievement: Achievement) => void;
  onTogglePin?: (achievement: Achievement) => void;
  onDelete?: (achievement: Achievement) => void;
};

function renderCategoryIcon(category: string) {
  const lower = category.toLowerCase();
  if (lower.includes("olympiad")) return <Trophy size={14} />;
  if (lower.includes("hack") || lower.includes("comput")) return <Code2 size={14} />;
  if (lower.includes("research") || lower.includes("science")) return <FlaskConical size={14} />;
  if (lower.includes("examdna")) return <Sparkles size={14} />;
  if (lower.includes("academic")) return <BookOpen size={14} />;
  return <Award size={14} />;
}

function getTierLabel(tier: Achievement["medalTier"]) {
  if (tier === "gold") return "GOLD";
  if (tier === "silver") return "SILVER";
  if (tier === "bronze") return "BRONZE";
  return "HONOUR";
}

function VerificationChip({ status }: { status: Achievement["verificationStatus"] }) {
  if (status === "verified") {
    return (
      <span className="medal-status-pill medal-status-verified">
        <CheckCircle2 size={11} />
        {VERIFICATION_LABELS[status]}
      </span>
    );
  }
  if (status === "pending_review") {
    return (
      <span className="medal-status-pill medal-status-pending">
        <Clock size={11} />
        {VERIFICATION_LABELS[status]}
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="medal-status-pill medal-status-rejected">
        <ShieldAlert size={11} />
        {VERIFICATION_LABELS[status]}
      </span>
    );
  }
  return (
    <span className="medal-status-pill medal-status-unverified">
      <HelpCircle size={11} />
      {VERIFICATION_LABELS[status]}
    </span>
  );
}

export default function InteractiveMedal3D({
  achievement,
  isOwner = false,
  canPinMore = true,
  onTogglePublic,
  onTogglePin,
  onDelete,
}: InteractiveMedal3DProps) {
  const [flipped, setFlipped] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const tierLabel = getTierLabel(achievement.medalTier);

  function handleFlip() {
    setFlipped((current) => !current);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleFlip();
    }
  }

  function openDetails(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    setDetailsOpen(true);
  }

  return (
    <>
      <article className="medal-card-wrapper">
        <div
          className={`medal-scene medal-tier-${achievement.medalTier} ${
            flipped ? "medal-is-flipped" : ""
          }`}
          role="button"
          tabIndex={0}
          aria-pressed={flipped}
          aria-label={`${achievement.title} (${achievement.yearAwarded}), ${tierLabel} medal, ${VERIFICATION_LABELS[achievement.verificationStatus]}. Press Enter or Space to flip medal.`}
          onClick={handleFlip}
          onKeyDown={handleKeyDown}
        >
          <div className="medal-ribbon" aria-hidden="true" />
          <div className="medal-rotator">
            {/* FRONT FACE */}
            <div className="medal-face medal-front">
              <div className="medal-bezel">
                <div className="medal-emboss-ring">
                  <div className="medal-front-top">
                    <span className="medal-category-icon" aria-hidden="true">
                      {renderCategoryIcon(achievement.category)}
                    </span>
                    <span className="medal-year-stamp">
                      {achievement.yearAwarded}
                    </span>
                  </div>

                  <div className="medal-emblem" aria-hidden="true">
                    <Medal size={30} strokeWidth={1.8} />
                  </div>

                  <div className="medal-tier-engraving">{tierLabel}</div>
                  <div className="medal-front-subtitle">
                    {achievement.source === "examdna" ? "ExamDNA" : achievement.category}
                  </div>
                </div>
              </div>
              <span className="medal-flip-cue" aria-hidden="true">
                <RotateCw size={11} /> Flip
              </span>
            </div>

            {/* BACK FACE */}
            <div className="medal-face medal-back">
              <div className="medal-back-inner">
                <VerificationChip status={achievement.verificationStatus} />
                <h4 className="medal-back-title">
                  {achievement.eventName || achievement.title}
                </h4>
                <p className="medal-back-org">{achievement.awardingOrg}</p>
                <span className="medal-back-year">
                  Awarded {achievement.yearAwarded}
                </span>
                <button
                  type="button"
                  className="medal-details-trigger"
                  onClick={openDetails}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  View Details
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="medal-caption">
          <div className="medal-caption-header">
            <strong title={achievement.title}>{achievement.title}</strong>
            {achievement.isPinned && (
              <span className="medal-pinned-tag" title="Pinned to profile">
                <Pin size={11} /> Pinned
              </span>
            )}
          </div>
          <div className="medal-caption-meta">
            <VerificationChip status={achievement.verificationStatus} />
            {isOwner && (
              <span className="medal-visibility-tag">
                {achievement.isPublic ? (
                  <>
                    <Eye size={11} /> Public
                  </>
                ) : (
                  <>
                    <EyeOff size={11} /> Private
                  </>
                )}
              </span>
            )}
          </div>
          <div className="medal-caption-actions">
            <button
              type="button"
              className="medal-mini-btn"
              onClick={() => setDetailsOpen(true)}
            >
              View Details
            </button>
            {isOwner && onTogglePin && (
              <button
                type="button"
                className={`medal-mini-btn ${achievement.isPinned ? "medal-mini-btn-active" : ""}`}
                disabled={!achievement.isPinned && !canPinMore}
                title={
                  !achievement.isPinned && !canPinMore
                    ? "You can pin up to 3 featured medals"
                    : achievement.isPinned
                      ? "Unpin featured medal"
                      : "Pin as featured medal"
                }
                onClick={() => onTogglePin(achievement)}
              >
                {achievement.isPinned ? <PinOff size={12} /> : <Pin size={12} />}
                {achievement.isPinned ? "Unpin" : "Pin"}
              </button>
            )}
            {isOwner && onTogglePublic && (
              <button
                type="button"
                className="medal-mini-btn"
                onClick={() => onTogglePublic(achievement)}
              >
                {achievement.isPublic ? <EyeOff size={12} /> : <Eye size={12} />}
                {achievement.isPublic ? "Make Private" : "Share"}
              </button>
            )}
          </div>
        </div>
      </article>

      {detailsOpen && (
        <div
          className="examdna-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`medal-modal-title-${achievement.id}`}
        >
          <button
            type="button"
            className="examdna-modal-backdrop"
            aria-label="Close achievement details"
            onClick={() => setDetailsOpen(false)}
          />
          <section className="examdna-modal-card">
            <header className="examdna-modal-header">
              <div>
                <span className="section-kicker">
                  {achievement.source === "examdna"
                    ? "EXAMDNA-EARNED ACHIEVEMENT"
                    : "EXTERNAL ACHIEVEMENT"}
                </span>
                <h3 id={`medal-modal-title-${achievement.id}`}>
                  {achievement.title}
                </h3>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close details modal"
                onClick={() => setDetailsOpen(false)}
              >
                <X size={18} />
              </button>
            </header>

            <div className="medal-modal-badges">
              <span className={`medal-tier-chip medal-tier-chip-${achievement.medalTier}`}>
                <Medal size={13} /> {tierLabel}
              </span>
              <VerificationChip status={achievement.verificationStatus} />
              <span className="medal-category-chip">{achievement.category}</span>
            </div>

            <dl className="medal-detail-grid">
              <div>
                <dt>Competition / Event</dt>
                <dd>{achievement.eventName || achievement.title}</dd>
              </div>
              <div>
                <dt>Awarding Organisation</dt>
                <dd>{achievement.awardingOrg}</dd>
              </div>
              <div>
                <dt>Year Awarded</dt>
                <dd>{achievement.yearAwarded}</dd>
              </div>
              <div>
                <dt>Evidence Status</dt>
                <dd className="medal-evidence-status">
                  <FileCheck2 size={14} />
                  {achievement.hasEvidence
                    ? isOwner && achievement.evidenceName
                      ? `Private evidence attached (${achievement.evidenceName})`
                      : "Supporting evidence attached (kept private)"
                    : "No supporting document attached"}
                </dd>
              </div>
            </dl>

            <div className="medal-detail-description">
              <strong>Description</strong>
              <p>
                {achievement.description ||
                  "No additional description provided for this achievement."}
              </p>
            </div>

            {achievement.source === "external" &&
              achievement.verificationStatus !== "verified" && (
                <div className="medal-verification-note">
                  <ShieldAlert size={15} />
                  <span>
                    External achievements remain labelled{" "}
                    <strong>{VERIFICATION_LABELS[achievement.verificationStatus]}</strong>{" "}
                    until reviewed by an authorised teacher or administrator. Unverified external
                    medals never modify leaderboard XP.
                  </span>
                </div>
              )}

            {achievement.reviewNotes && isOwner && (
              <div className="medal-review-note">
                <strong>Reviewer note:</strong> {achievement.reviewNotes}
              </div>
            )}

            {isOwner && (
              <footer className="medal-modal-footer">
                {onTogglePublic && (
                  <button
                    type="button"
                    className="community-button community-button-secondary"
                    onClick={() => onTogglePublic(achievement)}
                  >
                    {achievement.isPublic ? (
                      <>
                        <EyeOff size={14} /> Make Private
                      </>
                    ) : (
                      <>
                        <Eye size={14} /> Showcase Publicly
                      </>
                    )}
                  </button>
                )}
                {onTogglePin && (
                  <button
                    type="button"
                    className="community-button community-button-secondary"
                    disabled={!achievement.isPinned && !canPinMore}
                    onClick={() => onTogglePin(achievement)}
                  >
                    {achievement.isPinned ? (
                      <>
                        <PinOff size={14} /> Unpin Medal
                      </>
                    ) : (
                      <>
                        <Pin size={14} /> Pin Featured Medal
                      </>
                    )}
                  </button>
                )}
                {achievement.source === "external" && onDelete && (
                  <button
                    type="button"
                    className="community-button medal-delete-btn"
                    onClick={() => {
                      setDetailsOpen(false);
                      onDelete(achievement);
                    }}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                )}
              </footer>
            )}
          </section>
        </div>
      )}
    </>
  );
}
