"use client";

import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Dna,
  Eye,
  FileText,
  Lightbulb,
  Printer,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase";

type DifficultyLevel = "easy" | "moderate" | "hard";

type MistakeSourceItem = {
  errorLocation: string;
  errorType: string;
  skill?: string;
  misconception: string;
  masteryStatus?: "mastered" | "revisit";
};

type PaperSourceItem = {
  id: string;
  subject: string;
  moduleCode: string;
  result: {
    errorLocation: string;
    errorType: string;
    misconception: string;
    mistakes?: MistakeSourceItem[];
  };
};

type GeneratedQuestion = {
  number: number;
  topic: string;
  marks: number;
  prompt: string;
  hint: string;
  markingScheme: string[];
};

type GeneratedPracticePaper = {
  title: string;
  subtitle: string;
  difficulty: DifficultyLevel;
  estimatedMinutes: number;
  totalMarks: number;
  dnaFocusSummary: string;
  questions: GeneratedQuestion[];
};

const DIFFICULTY_OPTIONS: {
  id: DifficultyLevel;
  label: string;
  tagline: string;
}[] = [
  {
    id: "easy",
    label: "Easy",
    tagline: "Foundation & step-by-step concept recovery",
  },
  {
    id: "moderate",
    label: "Moderate",
    tagline: "Standard school / university exam difficulty",
  },
  {
    id: "hard",
    label: "Hard",
    tagline: "Stretch synthesis, edge cases & exam traps",
  },
];

