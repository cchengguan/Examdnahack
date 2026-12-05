"use client";

import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  LogOut,
  Sparkles,
  Upload,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import SupabaseAuthForm from "@/components/SupabaseAuthForm";
import UserAvatar from "@/components/UserAvatar";

const SHARE_BUCKET = "study-shares";
const MAX_SHARED_FILE_BYTES = 10 * 1024 * 1024;

type FriendRequest = {
  id: string;
  sender_id: string;
  recipient_id: string;
  status: "pending" | "accepted" | "declined";
  created_at: string;
};

type StudyGroup = {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
};

type SharedPaper = {
  id: string;
  sender_id: string;
  recipient_id: string | null;
  group_id: string | null;
  title: string;
  payload: Record<string, unknown>;
  created_at: string;
};

type SharedFile = {
  id: string;
  uploader_id: string;
  recipient_id: string | null;
  group_id: string | null;
  original_name: string;
  storage_path: string;
  created_at: string;
};

type LocalPaper = {
  id: string;
  fileName: string;
  subject: string;
  moduleCode: string;
  markedAt: string;
  score: number;
  result: Record<string, unknown>;
};

type Profile = {
  id: string;
  display_name: string;
  username?: string | null;
  avatar_url?: string | null;
};

function isLocalPaper(value: unknown): value is LocalPaper {
  if (!value || typeof value !== "object") return false;
  const paper = value as Record<string, unknown>;

  return (
    typeof paper.id === "string" &&
    typeof paper.fileName === "string" &&
    typeof paper.subject === "string" &&
    typeof paper.moduleCode === "string" &&
    typeof paper.markedAt === "string" &&
    typeof paper.score === "number" &&
    Boolean(paper.result) &&
    typeof paper.result === "object"
  );
}

type SharedReviewMistake = {
  errorLocation?: string;
  errorType?: string;
  skill?: string;
  misconception?: string;
  evidence?: string;
  solutionSteps?: string[];
  practiceQuestion?: string;
  practiceSolutionSteps?: string[];
  hint?: string;
  confidence?: string;
};

type SharedReviewResult = {
  status?: string;
  errorLocation?: string;
  errorType?: string;
  misconception?: string;
  evidence?: string;
  hint?: string;
  confidence?: string;
  score?: number;
  scoreBreakdown?: {
    accuracy?: number;
    reasoning?: number;
    clarity?: number;
  };
  mistakes?: SharedReviewMistake[];
  markSchemeUsed?: boolean;
};

function getSharedReviewErrorLabel(errorType?: string) {
  if (errorType === "conceptual") return "Conceptual error";
  if (errorType === "arithmetic") return "Arithmetic slip";
  if (errorType === "none") return "No error";
  return "Needs clarification";
}

