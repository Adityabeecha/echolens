import { useEffect, useRef, useState } from "react";
import { api, ReplyDraft, ReplyDrafts } from "../../api";
import { toast, withToast } from "../../components/Toast";
import { plural, when } from "../../format";
import { useAsync } from "../../hooks";
import { Button, ErrorState, Skeleton } from "../../ui";

type ReplyTone = "concise" | "warm" | "formal";

const TONE_OPTIONS: readonly { id: ReplyTone; label: string }[] = [
  { id: "concise", label: "Concise & technical" },
  { id: "warm", label: "Warm & direct" },
  { id: "formal", label: "Formal" },
];

const MAX_REPLY_CHARS = 350;

function resolveEnglishDraft(
  draft: ReplyDraft,
  tone: ReplyTone,
  tones?: ReplyDrafts["english_tones"],
): string | null {
  if (!draft.draft) return null;
  if (draft.language === "en" && tone !== "warm" && tones?.[tone]) {
    return tones[tone];
  }
  return draft.draft;
}

/** Neutralize spreadsheet formula prefixes and quote RFC-4180 CSV cells. */
function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(str) || /^\s+[=+\-@]/.test(str) ? `'${str}` : str;
  return /[",\r\n]/.test(neutralized)
    ? `"${neutralized.replace(/"/g, '""')}"`
    : neutralized;
}

function buildReplyCsv(
  data: ReplyDrafts,
  tone: ReplyTone,
  postedIds: ReadonlySet<number>,
): string {
  const header = [
    "review_id",
    "ext_id",
    "rating",
    "version",
    "created_at",
    "language",
    "tone",
    "excerpt",
    "draft_english",
    "draft_translated",
    "marked_posted_locally",
  ];
  const rows = data.drafts.map((d) => {
    const english = resolveEnglishDraft(d, tone, data.english_tones);
    const appliedTone = d.language === "en" && data.english_tones ? tone : "original";
    return [
      d.review_id,
      d.ext_id,
      d.rating,
      d.version ?? "",
      d.created_at ?? "",
      d.lang_name ?? d.language,
      appliedTone,
      d.excerpt,
      english ?? "",
      d.draft_translated ?? "",
      postedIds.has(d.review_id) ? "yes" : "no",
    ].map(csvCell).join(",");
  });
  return [header.join(","), ...rows].join("\r\n") + "\r\n";
}

function downloadReplyCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

async function copy(text: string, ok: string): Promise<boolean> {
  const res = await withToast(
    async () => {
      await navigator.clipboard.writeText(text);
      return true as const;
    },
    { success: ok, failure: "Couldn't copy to your clipboard" },
  );
  return res === true;
}

