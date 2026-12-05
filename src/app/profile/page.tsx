"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
  Globe2,
  Lock,
  Save,
  ShieldCheck,
  Sparkles,
  Trophy,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import {
  DEMO_ACHIEVEMENTS,
  DEMO_CURRENT_USER_ID,
  DEMO_PROFILES,
} from "@/lib/demo-store";
import type { Achievement, UserProfile } from "@/lib/types";
import SupabaseAuthForm from "@/components/SupabaseAuthForm";
import UserAvatar from "@/components/UserAvatar";
import AchievementGallery from "@/components/AchievementGallery";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function getErrorMessage(cause: unknown, fallback: string) {
  if (cause instanceof Error && cause.message) return cause.message;
  if (
    cause &&
    typeof cause === "object" &&
    "message" in cause &&
    typeof (cause as { message?: unknown }).message === "string" &&
    (cause as { message: string }).message.trim()
  ) {
    return (cause as { message: string }).message;
  }
  return fallback;
}

export default function MyProfilePage() {
  const supabase = getSupabaseBrowserClient();
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(!supabase);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [totalXp, setTotalXp] = useState(0);

  // Editable profile fields
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [leaderboardOptIn, setLeaderboardOptIn] = useState(true);
  const [profilePublic, setProfilePublic] = useState(true);

  const [saving, setSaving] = useState(false);
  const [verifyingSchool, setVerifyingSchool] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadOwnProfile = useCallback(async () => {
    setLoading(true);
    setError("");

    if (!supabase) {
      const demo = DEMO_PROFILES.find((p) => p.id === DEMO_CURRENT_USER_ID) ?? DEMO_PROFILES[0];
      setProfile(demo);
      setDisplayName(demo.displayName);
      setUsername(demo.username);
      setBio(demo.bio);
      setSchoolName(demo.schoolName ?? "");
      setAvatarUrl(demo.avatarUrl ?? "");
      setLeaderboardOptIn(demo.leaderboardOptIn);
      setProfilePublic(demo.profilePublic);
      setAchievements(
        DEMO_ACHIEVEMENTS.filter((a) => a.userId === DEMO_CURRENT_USER_ID),
      );
      setSignedIn(true);
      setLoading(false);
      return;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setSignedIn(false);
      setLoading(false);
      return;
    }

    setSignedIn(true);
    setAccessToken(session.access_token);

    try {
      const [profileRes, achRes, papersRes] = await Promise.all([
        supabase
          .from("profiles")
          .select(
            "id,display_name,username,avatar_url,bio,role,school_name,verified_school_id,region_code,region_verified,leaderboard_opt_in,profile_public",
          )
          .eq("id", session.user.id)
          .maybeSingle(),
        fetch("/api/achievements", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        }).then((r) => r.json() as Promise<{ achievements?: Achievement[]; migrationNeeded?: boolean; error?: string }>),
        supabase
          .from("marked_papers")
          .select("paper")
          .eq("user_id", session.user.id),
      ]);

      let row: Record<string, unknown> | null = profileRes.data as Record<string, unknown> | null;
      let migrationPending = Boolean(achRes.migrationNeeded);

      if (profileRes.error) {
        // Fallback for databases where the new profile columns migration hasn't been run yet
        migrationPending = true;
        const baseProfileRes = await supabase
          .from("profiles")
          .select("id,display_name")
          .eq("id", session.user.id)
          .maybeSingle();
        row = (baseProfileRes.data as Record<string, unknown> | null) ?? {
          id: session.user.id,
          display_name:
            (typeof session.user.user_metadata?.display_name === "string" &&
              session.user.user_metadata.display_name.trim()) ||
            session.user.email?.split("@")[0] ||
            "ExamDNA Student",
        };
      }

      if (!row) {
        row = {
          id: session.user.id,
          display_name:
            (typeof session.user.user_metadata?.display_name === "string" &&
              session.user.user_metadata.display_name.trim()) ||
            session.user.email?.split("@")[0] ||
            "ExamDNA Student",
        };
      }

      let verifiedSchoolName: string | null = null;
      if (typeof row.verified_school_id === "string" && row.verified_school_id) {
        const { data: schoolRow } = await supabase
          .from("schools")
          .select("name")
          .eq("id", row.verified_school_id)
          .maybeSingle();
        verifiedSchoolName = schoolRow?.name ?? null;
      }

      const fallbackDisplay = String(row.display_name ?? "ExamDNA Student");
      const fallbackHandle =
        fallbackDisplay.toLowerCase().replace(/[^a-z0-9]+/g, "") || "student";

      const loadedProfile: UserProfile = {
        id: String(row.id ?? session.user.id),
        displayName: fallbackDisplay,
        username:
          typeof row.username === "string" && row.username
            ? row.username
            : fallbackHandle,
        avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
        bio: String(row.bio ?? ""),
        role: (["student", "teacher", "admin"].includes(String(row.role))
          ? String(row.role)
          : "student") as UserProfile["role"],
        schoolName: typeof row.school_name === "string" ? row.school_name : null,
        verifiedSchoolId:
          typeof row.verified_school_id === "string" ? row.verified_school_id : null,
        verifiedSchoolName,
        regionCode: typeof row.region_code === "string" ? row.region_code : null,
        regionVerified: Boolean(row.region_verified),
        leaderboardOptIn:
          typeof row.leaderboard_opt_in === "boolean" ? row.leaderboard_opt_in : true,
        profilePublic:
          typeof row.profile_public === "boolean" ? row.profile_public : true,
      };

      setProfile(loadedProfile);
      setDisplayName(loadedProfile.displayName);
      setUsername(loadedProfile.username);
      setBio(loadedProfile.bio);
      setSchoolName(loadedProfile.schoolName ?? "");
      setAvatarUrl(loadedProfile.avatarUrl ?? "");
      setLeaderboardOptIn(loadedProfile.leaderboardOptIn);
      setProfilePublic(loadedProfile.profilePublic);

      if (achRes.achievements) {
        setAchievements(achRes.achievements);
      }

      if (migrationPending) {
        setNotice(
          "Database update needed: Run supabase/migrations/20261205_leaderboard_achievements.sql (or the updated supabase/schema.sql) in your Supabase SQL Editor to enable full profile saving, multi-user leaderboards, and external medal storage.",
        );
      }

      const xpSum = (papersRes.data ?? []).reduce((sum, item) => {
        const paper = item.paper as Record<string, unknown> | null;
        const awarded = Number(paper?.xpEarned ?? paper?.score ?? 0);
        return sum + (Number.isFinite(awarded) ? awarded : 0);
      }, 0);
      setTotalXp(xpSum);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load your profile.",
      );
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadOwnProfile();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadOwnProfile]);

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");

    try {
      if (!supabase) {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: displayName.trim() || prev.displayName,
                username: username.trim().toLowerCase() || prev.username,
                bio: bio.trim(),
                schoolName: schoolName.trim() || null,
                avatarUrl: avatarUrl.trim() || null,
                leaderboardOptIn,
                profilePublic,
              }
            : prev,
        );
        setNotice("Profile preferences saved locally (demo mode).");
        return;
      }

      const trimmedDisplayName = displayName.trim();
      const cleanedUsername = username.trim().toLowerCase();
      const { data: updatedRow, error: updateErr } = await supabase.rpc(
        "update_my_profile",
        {
          next_display_name: trimmedDisplayName,
          next_username: cleanedUsername,
          next_bio: bio.trim(),
          next_avatar_url: avatarUrl.trim(),
          next_school_name: schoolName.trim(),
          next_leaderboard_opt_in: leaderboardOptIn,
          next_profile_public: profilePublic,
        },
      );
      if (updateErr) throw updateErr;

      if (trimmedDisplayName) {
        // Keep Supabase Auth metadata in sync with the workspace sidebar display name
        void supabase.auth.updateUser({
          data: { display_name: trimmedDisplayName },
        });
      }

      if (updatedRow && typeof updatedRow === "object") {
        const row = updatedRow as Record<string, unknown>;
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: String(row.display_name ?? trimmedDisplayName),
                username: String(row.username ?? cleanedUsername),
                bio: String(row.bio ?? bio.trim()),
                avatarUrl:
                  typeof row.avatar_url === "string" ? row.avatar_url : null,
                schoolName:
                  typeof row.school_name === "string" ? row.school_name : null,
                leaderboardOptIn:
                  typeof row.leaderboard_opt_in === "boolean"
                    ? row.leaderboard_opt_in
                    : leaderboardOptIn,
                profilePublic:
                  typeof row.profile_public === "boolean"
                    ? row.profile_public
                    : profilePublic,
              }
            : prev,
        );
      }

      setNotice("Profile and leaderboard preferences saved.");
    } catch (cause) {
      setError(getErrorMessage(cause, "Could not save profile."));
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Profile picture must be a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("Profile picture must be 2 MB or smaller.");
      return;
    }

    setError("");
    setNotice("");

    if (!supabase || !profile) {
      const objectUrl = URL.createObjectURL(file);
      setAvatarUrl(objectUrl);
      setNotice("Profile picture preview updated (demo mode).");
      return;
    }

    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const path = `${profile.id}/avatar-${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from("profile-avatars")
        .upload(path, file, { contentType: file.type, upsert: true });
      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage
        .from("profile-avatars")
        .getPublicUrl(path);
      setAvatarUrl(urlData.publicUrl);
      const { error: avatarRpcErr } = await supabase.rpc("update_my_profile", {
        next_avatar_url: urlData.publicUrl,
      });
      if (avatarRpcErr) throw avatarRpcErr;
      setNotice("Profile picture updated!");
      await loadOwnProfile();
    } catch (cause) {
      setError(
        getErrorMessage(cause, "Could not upload profile picture."),
      );
    }
  }

  async function handleVerifySchool() {
    setVerifyingSchool(true);
    setError("");
    setNotice("");
    try {
      if (!supabase) {
        setNotice("Demo account already has verified school & Singapore status.");
        return;
      }
      const { data, error: verifyErr } = await supabase.rpc("verify_my_school_by_email");
      if (verifyErr) throw verifyErr;
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.verified) {
        setNotice(
          `Verified school membership confirmed: ${row.school_name}${row.region_verified ? " (Singapore region confirmed)" : ""}.`,
        );
        await loadOwnProfile();
      } else {
        setError(
          "Your sign-in email domain did not match a verified Singapore school domain (secondary school, JC, polytechnic, or university). Self-entered school names cannot grant verified membership.",
        );
      }
    } catch (cause) {
      setError(getErrorMessage(cause, "School verification failed."));
    } finally {
      setVerifyingSchool(false);
    }
  }

  if (!signedIn && supabase) {
    return (
      <main className="community-page">
        <div className="community-container">
          <header className="community-header">
            <Link className="community-back" href="/">
              <ArrowLeft size={16} /> Back to ExamDNA
            </Link>
          </header>
          <SupabaseAuthForm redirectTo="/profile" />
        </div>
      </main>
    );
  }

  return (
    <main className="community-page profile-page">
      <div className="community-container profile-container">
        <header className="community-header">
          <Link className="community-back" href="/">
            <ArrowLeft size={16} /> ExamDNA Workspace
          </Link>
          <div className="profile-header-nav">
            <Link className="community-button community-button-quiet" href="/community">
              <UsersRound size={15} /> Community
            </Link>
            {profile && (
              <Link
                className="community-button community-button-secondary"
                href={`/profile/${profile.id}`}
              >
                Preview Public Profile
              </Link>
            )}
          </div>
        </header>

        {loading ? (
          <div className="community-card community-loading">Loading your profile…</div>
        ) : (
          <>
            {/* Profile Hero Card */}
            <section className="profile-hero-card">
              <div className="profile-hero-left">
                <div className="profile-avatar-upload-wrap">
                  <UserAvatar
                    name={displayName || "Student"}
                    avatarUrl={avatarUrl || null}
                    size="lg"
                  />
                  <label className="avatar-upload-pill" title="Upload profile picture">
                    <Camera size={13} />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAvatarUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="profile-hero-info">
                  <div className="profile-name-row">
                    <h1>{profile?.displayName}</h1>
                    <span className="profile-handle">@{profile?.username}</span>
                    {profile?.role && profile.role !== "student" && (
                      <span className="profile-role-badge">
                        <ShieldCheck size={12} /> {profile.role}
                      </span>
                    )}
                  </div>
                  <p className="profile-bio-text">
                    {profile?.bio || "Add a short bio about your modules and study goals."}
                  </p>
                  <div className="profile-trust-badges">
                    {profile?.verifiedSchoolName ? (
                      <span className="trust-pill trust-pill-verified">
                        <CheckCircle2 size={13} /> {profile.verifiedSchoolName} (Verified)
                      </span>
                    ) : (
                      <span className="trust-pill trust-pill-unverified">
                        <Building2 size={13} />{" "}
                        {profile?.schoolName
                          ? `${profile.schoolName} (Self-entered · Unverified)`
                          : "No verified school"}
                      </span>
                    )}

                    {profile?.regionVerified && profile?.regionCode === "SG" ? (
                      <span className="trust-pill trust-pill-verified">
                        <Globe2 size={13} /> Singapore (Confirmed)
                      </span>
                    ) : (
                      <span className="trust-pill trust-pill-unverified">
                        <Globe2 size={13} /> Region unconfirmed
                      </span>
                    )}

                    <span className="trust-pill trust-pill-xp">
                      <Trophy size={13} /> {totalXp.toLocaleString()} Total XP
                    </span>
                  </div>
                </div>
              </div>
            </section>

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

            {/* Achievement Gallery & 3D Medals */}
            <AchievementGallery
              achievements={achievements}
              isOwner
              userRole={profile?.role ?? "student"}
              userId={profile?.id ?? null}
              accessToken={accessToken}
              onAchievementsChange={setAchievements}
            />

            {/* Profile & Leaderboard Preferences Card */}
            <section className="community-card profile-settings-card">
              <div className="community-section-heading">
                <Sparkles size={19} />
                <h2>Profile, School Verification &amp; Leaderboard Preferences</h2>
              </div>

              <div className="privacy-assurance-banner">
                <Lock size={15} />
                <span>
                  Your individual grades, exam attempts, and Mistake DNA records are{" "}
                  <strong>always private</strong>. Public profiles only show your chosen display
                  info, total XP, and achievements you explicitly mark as Public.
                </span>
              </div>

              <form className="community-form profile-edit-form" onSubmit={handleSaveProfile}>
                <div className="achievement-form-grid">
                  <label>
                    Display Name
                    <input
                      type="text"
                      maxLength={60}
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </label>
                  <label>
                    Username (@handle)
                    <input
                      type="text"
                      maxLength={24}
                      pattern="[a-z0-9_]{3,24}"
                      title="3–24 lowercase letters, numbers, or underscores"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase())}
                    />
                  </label>
                </div>

                <label>
                  Bio
                  <textarea
                    rows={2}
                    maxLength={240}
                    placeholder="e.g. Sec 4 O-Level student preparing for A-Math & Physics, or Year 2 CS undergrad"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                  />
                </label>

                <div className="school-verification-box">
                  <label>
                    Institution / School Name (self-entered display label)
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="e.g. Raffles Institution, Hwa Chong Institution, or your school/university"
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                    />
                  </label>
                  <div className="school-verify-row">
                    <p>
                      Self-entered school names do <strong>not</strong> grant verified School
                      Rankings membership. Verify using your institutional email domain.
                    </p>
                    <button
                      type="button"
                      className="community-button community-button-secondary"
                      disabled={verifyingSchool}
                      onClick={() => void handleVerifySchool()}
                    >
                      <Building2 size={14} />
                      {verifyingSchool ? "Checking…" : "Verify School Email"}
                    </button>
                  </div>
                </div>

                <div className="profile-toggles">
                  <label className="checkbox-inline-field">
                    <input
                      type="checkbox"
                      checked={leaderboardOptIn}
                      onChange={(e) => setLeaderboardOptIn(e.target.checked)}
                    />
                    <span>
                      <strong>Opt in to leaderboards</strong> (School, Friends, and Singapore
                      Rankings)
                    </span>
                  </label>
                  <label className="checkbox-inline-field">
                    <input
                      type="checkbox"
                      checked={profilePublic}
                      onChange={(e) => setProfilePublic(e.target.checked)}
                    />
                    <span>
                      <strong>Public student profile</strong> (allow peers from leaderboards to
                      view your shared medals and send friend requests)
                    </span>
                  </label>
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

                <div className="achievement-form-footer">
                  <button
                    type="submit"
                    className="community-button community-button-primary"
                    disabled={saving}
                  >
                    <Save size={15} /> {saving ? "Saving…" : "Save Profile Settings"}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
