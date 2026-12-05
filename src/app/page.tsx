"use client";

import Link from "next/link";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  ChevronDown,
  CircleHelp,
  FileText,
  Flame,
  House,
  Menu,
  Moon,
  Palette,
  Search,
  Send,
  SlidersHorizontal,
  Settings2,
  Sparkles,
  Sun,
  Trophy,
  UserRound,
  Upload,
  UsersRound,
  X,
} from "lucide-react";
import {
  useEffect,
  type CSSProperties,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import SupabaseAuthForm from "@/components/SupabaseAuthForm";

const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_PDF_SIZE_BYTES = 14 * 1024 * 1024;
const PAPER_HISTORY_STORAGE_KEY = "rankwise-marked-papers-v1";
const PAPER_HISTORY_MIGRATION_USER_KEY = `${PAPER_HISTORY_STORAGE_KEY}-migrated-user`;
const USER_PREFERENCES_STORAGE_KEY = "rankwise-preferences-v1";
const USER_PREFERENCES_CHANGE_EVENT = "rankwise-preferences-change";
const NUS_MODULE_CODE_PATTERN = /^[A-Z]{2,5}\d{4}[A-Z]?$/;

type UserPreferences = {
  theme: "light" | "dark";
  accent: string;
  density: "comfortable" | "compact";
  displayName: string;
};

type UserPreferencesSnapshot = {
  preferences: UserPreferences;
  notice: string;
};

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "light",
  accent: "#287a58",
  density: "comfortable",
  displayName: "NUS Student",
};

const DEFAULT_USER_PREFERENCES_SNAPSHOT: UserPreferencesSnapshot = {
  preferences: DEFAULT_PREFERENCES,
  notice: "",
};

const ACCENT_PRESETS = [
  { name: "NUS green", value: "#287a58" },
  { name: "Ocean blue", value: "#2563a6" },
  { name: "Indigo", value: "#5b55b7" },
  { name: "Berry", value: "#ad4965" },
  { name: "Amber", value: "#9b650b" },
];

type TutorResult = {
  status: "incorrect" | "correct" | "unclear";
  errorLocation: string;
  errorType: "conceptual" | "arithmetic" | "none" | "unclear";
  misconception: string;
  evidence: string;
  hint: string;
  confidence: "high" | "medium" | "low";
  score: number;
  scoreBreakdown: {
    accuracy: number;
    reasoning: number;
    clarity: number;
  };
  mistakes?: TutorMistake[];
  markSchemeUsed?: boolean;
};

type MasteryStatus = "mastered" | "revisit";

type TutorMistake = {
  errorLocation: string;
  errorType: "conceptual" | "arithmetic";
  skill?: string;
  misconception: string;
  evidence: string;
  solutionSteps?: string[];
  practiceQuestion?: string;
  practiceSolutionSteps?: string[];
  masteryStatus?: MasteryStatus;
  hint: string;
  confidence: "high" | "medium" | "low";
};

type MarkedPaper = {
  id: string;
  fileName: string;
  subject: string;
  moduleCode: string;
  markedAt: string;
  score: number;
  xpEarned: number;
  result: TutorResult;
  markSchemeFileName?: string;
};

let cachedUserPreferences: UserPreferencesSnapshot | undefined;
let cachedCurrentTime: number | undefined;

const leaderboard = [
  { name: "Olivia Chen", initials: "OC", points: 2_840, change: 2, color: "coral" },
  { name: "Noah Williams", initials: "NW", points: 2_610, change: 0, color: "blue" },
  { name: "Mia Patel", initials: "MP", points: 2_480, change: 1, color: "lavender" },
  { name: "Ethan Kim", initials: "EK", points: 2_205, change: -1, color: "yellow" },
  { name: "You", initials: "AJ", points: 0, change: 0, color: "green", current: true },
];

const monthlyLeaderboard = [
  { name: "Olivia Chen", initials: "OC", points: 11_840, change: 3, color: "coral" },
  { name: "Mia Patel", initials: "MP", points: 11_120, change: 2, color: "lavender" },
  { name: "Noah Williams", initials: "NW", points: 10_820, change: -1, color: "blue" },
  { name: "You", initials: "AJ", points: 0, change: 0, color: "green", current: true },
  { name: "Ethan Kim", initials: "EK", points: 9_640, change: -2, color: "yellow" },
];

function isTutorResult(value: unknown): value is TutorResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  const breakdown = result.scoreBreakdown;

  if (!breakdown || typeof breakdown !== "object") return false;

  const scores = breakdown as Record<string, unknown>;
  const accuracy = scores.accuracy;
  const reasoning = scores.reasoning;
  const clarity = scores.clarity;
  const mistakes = result.mistakes;

  return (
    ["incorrect", "correct", "unclear"].includes(String(result.status)) &&
    ["conceptual", "arithmetic", "none", "unclear"].includes(
      String(result.errorType),
    ) &&
    ["high", "medium", "low"].includes(String(result.confidence)) &&
    ["errorLocation", "misconception", "evidence", "hint"].every(
      (key) => typeof result[key] === "string",
    ) &&
    (mistakes === undefined ||
      (Array.isArray(mistakes) && mistakes.every(isTutorMistake))) &&
    (result.markSchemeUsed === undefined ||
      typeof result.markSchemeUsed === "boolean") &&
    typeof result.score === "number" &&
    Number.isInteger(result.score) &&
    result.score >= 0 &&
    result.score <= 100 &&
    typeof accuracy === "number" &&
    Number.isInteger(accuracy) &&
    accuracy >= 0 &&
    accuracy <= 60 &&
    typeof reasoning === "number" &&
    Number.isInteger(reasoning) &&
    reasoning >= 0 &&
    reasoning <= 25 &&
    typeof clarity === "number" &&
    Number.isInteger(clarity) &&
    clarity >= 0 &&
    clarity <= 15 &&
    accuracy + reasoning + clarity === result.score
  );
}

function isTutorMistake(value: unknown): value is TutorMistake {
  if (!value || typeof value !== "object") return false;
  const mistake = value as Record<string, unknown>;
  const solutionSteps = mistake.solutionSteps;
  const practiceSolutionSteps = mistake.practiceSolutionSteps;

  return (
    ["errorLocation", "misconception", "evidence", "hint"].every(
      (key) => typeof mistake[key] === "string",
    ) &&
    (solutionSteps === undefined ||
      (Array.isArray(solutionSteps) &&
        solutionSteps.every((step) => typeof step === "string"))) &&
    (mistake.skill === undefined || typeof mistake.skill === "string") &&
    (mistake.practiceQuestion === undefined ||
      typeof mistake.practiceQuestion === "string") &&
    (practiceSolutionSteps === undefined ||
      (Array.isArray(practiceSolutionSteps) &&
        practiceSolutionSteps.every((step) => typeof step === "string"))) &&
    (mistake.masteryStatus === undefined ||
      mistake.masteryStatus === "mastered" ||
      mistake.masteryStatus === "revisit") &&
    ["conceptual", "arithmetic"].includes(String(mistake.errorType)) &&
    ["high", "medium", "low"].includes(String(mistake.confidence))
  );
}

function isMarkedPaper(value: unknown): value is MarkedPaper {
  if (!value || typeof value !== "object") return false;
  const paper = value as Record<string, unknown>;

  return (
    typeof paper.id === "string" &&
    typeof paper.fileName === "string" &&
    (paper.markSchemeFileName === undefined ||
      typeof paper.markSchemeFileName === "string") &&
    typeof paper.subject === "string" &&
    typeof paper.moduleCode === "string" &&
    typeof paper.markedAt === "string" &&
    typeof paper.score === "number" &&
    Number.isInteger(paper.score) &&
    paper.score >= 0 &&
    paper.score <= 100 &&
    typeof paper.xpEarned === "number" &&
    paper.xpEarned === paper.score &&
    new Date(paper.markedAt).getTime() > 0 &&
    isTutorResult(paper.result) &&
    paper.result.score === paper.score
  );
}

function getUserPaperHistoryStorageKey(userId: string) {
  return `${PAPER_HISTORY_STORAGE_KEY}:${userId}`;
}

function readPaperHistory(storageKey: string) {
  try {
    const savedHistory = window.localStorage.getItem(storageKey);
    if (!savedHistory) return { papers: [] as MarkedPaper[], notice: "" };
    const parsedHistory: unknown = JSON.parse(savedHistory);
    if (!Array.isArray(parsedHistory)) {
      throw new Error("Saved paper history is not a list.");
    }

    const papers = parsedHistory.filter(isMarkedPaper);
    return {
      papers,
      notice:
        papers.length === parsedHistory.length
          ? ""
          : "Some saved history entries were invalid and have been omitted.",
    };
  } catch (cause) {
    return {
      papers: [],
      notice: `Saved paper history could not be read from this browser${
        cause instanceof Error ? `: ${cause.message}` : "."
      }`,
    };
  }
}

