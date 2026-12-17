import { useState } from "react";
import type { MissionView } from "@shared/missions";
import type { Guidance } from "@shared/mathCool";
import {
  GUIDE_INTENTS,
  GUIDE_LABELS,
  MATHCOOL_PERSONA,
  guideReply,
  guideWelcome,
  nextGuideRequest,
  type GuideContext,
  type GuideRequest,
} from "@shared/mathCoolIntelligence";
import "./mathCool.css";

export function MathCoolNote({ text }: { text: string }) {
  return (
    <div className="mc-note">
      <svg viewBox="0 0 84 78" width="72" height="68" aria-hidden="true">
        <path d="M30 58Q32 72 42 76Q54 70 55 58" fill="#ff973f" />
        <path d="M37 58L42 71L48 58" fill="#fff692" />
        <path d="M42 23V10" stroke="#3c599d" strokeWidth="5" />
        <circle cx="42" cy="8" r="6" fill="#ffb43a" />
        <rect x="2" y="35" rx="7" width="80" height="20" fill="#7268e6" />
        <rect
          x="10"
          y="17"
          width="64"
          height="47"
          rx="21"
          fill="#fff"
          stroke="#cdd8ff"
          strokeWidth="3"
        />
        <rect x="16" y="24" width="52" height="32" rx="15" fill="#172550" />
        <g fill="#7df5ef">
          <rect x="26" y="33" width="6" height="10" rx="3" />
          <rect x="52" y="33" width="6" height="10" rx="3" />
        </g>
        <path
          d="M37 44Q42 50 47 44"
          fill="none"
          stroke="#fff"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <div>
        <strong>{MATHCOOL_PERSONA.name}</strong>
        <p aria-live="polite">{text}</p>
      </div>
    </div>
  );
}

// A bounded conversation: no textbox, account data, storage, or network calls.
export function MathCoolConversation({ context }: { context: GuideContext }) {
  const [request, setRequest] = useState<GuideRequest | null>(null);
  const current = request?.context === context ? request : null;
  const message = current ? guideReply(current).message : guideWelcome(context);
  return (
    <div className="mc-conversation">
      <p role="status" aria-live="polite" aria-atomic="true">
        {message}
      </p>
      <div className="mc-choices" role="group" aria-label="Ask MathCool">
        {GUIDE_INTENTS.map((intent) => {
          const active = current?.intent === intent;
          const complete = active && current.depth === 1;
          return (
            <button
              key={intent}
              type="button"
              aria-pressed={active}
              aria-disabled={complete}
              onClick={() => {
                if (!complete) {
                  setRequest((previous) =>
                    nextGuideRequest(context, intent, previous),
                  );
                }
              }}
            >
              {complete
                ? GUIDE_LABELS[intent] + " (done)"
                : active
                  ? intent === "hint"
                    ? "Another hint"
                    : "Tell me more"
                  : GUIDE_LABELS[intent]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function MathCoolGuide({ context }: { context: GuideContext }) {
  return (
    <details className="mc-guide">
      <summary>Ask {MATHCOOL_PERSONA.name}</summary>
      <MathCoolConversation key={context} context={context} />
    </details>
  );
}

export function FuelTank({
  q,
  guide,
}: {
  q: NonNullable<MissionView["question"]>;
  guide: Guidance;
}) {
  const [marks, setMarks] = useState<number[]>([]);
  const gap = 10 - q.a;
  const full =
    q.solved || q.kind === "bridge-rest" || q.kind === "bridge-total";
  const extras = q.kind === "make-ten" ? 0 : q.b - (full ? gap : marks.length);
  function cell(index: number, spare: boolean) {
    const marked = marks.includes(index);
    const kind = spare
      ? "spare"
      : index < q.a
        ? "blue"
        : full
          ? "gold"
          : "empty";
    const clickable = guide.interactive && (spare ? full : kind === "empty");
    const css = "mc-cell mc-" + kind + (marked ? " mc-on" : "");
    if (!clickable)
      return <span key={index} className={css} aria-hidden="true" />;
    return (
      <button
        key={index}
        type="button"
        className={css}
        aria-label={
          spare ? `Spare cell ${index + 1}` : `Fuel slot ${index + 1}`
        }
        aria-pressed={marked}
        onClick={() =>
          setMarks((prev) =>
            prev.includes(index)
              ? prev.filter((n) => n !== index)
              : [...prev, index],
          )
        }
      >
        {marked ? "✓" : "+"}
      </button>
    );
  }
  return (
    <section className="mc" aria-label="MathCool fuel tank">
      <MathCoolNote text={guide.message} />
      <div className="mc-board">
        <div
          className="mc-tank"
          role="group"
          aria-label={`Ten spaces. ${q.a} blue cells. ${full ? gap : marks.length} gold cells.`}
        >
          {Array.from({ length: 10 }, (_, i) => cell(i, false))}
        </div>
        {extras > 0 && (
          <>
            <div className="mc-label">{full ? "In reserve" : "Extra fuel"}</div>
            <div
              className="mc-reserve"
              role="group"
              aria-label={`${extras} spare cells`}
            >
              {Array.from({ length: extras }, (_, i) => cell(i, true))}
            </div>
          </>
        )}
        {guide.interactive ? (
          <div className="mc-taps" role="status">
            {full ? "Spare cells counted" : "Cells added"} <b>{marks.length}</b>{" "}
            · Tap again to undo
          </div>
        ) : (
          <div className="mc-label">
            {full
              ? "Full tank · 10 cells"
              : `${q.a} cells on board · Capacity 10`}
          </div>
        )}
      </div>
    </section>
  );
}
