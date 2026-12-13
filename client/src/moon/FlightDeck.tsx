import { StarTrail } from "./StarTrail";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  X,
  Volume2,
  VolumeX,
  RotateCcw,
  Play,
  Check,
  Sparkles,
} from "lucide-react";
import { Rover } from "./Art";
import { trace } from "./flight";
import type { Audience } from "./Expedition";

const tests = [
  {
    stride: 2,
    count: 2,
    prompt: "What two rules could land us on 4?",
    caption:
      "Two hops of two land on 4. Adding the two numbers also gives 4. We need another ride to tell the rules apart.",
  },
  {
    stride: 2,
    count: 3,
    prompt: "Will we land on 5 or 6? How do you know?",
    caption:
      "Adding 2 and 3 gives 5. The rover takes three equal jumps of two, so it lands on 6. Ask your child to point to each hop.",
  },
  {
    stride: 3,
    count: 4,
    prompt: "Can you draw the next path?",
    caption:
      "The number of hops changed, and so did the size of each hop. Ask how your child predicted the landing.",
  },
];
export function FlightDeck({
  audience,
  close,
}: {
  audience: Audience;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const kid = audience === "kids",
    teacher = audience === "teachers";
  const [round, setRound] = useState(kid ? 1 : 0);
  const [phase, setPhase] = useState<"ready" | "moving" | "done">("ready");
  const [mark, setMark] = useState(0);
  const [guess, setGuess] = useState<number | null>(null);
  const [sound, setSound] = useState(false);
  const { stride, count, prompt, caption } = tests[round];
  const stops = trace(stride, count);
  const end = stops[stops.length - 1];
  const moving = phase === "moving",
    done = phase === "done";
  const first = teacher
    ? "Class activity"
    : kid
      ? "Rover test"
      : "Sample replay";
  const max = round === 2 ? 12 : 8;
  const last = round === tests.length - 1;
  useEffect(() => {
    const el = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => {
      window.clearTimeout(timer.current);
      document.body.style.overflow = previous;
      el.close();
      void audio.current?.close();
    };
  }, []);
  function chime(n: number) {
    const ctx = audio.current;
    if (!ctx || ctx.state !== "running") return;
    const tone = ctx.createOscillator(),
      gain = ctx.createGain();
    tone.type = "sine";
    tone.frequency.value = [392, 494, 587, 784, 988][n];
    tone.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    tone.start();
    tone.stop(now + 0.28);
  }
  function toggleSound() {
    if (!sound) {
      try {
        const ctx = (audio.current ??= new AudioContext());
        void ctx
          .resume()
          .then(() => chime(0))
          .catch(() => setSound(false));
      } catch {
        return;
      }
    }
    setSound(!sound);
  }
  function start(prediction: number | null) {
    if (moving) return;
    setGuess(prediction);
    setMark(0);
    setPhase("moving");
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    function hop(n: number) {
      if (n === count) {
        setPhase("done");
        return;
      }
      setMark(stops[n]);
      if (sound) chime(n + 1);
      timer.current = window.setTimeout(
        () => hop(n + 1),
        reduced ? (sound ? 370 : 0) : 600
      );
    }
    timer.current = window.setTimeout(() => hop(0), reduced ? 0 : 220);
  }
  function change(n: number) {
    setMark(0);
    setGuess(null);
    setRound(n);
    setPhase("ready");
  }
  const sub = kid
    ? round === 1
      ? "MathCool thinks it’s 5. What do you think?"
      : "Bigger hops this time. Where will we land?"
    : teacher
      ? "Draw a path. Tell a partner why it works."
      : "A sample mission you can try together.";
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      aria-labelledby="ex-question"
      className={"ex-deck" + (teacher ? " ex-project" : "")}
    >
      <div className="ex-bar">
        <span>
          {first} · {kid ? round : round + 1} of {kid ? 2 : 3}
        </span>
        {typeof AudioContext !== "undefined" && (
          <button
            aria-pressed={sound}
            disabled={moving}
            aria-label="Hop sounds"
            onClick={toggleSound}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
        )}
        <button autoFocus onClick={close} aria-label="Close activity">
          <X />
        </button>
      </div>
      <div className="ex-question">
        <h2 id="ex-question">
          {count} hops of {stride}. Where will we land?
        </h2>
        <p>
          {!done
            ? sub
            : teacher
              ? prompt
              : guess !== null
                ? guess === end
                  ? "You called it! Show MathCool why."
                  : "Let’s count the stops together."
                : "Follow the lit stops, starting at zero."}
        </p>
      </div>
      <div
        className="ex-scene"
        role="img"
        aria-label={"Number line from 0 to " + max + ". Rover at " + mark}
      >
        <div className="ex-track">
          <div className="ex-buggy" style={{ left: (mark * 100) / max + "%" }}>
            {done && !teacher && <StarTrail />}
            <div className={moving && mark ? "ex-hop" : ""} key={mark}>
              <Rover stride={stride} seed={round} />
            </div>
          </div>
          {Array.from({ length: max + 1 }, (_, i) => (
            <span
              style={{ left: (i * 100) / max + "%" }}
              key={i}
              className={
                mark === i
                  ? "hot"
                  : i < mark && (i === 0 || stops.includes(i))
                    ? "lit"
                    : ""
              }
            >
              {i}
            </span>
          ))}
        </div>
      </div>
      <div className="ex-foot" aria-live="polite">
        {moving ? (
          <strong>Count the hops…</strong>
        ) : done ? (
          <div className="ex-result">
            <div className="ex-steps">
              <Check size={22} />
              {[0, ...stops].join("  →  ")}
            </div>
            <p>
              {teacher
                ? round === 0
                  ? "Both 2 + 2 and two hops of 2 land on 4."
                  : round === 1
                    ? "Which rule still works? Show the jump that proves it."
                    : "What if we swapped the size and number of jumps?"
                : kid
                  ? round === 1
                    ? "The rover adds 2 each time. That’s 2 + 2 + 2. Now you can teach me!"
                    : "Four jumps of 3! Can you land on 12 another way?"
                  : caption}
            </p>
            <div className="ex-actions">
              <button className="ex-quiet" onClick={() => start(guess)}>
                <RotateCcw size={17} />
                Replay
              </button>
              {teacher && last ? (
                <button className="ex-launch" onClick={() => change(0)}>
                  Start over <RotateCcw size={17} />
                </button>
              ) : !last ? (
                <button className="ex-launch" onClick={() => change(round + 1)}>
                  {kid ? "Try bigger hops" : "Next ride"}
                  <ArrowRight size={19} />
                </button>
              ) : (
                <a className="ex-launch" href="/teach">
                  <Sparkles size={18} />
                  {kid ? "Teach MathCool" : "Try it together"}
                </a>
              )}
            </div>
          </div>
        ) : kid ? (
          <div className="ex-guesses">
            {(round === 1 ? [5, 6, 7] : [7, 10, 12]).map(n => (
              <button
                key={n}
                onClick={() => start(n)}
                aria-label={"Land on " + n}
              >
                {n}
              </button>
            ))}
          </div>
        ) : (
          <button className="ex-launch" onClick={() => start(null)}>
            <Play size={19} />
            {teacher ? "Reveal the hops" : "Watch the rover"}
          </button>
        )}
      </div>
    </dialog>
  );
}