function mergePaperHistory(...histories: MarkedPaper[][]) {
  const uniquePapers = new Map<string, MarkedPaper>();
  for (const history of histories) {
    for (const paper of history) {
      if (!uniquePapers.has(paper.id)) uniquePapers.set(paper.id, paper);
    }
  }
  return [...uniquePapers.values()].sort(
    (left, right) =>
      new Date(right.markedAt).getTime() - new Date(left.markedAt).getTime(),
  );
}

function writePaperHistory(storageKey: string, papers: MarkedPaper[]) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(papers));
    return "";
  } catch (cause) {
    return cause instanceof Error
      ? cause.message
      : "Browser storage is not available.";
  }
}

function getUserPreferencesSnapshot(): UserPreferencesSnapshot {
  if (typeof window === "undefined") {
    return { preferences: DEFAULT_PREFERENCES, notice: "" };
  }
  if (cachedUserPreferences) return cachedUserPreferences;

  try {
    const savedPreferences = window.localStorage.getItem(
      USER_PREFERENCES_STORAGE_KEY,
    );
    if (!savedPreferences) {
      cachedUserPreferences = {
        preferences: DEFAULT_PREFERENCES,
        notice: "",
      };
      return cachedUserPreferences;
    }

    const parsed: unknown = JSON.parse(savedPreferences);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Saved appearance settings are invalid.");
    }

    const value = parsed as Record<string, unknown>;
    if (
      (value.theme !== "light" && value.theme !== "dark") ||
      typeof value.accent !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(value.accent) ||
      (value.density !== "comfortable" && value.density !== "compact") ||
      typeof value.displayName !== "string"
    ) {
      throw new Error("Saved appearance settings are invalid.");
    }

    cachedUserPreferences = {
      preferences: {
        theme: value.theme,
        accent: value.accent,
        density: value.density,
        displayName: value.displayName.slice(0, 40),
      },
      notice: "",
    };
  } catch {
    cachedUserPreferences = {
      preferences: DEFAULT_PREFERENCES,
      notice: "Saved preferences could not be read from this browser.",
    };
  }

  return cachedUserPreferences;
}

function getServerUserPreferencesSnapshot() {
  return DEFAULT_USER_PREFERENCES_SNAPSHOT;
}

function subscribeToUserPreferences(onChange: () => void) {
  function handleStorageChange(event: StorageEvent) {
    if (event.key && event.key !== USER_PREFERENCES_STORAGE_KEY) return;
    cachedUserPreferences = undefined;
    onChange();
  }

  window.addEventListener("storage", handleStorageChange);
  window.addEventListener(USER_PREFERENCES_CHANGE_EVENT, onChange);

  return () => {
    window.removeEventListener("storage", handleStorageChange);
    window.removeEventListener(USER_PREFERENCES_CHANGE_EVENT, onChange);
  };
}

function saveUserPreferences(updates: Partial<UserPreferences>) {
  const previous = getUserPreferencesSnapshot();
  const preferences = { ...previous.preferences, ...updates };
  let notice = "";

  try {
    window.localStorage.setItem(
      USER_PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences),
    );
  } catch {
    notice =
      "Preferences could not be saved in this browser; changes will reset when you leave.";
  }

  cachedUserPreferences = { preferences, notice };
  window.dispatchEvent(new Event(USER_PREFERENCES_CHANGE_EVENT));
}

function getCurrentTimeSnapshot() {
  if (typeof window === "undefined") return 0;
  cachedCurrentTime ??= Date.now();
  return cachedCurrentTime;
}

function getServerCurrentTimeSnapshot() {
  return 0;
}

function subscribeToCurrentTime(onChange: () => void) {
  function refreshCurrentTime() {
    cachedCurrentTime = Date.now();
    onChange();
  }

  window.addEventListener("focus", refreshCurrentTime);
  document.addEventListener("visibilitychange", refreshCurrentTime);

  return () => {
    window.removeEventListener("focus", refreshCurrentTime);
    document.removeEventListener("visibilitychange", refreshCurrentTime);
  };
}

function getPapersForRange(
  papers: MarkedPaper[],
  range: "This week" | "This month",
  currentTime: number,
) {
  const now = new Date(currentTime);
  const startOfWeek = new Date(now);
  startOfWeek.setHours(0, 0, 0, 0);
  startOfWeek.setDate(now.getDate() - ((now.getDay() + 6) % 7));

  return papers.filter((paper) => {
    const markedAt = new Date(paper.markedAt);
    if (Number.isNaN(markedAt.getTime())) return false;
    if (markedAt.getTime() > currentTime) return false;

    if (range === "This month") {
      return (
        markedAt.getFullYear() === now.getFullYear() &&
        markedAt.getMonth() === now.getMonth()
      );
    }

    return markedAt >= startOfWeek && markedAt <= now;
  });
}

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "N"
  );
}

function getErrorTypeLabel(errorType: TutorResult["errorType"]) {
  if (errorType === "conceptual") return "Conceptual error";
  if (errorType === "arithmetic") return "Arithmetic slip";
  if (errorType === "none") return "No error";
  return "Needs clarification";
}

function getPdfSelectionError(file: File, label: string) {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return `${label} must be a PDF file.`;
  }
  if (file.size === 0) return `The ${label.toLowerCase()} PDF is empty.`;
  if (file.size > MAX_PDF_SIZE_BYTES) {
    return `${label} must be 10 MB or smaller.`;
  }
  return "";
}

function getTutorMistakes(result: TutorResult): TutorMistake[] {
  if (result.mistakes) return result.mistakes;
  if (
    result.status !== "incorrect" ||
    (result.errorType !== "conceptual" && result.errorType !== "arithmetic")
  ) {
    return [];
  }

  return [
    {
      errorLocation: result.errorLocation,
      errorType: result.errorType,
      misconception: result.misconception,
      evidence: result.evidence,
      hint: result.hint,
      confidence: result.confidence,
    },
  ];
}

function getMasterySummary(papers: MarkedPaper[]) {
  const latestBySkill = new Map<
    string,
    { label: string; status?: MasteryStatus; attempts: number }
  >();

  for (const paper of papers) {
    for (const mistake of getTutorMistakes(paper.result)) {
      const label = mistake.skill?.trim();
      if (!label) continue;

      const key = label.toLocaleLowerCase().replace(/\s+/g, " ");
      const existing = latestBySkill.get(key);
      if (existing) {
        existing.attempts += 1;
      } else {
        latestBySkill.set(key, {
          label,
          status: mistake.masteryStatus,
          attempts: 1,
        });
      }
    }
  }

  const skills = [...latestBySkill.values()];
  const masteredCount = skills.filter(
    (skill) => skill.status === "mastered",
  ).length;
  const skillsToReview = skills.filter(
    (skill) => skill.status !== "mastered",
  );

  return {
    skillCount: skills.length,
    masteredCount,
    toReviewCount: skillsToReview.length,
    nextSkill: skillsToReview[0]?.label,
  };
}

function WorkedSolution({ steps }: { steps?: string[] }) {
  return (
    <section className="worked-solution" aria-label="Worked solution">
      <div className="solution-heading">
        <BookOpen size={15} />
        <strong>Worked solution</strong>
      </div>
      {steps?.length ? (
        <ol className="solution-steps">
          {steps.map((step, index) => (
            <li key={`${index}-${step}`}>{step}</li>
          ))}
        </ol>
      ) : (
        <p className="solution-unavailable">
          No worked solution was returned for this mistake.
        </p>
      )}
    </section>
  );
}

