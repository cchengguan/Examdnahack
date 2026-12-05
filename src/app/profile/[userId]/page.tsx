"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Globe2,
  Lock,
  Trophy,
  UserPlus,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import type { PublicProfileResponse } from "@/lib/types";
import UserAvatar from "@/components/UserAvatar";
import AchievementGallery from "@/components/AchievementGallery";

function PublicProfileContent() {
  const params = useParams<{ userId: string }>();
  const userId = params?.userId;
  const supabase = getSupabaseBrowserClient();

  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [friendBusy, setFriendBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError("");
    try {
      const headers: Record<string, string> = {};
      if (supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session) {
          headers.Authorization = `Bearer ${session.access_token}`;
        }
      }

      const response = await fetch(`/api/profiles/${encodeURIComponent(userId)}`, {
        headers,
      });
      const data = (await response.json()) as PublicProfileResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not load student profile.");
      }
      setProfile(data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load student profile.");
    } finally {
      setLoading(false);
    }
  }, [supabase, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProfile();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProfile]);

  async function handleSendFriendRequest() {
    if (!profile) return;
    setFriendBusy(true);
    setError("");
    setNotice("");
    try {
      if (!supabase) {
        setProfile((prev) =>
          prev ? { ...prev, friendshipStatus: "pending_sent" } : prev,
        );
        setNotice(`Friend request sent to ${profile.displayName} (demo mode).`);
        return;
      }

      const { error: reqError } = await supabase.rpc("send_friend_request_by_id", {
        target_user_id: profile.userId,
      });
      if (reqError) throw reqError;
      setProfile((prev) =>
        prev ? { ...prev, friendshipStatus: "pending_sent" } : prev,
      );
      setNotice(`Friend request sent to ${profile.displayName}.`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not send friend request.",
      );
    } finally {
      setFriendBusy(false);
    }
  }

  return (
    <main className="community-page profile-page">
      <div className="community-container profile-container">
        <header className="community-header">
          <Link className="community-back" href="/">
            <ArrowLeft size={16} /> Back to ExamDNA
          </Link>
          <div className="profile-header-nav">
            <Link className="community-button community-button-quiet" href="/community">
              Study Community
            </Link>
            <Link className="community-button community-button-secondary" href="/profile">
              My Profile
            </Link>
          </div>
        </header>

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

        {loading ? (
          <div className="community-card community-loading">Loading student profile…</div>
        ) : !profile ? (
          <div className="community-card community-loading">Student profile not found.</div>
        ) : profile.isPrivate ? (
          <section className="community-card profile-private-card">
            <Lock size={26} />
            <h1>{profile.displayName}</h1>
            <p>@{profile.username} has set their profile to private.</p>
          </section>
        ) : (
          <>
            <section className="profile-hero-card">
              <div className="profile-hero-left">
                <UserAvatar
                  name={profile.displayName}
                  avatarUrl={profile.avatarUrl}
                  size="lg"
                />
                <div className="profile-hero-info">
                  <div className="profile-name-row">
                    <h1>{profile.displayName}</h1>
                    <span className="profile-handle">@{profile.username}</span>
                  </div>
                  {profile.bio && <p className="profile-bio-text">{profile.bio}</p>}
                  <div className="profile-trust-badges">
                    {profile.verifiedSchoolName ? (
                      <span className="trust-pill trust-pill-verified">
                        <CheckCircle2 size={13} /> {profile.verifiedSchoolName} (Verified)
                      </span>
                    ) : profile.schoolName ? (
                      <span className="trust-pill trust-pill-unverified">
                        <Building2 size={13} /> {profile.schoolName} (Unverified)
                      </span>
                    ) : null}

                    {profile.regionVerified && profile.regionCode === "SG" && (
                      <span className="trust-pill trust-pill-verified">
                        <Globe2 size={13} /> Singapore
                      </span>
                    )}

                    <span className="trust-pill trust-pill-xp">
                      <Trophy size={13} /> {(profile.totalXp ?? 0).toLocaleString()} XP
                    </span>
                  </div>
                </div>
              </div>

              <div className="profile-hero-actions">
                {profile.friendshipStatus === "self" ? (
                  <Link className="community-button community-button-primary" href="/profile">
                    Edit My Profile
                  </Link>
                ) : profile.friendshipStatus === "friends" ? (
                  <span className="community-pill profile-friends-pill">
                    <Check size={14} /> Friends
                  </span>
                ) : profile.friendshipStatus === "pending_sent" ? (
                  <span className="community-pill">
                    <Clock size={14} /> Request Sent
                  </span>
                ) : profile.friendshipStatus === "pending_received" ? (
                  <Link className="community-button community-button-primary" href="/community">
                    Respond in Community
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="community-button community-button-primary"
                    disabled={friendBusy}
                    onClick={() => void handleSendFriendRequest()}
                  >
                    <UserPlus size={15} />
                    {friendBusy ? "Sending…" : "Add Friend"}
                  </button>
                )}
              </div>
            </section>

            <div className="privacy-assurance-banner">
              <Lock size={15} />
              <span>
                Showing only publicly shared achievements. Individual paper grades, exam attempts,
                and Mistake DNA records remain private to the student.
              </span>
            </div>

            <AchievementGallery
              achievements={profile.achievements ?? []}
              isOwner={false}
            />
          </>
        )}
      </div>
    </main>
  );
}

export default function PublicProfilePage() {
  return (
    <Suspense
      fallback={
        <main className="community-page profile-page">
          <div className="community-container profile-container">
            <div className="community-card community-loading">
              Loading student profile…
            </div>
          </div>
        </main>
      }
    >
      <PublicProfileContent />
    </Suspense>
  );
}