function SharedPaperReviewCard({
  paper,
  senderName,
  senderAvatar,
  targetLabel,
}: {
  paper: SharedPaper;
  senderName: string;
  senderAvatar: string | null;
  targetLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const payload = paper.payload ?? {};
  const result = (
    payload.result && typeof payload.result === "object"
      ? payload.result
      : null
  ) as SharedReviewResult | null;
  const fileName =
    typeof payload.fileName === "string" ? payload.fileName : null;
  const score =
    typeof payload.score === "number"
      ? payload.score
      : typeof result?.score === "number"
        ? result.score
        : null;
  const mistakes = Array.isArray(result?.mistakes) ? result.mistakes : [];
  const breakdown = result?.scoreBreakdown;

  return (
    <article className="shared-review-card">
      <div className="shared-review-header">
        <div className="shared-review-meta">
          <strong className="shared-review-title">{paper.title}</strong>
          <div className="shared-review-subline">
            <Link
              href={`/profile/${paper.sender_id}`}
              className="community-person-link shared-review-sender"
            >
              <UserAvatar name={senderName} avatarUrl={senderAvatar} size="sm" />
              <span>{senderName}</span>
            </Link>
            <span>· {targetLabel}</span>
            <span>· {new Date(paper.created_at).toLocaleDateString()}</span>
            {fileName && <span>· {fileName}</span>}
          </div>
        </div>
        <div className="shared-review-actions">
          <span className="community-pill">
            {score !== null ? `${score}/100` : "Review"}
          </span>
          <button
            type="button"
            className="community-button community-button-secondary shared-review-toggle"
            aria-expanded={open}
            onClick={() => setOpen((prev) => !prev)}
          >
            <span>{open ? "Hide review" : "View review"}</span>
            <ChevronDown
              size={15}
              className={open ? "shared-review-chevron-open" : ""}
            />
          </button>
        </div>
      </div>

      {open && (
        <div className="shared-review-body">
          {!result ? (
            <p className="community-empty">
              No detailed review payload was included with this shared paper.
            </p>
          ) : (
            <>
              {breakdown && (
                <div className="shared-review-breakdown">
                  <span>
                    Accuracy: <strong>{breakdown.accuracy ?? "—"}/60</strong>
                  </span>
                  <span>
                    Reasoning: <strong>{breakdown.reasoning ?? "—"}/25</strong>
                  </span>
                  <span>
                    Clarity: <strong>{breakdown.clarity ?? "—"}/15</strong>
                  </span>
                  {result.markSchemeUsed && (
                    <span className="shared-review-scheme-tag">
                      Marked with scheme
                    </span>
                  )}
                </div>
              )}

              {mistakes.length > 0 ? (
                <div className="shared-review-mistakes">
                  {mistakes.map((mistake, idx) => (
                    <div
                      className="mistake-item"
                      key={`${paper.id}-m-${idx}`}
                    >
                      <div className="mistake-item-heading">
                        <span className="mistake-index">
                          Mistake {String(idx + 1).padStart(2, "0")}
                        </span>
                        {mistake.errorType && (
                          <span
                            className={`error-type error-type-${mistake.errorType}`}
                          >
                            {getSharedReviewErrorLabel(mistake.errorType)}
                          </span>
                        )}
                        {mistake.confidence && (
                          <span className="confidence-chip">
                            {mistake.confidence} confidence
                          </span>
                        )}
                      </div>
                      {mistake.errorLocation && (
                        <strong className="mistake-location">
                          {mistake.errorLocation}
                        </strong>
                      )}
                      {mistake.misconception && (
                        <p className="mistake-copy">{mistake.misconception}</p>
                      )}
                      {mistake.evidence && (
                        <p className="mistake-evidence">
                          <strong>Evidence</strong>
                          {mistake.evidence}
                        </p>
                      )}
                      {Array.isArray(mistake.solutionSteps) &&
                        mistake.solutionSteps.length > 0 && (
                          <section
                            className="worked-solution"
                            aria-label="Worked solution"
                          >
                            <div className="solution-heading">
                              <BookOpen size={15} />
                              <strong>Worked solution</strong>
                            </div>
                            <ol className="solution-steps">
                              {mistake.solutionSteps.map((step, sIdx) => (
                                <li key={`${idx}-step-${sIdx}`}>{step}</li>
                              ))}
                            </ol>
                          </section>
                        )}
                      {mistake.hint && (
                        <div className="hint-box">
                          <Sparkles size={16} />
                          <div>
                            <strong>Targeted hint</strong>
                            <p>{mistake.hint}</p>
                          </div>
                        </div>
                      )}
                      {mistake.practiceQuestion && (
                        <details className="shared-review-drill">
                          <summary>
                            Practice drill
                            {mistake.skill ? ` · ${mistake.skill}` : ""}
                          </summary>
                          <p className="practice-question">
                            {mistake.practiceQuestion}
                          </p>
                          {Array.isArray(mistake.practiceSolutionSteps) &&
                            mistake.practiceSolutionSteps.length > 0 && (
                              <ol className="solution-steps">
                                {mistake.practiceSolutionSteps.map(
                                  (step, pIdx) => (
                                    <li key={`${idx}-pstep-${pIdx}`}>{step}</li>
                                  ),
                                )}
                              </ol>
                            )}
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mistake-item">
                  <div className="mistake-item-heading">
                    <span
                      className={`error-type error-type-${result.errorType ?? "none"}`}
                    >
                      {getSharedReviewErrorLabel(result.errorType)}
                    </span>
                  </div>
                  {result.errorLocation && (
                    <strong className="mistake-location">
                      {result.errorLocation}
                    </strong>
                  )}
                  {result.misconception && (
                    <p className="mistake-copy">
                      <b>Summary:</b> {result.misconception}
                    </p>
                  )}
                  {result.evidence && (
                    <p className="mistake-evidence">
                      <strong>Evidence</strong>
                      {result.evidence}
                    </p>
                  )}
                  {result.hint && (
                    <div className="hint-box">
                      <Sparkles size={16} />
                      <div>
                        <strong>Tutor note</strong>
                        <p>{result.hint}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

export default function CommunityPage() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(supabase !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [friendEmail, setFriendEmail] = useState("");
  const [groupName, setGroupName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [papers, setPapers] = useState<LocalPaper[]>([]);
  const [selectedPaperId, setSelectedPaperId] = useState("");
  const [shareTarget, setShareTarget] = useState("");
  const [sharedFile, setSharedFile] = useState<File | null>(null);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [sharedPapers, setSharedPapers] = useState<SharedPaper[]>([]);
  const [sharedFiles, setSharedFiles] = useState<SharedFile[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [papersUserId, setPapersUserId] = useState<string | null>(null);
  const accountPapers =
    user && papersUserId === user.id ? papers : [];

  const loadWorkspace = useCallback(async (currentUser: User) => {
    if (!supabase) return;

    const [requestResult, groupResult, paperResult, fileResult] =
      await Promise.all([
        supabase
          .from("friend_requests")
          .select("id,sender_id,recipient_id,status,created_at")
          .or(
            `sender_id.eq.${currentUser.id},recipient_id.eq.${currentUser.id}`,
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("study_groups")
          .select("id,name,invite_code,created_by")
          .order("created_at", { ascending: false }),
        supabase
          .from("shared_papers")
          .select(
            "id,sender_id,recipient_id,group_id,title,payload,created_at",
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("shared_files")
          .select(
            "id,uploader_id,recipient_id,group_id,original_name,storage_path,created_at",
          )
          .order("created_at", { ascending: false }),
      ]);

    const queryError =
      requestResult.error ??
      groupResult.error ??
      paperResult.error ??
      fileResult.error;
    if (queryError) throw queryError;

    const nextRequests = (requestResult.data ?? []) as FriendRequest[];
    const nextGroups = (groupResult.data ?? []) as StudyGroup[];
    const nextPapers = (paperResult.data ?? []) as SharedPaper[];
    const nextFiles = (fileResult.data ?? []) as SharedFile[];
    setRequests(nextRequests);
    setGroups(nextGroups);
    setSharedPapers(nextPapers);
    setSharedFiles(nextFiles);

    const profileIds = new Set<string>();
    for (const request of nextRequests) {
      profileIds.add(request.sender_id);
      profileIds.add(request.recipient_id);
    }
    for (const paper of nextPapers) {
      profileIds.add(paper.sender_id);
      if (paper.recipient_id) profileIds.add(paper.recipient_id);
    }
    for (const file of nextFiles) {
      profileIds.add(file.uploader_id);
      if (file.recipient_id) profileIds.add(file.recipient_id);
    }
    profileIds.delete(currentUser.id);

    if (profileIds.size === 0) {
      setProfiles({});
      return;
    }

    const profileResult = await supabase
      .from("profiles")
      .select("id,display_name,username,avatar_url")
      .in("id", [...profileIds]);
    if (profileResult.error) throw profileResult.error;

    setProfiles(
      Object.fromEntries(
        ((profileResult.data ?? []) as Profile[]).map((profile) => [
          profile.id,
          profile,
        ]),
      ),
    );
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT") {
        setLoading(Boolean(session));
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!user || !supabase) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void loadWorkspace(user)
        .catch((cause: unknown) => {
          if (active) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load your community data.",
            );
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [loadWorkspace, supabase, user]);

  useEffect(() => {
    if (!supabase || !user) return;

    let active = true;
    void supabase
      .from("marked_papers")
      .select("id,paper")
      .order("created_at", { ascending: false })
      .then(({ data, error: historyError }) => {
        if (!active) return;
        if (historyError) {
          setError(
            historyError.code === "42P01" || historyError.code === "PGRST205"
              ? "Account history is not set up yet. Run the updated supabase/schema.sql in your Supabase SQL Editor."
              : `Could not load your saved review history: ${historyError.message}`,
          );
          return;
        }

        const savedPapers = (data ?? []).flatMap((row) =>
          isLocalPaper(row.paper) && row.paper.id === row.id ? [row.paper] : [],
        );
        setPapers(savedPapers);
        setPapersUserId(user.id);
        setSelectedPaperId(savedPapers[0]?.id ?? "");
      }, (cause: unknown) => {
        if (!active) return;
        setError(
          cause instanceof Error
            ? `Could not load your saved review history: ${cause.message}`
            : "Could not load your saved review history.",
        );
      });

    return () => {
      active = false;
    };
  }, [supabase, user]);

  const friends = requests.filter((request) => request.status === "accepted");
  const incomingRequests = requests.filter(
    (request) =>
      request.status === "pending" && request.recipient_id === user?.id,
  );
  const outgoingRequests = requests.filter(
    (request) =>
      request.status === "pending" && request.sender_id === user?.id,
  );

  function personName(id: string) {
    if (id === user?.id) return "You";
    const profile = profiles[id];
    const display = profile?.display_name?.trim();
    if (display) return display;
    if (profile?.username?.trim()) return `@${profile.username.trim()}`;
    return "Student";
  }

  function personAvatar(id: string) {
    return profiles[id]?.avatar_url ?? null;
  }

  async function refresh(currentUser = user) {
    if (!currentUser) return;
    await loadWorkspace(currentUser);
  }

  async function handleSendFriendRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { error: requestError } = await supabase.rpc("send_friend_request", {
        requested_email: friendEmail.trim(),
      });
      if (requestError) throw requestError;
      setFriendEmail("");
      setNotice("Friend request sent.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send request.");
    } finally {
      setBusy(false);
    }
  }

  async function updateFriendRequest(requestId: string, accept: boolean) {
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { error: actionError } = accept
        ? await supabase.rpc("accept_friend_request", {
            request_id: requestId,
          })
        : await supabase.rpc("decline_friend_request", {
            request_id: requestId,
          });
      if (actionError) throw actionError;
      setNotice(accept ? "Friend request accepted." : "Friend request declined.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { error: createError } = await supabase.rpc("create_study_group", {
        requested_name: groupName.trim(),
      });
      if (createError) throw createError;
      setGroupName("");
      setNotice("Study group created. Share its invite code with classmates.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create group.");
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { error: joinError } = await supabase.rpc("join_study_group", {
        requested_invite_code: inviteCode.trim(),
      });
      if (joinError) throw joinError;
      setInviteCode("");
      setNotice("You joined the study group.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join group.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSharePaper(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user) return;
    const paper = accountPapers.find((item) => item.id === selectedPaperId);
    const [kind, targetId] = shareTarget.split(":");
    if (!paper || !targetId || !["friend", "group"].includes(kind)) {
      setError("Choose a paper and a friend or group.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: shareError } = await supabase.from("shared_papers").insert({
        sender_id: user.id,
        recipient_id: kind === "friend" ? targetId : null,
        group_id: kind === "group" ? targetId : null,
        title:
          paper.moduleCode && paper.moduleCode !== "General"
            ? `${paper.moduleCode} · ${paper.subject}`
            : paper.subject,
        payload: paper,
      });
      if (shareError) throw shareError;
      setNotice("Paper review shared.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share paper.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user || !sharedFile) return;
    const [kind, targetId] = shareTarget.split(":");
    if (!targetId || !["friend", "group"].includes(kind)) {
      setError("Choose a friend or group to share the file with.");
      return;
    }
    if (sharedFile.type !== "application/pdf") {
      setError("Choose a PDF file.");
      return;
    }
    if (sharedFile.size > MAX_SHARED_FILE_BYTES) {
      setError("Files must be 10 MB or smaller.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    const storagePath = `${user.id}/${crypto.randomUUID()}`;
    try {
      const { error: uploadError } = await supabase.storage
        .from(SHARE_BUCKET)
        .upload(storagePath, sharedFile, {
          contentType: "application/pdf",
          upsert: false,
        });
      if (uploadError) throw uploadError;

      const { error: metadataError } = await supabase.from("shared_files").insert({
        uploader_id: user.id,
        recipient_id: kind === "friend" ? targetId : null,
        group_id: kind === "group" ? targetId : null,
        original_name: sharedFile.name,
        storage_path: storagePath,
      });

      if (metadataError) {
        const { error: cleanupError } = await supabase.storage
          .from(SHARE_BUCKET)
          .remove([storagePath]);
        if (cleanupError) {
          throw new Error(
            `${metadataError.message}. The uploaded file could not be cleaned up: ${cleanupError.message}`,
          );
        }
        throw metadataError;
      }

      setSharedFile(null);
      setNotice("PDF uploaded and shared.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload file.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadSharedFile(file: SharedFile) {
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const { data, error: urlError } = await supabase.storage
        .from(SHARE_BUCKET)
        .createSignedUrl(file.storage_path, 60, {
          download: file.original_name,
        });
      if (urlError) throw urlError;
      window.location.assign(data.signedUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not download file.");
    } finally {
      setBusy(false);
    }
  }

  async function copyInviteCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Invite code copied.");
      setError("");
    } catch {
      setError("Could not copy the invite code. Select and copy it manually.");
      setNotice("");
    }
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  if (!supabase) {
    return (
      <main className="community-page">
        <div className="community-card community-setup">
          <Link className="community-back" href="/">
            <ArrowLeft size={16} /> Back to ExamDNA
          </Link>
          <span className="community-icon"><UsersRound size={23} /></span>
          <h1>Connect your Supabase project</h1>
          <p>
            Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to{" "}
            <code>.env.local</code>, then restart the development server.
          </p>
          <p>See the Supabase setup steps in the project README.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="community-page">
      <div className="community-container">
        <header className="community-header">
          <Link className="community-back" href="/">
            <ArrowLeft size={16} /> ExamDNA
          </Link>
          {user && (
            <div className="profile-header-nav">
              <Link className="community-button community-button-secondary" href="/profile">
                My Profile &amp; Medals
              </Link>
              <button className="community-button community-button-quiet" onClick={signOut}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          )}
        </header>

        <section className="community-intro">
          <span className="community-icon"><UsersRound size={23} /></span>
          <div>
            <div className="community-eyebrow">EXAMDNA COMMUNITY</div>
            <h1>Study better, together.</h1>
            <p>Connect with friends, make study groups, and share your resources.</p>
          </div>
        </section>

        {error && <div className="community-message community-error" role="alert">{error}</div>}
        {notice && <div className="community-message community-success" role="status">{notice}</div>}

        {loading ? (
          <div className="community-card community-loading">Loading your community…</div>
        ) : !user ? (
          <SupabaseAuthForm redirectTo="/" />
        ) : (
          <>
            <p className="community-welcome">Signed in as <strong>{user.email}</strong></p>

            <div className="community-grid">
              <section className="community-card">
                <div className="community-section-heading">
                  <UserPlus size={19} /><h2>Friends</h2>
                </div>
                <form className="community-inline-form" onSubmit={handleSendFriendRequest}>
                  <input
                    aria-label="Friend's email address"
                    onChange={(event) => setFriendEmail(event.target.value)}
                    placeholder="Friend’s account email"
                    required
                    type="email"
                    value={friendEmail}
                  />
                  <button className="community-button community-button-primary" disabled={busy}>
                    Send request
                  </button>
                </form>
                <h3>Requests for you <span>{incomingRequests.length}</span></h3>
                {incomingRequests.length ? incomingRequests.map((request) => (
                  <div className="community-list-row" key={request.id}>
                    <Link href={`/profile/${request.sender_id}`} className="community-person-link">
                      <UserAvatar
                        name={personName(request.sender_id)}
                        avatarUrl={personAvatar(request.sender_id)}
                        size="sm"
                      />
                      <span>{personName(request.sender_id)}</span>
                    </Link>
                    <div className="community-row-actions">
                      <button aria-label="Accept friend request" className="community-icon-button" disabled={busy} onClick={() => void updateFriendRequest(request.id, true)}><Check size={17} /></button>
                      <button aria-label="Decline friend request" className="community-icon-button community-icon-danger" disabled={busy} onClick={() => void updateFriendRequest(request.id, false)}><X size={17} /></button>
                    </div>
                  </div>
                )) : <p className="community-empty">No incoming requests.</p>}
                <h3>Your friends <span>{friends.length}</span></h3>
                {friends.length ? friends.map((friend) => {
                  const friendId = friend.sender_id === user.id ? friend.recipient_id : friend.sender_id;
                  return (
                    <div className="community-list-row" key={friend.id}>
                      <Link href={`/profile/${friendId}`} className="community-person-link">
                        <UserAvatar
                          name={personName(friendId)}
                          avatarUrl={personAvatar(friendId)}
                          size="sm"
                        />
                        <span>{personName(friendId)}</span>
                      </Link>
                      <Link href={`/profile/${friendId}`} className="community-pill">
                        View profile
                      </Link>
                    </div>
                  );
                }) : <p className="community-empty">Accepted connections will appear here.</p>}
                {outgoingRequests.length > 0 && (
                  <>
                    <h3>Sent requests <span>{outgoingRequests.length}</span></h3>
                    {outgoingRequests.map((request) => (
                      <div className="community-list-row" key={request.id}>
                        <Link href={`/profile/${request.recipient_id}`} className="community-person-link">
                          <UserAvatar
                            name={personName(request.recipient_id)}
                            avatarUrl={personAvatar(request.recipient_id)}
                            size="sm"
                          />
                          <span>{personName(request.recipient_id)}</span>
                        </Link>
                        <span className="community-pill">Pending</span>
                      </div>
                    ))}
                  </>
                )}
              </section>

              <section className="community-card">
                <div className="community-section-heading">
                  <UsersRound size={19} /><h2>Study groups</h2>
                </div>
                <form className="community-inline-form" onSubmit={handleCreateGroup}>
                  <input
                    aria-label="New group name"
                    maxLength={80}
                    onChange={(event) => setGroupName(event.target.value)}
                    placeholder="Name your study group"
                    required
                    value={groupName}
                  />
                  <button className="community-button community-button-primary" disabled={busy}>Create</button>
                </form>
                <form className="community-inline-form community-join-form" onSubmit={handleJoinGroup}>
                  <input
                    aria-label="Invitation code"
                    autoCapitalize="none"
                    maxLength={32}
                    onChange={(event) => setInviteCode(event.target.value)}
                    placeholder="Invitation code"
                    required
                    value={inviteCode}
                  />
                  <button className="community-button community-button-secondary" disabled={busy}>Join group</button>
                </form>
                {groups.length ? groups.map((group) => (
                  <div className="community-group-row" key={group.id}>
                    <div><strong>{group.name}</strong><span>Invite code: <code>{group.invite_code}</code></span></div>
                    <button aria-label={`Copy invite code for ${group.name}`} className="community-icon-button" onClick={() => void copyInviteCode(group.invite_code)}><Copy size={16} /></button>
                  </div>
                )) : <p className="community-empty">Create a group or join with an invite code.</p>}
              </section>
            </div>

            <div className="community-grid community-share-grid">
              <section className="community-card">
                <div className="community-section-heading">
                  <FileText size={19} /><h2>Share a paper review</h2>
                </div>
                <p className="community-card-copy">
                  Share a marked-paper review from your account. Original exam PDFs are not kept by ExamDNA.
                </p>
                <form className="community-form" onSubmit={handleSharePaper}>
                  <label>
                    Marked paper
                    <select onChange={(event) => setSelectedPaperId(event.target.value)} required value={selectedPaperId}>
                      {accountPapers.length === 0 && <option value="">No saved papers found</option>}
                      {accountPapers.map((paper) => (
                        <option key={paper.id} value={paper.id}>{paper.moduleCode} · {paper.subject} · {paper.score}/100</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Share with
                    <select onChange={(event) => setShareTarget(event.target.value)} required value={shareTarget}>
                      <option value="">Choose friend or group</option>
                      {friends.map((friend) => {
                        const friendId = friend.sender_id === user.id ? friend.recipient_id : friend.sender_id;
                        return <option key={`friend-${friendId}`} value={`friend:${friendId}`}>{personName(friendId)}</option>;
                      })}
                      {groups.map((group) => <option key={`group-${group.id}`} value={`group:${group.id}`}>{group.name}</option>)}
                    </select>
                  </label>
                  <button className="community-button community-button-primary" disabled={busy || accountPapers.length === 0}>Share paper review</button>
                </form>
              </section>

              <section className="community-card">
                <div className="community-section-heading">
                  <Upload size={19} /><h2>Share a new PDF</h2>
                </div>
                <p className="community-card-copy">Upload a PDF (up to 10 MB) to private Supabase Storage and share access.</p>
                <form className="community-form" onSubmit={handleUploadFile}>
                  <label>
                    PDF file
                    <input accept="application/pdf,.pdf" onChange={(event) => setSharedFile(event.target.files?.[0] ?? null)} required type="file" />
                  </label>
                  <label>
                    Share with
                    <select onChange={(event) => setShareTarget(event.target.value)} required value={shareTarget}>
                      <option value="">Choose friend or group</option>
                      {friends.map((friend) => {
                        const friendId = friend.sender_id === user.id ? friend.recipient_id : friend.sender_id;
                        return <option key={`friend-${friendId}`} value={`friend:${friendId}`}>{personName(friendId)}</option>;
                      })}
                      {groups.map((group) => <option key={`group-${group.id}`} value={`group:${group.id}`}>{group.name}</option>)}
                    </select>
                  </label>
                  <button className="community-button community-button-primary" disabled={busy || !sharedFile}>
                    Upload and share
                  </button>
                </form>
              </section>
            </div>

            <section className="community-card community-shared-card">
              <div className="community-section-heading">
                <Download size={19} /><h2>Shared with you</h2>
              </div>
              {sharedFiles.length ? sharedFiles.map((file) => (
                <div className="community-list-row community-file-row" key={file.id}>
                  <div><strong>{file.original_name}</strong><span>From {personName(file.uploader_id)} · {file.group_id ? groups.find((group) => group.id === file.group_id)?.name ?? "Study group" : "Shared with you"}</span></div>
                  <button className="community-button community-button-secondary" disabled={busy} onClick={() => void downloadSharedFile(file)}><Download size={15} /> Download</button>
                </div>
              )) : <p className="community-empty">PDFs shared with you will appear here.</p>}
            </section>

            <section className="community-card community-shared-card">
              <div className="community-section-heading">
                <FileText size={19} /><h2>Shared paper reviews</h2>
              </div>
              {sharedPapers.length ? (
                <div className="shared-review-list">
                  {sharedPapers.map((paper) => {
                    const targetLabel = paper.group_id
                      ? groups.find((group) => group.id === paper.group_id)?.name ?? "Study group"
                      : paper.sender_id === user.id && paper.recipient_id
                        ? `Sent to ${personName(paper.recipient_id)}`
                        : "Shared with you";
                    return (
                      <SharedPaperReviewCard
                        key={paper.id}
                        paper={paper}
                        senderName={personName(paper.sender_id)}
                        senderAvatar={personAvatar(paper.sender_id)}
                        targetLabel={targetLabel}
                      />
                    );
                  })}
                </div>
              ) : (
                <p className="community-empty">Shared reviews will appear here.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