function MistakeCard({
  mistake,
  index,
  onMasteryChange,
}: {
  mistake: TutorMistake;
  index: number;
  onMasteryChange: (status: MasteryStatus) => void;
}) {
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [attempt, setAttempt] = useState("");
  const [practiceSolutionOpen, setPracticeSolutionOpen] = useState(false);
  const hasPractice =
    Boolean(mistake.practiceQuestion) &&
    Boolean(mistake.practiceSolutionSteps?.length);

  return (
    <article className="mistake-item">
      <div className="mistake-item-heading">
        <span className="mistake-index">
          Mistake {String(index + 1).padStart(2, "0")}
        </span>
        <span className={`error-type error-type-${mistake.errorType}`}>
          {getErrorTypeLabel(mistake.errorType)}
        </span>
        <span className="confidence-chip">{mistake.confidence} confidence</span>
      </div>
      <strong className="mistake-location">{mistake.errorLocation}</strong>
      <p className="mistake-copy">{mistake.misconception}</p>
      <p className="mistake-evidence">
        <strong>Evidence</strong>
        {mistake.evidence}
      </p>
      <WorkedSolution steps={mistake.solutionSteps} />
      {hasPractice ? (
        <section className="practice-challenge" aria-label="Personalized transfer practice">
          <div className="practice-challenge-heading">
            <div className="practice-skill">
              <span className="practice-eyebrow">PERSONALIZED TRANSFER DRILL</span>
              <strong>{mistake.skill ?? "Related skill"}</strong>
            </div>
            <button
              className="practice-open-button"
              type="button"
              aria-expanded={practiceOpen}
              onClick={() => setPracticeOpen((open) => !open)}
            >
              {practiceOpen ? "Close drill" : "Try a 2-minute drill"}
              <ArrowRight size={14} />
            </button>
          </div>
          {practiceOpen && (
            <div className="practice-challenge-body">
              <p className="practice-question">{mistake.practiceQuestion}</p>
              <label className="practice-answer-label">
                Write your working or answer
                <textarea
                  className="practice-answer-input"
                  rows={3}
                  value={attempt}
                  onChange={(event) => setAttempt(event.target.value)}
                  placeholder="Try it before revealing the worked answer…"
                />
              </label>
              <button
                className="practice-reveal-button"
                type="button"
                disabled={!attempt.trim() || practiceSolutionOpen}
                onClick={() => setPracticeSolutionOpen(true)}
              >
                {practiceSolutionOpen ? "Worked answer revealed" : "Compare with worked answer"}
              </button>
              {practiceSolutionOpen && (
                <div className="practice-answer">
                  <ol className="solution-steps">
                    {mistake.practiceSolutionSteps?.map((step, stepIndex) => (
                      <li key={`${stepIndex}-${step}`}>{step}</li>
                    ))}
                  </ol>
                  <div className="mastery-check">
                    <strong>How did it go?</strong>
                    <p>Your practice response is for reflection and isn’t automatically graded.</p>
                    <div className="mastery-actions">
                      <button
                        className={mistake.masteryStatus === "mastered" ? "mastery-selected" : ""}
                        type="button"
                        aria-pressed={mistake.masteryStatus === "mastered"}
                        onClick={() => onMasteryChange("mastered")}
                      >
                        I got it
                      </button>
                      <button
                        className={mistake.masteryStatus === "revisit" ? "mastery-selected" : ""}
                        type="button"
                        aria-pressed={mistake.masteryStatus === "revisit"}
                        onClick={() => onMasteryChange("revisit")}
                      >
                        Need more practice
                      </button>
                    </div>
                    {mistake.masteryStatus && (
                      <span className="mastery-saved-note" role="status">
                        {mistake.masteryStatus === "mastered"
                          ? "Added to your mastered skills."
                          : "Added to your revisit list."}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      ) : (
        <p className="practice-unavailable">
          No personalized drill was saved with this review.
        </p>
      )}
      <div className="hint-box">
        <Sparkles size={16} />
        <div><strong>Targeted hint</strong><p>{mistake.hint}</p></div>
      </div>
    </article>
  );
}

function PaperHistoryList({
  papers,
  defaultOpen = false,
  onMasteryChange,
}: {
  papers: MarkedPaper[];
  defaultOpen?: boolean;
  onMasteryChange: (
    paperId: string,
    mistakeIndex: number,
    status: MasteryStatus,
  ) => void;
}) {
  return (
    <div className="paper-history-list">
      {papers.map((paper) => {
        const mistakes = getTutorMistakes(paper.result);
        const firstMistake = mistakes[0];

        return (
        <details
          className="paper-history-entry"
          key={paper.id}
          open={defaultOpen}
        >
          <summary className="paper-history-summary">
            <span className="history-paper-copy">
              <strong>{paper.moduleCode} · {paper.subject}</strong>
              <span>
                {paper.fileName} ·{" "}
                {new Date(paper.markedAt).toLocaleDateString("en-SG", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </span>
              <span className="history-mistake-preview">
                {mistakes.length > 0
                  ? `${mistakes.length} ${mistakes.length === 1 ? "verified mistake" : "verified mistakes"} · ${firstMistake?.errorLocation ?? paper.result.errorLocation}`
                  : `${getErrorTypeLabel(paper.result.errorType)} · ${paper.result.errorLocation}`}
              </span>
              {paper.markSchemeFileName && (
                <span className="mark-scheme-note">
                  Marked with {paper.markSchemeFileName}
                </span>
              )}
            </span>
            <span className="history-score-copy">
              <strong>{paper.score}/100</strong>
              <span>+{paper.xpEarned} XP</span>
            </span>
          </summary>
          <div className="paper-history-details">
            {mistakes.length > 0 ? (
              mistakes.map((mistake, index) => (
                <MistakeCard
                  key={`${index}-${mistake.errorLocation}`}
                  mistake={mistake}
                  index={index}
                  onMasteryChange={(status) =>
                    onMasteryChange(paper.id, index, status)
                  }
                />
              ))
            ) : (
              <>
                <span className={`error-type error-type-${paper.result.errorType}`}>
                  {getErrorTypeLabel(paper.result.errorType)}
                </span>
                <strong className="mistake-location">{paper.result.errorLocation}</strong>
                <p><b>Misconception:</b> {paper.result.misconception}</p>
                <p><b>Evidence:</b> {paper.result.evidence}</p>
                <p><b>Hint:</b> {paper.result.hint}</p>
              </>
            )}
          </div>
        </details>
        );
      })}
    </div>
  );
}

export default function Home() {
  const supabase = getSupabaseBrowserClient();
  const [authStatus, setAuthStatus] = useState<
    "checking" | "signed-in" | "signed-out"
  >(supabase ? "checking" : "signed-in");
  const [authUserId, setAuthUserId] = useState<string | null>(
    supabase ? null : "local-guest",
  );
  const [subject, setSubject] = useState("");
  const [moduleCode, setModuleCode] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [markSchemeFile, setMarkSchemeFile] = useState<File | null>(null);
  const [result, setResult] = useState<TutorResult | null>(null);
  const [resultPaperId, setResultPaperId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [range, setRange] = useState<"This week" | "This month">("This week");
  const [activeNav, setActiveNav] = useState("Overview");
  const [showScoreInfo, setShowScoreInfo] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsReturnNav, setSettingsReturnNav] = useState("Overview");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNameError, setAccountNameError] = useState("");
  const [accountPaperHistory, setAccountPaperHistory] = useState<MarkedPaper[]>([]);
  const [accountHistoryNotice, setAccountHistoryNotice] = useState("");
  const [historyOwnerId, setHistoryOwnerId] = useState<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const markSchemeInputRef = useRef<HTMLInputElement>(null);
  const currentTime = useSyncExternalStore(
    subscribeToCurrentTime,
    getCurrentTimeSnapshot,
    getServerCurrentTimeSnapshot,
  );
  const preferencesSnapshot = useSyncExternalStore(
    subscribeToUserPreferences,
    getUserPreferencesSnapshot,
    getServerUserPreferencesSnapshot,
  );
  useEffect(() => {
    if (!supabase) return;

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthStatus(session ? "signed-in" : "signed-out");
      setAuthUserId(session?.user.id ?? null);
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      setAuthStatus(!sessionError && data.session ? "signed-in" : "signed-out");
      setAuthUserId(!sessionError ? data.session?.user.id ?? null : null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    function syncAccountName(user: User | null) {
      const metadataName = user?.user_metadata.display_name;
      const name =
        typeof metadataName === "string" ? metadataName.trim() : "";
      const emailName = user?.email?.split("@", 1)[0]?.trim() ?? "";
      setAccountName(name || emailName);
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      syncAccountName(session?.user ?? null);
      setAccountNameError("");
    });

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) {
        setAccountNameError(sessionError.message);
        return;
      }
      syncAccountName(data.session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!authUserId) return;

    const userStorageKey = getUserPaperHistoryStorageKey(authUserId);
    if (!supabase) {
      const localHistory = readPaperHistory(userStorageKey);
      const legacyHistory = readPaperHistory(PAPER_HISTORY_STORAGE_KEY);
      setAccountPaperHistory(
        mergePaperHistory(localHistory.papers, legacyHistory.papers),
      );
      setAccountHistoryNotice(
        [localHistory.notice, legacyHistory.notice].filter(Boolean).join(" "),
      );
      setHistoryOwnerId(authUserId);
      return;
    }

    let active = true;

    void (async () => {
      const localHistory = readPaperHistory(userStorageKey);
      let legacyHistory = { papers: [] as MarkedPaper[], notice: "" };
      let migrationOwner: string | null = null;
      let migrationStorageAvailable = true;

      try {
        migrationOwner = window.localStorage.getItem(
          PAPER_HISTORY_MIGRATION_USER_KEY,
        );
      } catch {
        migrationStorageAvailable = false;
      }

      const canMigrateLegacyHistory =
        migrationStorageAvailable &&
        (!migrationOwner || migrationOwner === authUserId);
      if (canMigrateLegacyHistory) {
        legacyHistory = readPaperHistory(PAPER_HISTORY_STORAGE_KEY);
      }

      const { data, error: loadError } = await supabase
        .from("marked_papers")
        .select("id,paper")
        .order("created_at", { ascending: false });

      if (!active) return;

      if (loadError) {
        const fallbackHistory = mergePaperHistory(
          localHistory.papers,
          legacyHistory.papers,
        );
        const schemaSetupRequired =
          loadError.code === "42P01" || loadError.code === "PGRST205";
        setAccountPaperHistory(fallbackHistory);
        setAccountHistoryNotice(
          `Could not load account history from Supabase: ${loadError.message}. ${
            schemaSetupRequired
              ? "Run the updated supabase/schema.sql in your Supabase SQL Editor."
              : "Check your Supabase connection and table permissions."
          } Any saved browser history remains available here.`,
        );
        setHistoryOwnerId(authUserId);
        return;
      }

      const cloudHistory: MarkedPaper[] = [];
      let invalidCloudEntry = false;
      for (const row of data ?? []) {
        if (isMarkedPaper(row.paper) && row.paper.id === row.id) {
          cloudHistory.push(row.paper);
        } else {
          invalidCloudEntry = true;
        }
      }

      const latestLocalHistory = readPaperHistory(userStorageKey);
      const localCandidates = mergePaperHistory(
        localHistory.papers,
        latestLocalHistory.papers,
        legacyHistory.papers,
      );
      const cloudIds = new Set(cloudHistory.map((paper) => paper.id));
      const historyToUpload = localCandidates.filter(
        (paper) => !cloudIds.has(paper.id),
      );
      let syncError = "";
      if (historyToUpload.length > 0) {
        const { error: uploadError } = await supabase
          .from("marked_papers")
          .upsert(
            historyToUpload.map((paper) => ({
              id: paper.id,
              user_id: authUserId,
              paper,
            })),
            { onConflict: "id" },
          );
        if (uploadError) syncError = uploadError.message;
      }

      if (!active) return;

      const mergedHistory = mergePaperHistory(
        cloudHistory,
        latestLocalHistory.papers,
        localHistory.papers,
        legacyHistory.papers,
      );
      const cacheError = writePaperHistory(userStorageKey, mergedHistory);
      if (canMigrateLegacyHistory && !syncError) {
        try {
          window.localStorage.setItem(
            PAPER_HISTORY_MIGRATION_USER_KEY,
            authUserId,
          );
          window.localStorage.removeItem(PAPER_HISTORY_STORAGE_KEY);
        } catch {
          syncError =
            "The browser could not finish marking the legacy history as migrated.";
        }
      }

      setAccountPaperHistory((current) =>
        mergePaperHistory(cloudHistory, current, mergedHistory),
      );
      setAccountHistoryNotice(
        [
          invalidCloudEntry
            ? "Some invalid account history entries were omitted."
            : "",
          localHistory.notice,
          latestLocalHistory.notice,
          legacyHistory.notice,
          syncError
            ? `Some history could not be synced to Supabase: ${syncError}. It remains saved in this browser.`
            : "",
          cacheError
            ? `The browser could not cache this history: ${cacheError}.`
            : "",
          !migrationStorageAvailable
            ? "The browser could not read its history migration status."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      setHistoryOwnerId(authUserId);
    })().catch((cause: unknown) => {
      if (!active) return;
      const localHistory = readPaperHistory(userStorageKey);
      setAccountPaperHistory(localHistory.papers);
      setAccountHistoryNotice(
        `Could not load account history: ${
          cause instanceof Error ? cause.message : "Unexpected error."
        }`,
      );
      setHistoryOwnerId(authUserId);
    });

    return () => {
      active = false;
    };
  }, [authUserId, supabase]);

  const paperHistory =
    historyOwnerId === authUserId ? accountPaperHistory : [];
  const historyNotice =
    historyOwnerId === authUserId ? accountHistoryNotice : "";
  const historyLoading = Boolean(authUserId && historyOwnerId !== authUserId);

  async function persistPaperHistory(paper: MarkedPaper, userId: string) {
    const storageKey = getUserPaperHistoryStorageKey(userId);
    const localHistory = readPaperHistory(storageKey);
    const updatedHistory = mergePaperHistory(
      [paper],
      paperHistory,
      localHistory.papers,
    );
    setAccountPaperHistory((current) => mergePaperHistory([paper], current));
    const localStorageError = writePaperHistory(
      storageKey,
      updatedHistory,
    );

    if (!supabase) {
      setAccountHistoryNotice(
        localStorageError
          ? `Review completed, but the browser could not save history: ${localStorageError}`
          : "",
      );
      return;
    }

    try {
      const { error: saveError } = await supabase
        .from("marked_papers")
        .upsert(
          { id: paper.id, user_id: userId, paper },
          { onConflict: "id" },
        );
      if (saveError) throw saveError;

      setAccountHistoryNotice(
        localStorageError
          ? `History is saved to your account, but the browser cache could not be updated: ${localStorageError}`
          : "",
      );
    } catch (cause) {
      setAccountHistoryNotice(
        `Review completed. It is saved in this browser, but could not sync to your Supabase account${
          cause instanceof Error ? `: ${cause.message}` : "."
        }`,
      );
    }
  }

  function updateMarkedPaperMistake(
    paperId: string,
    mistakeIndex: number,
    masteryStatus: MasteryStatus,
  ) {
    const paper = paperHistory.find((entry) => entry.id === paperId);
    if (!paper || !authUserId) return;
    const mistakes = getTutorMistakes(paper.result);
    if (!mistakes[mistakeIndex]) return;

    const updatedPaper: MarkedPaper = {
      ...paper,
      result: {
        ...paper.result,
        mistakes: mistakes.map((mistake, index) =>
          index === mistakeIndex ? { ...mistake, masteryStatus } : mistake,
        ),
      },
    };
    void persistPaperHistory(updatedPaper, authUserId);
  }

  const preferences = preferencesSnapshot.preferences;
  const displayName =
    accountName || preferences.displayName.trim() || "NUS Student";
  const profileInitials = getInitials(displayName);
  const searchTerm = searchQuery.trim().toLowerCase();
  const matchingPapers = paperHistory.filter(
    (paper) =>
      !searchTerm ||
      [
        paper.moduleCode,
        paper.subject,
        paper.fileName,
        paper.markSchemeFileName ?? "",
        paper.result.errorLocation,
        paper.result.misconception,
        paper.result.evidence,
        ...getTutorMistakes(paper.result).flatMap((mistake) => [
          mistake.errorLocation,
          mistake.misconception,
          mistake.evidence,
        ]),
      ].some((value) => value.toLowerCase().includes(searchTerm)),
  );
  const searchResults = matchingPapers.slice(0, 6);
  const recentPapers = paperHistory.slice(0, 3);

  function openSettings() {
    setSettingsReturnNav(activeNav);
    setActiveNav("Settings");
    setSettingsOpen(true);
    setMobileNavOpen(false);
    setSearchOpen(false);
    setNotificationOpen(false);
  }

  function closeSettings() {
    setSettingsOpen(false);
    setActiveNav(settingsReturnNav);
  }

  function navigateTo(name: "Overview" | "My practice" | "Leaderboard") {
    setActiveNav(name);
    setMobileNavOpen(false);
    setSearchOpen(false);
    setNotificationOpen(false);

    if (name === "Leaderboard") {
      requestAnimationFrame(() => {
        document
          .getElementById("leaderboard")
          ?.scrollIntoView({ behavior: "smooth" });
      });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function openPaperHistory() {
    navigateTo("My practice");
  }

  function selectPdf(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    const selectionError = getPdfSelectionError(file, "Student script");
    if (selectionError) {
      setError(selectionError);
      event.currentTarget.value = "";
      return;
    }

    setPdfFile(file);
    setError("");
    setResult(null);
    setResultPaperId(null);
  }

  function selectMarkScheme(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    const selectionError = getPdfSelectionError(file, "Marking scheme");
    if (selectionError) {
      setError(selectionError);
      event.currentTarget.value = "";
      return;
    }

    setMarkSchemeFile(file);
    setError("");
    setResult(null);
    setResultPaperId(null);
  }

  function removePdf() {
    setPdfFile(null);
    setError("");
    setResult(null);
    setResultPaperId(null);
    if (pdfInputRef.current) pdfInputRef.current.value = "";
  }

  function removeMarkScheme() {
    setMarkSchemeFile(null);
    setError("");
    setResult(null);
    setResultPaperId(null);
    if (markSchemeInputRef.current) markSchemeInputRef.current.value = "";
  }

  async function reviewWorking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    setResultPaperId(null);

    const normalizedModuleCode = moduleCode.trim().toUpperCase();
    if (!subject.trim() || !normalizedModuleCode) {
      setError("Enter the subject and NUS module code before submitting for marking.");
      return;
    }

    if (!NUS_MODULE_CODE_PATTERN.test(normalizedModuleCode)) {
      setError("Enter an NUSMods module code, such as CS1010S or MA1521.");
      return;
    }

    if (!pdfFile) {
      setError("Upload your script as a PDF before requesting a mark.");
      return;
    }

    if (
      pdfFile.size + (markSchemeFile?.size ?? 0) >
      MAX_TOTAL_PDF_SIZE_BYTES
    ) {
      setError("The student script and marking scheme must total 14 MB or less.");
      return;
    }

    setIsAnalyzing(true);

    try {
      const formData = new FormData();
      formData.set("subject", subject.trim());
      formData.set("moduleCode", normalizedModuleCode);
      formData.set("pdf", pdfFile, pdfFile.name);
      if (markSchemeFile) {
        formData.set("markScheme", markSchemeFile, markSchemeFile.name);
      }

      const headers: Record<string, string> = {};
      let activeUserId = authUserId ?? "local-guest";
      if (supabase) {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) throw new Error("Sign in before requesting a tutor review.");
        headers.Authorization = `Bearer ${session.access_token}`;
        activeUserId = session.user.id;
      }

      const response = await fetch("/api/analyze", {
        method: "POST",
        headers,
        body: formData,
      });
      const responseBody = await response.text();
      let data: TutorResult | { error: string };
      try {
        data = JSON.parse(responseBody) as TutorResult | { error: string };
      } catch {
        throw new Error(
          `The tutor server returned an unexpected response (HTTP ${response.status}). Check the Vercel function logs and try again.`,
        );
      }

      if (!response.ok || "error" in data) {
        throw new Error(
          "error" in data ? data.error : "The review could not be completed.",
        );
      }

      const markedAt = new Date().toISOString();
      const paperId = crypto.randomUUID();
      const markedPaper: MarkedPaper = {
        id: paperId,
        fileName: pdfFile.name,
        subject: subject.trim(),
        moduleCode: normalizedModuleCode,
        markedAt,
        score: data.score,
        xpEarned: data.score,
        result: data,
        ...(markSchemeFile
          ? { markSchemeFileName: markSchemeFile.name }
          : {}),
      };

      setResult(data);
      setResultPaperId(paperId);
      void persistPaperHistory(markedPaper, activeUserId);
    } catch (reviewError) {
      setError(
        reviewError instanceof Error
          ? reviewError.message
          : "The review could not be completed. Please try again.",
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  const totalXp = paperHistory.reduce((total, paper) => total + paper.xpEarned, 0);
  const resultMistakes = result ? getTutorMistakes(result) : [];
  const masterySummary = getMasterySummary(paperHistory);
  const weekPapers = getPapersForRange(paperHistory, "This week", currentTime);
  const monthPapers = getPapersForRange(paperHistory, "This month", currentTime);
  const periodPapers = range === "This week" ? weekPapers : monthPapers;
  const periodXp = periodPapers.reduce((total, paper) => total + paper.xpEarned, 0);
  const formattedToday = currentTime
    ? new Intl.DateTimeFormat("en-SG", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(new Date(currentTime))
    : "";
  const averageScore = paperHistory.length
    ? Math.round(
        paperHistory.reduce((total, paper) => total + paper.score, 0) /
          paperHistory.length,
      )
    : null;
  const weeklyGoalProgress = Math.min(weekPapers.length, 5);
  const modulesPracticed = new Set(
    paperHistory.map((paper) => paper.moduleCode),
  ).size;
  const displayedLeaderboard = (range === "This week" ? leaderboard : monthlyLeaderboard)
    .map((student) =>
      student.current ? { ...student, points: periodXp } : student,
    )
    .sort((left, right) => right.points - left.points);
  const currentRank =
    displayedLeaderboard.findIndex((student) => student.current) + 1;

  function updateCurrentMistakeMastery(
    mistakeIndex: number,
    status: MasteryStatus,
  ) {
    setResult((current) =>
      current
        ? {
            ...current,
            mistakes: getTutorMistakes(current).map((mistake, index) =>
              index === mistakeIndex
                ? { ...mistake, masteryStatus: status }
                : mistake,
            ),
          }
        : current,
    );
    if (resultPaperId) {
      updateMarkedPaperMistake(resultPaperId, mistakeIndex, status);
    }
  }

  const navigation = [
    { name: "Overview", icon: House },
    { name: "My practice", icon: BookOpen },
    { name: "Leaderboard", icon: Trophy },
  ] as const;

  if (authStatus !== "signed-in") {
    return (
      <main className="community-page">
        <div className="community-container">
          <section className="community-intro">
            <span className="community-icon">
              <BookOpen size={23} />
            </span>
            <div>
              <div className="community-eyebrow">EXAMDNA</div>
              <h1>Your study workspace.</h1>
              <p>Sign in to mark papers and continue learning.</p>
            </div>
          </section>
          {authStatus === "checking" ? (
            <div className="community-card community-loading" role="status">
              Checking your sign-in…
            </div>
          ) : supabase ? (
            <SupabaseAuthForm redirectTo="/" />
          ) : (
            <section className="community-card community-setup">
              <h2>Connect your Supabase project</h2>
              <p>
                Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to the app
                environment, then restart or redeploy it.
              </p>
            </section>
          )}
        </div>
      </main>
    );
  }

  return (
    <div
      className="app-shell"
      data-theme={preferences.theme}
      data-density={preferences.density}
      style={{ "--accent-color": preferences.accent } as CSSProperties}
    >
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <a className="brand" href="#" aria-label="ExamDNA home">
          <span className="brand-mark">
            <BookOpen size={19} strokeWidth={2.2} />
          </span>
          <span>ExamDNA</span>
          <span className="brand-dot">.</span>
        </a>

        <div className="sidebar-label">Workspace</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.map(({ name, icon: Icon }) => (
            <button
              className={`nav-item ${activeNav === name ? "nav-active" : ""}`}
              key={name}
              onClick={() => navigateTo(name)}
            >
              <Icon size={18} />
              <span>{name}</span>
              {name === "My practice" && <span className="nav-count">{paperHistory.length}</span>}
            </button>
          ))}
        </nav>
        <Link className="nav-item community-nav-link" href="/community">
          <UsersRound size={18} />
          <span>Study community</span>
        </Link>

        <div className="sidebar-label sidebar-label-lower">Your progress</div>
        <div className="sidebar-progress">
          <div className="sidebar-progress-top">
            <span className="progress-icon">
              <Sparkles size={15} />
            </span>
            <span>Weekly paper goal</span>
            <strong>{weeklyGoalProgress}/5</strong>
          </div>
          <div className="mini-progress">
            <span style={{ width: `${(weeklyGoalProgress / 5) * 100}%` }} />
          </div>
          <p>
            {weeklyGoalProgress === 5
              ? "Weekly paper goal complete. Nice work!"
              : `${5 - weeklyGoalProgress} more ${5 - weeklyGoalProgress === 1 ? "paper" : "papers"} to hit your goal.`}
          </p>
        </div>

        <div className="sidebar-spacer" />
        <button className="nav-item settings-link" onClick={openSettings}>
          <Settings2 size={18} />
          <span>Settings</span>
        </button>
        <button className="sidebar-profile" onClick={openSettings}>
          <span className="avatar avatar-green">{profileInitials}</span>
          <div className="profile-copy">
            <strong>{displayName}</strong>
            <span>{accountName ? "Supabase account" : "NUS student profile"}</span>
          </div>
          <ChevronDown size={16} className="profile-chevron" />
        </button>
      </aside>

      {mobileNavOpen && (
        <button
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={19} />
          </button>
          <div className="breadcrumbs">
            <span>Workspace</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{activeNav}</strong>
          </div>
          <div className="topbar-actions">
            <span className="today-date">{formattedToday}</span>
            <button
              className="icon-button search-button"
              aria-label="Search marked papers"
              aria-expanded={searchOpen}
              onClick={() => {
                setSearchOpen((open) => !open);
                setNotificationOpen(false);
              }}
            >
              <Search size={18} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="Recent activity"
              aria-expanded={notificationOpen}
              onClick={() => {
                setNotificationOpen((open) => !open);
                setSearchOpen(false);
              }}
            >
              <Bell size={18} />
              {paperHistory.length > 0 && <span />}
            </button>
            <button
              className="avatar avatar-small avatar-green profile-avatar-button"
              onClick={openSettings}
              aria-label="Open profile and appearance settings"
            >
              {profileInitials}
            </button>
          </div>
          {searchOpen && (
            <section className="topbar-popover search-popover" aria-label="Search marked papers">
              <div className="popover-heading">
                <div>
                  <span className="section-kicker">YOUR PRACTICE</span>
                  <strong>Search marked papers</strong>
                </div>
                <button
                  className="popover-close"
                  aria-label="Close search"
                  onClick={() => setSearchOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <input
                className="popover-search-input"
                type="search"
                placeholder="Module, subject, filename, or mistake"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                autoFocus
              />
              <div className="popover-results">
                {searchResults.length ? (
                  searchResults.map((paper) => (
                    <button
                      className="popover-result"
                      key={paper.id}
                      onClick={openPaperHistory}
                    >
                      <span>
                        <strong>{paper.moduleCode} · {paper.subject}</strong>
                        <small>{paper.result.errorLocation}</small>
                      </span>
                      <b>{paper.score}/100</b>
                    </button>
                  ))
                ) : (
                  <p className="popover-empty">
                    {paperHistory.length
                      ? "No marked papers match that search."
                      : "Your marked papers will be searchable here."}
                  </p>
                )}
              </div>
            </section>
          )}
          {notificationOpen && (
            <section className="topbar-popover notification-popover" aria-label="Recent activity">
              <div className="popover-heading">
                <div>
                  <span className="section-kicker">ACTIVITY</span>
                  <strong>Recent reviews</strong>
                </div>
                <button
                  className="popover-close"
                  aria-label="Close recent activity"
                  onClick={() => setNotificationOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              {paperHistory[0] ? (
                <div className="activity-item">
                  <span className="activity-icon"><Sparkles size={16} /></span>
                  <div>
                    <strong>{paperHistory[0].moduleCode} marked</strong>
                    <span>{paperHistory[0].score}/100 · +{paperHistory[0].xpEarned} XP</span>
                  </div>
                </div>
              ) : (
                <p className="popover-empty">No recent reviews yet. Mark a paper to see your activity here.</p>
              )}
              <button className="popover-action" onClick={openPaperHistory}>
                View paper history <ArrowRight size={14} />
              </button>
            </section>
          )}
        </header>

        <div className="page-content">
          {activeNav === "My practice" ? (
            <section className="practice-archive">
              <section className="welcome-row archive-welcome">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-dot" />
                    YOUR NUS PRACTICE
                  </div>
                  <h1>Your paper <span>archive.</span></h1>
                  <p className="welcome-copy">
                  Review scores, mistakes, and hints from every script marked in your account.
                  </p>
                </div>
                <button
                  className="help-button"
                  onClick={() => navigateTo("Overview")}
                >
                  <Upload size={16} />
                  Mark another paper
                </button>
              </section>

              <section className="stat-grid archive-stats" aria-label="Practice summary">
                <article className="stat-card">
                  <div className="stat-top">
                    <span className="stat-icon mint-icon"><FileText size={17} /></span>
                    <span className="stat-trend">Your archive</span>
                  </div>
                  <div className="stat-number">{paperHistory.length}</div>
                  <div className="stat-label">Marked papers</div>
                  <div className="stat-foot">{modulesPracticed} NUS modules practiced</div>
                </article>
                <article className="stat-card">
                  <div className="stat-top">
                    <span className="stat-icon peach-icon"><Sparkles size={17} /></span>
                    <span className="stat-trend">Earned from papers</span>
                  </div>
                  <div className="stat-number">{totalXp.toLocaleString()} <span>XP</span></div>
                  <div className="stat-label">Total XP</div>
                  <div className="stat-foot">1 score point earns 1 XP</div>
                </article>
                <article className="stat-card">
                  <div className="stat-top">
                    <span className="stat-icon lilac-icon"><BookOpen size={17} /></span>
                    <span className="stat-trend">All papers</span>
                  </div>
                  <div className="stat-number">
                    {averageScore ?? "—"} {averageScore !== null && <span>/100</span>}
                  </div>
                  <div className="stat-label">Average score</div>
                  <div className="stat-foot">Across all marked papers</div>
                </article>
              </section>

              <section className="paper-history-card archive-history-card">
                <div className="paper-history-heading archive-history-heading">
                  <div>
                    <div className="section-kicker">REVIEW YOUR WORK</div>
                    <h2>All marked papers</h2>
                  </div>
                  <div className="archive-history-actions">
                    <label className="archive-search-wrap">
                      <Search size={15} />
                      <input
                        className="archive-search"
                        type="search"
                        aria-label="Filter marked papers"
                        placeholder="Filter papers"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                      />
                    </label>
                    <span className="paper-history-count">
                      {matchingPapers.length} of {paperHistory.length}
                    </span>
                  </div>
                </div>
                <p className="history-storage-note">
                  Scores and feedback sync to your Supabase account. Uploaded PDF files are not kept.
                </p>
                {historyNotice && (
                  <div className="history-notice" role="status">{historyNotice}</div>
                )}
                {historyLoading ? (
                  <p className="history-empty">Loading your account history…</p>
                ) : paperHistory.length === 0 ? (
                  <div className="archive-empty">
                    <FileText size={22} />
                    <strong>No marked papers yet</strong>
                    <p>Your reviewed scripts, scores, and mistake notes will appear here.</p>
                    <button className="archive-empty-action" onClick={() => navigateTo("Overview")}>
                      Upload a paper <ArrowRight size={14} />
                    </button>
                  </div>
                ) : matchingPapers.length === 0 ? (
                  <p className="history-empty">No marked papers match “{searchTerm}”.</p>
                ) : (
                  <PaperHistoryList
                    papers={matchingPapers}
                    defaultOpen
                    onMasteryChange={updateMarkedPaperMistake}
                  />
                )}
              </section>
            </section>
          ) : (
            <>
          <section className="welcome-row">
            <div>
              <div className="eyebrow">
                <span className="eyebrow-dot" />
                YOUR NUS LEARNING SPACE
              </div>
              <h1>Small steps, <span>big progress.</span></h1>
              <p className="welcome-copy">
                Your NUS modules, your practice, and a clearer view of your progress.
              </p>
            </div>
            <button
              className="help-button"
              onClick={() => document.getElementById("tutor")?.scrollIntoView({ behavior: "smooth" })}
            >
              <CircleHelp size={17} />
              How scoring works
            </button>
          </section>

          <section className="stat-grid" aria-label="Your learning stats">
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-icon mint-icon"><Sparkles size={17} /></span>
                <span className="stat-trend">From marked papers</span>
              </div>
              <div className="stat-number">{totalXp.toLocaleString()} <span>XP</span></div>
              <div className="stat-label">Total points earned</div>
              <div className="stat-foot">
                <span className="tiny-green-dot" />
                {paperHistory.length} marked {paperHistory.length === 1 ? "paper" : "papers"}
              </div>
            </article>
            <article className="stat-card">
              <div className="stat-top">
                <span className="stat-icon peach-icon"><Flame size={17} /></span>
                <span className="stat-trend">Your archive</span>
              </div>
              <div className="stat-number">{paperHistory.length}</div>
              <div className="stat-label">Marked papers</div>
              <div className="stat-foot">{modulesPracticed} NUS modules practiced</div>
            </article>
            <article className="stat-card average-stat">
              <div className="stat-top">
                <span className="stat-icon lilac-icon"><BookOpen size={17} /></span>
                <span className="stat-trend">All papers</span>
              </div>
              <div className="stat-number">
                {averageScore ?? "—"} {averageScore !== null && <span>/100</span>}
              </div>
              <div className="stat-label">Average paper score</div>
              <div className="stat-foot">{monthPapers.length} marked this month</div>
            </article>
          </section>

          <section className="mastery-feature-card" aria-label="Mistake-to-Mastery progress">
            <div className="mastery-feature-mark"><Sparkles size={20} /></div>
            <div className="mastery-feature-copy">
              <span className="mastery-feature-eyebrow">MISTAKE-TO-MASTERY</span>
              <h2>
                {masterySummary.skillCount === 0
                  ? "Turn each mistake into a mastered skill"
                  : masterySummary.toReviewCount === 0
                    ? "You’re on top of every tracked skill"
                    : `${masterySummary.toReviewCount} skill${masterySummary.toReviewCount === 1 ? "" : "s"} ready for a quick drill`}
              </h2>
              <p>
                {masterySummary.skillCount > 0
                  ? masterySummary.toReviewCount > 0
                    ? `Next up: ${masterySummary.nextSkill}. Work on a personalized transfer question, then track how it went.`
                    : "Great progress. Your next marked paper will add a new challenge to your learning history."
                  : paperHistory.length > 0
                    ? "New reviews unlock personalized transfer drills from your verified mistakes. Older papers remain in your archive."
                    : "Your first marked paper unlocks personalized transfer drills—not just a score, but practice built from your own mistakes."}
              </p>
            </div>
            <div className="mastery-feature-counts" aria-label="Skill mastery totals">
              <span><strong>{masterySummary.masteredCount}</strong> mastered</span>
              <span><strong>{masterySummary.toReviewCount}</strong> to revisit</span>
            </div>
            <button
              className="mastery-feature-action"
              type="button"
              onClick={() =>
                masterySummary.skillCount > 0
                  ? navigateTo("My practice")
                  : document.getElementById("tutor")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              {masterySummary.skillCount > 0
                ? "Review your drills"
                : paperHistory.length > 0
                  ? "Mark another paper"
                  : "Start with a paper"}
              <ArrowRight size={15} />
            </button>
          </section>

          <div className="content-grid">
            <div className="primary-column">
              <section className="tutor-card" id="tutor">
                <div className="section-heading tutor-heading">
                  <div>
                    <div className="section-kicker"><span className="sparkle-kicker"><Sparkles size={13} /></span> PRACTICE STUDIO</div>
                    <h2>Upload your script</h2>
                    <p>Get a score and targeted mistake feedback for your NUS module.</p>
                  </div>
                  <div className="difficulty-pill"><span /> PDF marking · /100</div>
                </div>

                <form className="tutor-form" onSubmit={reviewWorking}>
                  <div className="module-fields">
                    <div className="module-field">
                      <label className="field-label" htmlFor="subject">
                        SUBJECT <span className="required-label">required</span>
                      </label>
                      <input
                        id="subject"
                        className="scheme-input metadata-input"
                        type="text"
                        value={subject}
                        onChange={(event) => setSubject(event.target.value)}
                        maxLength={120}
                        placeholder="e.g. Data Structures"
                        autoComplete="off"
                        required
                      />
                    </div>
                    <div className="module-field">
                      <label className="field-label" htmlFor="module-code">
                        MODULE CODE <span className="required-label">required</span>
                      </label>
                      <input
                        id="module-code"
                        className="scheme-input metadata-input"
                        type="text"
                        value={moduleCode}
                        onChange={(event) => setModuleCode(event.target.value.toUpperCase())}
                        maxLength={120}
                        placeholder="e.g. CS1010S"
                        pattern="[A-Za-z]{2,5}[0-9]{4}[A-Za-z]?"
                        title="Use an NUSMods module code, such as CS1010S or MA1521."
                        autoComplete="off"
                        required
                      />
                      <span className="module-code-help">
                        Use the module code listed in{" "}
                        <a href="https://nusmods.com/" target="_blank" rel="noreferrer">
                          NUSMods
                        </a>
                        .
                      </span>
                    </div>
                  </div>

                  <div className="upload-section">
                    <div className="upload-heading">
                      <label className="field-label" htmlFor="student-pdf">
                        STUDENT WORK PDF
                      </label>
                      <span className="required-label">required · up to 10 MB</span>
                    </div>
                    <input
                      ref={pdfInputRef}
                      className="upload-input"
                      id="student-pdf"
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={selectPdf}
                      aria-describedby="pdf-help"
                    />
                    {pdfFile ? (
                      <div className="uploaded-file">
                        <span className="uploaded-file-icon"><FileText size={17} /></span>
                        <span className="uploaded-file-copy">
                          <strong>{pdfFile.name}</strong>
                          <span>{(pdfFile.size / (1024 * 1024)).toFixed(1)} MB · Ready to mark</span>
                        </span>
                        <label className="replace-file-button" htmlFor="student-pdf">
                          Replace
                        </label>
                        <button
                          className="remove-file-button"
                          type="button"
                          onClick={removePdf}
                          aria-label={`Remove ${pdfFile.name}`}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <label className="upload-prompt" htmlFor="student-pdf">
                        <span className="upload-icon"><Upload size={17} /></span>
                        <span className="upload-prompt-copy">
                          <strong>Choose a PDF to mark</strong>
                          <span>Include the questions and your working</span>
                        </span>
                        <span className="upload-size">PDF</span>
                      </label>
                    )}
                    <p className="upload-help" id="pdf-help">
                      Upload the full script with all questions and your working.
                    </p>
                  </div>

                  <div className="upload-section">
                    <div className="upload-heading">
                      <label className="field-label" htmlFor="mark-scheme-pdf">
                        MARKING SCHEME PDF
                      </label>
                      <span className="required-label">optional · up to 10 MB</span>
                    </div>
                    <input
                      ref={markSchemeInputRef}
                      className="upload-input"
                      id="mark-scheme-pdf"
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={selectMarkScheme}
                      aria-describedby="mark-scheme-help"
                    />
                    {markSchemeFile ? (
                      <div className="uploaded-file">
                        <span className="uploaded-file-icon"><FileText size={17} /></span>
                        <span className="uploaded-file-copy">
                          <strong>{markSchemeFile.name}</strong>
                          <span>{(markSchemeFile.size / (1024 * 1024)).toFixed(1)} MB · Scheme ready</span>
                        </span>
                        <label className="replace-file-button" htmlFor="mark-scheme-pdf">
                          Replace
                        </label>
                        <button
                          className="remove-file-button"
                          type="button"
                          onClick={removeMarkScheme}
                          aria-label={`Remove ${markSchemeFile.name}`}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <label className="upload-prompt" htmlFor="mark-scheme-pdf">
                        <span className="upload-icon"><Upload size={17} /></span>
                        <span className="upload-prompt-copy">
                          <strong>Add an official marking scheme</strong>
                          <span>Its marks and partial-credit rules guide the score</span>
                        </span>
                        <span className="upload-size">Optional</span>
                      </label>
                    )}
                    <p className="upload-help" id="mark-scheme-help">
                      Each PDF may be up to 10 MB; the two PDFs together must be 14 MB or less.
                    </p>
                  </div>

                  {error && (
                    <div className="form-error" role="alert">
                      <X size={15} />
                      {error}
                    </div>
                  )}

                  <div className="form-footer">
                    <span className="privacy-note">
                      <span className="privacy-dot" />
                      {markSchemeFile
                        ? "Both PDFs are sent to Google AI; review details sync to your account"
                        : "PDF sent to Google AI; review history syncs to your account"}
                    </span>
                    <button
                      className="review-button"
                      type="submit"
                      disabled={isAnalyzing || historyLoading}
                    >
                      {isAnalyzing ? (
                        <>
                          <span className="button-spinner" />
                          Reviewing…
                        </>
                      ) : (
                        <>
                          Mark my PDF
                          <Send size={15} />
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {result && (
                  <section className={`result-card result-${result.status}`} aria-live="polite">
                    <div className="result-summary-row">
                      <div className="result-summary-copy">
                        <div className="result-eyebrow">YOUR SCRIPT RESULT</div>
                        <h3>
                          {result.status === "correct"
                            ? "No mistakes found"
                            : result.status === "unclear"
                              ? "Needs clarification"
                              : resultMistakes.length > 1
                                ? `${resultMistakes.length} mistakes found`
                                : "Mistake found"}
                        </h3>
                        <span>
                          {result.status === "unclear"
                            ? "Check the note below and upload a clearer or more complete script."
                            : result.markSchemeUsed
                              ? "The score follows the uploaded marking scheme and its partial-credit rules."
                              : "The score is based on the work shown in your PDF."}
                        </span>
                      </div>
                      <div
                        className="result-total-score"
                        aria-label={`Score ${result.score} out of 100`}
                      >
                        <strong>{result.score}</strong>
                        <span>/100</span>
                      </div>
                    </div>
                    <div className="result-meta-row">
                      <span className="confidence-chip">{result.confidence} confidence</span>
                      <span className="score-parts">
                        Accuracy {result.scoreBreakdown.accuracy} · Reasoning {result.scoreBreakdown.reasoning} · Clarity {result.scoreBreakdown.clarity}
                      </span>
                    </div>
                    <div className="earned-xp">
                      <Sparkles size={14} />
                      <strong>+{result.score} XP earned</strong>
                      <span>1 score point = 1 XP</span>
                    </div>
                    <div className="mistake-panel">
                      <div className="mistake-panel-heading">
                        <span className="detail-label">
                          {result.status === "correct"
                            ? "ERROR CHECK"
                            : result.status === "unclear"
                              ? "REVIEW NEEDED"
                              : resultMistakes.length === 1
                                ? "VERIFIED MISTAKE"
                                : "VERIFIED MISTAKES"}
                        </span>
                        {resultMistakes.length > 0 ? (
                          <span className="mistake-count">
                            {resultMistakes.length} independently verified
                          </span>
                        ) : (
                          <span className={`error-type error-type-${result.errorType}`}>
                            {getErrorTypeLabel(result.errorType)}
                          </span>
                        )}
                      </div>
                      {resultMistakes.length > 0 ? (
                        <div className="mistake-list">
                          {resultMistakes.map((mistake, index) => (
                            <MistakeCard
                              key={`${index}-${mistake.errorLocation}`}
                              mistake={mistake}
                              index={index}
                              onMasteryChange={(status) =>
                                updateCurrentMistakeMastery(index, status)
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <>
                          <strong className="mistake-location">{result.errorLocation}</strong>
                          <p className="mistake-copy">{result.misconception}</p>
                          <p className="mistake-evidence">
                            <strong>Evidence</strong>
                            {result.evidence}
                          </p>
                          <div className="hint-box">
                            <Sparkles size={16} />
                            <div><strong>Next hint</strong><p>{result.hint}</p></div>
                          </div>
                        </>
                      )}
                    </div>
                  </section>
                )}
              </section>

              <section className="scoring-card" id="scoring">
                <div className="scoring-icon"><Trophy size={18} /></div>
                <div className="scoring-copy">
                  <div className="section-kicker">FAIR BY DESIGN</div>
                  <h3>Your paper score powers your XP.</h3>
                  <p>Each score point earns one XP. Use an official marking scheme for question-level partial credit, or the standard rubric if none is available.</p>
                </div>
                <div className="rubric-list">
                  <div><span className="rubric-swatch accuracy-swatch" /><span>Accuracy</span><strong>60%</strong></div>
                  <div><span className="rubric-swatch reasoning-swatch" /><span>Reasoning</span><strong>25%</strong></div>
                  <div><span className="rubric-swatch clarity-swatch" /><span>Clear working</span><strong>15%</strong></div>
                </div>
                <button
                  className="score-info-button"
                  onClick={() => setShowScoreInfo(!showScoreInfo)}
                  aria-expanded={showScoreInfo}
                  aria-label="More about scoring"
                >
                  {showScoreInfo ? <X size={16} /> : <ArrowRight size={16} />}
                </button>
                {showScoreInfo && (
                  <div className="score-info-popover">
                    XP is directly linked to your paper score: a score of 82/100 earns 82 XP. Your total is the sum of XP from marked papers saved to your account.
                  </div>
                )}
              </section>

              <section className="paper-history-card" id="paper-history">
                <div className="paper-history-heading">
                  <div>
                    <div className="section-kicker">YOUR NUS PRACTICE</div>
                    <h2>Recent marked papers</h2>
                  </div>
                  <span className="paper-history-count">
                    {paperHistory.length} {paperHistory.length === 1 ? "paper" : "papers"}
                  </span>
                </div>
                <p className="history-storage-note">
                  Saved to your account. Uploaded PDFs are not kept.
                </p>
                {historyNotice && (
                  <div className="history-notice" role="status">{historyNotice}</div>
                )}
                {historyLoading ? (
                  <p className="history-empty">Loading your account history…</p>
                ) : paperHistory.length === 0 ? (
                  <p className="history-empty">
                    Your marked papers, scores, and mistake notes will appear here.
                  </p>
                ) : (
                  <PaperHistoryList
                    papers={recentPapers}
                    onMasteryChange={updateMarkedPaperMistake}
                  />
                )}
                {paperHistory.length > recentPapers.length && (
                  <button
                    className="archive-view-all"
                    onClick={() => navigateTo("My practice")}
                  >
                    View all {paperHistory.length} papers <ArrowRight size={14} />
                  </button>
                )}
              </section>
            </div>

            <aside className="secondary-column">
              <section className="leaderboard-card" id="leaderboard">
                <div className="leaderboard-title-row">
                  <div>
                    <div className="section-kicker">A LITTLE FRIENDLY MOTIVATION</div>
                    <h2><Trophy size={19} /> Leaderboard</h2>
                  </div>
                  <button
                    className="range-button"
                    onClick={() => setRange(range === "This week" ? "This month" : "This week")}
                    aria-label={`Switch leaderboard period, currently ${range}`}
                  >
                    {range}<ChevronDown size={14} />
                  </button>
                </div>
                <div className="leaderboard-subtitle">
                  NUS practice · Your XP is based on marked-paper scores
                </div>
                <div className="leaderboard-list">
                  {displayedLeaderboard.map((student, index) => (
                    <div
                      className={`leaderboard-row ${student.current ? "current-user-row" : ""}`}
                      key={student.name}
                    >
                      <div className={`rank-number ${index < 3 ? `rank-${index + 1}` : ""}`}>
                        {index + 1}
                      </div>
                      <div className={`avatar avatar-${student.color}`}>{student.initials}</div>
                      <div className="student-copy">
                        <strong>{student.name}</strong>
                        <span>{student.current ? "Your marked-paper XP" : "NUS student · sample"}</span>
                      </div>
                      <div className="points-copy">
                        <strong>{student.points.toLocaleString()}</strong>
                        <span>XP</span>
                      </div>
                      <span className={`rank-change ${student.change < 0 ? "rank-down" : ""}`}>
                        {student.change > 0 ? <ArrowUpRight size={13} /> : student.change < 0 ? <ArrowDownRight size={13} /> : <span className="rank-steady">—</span>}
                        {student.change !== 0 && Math.abs(student.change)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="your-rank-footer">
                  <div className="rank-footer-icon"><Sparkles size={15} /></div>
                  <p>
                    You&apos;re <strong>#{currentRank}</strong> on this sample board with{" "}
                    <strong>{periodXp.toLocaleString()} XP</strong> {range.toLowerCase()}.
                  </p>
                  <ArrowUpRight size={16} className="footer-arrow" />
                </div>
              </section>

              <div className="gentle-reminder">
                <span className="reminder-sparkle"><Sparkles size={15} /></span>
                <p>Showing your working is a <strong>superpower.</strong> Keep using it.</p>
              </div>
            </aside>
          </div>

          <footer className="page-footer">
            <span>Made for curious NUS minds.</span>
            <span>Take your time. You&apos;re doing great. <span className="footer-heart">♥</span></span>
          </footer>
            </>
          )}
        </div>
      </main>
        {settingsOpen && (
          <div className="settings-overlay">
            <button
              className="settings-backdrop"
              aria-label="Close settings"
              onClick={closeSettings}
            />
            <section
              className="settings-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="settings-title"
              onKeyDown={(event) => {
                if (event.key === "Escape") closeSettings();
              }}
            >
              <header className="settings-header">
                <div>
                  <span className="section-kicker">PERSONALISE YOUR SPACE</span>
                  <h2 id="settings-title">Settings</h2>
                </div>
                <button
                  className="icon-button"
                  aria-label="Close settings"
                  onClick={closeSettings}
                >
                  <X size={18} />
                </button>
              </header>
              <p className="settings-description">
                {accountName
                  ? "Your name comes from your signed-in account; appearance changes are saved in this browser."
                  : "Changes are saved in this browser and apply immediately."}
              </p>
              {accountNameError && (
                <p className="settings-notice" role="alert">
                  Could not read the signed-in account: {accountNameError}
                </p>
              )}
              {preferencesSnapshot.notice && (
                <p className="settings-notice" role="status">
                  {preferencesSnapshot.notice}
                </p>
              )}

              <div className="settings-group">
                <label htmlFor="display-name">
                  <UserRound size={15} />
                  Display name
                </label>
                <input
                  id="display-name"
                  className="settings-text-input"
                  type="text"
                  maxLength={40}
                  value={accountName || preferences.displayName}
                  readOnly={Boolean(accountName)}
                  onChange={(event) =>
                    saveUserPreferences({ displayName: event.target.value })
                  }
                  placeholder="NUS Student"
                />
              </div>

              <fieldset className="settings-group">
                <legend><Sun size={15} /> Appearance</legend>
                <div className="settings-choice-row">
                  <button
                    className={`settings-choice ${preferences.theme === "light" ? "settings-choice-active" : ""}`}
                    aria-pressed={preferences.theme === "light"}
                    onClick={() => saveUserPreferences({ theme: "light" })}
                  >
                    <Sun size={16} />
                    <span>Light</span>
                  </button>
                  <button
                    className={`settings-choice ${preferences.theme === "dark" ? "settings-choice-active" : ""}`}
                    aria-pressed={preferences.theme === "dark"}
                    onClick={() => saveUserPreferences({ theme: "dark" })}
                  >
                    <Moon size={16} />
                    <span>Dark</span>
                  </button>
                </div>
              </fieldset>

              <fieldset className="settings-group">
                <legend><Palette size={15} /> Accent colour</legend>
                <div className="accent-options">
                  {ACCENT_PRESETS.map((accent) => (
                    <button
                      className={`accent-swatch ${preferences.accent === accent.value ? "accent-swatch-active" : ""}`}
                      key={accent.value}
                      style={{ "--swatch-color": accent.value } as CSSProperties}
                      aria-label={`${accent.name} accent`}
                      aria-pressed={preferences.accent === accent.value}
                      onClick={() => saveUserPreferences({ accent: accent.value })}
                    />
                  ))}
                  <label className="custom-accent-control" htmlFor="custom-accent">
                    <span>Custom</span>
                    <input
                      id="custom-accent"
                      type="color"
                      value={preferences.accent}
                      aria-label="Choose a custom accent colour"
                      onChange={(event) =>
                        saveUserPreferences({ accent: event.target.value })
                      }
                    />
                  </label>
                </div>
              </fieldset>

              <fieldset className="settings-group">
                <legend><SlidersHorizontal size={15} /> Layout density</legend>
                <div className="settings-choice-row">
                  <button
                    className={`settings-choice ${preferences.density === "comfortable" ? "settings-choice-active" : ""}`}
                    aria-pressed={preferences.density === "comfortable"}
                    onClick={() =>
                      saveUserPreferences({ density: "comfortable" })
                    }
                  >
                    <span>Comfortable</span>
                  </button>
                  <button
                    className={`settings-choice ${preferences.density === "compact" ? "settings-choice-active" : ""}`}
                    aria-pressed={preferences.density === "compact"}
                    onClick={() => saveUserPreferences({ density: "compact" })}
                  >
                    <span>Compact</span>
                  </button>
                </div>
              </fieldset>

              <button
                className="settings-reset"
                onClick={() => saveUserPreferences(DEFAULT_PREFERENCES)}
              >
                Reset appearance and profile
              </button>
            </section>
          </div>
        )}
    </div>
  );
}
