import type { ProductDecision } from "../../api";
import { useRef, useState } from "react";
import { CommentNode, api, canReview } from "../../api";
import { useAsync } from "../../hooks";
import { Button, Centered, EmptyState, ErrorState } from "../../ui";

function initialsOf(name: string): string {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0]?.slice(0, 2) || "?").toUpperCase();
}

/**
 * The discussion on one case (reference 34-discussion).
 * Anyone who can read the case can read the thread; posting requires reviewer
 * permission so comments remain attributable to a real person.
 */
export function DiscussionTab({ caseId, decision }: { caseId: number; decision?: ProductDecision | null }) {
  const { data, loading, error, reload } = useAsync(() => api.comments(caseId), [caseId]);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const mayPost = canReview();
  const field = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLElement | null>(null);

  function startReply(id: number) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setReplyTo(id);
    field.current?.focus({preventScroll:true});
    requestAnimationFrame(() => field.current?.closest(".disc-composer")?.scrollIntoView({block:"nearest"}));
  }

  const submit = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setPostError(null);
    try {
      await api.postComment(caseId, body, replyTo ?? undefined);
      setDraft("");
      setReplyTo(null);
      reload();
    } catch (e) {
      setPostError(String(e).replace("Error: ", ""));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Centered>Loading discussion…</Centered>;
  if (error) return <ErrorState title="Couldn't load the discussion" onRetry={reload} />;

  const comments = data?.comments ?? [];
  const totalCount = comments.reduce((n, c) => n + 1 + c.replies.length, 0);
  const participants = new Set<string>();
  comments.forEach((c) => {
    participants.add(c.author);
    c.replies.forEach((r) => participants.add(r.author));
  });

  return (
    <div className="disc-wrap">
      <header className="disc-head">
        <strong>
          05 // TEAM DISCUSSION · {totalCount} {totalCount === 1 ? "COMMENT" : "COMMENTS"}
          {participants.size > 0 ? ` · ${participants.size} ${participants.size === 1 ? "REVIEWER" : "REVIEWERS"}` : ""}
        </strong>
        <span className="disc-head__tag">[ {mayPost ? "REVIEWER ACCESS" : "READ-ONLY"} ]</span>
      </header>

      {decision && <aside className="sample-strip">
        <span>[ Decision // {decision.decision.replaceAll("_"," ")} ]</span>
        <span>{decision.reason}</span>
        {decision.revisit_by && <time>Revisit {decision.revisit_by.slice(0,10)}</time>}
      </aside>}

      <div className="disc-feed">
        {comments.length === 0 ? (
          <EmptyState
            title="No discussion yet"
            body={mayPost
              ? "Add a comment to record what you think of this conclusion. Mention a teammate with @name to pull them in."
              : "Nobody has commented on this problem yet."}
          />
        ) : (
          comments.map((c) => (
            <Thread key={c.id} node={c} onReply={mayPost ? startReply : undefined} activeReply={replyTo} />
          ))
        )}
      </div>

      {mayPost ? (
        <div className="disc-composer">
          {replyTo != null && (
            <div className="disc-replying">
              <span>REPLYING TO COMMENT #{replyTo}</span>
              <button type="button" onClick={() => {
                setReplyTo(null);
                trigger.current?.focus();
              }}>Cancel</button>
            </div>
          )}
          <textarea
            ref={field}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            aria-label="Write a comment"
            placeholder="Add a comment or use @name to mention a teammate…"
            rows={3}
          />
          {postError && <div className="disc-error" role="alert">{postError}</div>}
          <div className="disc-composer__bar">
            <span className="disc-composer__hint">CTRL+ENTER TO POST · ATTRIBUTED TO YOUR ACCOUNT</span>
            <Button variant="primary" size="sm" disabled={!draft.trim() || busy} loading={busy} onClick={submit}>
              {busy ? "Posting…" : "[ Post comment → ]"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="disc-readonly">
          READ-ONLY VIEW · Sign in as a reviewer to join the discussion.
        </div>
      )}
    </div>
  );
}

function Thread({ node, onReply, activeReply }: {
  node: CommentNode;
  onReply?: (id: number) => void;
  activeReply: number | null;
}) {
  return (
    <div className="disc-thread">
      <Bubble node={node} onReply={onReply} activeReply={activeReply} />
      {node.replies.length > 0 && (
        <div className="disc-replies">
          {node.replies.map((r) => (
            <Bubble key={r.id} node={r} activeReply={activeReply} nested />
          ))}
        </div>
      )}
    </div>
  );
}

function Bubble({ node, onReply, activeReply, nested = false }: {
  node: CommentNode;
  onReply?: (id: number) => void;
  activeReply?: number | null;
  nested?: boolean;
}) {
  const when = node.created_at
    ? new Date(node.created_at).toLocaleString(undefined,
        { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";
  return (
    <article className={`disc-card${nested ? " is-nested" : ""}${activeReply === node.id ? " is-target" : ""}`}>
      <div className="disc-avatar" aria-hidden="true">{initialsOf(node.author)}</div>
      <div className="disc-card__body">
        <div className="disc-card__meta">
          <strong>{node.author}</strong>
          <span>· {when}</span>
          {node.edited && <span>· edited</span>}
        </div>
        {node.deleted ? (
          <p className="disc-card__deleted">This comment was deleted.</p>
        ) : (
          <p className="disc-card__text">{node.body}</p>
        )}
        {onReply && !node.deleted && (
          <div className="disc-card__foot">
            <button type="button" className="disc-reply-btn" onClick={() => onReply(node.id)}>
              {activeReply === node.id ? "[ Replying… ]" : "[ Reply ]"}
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
