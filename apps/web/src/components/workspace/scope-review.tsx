"use client";

import type { ScopeReview } from "@scopesnap/validators";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage, webApi } from "@/lib/api";

export function ScopeReviewPanel({ review }: { review: ScopeReview }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setMessage(null);
    try {
      await action();
      router.refresh();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-8 grid gap-10">
      <div>
        <Link href={`/app/projects/${review.projectId}`} className="text-primary inline-flex min-h-12 items-center text-sm">
          Project
        </Link>
        <p className="text-primary mt-4 text-sm tracking-[0.18em] uppercase">Scope</p>
        <h1 className="mt-3 text-4xl font-semibold">Review</h1>
        {review.mock ? (
          <p className="mt-4 text-base">Sample — AI is not configured. This is not a finished estimate.</p>
        ) : null}
        {!review.processingConfigured ? (
          <p className="text-muted mt-4 text-base">
            Scope processing is not configured. Set TRIGGER_SECRET_KEY before a walkthrough can be transcribed.
          </p>
        ) : null}
        {!review.gatewayConfigured && review.processingConfigured ? (
          <p className="text-muted mt-2 text-base">
            No gateway key is set, so a queued run uses the labeled sample instead of a model.
          </p>
        ) : null}
        {review.canEdit ? (
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={pending || !review.processingConfigured}
              className="bg-primary text-primary-foreground min-h-12 rounded-md px-4 disabled:opacity-50"
              onClick={() =>
                void run(async () => {
                  const result = await webApi.scope.prepare.mutate({
                    walkthroughId: review.walkthroughId,
                    startStage: null,
                  });
                  setMessage(
                    result.state === "not_configured"
                      ? "Scope processing is not configured."
                      : result.state === "running"
                        ? "A run is already in progress."
                        : result.state === "ready"
                          ? "This walkthrough already has a finished scope. Run again to replace suggestions."
                          : "Queued.",
                  );
                })
              }
            >
              Prepare scope
            </button>
            <button
              type="button"
              disabled={pending || !review.processingConfigured}
              className="border-border min-h-12 rounded-md border px-4 disabled:opacity-50"
              onClick={() =>
                void run(() =>
                  webApi.scope.prepare.mutate({
                    walkthroughId: review.walkthroughId,
                    startStage: "observe",
                  }),
                )
              }
            >
              Run again from observations
            </button>
          </div>
        ) : (
          <p className="text-muted mt-4 text-sm">An estimator approves suggestions. This role can read the scope.</p>
        )}
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
      </div>

      <section>
        <h2 className="text-2xl font-semibold">Progress</h2>
        <ul className="mt-4 grid gap-2">
          {review.stages.map((stage) => (
            <li key={stage.stage} className="flex justify-between gap-4 text-sm">
              <span>{stage.label}</span>
              <span className="text-muted">{stage.status.replace("_", " ")}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Transcript</h2>
        {review.transcript ? (
          <div className="mt-4 grid gap-3">
            {review.transcript.mock ? <p className="text-sm">Sample transcript.</p> : null}
            {review.transcript.segments.map((segment) => (
              <p key={segment.id} className="text-base">
                <span className="text-muted numeric mr-3 text-sm">
                  {segment.startMs}–{segment.endMs} ms
                </span>
                {segment.text}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-muted mt-4">No transcript yet.</p>
        )}
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Observations</h2>
        {review.observations.length === 0 ? <p className="text-muted mt-4">No model observations yet.</p> : null}
        <ul className="mt-4 grid gap-3">
          {review.observations.map((observation) => (
            <li key={observation.id} className="border-border rounded-md border p-4">
              <p className="text-muted text-sm">
                {observation.kind} · {observation.reviewState}
                {observation.requiresReview ? " · requires review" : ""}
              </p>
              <p className="mt-2">{observation.body}</p>
              {review.canEdit && observation.reviewState === "SUGGESTED" ? (
                <div className="mt-3 flex gap-3">
                  <button type="button" className="text-primary min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.approveObservation.mutate({ id: observation.id }))}>
                    Approve
                  </button>
                  <button type="button" className="min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.rejectObservation.mutate({ id: observation.id }))}>
                    Reject
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Scope</h2>
        {review.sections.length === 0 ? <p className="text-muted mt-4">No scope lines yet. Suggestions stay suggestions until someone approves them.</p> : null}
        {review.sections.map((section) => (
          <div key={section.id} className="mt-6">
            <h3 className="text-lg font-semibold">{section.name}</h3>
            <ul className="mt-3 grid gap-3">
              {section.items.map((item) => (
                <li key={item.id} className="border-border rounded-md border p-4">
                  <p className="text-muted text-sm">
                    {item.reviewState}
                    {item.requiresReview ? " · requires review" : ""} · {item.quantityOrigin}
                  </p>
                  <p className="mt-2 text-base">{item.title}</p>
                  {item.detail ? <p className="text-muted mt-1 text-sm">{item.detail}</p> : null}
                  <p className="numeric mt-2 text-sm">
                    {item.quantity ? `${item.quantity} ${item.unit ?? ""}` : "Quantity missing"}
                  </p>
                  {item.modelTitle !== item.title ? (
                    <p className="text-muted mt-1 text-sm">Model wrote: {item.modelTitle}</p>
                  ) : null}
                  {review.canEdit ? (
                    <div className="mt-3 flex gap-3">
                      <button type="button" className="text-primary min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.approveItem.mutate({ id: item.id }))}>
                        Approve
                      </button>
                      <button type="button" className="min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.rejectItem.mutate({ id: item.id }))}>
                        Reject
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Questions</h2>
        {review.questions.length === 0 ? <p className="text-muted mt-4">No follow-up questions.</p> : null}
        <ul className="mt-4 grid gap-3">
          {review.questions.map((question) => (
            <QuestionRow key={question.id} question={question} canEdit={review.canEdit} pending={pending} run={run} />
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Gaps</h2>
        <p className="text-muted mt-2 text-sm">These are suggestions. Approving one adds a scope line. It does not mean the contractor said it.</p>
        {review.gaps.length === 0 ? <p className="text-muted mt-4">No gap suggestions.</p> : null}
        <ul className="mt-4 grid gap-3">
          {review.gaps.map((gap) => (
            <li key={gap.id} className="border-border rounded-md border p-4">
              <p className="text-muted text-sm">{gap.reviewState}</p>
              <p className="mt-2">{gap.title}</p>
              {gap.detail ? <p className="text-muted mt-1 text-sm">{gap.detail}</p> : null}
              {review.canEdit && gap.reviewState === "SUGGESTED" ? (
                <div className="mt-3 flex gap-3">
                  <button type="button" className="text-primary min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.approveGap.mutate({ id: gap.id }))}>
                    Approve
                  </button>
                  <button type="button" className="min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.rejectGap.mutate({ id: gap.id }))}>
                    Reject
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-2xl font-semibold">Checks</h2>
        {review.checks.length === 0 ? <p className="text-muted mt-4">No open checks.</p> : null}
        <ul className="mt-4 grid gap-2">
          {review.checks.map((check) => (
            <li key={`${check.code}-${check.message}`} className="text-sm">
              {check.message}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function QuestionRow({
  question,
  canEdit,
  pending,
  run,
}: {
  question: ScopeReview["questions"][number];
  canEdit: boolean;
  pending: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [body, setBody] = useState(question.answer ?? "");
  return (
    <li className="border-border rounded-md border p-4">
      <p className="text-muted text-sm">
        {question.status}
        {question.critical ? " · critical" : ""}
      </p>
      <p className="mt-2">{question.body}</p>
      <p className="text-muted mt-1 text-sm">{question.reason}</p>
      {question.answer ? <p className="mt-2 text-sm">Answer: {question.answer}</p> : null}
      {canEdit && question.status === "OPEN" ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => webApi.scope.answerQuestion.mutate({ questionId: question.id, body }));
          }}
        >
          <input
            value={body}
            onChange={(event) => setBody(event.target.value)}
            className="border-border bg-surface min-h-12 rounded-md border px-3"
          />
          <div className="flex gap-3">
            <button type="submit" className="text-primary min-h-12" disabled={pending || body.trim().length === 0}>
              Save answer
            </button>
            <button type="button" className="min-h-12" disabled={pending} onClick={() => void run(() => webApi.scope.dismissQuestion.mutate({ id: question.id }))}>
              Dismiss
            </button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