function starBar(rating?: number | null): string {
  const n = Math.max(0, Math.min(5, Math.round(rating ?? 0)));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

/**
 * Draft replies for the reviewers a resolved finding affected.
 *
 * Draft only: nothing is posted anywhere. The team copies a draft and pastes it
 * into the store console themselves.
 */
export function ReplyPanel({
  findingId,
  compact = false,
  initiallyOpen = false,
  expand = false,
  dedicated = false,
  caseTitle,
  onShowEngineering,
}: {
  findingId: number;
  compact?: boolean;
  initiallyOpen?: boolean;
  expand?: boolean;
  dedicated?: boolean;
  caseTitle?: string;
  onShowEngineering?: () => void;
}) {
  const { data, error, loading, reload } = useAsync(() => api.replyDrafts(findingId), [findingId]);
  const [open, setOpen] = useState(initiallyOpen || expand || dedicated);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [tone, setTone] = useState<ReplyTone>("warm");
  const [postedIds, setPostedIds] = useState<Set<number>>(() => new Set());
  const root = useRef<HTMLElement | null>(null);

  // Local-only queue state resets whenever switching cases or leaving the queue.
  useEffect(() => {
    setTone("warm");
    setPostedIds(new Set());
    setCopiedId(null);
  }, [findingId]);

  useEffect(() => {
    if (!expand && !dedicated) return;
    setOpen(true);
    if (!loading && !dedicated) {
      root.current?.scrollIntoView({ block: "start" });
    }
  }, [expand, dedicated, loading, findingId]);

  const markCopied = async (id: string, text: string, ok: string) => {
    const succeeded = await copy(text, ok);
    if (!succeeded) return;
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2200);
  };

  const togglePosted = (reviewId: number) => {
    setPostedIds((prev) => {
      const next = new Set(prev);
      if (next.has(reviewId)) next.delete(reviewId);
      else next.add(reviewId);
      return next;
    });
  };

  const staleCase = data != null && data.finding_id !== findingId;

  if ((loading && (!data || staleCase)) || staleCase) {
    return (
      <section id="replies" ref={root} className={`rp-queue${dedicated ? " is-dedicated" : ""}`} aria-busy="true">
        <div className="rp-head">
          <div>
            <span className="rp-eyebrow">[ CUSTOMER REPLY QUEUE ]</span>
            <h2>Loading reply drafts…</h2>
          </div>
        </div>
        <Skeleton rows={3} height={96} />
      </section>
    );
  }

  if (error || !data) {
    return (
      <section id="replies" ref={root} className={`rp-queue${dedicated ? " is-dedicated" : ""}`}>
        <ErrorState
          title="Couldn't load reply drafts"
          detail={error || "The draft queue could not be loaded right now."}
          onRetry={reload}
        />
      </section>
    );
  }

  // "Copy all" is for the English reviewers; a draft for someone who wrote in
  // another language needs translating first, so it is copied on its own.
  const drafted = data.drafts.filter((d) => d.draft && d.language === "en");
  const hasEnglishTones = Boolean(data.english_tones?.concise && data.english_tones?.formal && drafted.length > 0);
  const needsTranslation = data.drafts.filter((d) => d.language !== "en" && !d.draft_translated).length;
  const translatedCount = data.drafts.filter((d) => d.language !== "en" && !!d.draft_translated).length;
  const postedCount = data.drafts.reduce((sum, d) => sum + (postedIds.has(d.review_id) ? 1 : 0), 0);
  const modeBadge =
    data.mode === "fixed" ? `VERIFIED FIX${data.fixed_in_version ? ` · v${data.fixed_in_version}` : ""}`
    : data.mode === "shipped" ? `FIX SHIPPED${data.fixed_in_version ? ` · v${data.fixed_in_version}` : ""}`
    : "HOLDING REPLIES";
  const intro =
    data.mode === "fixed" ? "The fix is verified. Let affected reviewers know the update is live."
    : data.mode === "shipped" ? "A fix has shipped. Let affected reviewers know an update is available."
    : "These reviewers reported this problem. A holding reply tells them you saw it.";

  const exportCsv = () => {
    const csv = buildReplyCsv(data, tone, postedIds);
    downloadReplyCsv(`echolens-case-${findingId}-replies-${hasEnglishTones ? tone : "warm"}.csv`, csv);
    toast.ok(`Exported ${data.drafts.length} reply ${plural(data.drafts.length, "draft")} to CSV.`);
  };

  return (
    <section
      id="replies"
      ref={root}
      className={`rp-queue${dedicated ? " is-dedicated" : ""}`}
      data-finding-id={data.finding_id}
      data-tone={hasEnglishTones ? tone : "warm"}
      aria-labelledby="rp-title"
    >
      {compact ? <header className="rp-summary">
        <h2 id="rp-title">Customer drafts · {data.shown} of {data.total}</h2>
        <span>Drafts only · Nothing sent automatically</span>
      </header> : <header className="rp-head">
        <div className="rp-head__info">
          <div className="rp-badges">
            <span className={`rp-badge${data.mode === "fixed" ? " is-verified" : ""}`}>[ {modeBadge} ]</span>
            <span className="rp-badge">[ DRAFTS ONLY · NOTHING SENT AUTOMATICALLY ]</span>
          </div>
          <h2 id="rp-title">
            Customer reply queue · {data.total} affected {plural(data.total, "review")}
          </h2>
          <p className="rp-sub">
            {intro}
            {caseTitle ? ` Regarding: ${caseTitle}.` : ""}
            {data.skipped_on_fixed_version > 0 &&
              ` ${data.skipped_on_fixed_version} already on v${data.fixed_in_version} excluded.`}
          </p>
          {data.total > 0 && (
            <div className="rp-counts">
              <span>[ {data.shown} SHOWN ]</span>
              <span>[ {drafted.length} ENGLISH BULK-COPY READY ]</span>
              {needsTranslation > 0 && <span className="is-warn">[ {needsTranslation} TRANSLATION REQUIRED ]</span>}
              {translatedCount > 0 && <span>[ {translatedCount} MACHINE-TRANSLATED ]</span>}
            </div>
          )}
        </div>
        <div className="rp-head__actions">
          {data.total > 0 && (
            <Button variant="quiet" size="sm" onClick={exportCsv}>
              [ Export CSV ]
            </Button>
          )}
          {drafted.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                markCopied(
                  "all",
                  drafted
                    .map((d) => resolveEnglishDraft(d, tone, data.english_tones))
                    .filter((text): text is string => Boolean(text))
                    .join("\n\n"),
                  `Copied ${drafted.length} English drafts.`,
                )
              }
            >
              {copiedId === "all" ? `✓ Copied ${drafted.length}` : `[ Copy ${drafted.length} English drafts ]`}
            </Button>
          )}
          {data.console_url && (
            <a className="el-btn el-btn--sm" href={data.console_url} target="_blank" rel="noreferrer">
              Open in {data.console_name} ↗
            </a>
          )}
          {!dedicated && data.total > 0 && (
            <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? "Collapse drafts" : `Show ${data.shown} drafts`}
            </Button>
          )}
          {dedicated && onShowEngineering && (
            <Button variant="ghost" size="sm" onClick={onShowEngineering}>
              View full engineering →
            </Button>
          )}
        </div>
      </header>}

      {!compact && data.total > 0 && open && (
        <div className="rp-toolbar">
          {hasEnglishTones && (
            <div className="rp-tones" role="group" aria-label="English reply tone">
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="rp-tone-btn"
                  data-tone-option={opt.id}
                  aria-pressed={tone === opt.id}
                  onClick={() => setTone(opt.id)}
                >
                  [ {opt.label} ]
                </button>
              ))}
            </div>
          )}
          <div className="rp-checklist" role="status" aria-live="polite">
            <span className="rp-checklist__pill">
              [ {postedCount} OF {data.shown} POSTED · MANUAL LOCAL CHECKLIST ]
            </span>
            <span className="rp-checklist__hint">
              Manual only — resets when you leave this queue.
            </span>
          </div>
        </div>
      )}

      {!compact && data.translation_note && <div className="rp-note">{data.translation_note}</div>}

      {data.total === 0 ? (
        <div className="rp-empty">
          <strong>No matching negative reviews in this window</strong>
          <p>There are no affected reviewers waiting for a draft reply right now.</p>
        </div>
      ) : open ? (
        <ul className="rp-list">
          {data.drafts.map((d, idx) => {
            const englishText = resolveEnglishDraft(d, tone, data.english_tones);
            const isPosted = postedIds.has(d.review_id);
            return (
              <li
                key={d.review_id}
                className={`rp-card${isPosted ? " is-posted" : ""}`}
                data-review-id={d.review_id}
                data-language={d.language}
                data-posted={isPosted ? "true" : "false"}
              >
                <div className="rp-card__head">
                  <span className="rp-card__meta">
                    <b>[ {String(idx + 1).padStart(2, "0")} ]</b>
                    <span>{d.rating}★ review</span>
                    {d.version && <span>v{d.version}</span>}
                    {d.created_at && <span>{when(d.created_at)}</span>}
                    {d.language !== "en" && (
                      <span className="rp-lang">
                        {d.draft_translated
                          ? `TRANSLATED · ${(d.lang_name ?? d.language).toUpperCase()}`
                          : `TRANSLATION REQUIRED · ${(d.lang_name ?? d.language).toUpperCase()}`}
                      </span>
                    )}
                  </span>
                  <span className="rp-stars" aria-label={`${d.rating} out of 5 stars`}>{starBar(d.rating)}</span>
                </div>

                <blockquote className="rp-quote">“{d.excerpt}”</blockquote>

                {d.excerpt_en && (
                  <div className="rp-translation">
                    <span>ENGLISH TRANSLATION ({(d.lang_name ?? "AUTO").toUpperCase()})</span>
                    <p>{d.excerpt_en}</p>
                  </div>
                )}

                {englishText && (
                  <div className="rp-draft">
                    <div className="rp-draft__label">
                      <span>DRAFT REPLY{d.language !== "en" ? " (ENGLISH · ORIGINAL)" : ""}</span>
                      <span className={`rp-draft__status${isPosted ? " is-posted" : ""}`}>
                        {isPosted ? "MARKED POSTED · LOCAL" : "READY TO POST"} · {englishText.length}/{MAX_REPLY_CHARS}
                      </span>
                    </div>
                    <p className="rp-draft__text">{englishText}</p>
                    <div className="rp-draft__actions">
                      <Button
                        size="sm"
                        onClick={() => markCopied(`en-${d.review_id}`, englishText, "Draft copied to clipboard.")}
                      >
                        {copiedId === `en-${d.review_id}` ? "✓ Copied" : "[ Copy reply ]"}
                      </Button>
                      {!compact && (
                        <Button
                          size="sm"
                          variant={isPosted ? "ghost" : "quiet"}
                          aria-pressed={isPosted}
                          onClick={() => togglePosted(d.review_id)}
                        >
                          {isPosted ? "[ ✓ Marked posted · Undo ]" : "[ Mark posted ✓ ]"}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {d.draft_translated && (
                  <div className="rp-draft is-translated">
                    <div className="rp-draft__label">
                      <span>MACHINE-TRANSLATED DRAFT · {(d.lang_name ?? "").toUpperCase()}</span>
                      <span className="rp-draft__status">
                        CHECK BEFORE POSTING · {d.draft_translated.length}/{MAX_REPLY_CHARS}
                      </span>
                    </div>
                    <p className="rp-draft__text">{d.draft_translated}</p>
                    <div className="rp-draft__actions">
                      <Button
                        size="sm"
                        onClick={() =>
                          markCopied(
                            `tr-${d.review_id}`,
                            d.draft_translated!,
                            "Translated draft copied — check it before posting.",
                          )
                        }
                      >
                        {copiedId === `tr-${d.review_id}` ? "✓ Copied" : "[ Copy translated reply ]"}
                      </Button>
                    </div>
                  </div>
                )}

                {d.note && <div className="rp-card__note">{d.note}</div>}
              </li>
            );
          })}
        </ul>
      ) : null}

      {data.total > 0 && open && (
        <footer className="rp-foot">
          <span>SHOWING {data.shown} OF {data.total} {plural(data.total, "DRAFT").toUpperCase()}</span>
          <span>DRAFTS ONLY · PASTE MANUALLY IN STORE CONSOLE</span>
        </footer>
      )}
    </section>
  );
}

/**
 * Questions the team could put to affected users when a case ended on thin
 * evidence (in-app prompt or reply text). Hidden when there are none.
 */
export function FollowupPanel({ findingId }: { findingId: number }) {
  const { data } = useAsync(() => api.followupQuestions(findingId), [findingId]);
  if (!data || data.questions.length === 0) return null;
  return (
    <section className="rp-followup">
      <div className="rp-followup__head">
        <h3>Questions to ask affected users</h3>
        <p>The evidence was too thin to name a cause. These questions would help settle it.</p>
      </div>
      <ul className="rp-followup__list">
        {data.questions.map((q) => (
          <li key={q.question} className="rp-followup__item">
            <div>
              <strong>{q.question}</strong>
              <span>{q.why}</span>
            </div>
            <Button size="sm" onClick={() => copy(q.question, "Question copied.")}>[ Copy ]</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