export default function MockPaperGenerator({
  papers,
}: {
  papers: PaperSourceItem[];
}) {
  const supabase = getSupabaseBrowserClient();
  const [subject, setSubject] = useState("");
  const [courseLevel, setCourseLevel] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("moderate");
  const [referencePdf, setReferencePdf] = useState<File | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const [generatedPaper, setGeneratedPaper] =
    useState<GeneratedPracticePaper | null>(null);
  const [revealedHints, setRevealedHints] = useState<Record<number, boolean>>(
    {},
  );
  const [revealedSchemes, setRevealedSchemes] = useState<
    Record<number, boolean>
  >({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Extract recent subjects/courses & Mistake/Revise DNA from user's marked papers
  const recentSubjects = useMemo(() => {
    const seen = new Set<string>();
    const list: { subject: string; course: string }[] = [];
    for (const p of papers) {
      const s = p.subject.trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        subject: s,
        course:
          p.moduleCode && p.moduleCode !== "General" ? p.moduleCode.trim() : "",
      });
      if (list.length >= 4) break;
    }
    return list;
  }, [papers]);

  const mistakeDnaItems = useMemo(() => {
    const items: {
      skill: string;
      misconception: string;
      status: "revisit" | "unmastered" | "mastered";
      subject: string;
    }[] = [];
    const seen = new Set<string>();

    for (const p of papers) {
      const mistakes = p.result.mistakes ?? [];
      if (mistakes.length > 0) {
        for (const m of mistakes) {
          const label = (m.skill || m.errorLocation || "Concept").trim();
          const key = `${label.toLowerCase()}::${m.misconception.slice(0, 40).toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          items.push({
            skill: label,
            misconception: m.misconception,
            status:
              m.masteryStatus === "revisit"
                ? "revisit"
                : m.masteryStatus === "mastered"
                  ? "mastered"
                  : "unmastered",
            subject: p.subject,
          });
        }
      } else if (
        p.result.errorType !== "none" &&
        p.result.misconception.trim()
      ) {
        const label = p.result.errorLocation || p.subject;
        const key = `${label.toLowerCase()}::${p.result.misconception.slice(0, 40).toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          items.push({
            skill: label,
            misconception: p.result.misconception,
            status: "unmastered",
            subject: p.subject,
          });
        }
      }
    }

    // Prioritize "revisit" and "unmastered" over "mastered"
    return items
      .sort((a, b) => {
        const rank = (s: typeof a.status) =>
          s === "revisit" ? 0 : s === "unmastered" ? 1 : 2;
        return rank(a.status) - rank(b.status);
      })
      .slice(0, 8);
  }, [papers]);

  const activeDnaForSubject = useMemo(() => {
    const trimmed = subject.trim().toLowerCase();
    const filtered = trimmed
      ? mistakeDnaItems.filter((item) =>
          item.subject.toLowerCase().includes(trimmed) ||
          trimmed.includes(item.subject.toLowerCase()),
        )
      : mistakeDnaItems;
    return filtered.length > 0 ? filtered : mistakeDnaItems;
  }, [mistakeDnaItems, subject]);

  function handleSelectPdf(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Syllabus or past paper must be a PDF file.");
      event.target.value = "";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Syllabus or past paper PDF must be 10 MB or smaller.");
      event.target.value = "";
      return;
    }
    setError("");
    setReferencePdf(file);
  }

  function clearReferencePdf() {
    setReferencePdf(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      setError("Enter a subject (or click one of your recent subjects) first.");
      return;
    }

    setIsGenerating(true);
    try {
      const formData = new FormData();
      formData.set("subject", trimmedSubject);
      formData.set("moduleCode", courseLevel.trim() || "General");
      formData.set("difficulty", difficulty);

      if (activeDnaForSubject.length > 0) {
        const dnaSummary = activeDnaForSubject
          .map(
            (item, idx) =>
              `${idx + 1}. [${item.status.toUpperCase()}] Skill: ${item.skill} — Past misconception: ${item.misconception}`,
          )
          .join("\n");
        formData.set("mistakeDna", dnaSummary);
      }

      if (referencePdf) {
        formData.set("referencePdf", referencePdf, referencePdf.name);
      }

      const headers: Record<string, string> = {};
      if (supabase) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          throw new Error("Sign in before generating a mock paper.");
        }
        headers.Authorization = `Bearer ${session.access_token}`;
      }

      const response = await fetch("/api/generate-paper", {
        method: "POST",
        headers,
        body: formData,
      });
      const bodyText = await response.text();
      let data: GeneratedPracticePaper | { error: string };
      try {
        data = JSON.parse(bodyText) as
          | GeneratedPracticePaper
          | { error: string };
      } catch {
        throw new Error(
          `The generator returned an unexpected response (HTTP ${response.status}). Please try again.`,
        );
      }

      if (!response.ok || "error" in data) {
        throw new Error(
          "error" in data ? data.error : "Could not generate mock paper.",
        );
      }

      setGeneratedPaper(data);
      setRevealedHints({});
      setRevealedSchemes({});
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not generate mock paper.",
      );
    } finally {
      setIsGenerating(false);
    }
  }

  function toggleAllSchemes() {
    if (!generatedPaper) return;
    const allOpen = generatedPaper.questions.every(
      (q) => revealedSchemes[q.number],
    );
    if (allOpen) {
      setRevealedSchemes({});
    } else {
      const next: Record<number, boolean> = {};
      for (const q of generatedPaper.questions) {
        next[q.number] = true;
      }
      setRevealedSchemes(next);
    }
  }

  function handlePrintPaper(includeSolutions: boolean) {
    if (!generatedPaper) return;
    const printWindow = window.open("", "_blank", "width=860,height=920");
    if (!printWindow) return;

    const escapeHtml = (str: string) =>
      str
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");

    const questionsHtml = generatedPaper.questions
      .map(
        (q) => `
        <div class="q-block">
          <div class="q-head">
            <strong>Question ${q.number}</strong>
            <span class="q-topic">${escapeHtml(q.topic)}</span>
            <span class="q-marks">[${q.marks} marks]</span>
          </div>
          <p class="q-prompt">${escapeHtml(q.prompt).replaceAll("\n", "<br/>")}</p>
          ${
            includeSolutions
              ? `<div class="q-solution">
                  <strong>Marking Scheme &amp; Worked Solution:</strong>
                  <ol>${q.markingScheme.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>
                </div>`
              : `<div class="q-work-space">Working space</div>`
          }
        </div>`,
      )
      .join("");

    printWindow.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(generatedPaper.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #16261e; max-width: 760px; margin: 32px auto; padding: 0 20px; line-height: 1.55; }
    .header { border-bottom: 2px solid #1d4d38; padding-bottom: 14px; margin-bottom: 20px; }
    .kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #287a58; }
    h1 { margin: 4px 0 6px; font-size: 22px; }
    .meta { font-size: 13px; color: #4c5e54; display: flex; gap: 16px; flex-wrap: wrap; }
    .dna-note { background: #f2f7f3; border: 1px solid #d5e5d9; border-radius: 8px; padding: 10px 13px; font-size: 12px; margin-bottom: 22px; }
    .q-block { border: 1px solid #dfe6df; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; page-break-inside: avoid; }
    .q-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
    .q-topic { font-size: 11px; background: #eaf3ec; color: #1f5c40; padding: 2px 8px; border-radius: 999px; font-weight: 600; }
    .q-marks { margin-left: auto; font-weight: 700; font-size: 13px; color: #2c4235; }
    .q-prompt { margin: 0 0 12px; font-size: 14px; }
    .q-work-space { height: 110px; border: 1px dashed #c8d4ca; border-radius: 6px; display: flex; align-items: flex-start; padding: 8px 10px; font-size: 11px; color: #8c9b90; }
    .q-solution { background: #f7faf8; border-top: 1px solid #e2ebe4; padding-top: 10px; font-size: 13px; }
    .q-solution ol { margin: 6px 0 0; padding-left: 20px; }
    @media print { body { margin: 12px auto; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="kicker">ExamDNA · Targeted Mock Practice Paper</div>
    <h1>${escapeHtml(generatedPaper.title)}</h1>
    <div class="meta">
      <span>Difficulty: <strong>${escapeHtml(generatedPaper.difficulty.toUpperCase())}</strong></span>
      <span>Total Marks: <strong>${generatedPaper.totalMarks}</strong></span>
      <span>Suggested Time: <strong>${generatedPaper.estimatedMinutes} mins</strong></span>
    </div>
  </div>
  <div class="dna-note">
    <strong>Mistake &amp; Revise DNA Focus:</strong> ${escapeHtml(generatedPaper.dnaFocusSummary)}
  </div>
  ${questionsHtml}
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    printWindow.document.close();
  }

  return (
    <section
      className="tutor-card mock-generator-card"
      id="generate-paper"
      aria-label="Generate a practice paper"
    >
      <div className="section-heading tutor-heading">
        <div>
          <div className="section-kicker">
            <span className="sparkle-kicker">
              <Dna size={13} />
            </span>{" "}
            MISTAKE &amp; REVISE DNA GENERATOR
          </div>
          <h2>Generate a practice paper now</h2>
          <p>
            Build a custom mock exam tailored to your Mistake &amp; Revise DNA,
            subject, difficulty, and optional syllabus or past paper PDF.
          </p>
        </div>
        <div className="difficulty-pill">
          <span /> Easy · Moderate · Hard
        </div>
      </div>

      {/* Quick-fill from recent subjects + DNA status */}
      <div className="dna-generator-banner">
        <div className="dna-banner-left">
          <Sparkles size={15} />
          <div>
            <strong>
              {activeDnaForSubject.length > 0
                ? `${activeDnaForSubject.length} Mistake & Revise DNA target${activeDnaForSubject.length === 1 ? "" : "s"} active`
                : "Ready to generate high-yield exam questions"}
            </strong>
            <span>
              {activeDnaForSubject.length > 0
                ? `Targeting: ${activeDnaForSubject
                    .slice(0, 3)
                    .map((d) => d.skill)
                    .join(" · ")}`
                : "Mark a paper above to automatically weave your personal Mistake DNA into generated mock papers."}
            </span>
          </div>
        </div>
        {recentSubjects.length > 0 && (
          <div className="dna-recent-pills" aria-label="Quick-fill recent subjects">
            {recentSubjects.map((item) => (
              <button
                key={`${item.subject}-${item.course}`}
                type="button"
                className="dna-subject-chip"
                onClick={() => {
                  setSubject(item.subject);
                  if (item.course) setCourseLevel(item.course);
                }}
              >
                {item.course ? `${item.course} · ${item.subject}` : item.subject}
              </button>
            ))}
          </div>
        )}
      </div>

      <form className="tutor-form" onSubmit={handleGenerate}>
        <div className="module-fields">
          <div className="module-field">
            <label className="field-label" htmlFor="gen-subject">
              SUBJECT <span className="required-label">required</span>
            </label>
            <input
              id="gen-subject"
              className="scheme-input metadata-input"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={120}
              placeholder="e.g. Additional Mathematics, Discrete Structures, Physics"
              required
            />
          </div>
          <div className="module-field">
            <label className="field-label" htmlFor="gen-course">
              LEVEL / COURSE / CODE <span className="optional-label">optional</span>
            </label>
            <input
              id="gen-course"
              className="scheme-input metadata-input"
              type="text"
              value={courseLevel}
              onChange={(e) => setCourseLevel(e.target.value)}
              maxLength={120}
              placeholder="e.g. Sec 4 O-Level, H2 Math, CS1231"
            />
          </div>
        </div>

        {/* 3-Level Difficulty Selector */}
        <div className="generator-difficulty-section">
          <span className="field-label">CHOOSE DIFFICULTY LEVEL</span>
          <div
            className="difficulty-selector-grid"
            role="radiogroup"
            aria-label="Mock paper difficulty"
          >
            {DIFFICULTY_OPTIONS.map((opt) => {
              const active = difficulty === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`difficulty-option-card difficulty-${opt.id} ${
                    active ? "difficulty-option-active" : ""
                  }`}
                  onClick={() => setDifficulty(opt.id)}
                >
                  <div className="difficulty-option-top">
                    <strong>{opt.label}</strong>
                    {active && <CheckCircle2 size={14} />}
                  </div>
                  <span>{opt.tagline}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Syllabus / Past Paper PDF Upload */}
        <div className="upload-section">
          <div className="upload-heading">
            <label className="field-label" htmlFor="syllabus-pdf">
              SYLLABUS OR PAST PAPER PDF
            </label>
            <span className="optional-label">optional · up to 10 MB</span>
          </div>
          <input
            ref={fileInputRef}
            className="upload-input"
            id="syllabus-pdf"
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleSelectPdf}
            aria-describedby="syllabus-pdf-help"
          />
          {referencePdf ? (
            <div className="uploaded-file">
              <div className="uploaded-file-icon">
                <FileText size={18} />
              </div>
              <div className="uploaded-file-copy">
                <strong>{referencePdf.name}</strong>
                <span>
                  {Math.max(1, Math.round(referencePdf.size / 1024))} KB ·
                  Reference PDF ready for Gemini
                </span>
              </div>
              <label className="replace-file-button" htmlFor="syllabus-pdf">
                Replace
              </label>
              <button
                className="remove-file-button"
                type="button"
                onClick={clearReferencePdf}
                aria-label="Remove reference PDF"
              >
                <X size={15} />
              </button>
            </div>
          ) : (
            <label className="upload-prompt" htmlFor="syllabus-pdf">
              <span className="upload-icon">
                <Upload size={18} />
              </span>
              <span className="upload-prompt-copy">
                <strong>Choose a syllabus or past paper PDF</strong>
                <span>
                  Optional reference so Gemini matches your topics, notation, and
                  exam style
                </span>
              </span>
              <span className="upload-size">PDF</span>
            </label>
          )}
          <p className="upload-help" id="syllabus-pdf-help">
            Generated papers adapt to your Mistake &amp; Revise DNA and can be
            printed or saved as a PDF.
          </p>
        </div>

        <div className="form-footer">
          <div className="privacy-note">
            <span className="privacy-dot" />
            5 targeted exam questions with step-by-step marking schemes
          </div>
          <button
            className="review-button"
            type="submit"
            disabled={isGenerating}
          >
            {isGenerating ? (
              <>
                <span className="button-spinner" />
                Designing mock paper…
              </>
            ) : (
              <>
                <Sparkles size={14} />
                Generate a paper now
              </>
            )}
          </button>
        </div>

        {error && (
          <div className="form-error" role="alert">
            <span>{error}</span>
          </div>
        )}
      </form>

      {/* Generated Paper Output */}
      {generatedPaper && (
        <section
          className="generated-paper-view"
          aria-label="Generated mock practice paper"
        >
          <header className="generated-paper-header">
            <div>
              <div className="generated-paper-badges">
                <span
                  className={`gen-diff-badge gen-diff-${generatedPaper.difficulty}`}
                >
                  {generatedPaper.difficulty.toUpperCase()}
                </span>
                <span className="gen-meta-pill">
                  <Clock size={12} /> {generatedPaper.estimatedMinutes} mins
                </span>
                <span className="gen-meta-pill">
                  <strong>{generatedPaper.totalMarks}</strong> total marks
                </span>
              </div>
              <h3>{generatedPaper.title}</h3>
              <p className="generated-paper-subtitle">
                {generatedPaper.dnaFocusSummary}
              </p>
            </div>
            <div className="generated-paper-actions">
              <button
                type="button"
                className="gen-toggle-btn gen-toggle-solution"
                onClick={toggleAllSchemes}
              >
                <Eye size={13} />
                <span>
                  {generatedPaper.questions.every((q) => revealedSchemes[q.number])
                    ? "Hide all solutions"
                    : "Reveal all solutions"}
                </span>
              </button>
              <button
                type="button"
                className="gen-toggle-btn"
                onClick={() => handlePrintPaper(false)}
              >
                <Printer size={13} />
                <span>Print / Save PDF</span>
              </button>
              <button
                type="button"
                className="gen-toggle-btn"
                onClick={() => handlePrintPaper(true)}
              >
                <BookOpen size={13} />
                <span>Print with Solutions</span>
              </button>
            </div>
          </header>

          <div className="generated-questions-list">
            {generatedPaper.questions.map((q) => {
              const hintOpen = Boolean(revealedHints[q.number]);
              const schemeOpen = Boolean(revealedSchemes[q.number]);
              return (
                <article
                  className="generated-question-card"
                  key={`gen-q-${q.number}`}
                >
                  <div className="generated-question-top">
                    <span className="generated-q-num">
                      Question {String(q.number).padStart(2, "0")}
                    </span>
                    <span className="generated-q-topic">{q.topic}</span>
                    <span className="generated-q-marks">
                      [{q.marks} {q.marks === 1 ? "mark" : "marks"}]
                    </span>
                  </div>

                  <p className="generated-q-prompt">{q.prompt}</p>

                  <div className="generated-q-toggles">
                    <button
                      type="button"
                      className="gen-toggle-btn"
                      aria-expanded={hintOpen}
                      onClick={() =>
                        setRevealedHints((prev) => ({
                          ...prev,
                          [q.number]: !prev[q.number],
                        }))
                      }
                    >
                      <Lightbulb size={13} />
                      <span>{hintOpen ? "Hide hint" : "Show hint"}</span>
                    </button>
                    <button
                      type="button"
                      className="gen-toggle-btn gen-toggle-solution"
                      aria-expanded={schemeOpen}
                      onClick={() =>
                        setRevealedSchemes((prev) => ({
                          ...prev,
                          [q.number]: !prev[q.number],
                        }))
                      }
                    >
                      <BookOpen size={13} />
                      <span>
                        {schemeOpen
                          ? "Hide marking scheme"
                          : "View marking scheme & solution"}
                      </span>
                      <ChevronDown
                        size={13}
                        className={schemeOpen ? "shared-review-chevron-open" : ""}
                      />
                    </button>
                  </div>

                  {hintOpen && (
                    <div className="hint-box generated-q-hint">
                      <Lightbulb size={15} />
                      <div>
                        <strong>Hint</strong>
                        <p>{q.hint}</p>
                      </div>
                    </div>
                  )}

                  {schemeOpen && (
                    <section
                      className="worked-solution generated-q-scheme"
                      aria-label={`Question ${q.number} marking scheme`}
                    >
                      <div className="solution-heading">
                        <BookOpen size={15} />
                        <strong>Marking scheme &amp; worked solution</strong>
                      </div>
                      <ol className="solution-steps">
                        {q.markingScheme.map((step, idx) => (
                          <li key={`q-${q.number}-step-${idx}`}>{step}</li>
                        ))}
                      </ol>
                    </section>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </section>
  );
}
