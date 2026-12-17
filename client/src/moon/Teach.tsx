import { MathCoolGuide } from "@/components/MathCool";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Check,
  Lightbulb,
  Play,
  Sparkles,
  Store,
  Trash2,
  Orbit,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Rover, Bloom } from "./Art";
import { trace } from "./flight";
import { EngineRoom, ask, type Receipt } from "./EngineRoom";
import { type Note, recall, suggest, same } from "./notebook";
import type { Build, Selection } from "@shared/roverLab";
import "./garden.css";
import "./teach.css";

export default function Teach() {
  const me = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: true,
  });
  const [owner, setOwner] = useState("");
  const student =
    me.data?.userType === "student" && !me.isError ? me.data : null;
  const identity = student
    ? JSON.stringify([student.id, student.openId, student.createdAt])
    : "";
  const [verified, setVerified] = useState("");
  useEffect(() => {
    document.title = "Teach MathCool · MathFuel";
    let active = true;
    async function key() {
      let id = "";
      if (identity && crypto.subtle) {
        const bytes = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode("rover:v1:" + identity)
        );
        id =
          "mf:rover:" +
          Array.from(new Uint8Array(bytes), x =>
            x.toString(16).padStart(2, "0")
          ).join("");
      }
      if (active) {
        setOwner(id);
        setVerified(identity);
      }
    }
    key().catch(() => {
      if (active) {
        setOwner("");
        setVerified(identity);
      }
    });
    return () => {
      active = false;
    };
  }, [identity]);
  if (me.isLoading || verified !== identity)
    return <div className="mg-page tc-wait">Opening the observatory…</div>;
  return <Lab key={owner} owner={owner} />;
}

function read(owner: string) {
  if (!owner) return null;
  try {
    const raw = localStorage.getItem(owner);
    const notes = recall(raw);
    if (raw && !notes) localStorage.removeItem(owner);
    return notes;
  } catch {
    return null;
  }
}
function Lab({ owner }: { owner: string }) {
  const [saved] = useState(() => read(owner));
  const [keep, setKeep] = useState(!!saved);
  const [notes, setNotes] = useState<Note[]>(saved ?? []);
  const [memoryError, setMemoryError] = useState(false);
  const [build, setBuild] = useState<Build>(() => suggest(saved ?? []));
  const [guess, answer] = useState(0);
  const [assisted, help] = useState(false);
  const [guided, guide] = useState(!!saved?.at(-1)?.assisted);
  const [step, move] = useState(0);
  const [state, phase] = useState<"ready" | "running" | "miss" | "landed">(
    "ready"
  );
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [main, setMain] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const path = trace(build.stride, build.hops);
  const landing = path[path.length - 1];
  const locked = state === "running";
  const landed = state === "landed";
  const target = landed ? suggest(notes) : build;
  const predictions =
    main && same(main.input.challenge, target) ? main.output.candidates : [];
  const last = notes.at(-1);
  function save(list: Note[], enabled: boolean) {
    if (!owner) return;
    try {
      if (enabled)
        localStorage.setItem(
          owner,
          JSON.stringify({ time: Date.now(), notes: list })
        );
      else localStorage.removeItem(owner);
      setKeep(enabled);
      setMemoryError(false);
    } catch {
      setMemoryError(true);
      setKeep(false);
    }
  }
  async function run(
    list: Note[],
    challenge: Build,
    select: Selection = "all",
    primary = false
  ) {
    if (!list.length) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setPending(true);
    setError("");
    setReceipt(null);
    if (primary) setMain(null);
    try {
      const result = await ask(
        {
          examples: list.map(({ stride, hops, landing }) => ({
            stride,
            hops,
            landing,
          })),
          challenge,
          select,
        },
        controller.signal
      );
      if (request.current === controller) {
        setReceipt(result);
        if (primary) setMain(result);
      }
    } catch (e) {
      const status =
        e instanceof Error &&
        /^(HTTP [0-9]{3}|Expected JSON|Unreadable JSON|Unexpected result)$/.test(
          e.message
        )
          ? e.message
          : controller.signal.aborted
            ? "Request timed out"
            : e instanceof TypeError
              ? "Network request failed"
              : e instanceof DOMException
                ? "Browser request interrupted"
                : "Connection failed";
      if (request.current === controller) setError(status + ". Try again.");
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) setPending(false);
    }
  }
  useEffect(() => {
    if (saved?.length) void run(saved, suggest(saved), "all", true);
    function sync(e: StorageEvent) {
      if (owner && (e.key === owner || e.key === null))
        window.location.reload();
    }
    window.addEventListener("storage", sync);
    return () => {
      request.current?.abort();
      window.clearTimeout(timer.current);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function choose(x: Build, showTrail = !!last?.assisted) {
    guide(showTrail);
    setBuild(x);
    phase("ready");
    move(0);
    answer(0);
    help(false);
  }
  function launch() {
    if (!guess || locked) return;
    phase("running");
    move(0);
    const delay = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 430;
    function tick(n: number) {
      if (n < path.length) {
        move(path[n]);
        timer.current = window.setTimeout(() => tick(n + 1), delay);
        return;
      }
      if (guess !== landing) {
        phase("miss");
        help(true);
        return;
      }
      phase("landed");
      const note = { ...build, landing, assisted, guided: guided && !assisted };
      const list = notes.some(n => same(n, build))
        ? [...notes.filter(n => !same(n, build)), note]
        : [...notes, note];
      setNotes(list);
      if (keep) save(list, true);
      void run(list, suggest(list), "all", true);
    }
    timer.current = window.setTimeout(() => tick(0), delay ? 180 : 0);
  }
  function reset() {
    request.current?.abort();
    request.current = null;
    setPending(false);
    setMain(null);
    setReceipt(null);
    setError("");
    setNotes([]);
    save([], false);
    choose(suggest([]), false);
  }
  const legend =
    predictions.length > 1
      ? "I have a few ideas. Can you rule one out?"
      : predictions.length === 1
        ? "One rule fits every run so far. Try to fool me!"
        : guided
          ? "Try counting in jumps again. I'll show the trail."
          : "You’re the teacher. Where will I land?";
  return (
    <div className="mg-page tc-page">
      <main className="mg-wrap">
        <header className="tc-header">
          <a href="/moon-garden">
            <ArrowLeft size={18} /> Moon Garden
          </a>
          <strong>
            Math<b>Fuel</b>
          </strong>
          <EngineRoom
            examples={notes}
            count={notes.length}
            receipt={receipt}
            target={target}
            pending={pending}
            error={error}
            run={(x, q) => run(notes, x, q)}
          />
        </header>
        <MathCoolGuide context="teach" />
        <section className="tc-sky">
          <div className="tc-mast">
            <div>
              <div className="mg-kicker">
                <Orbit size={18} />
                Lunar observatory
              </div>
              <h1>
                Teach <span>MathCool</span>
              </h1>
            </div>
            <div className="tc-counter">
              <Sparkles size={16} />
              {notes.length} {notes.length === 1 ? "run" : "runs"} taught
            </div>
          </div>
          <div className="tc-track">
            <div
              className="tc-car"
              style={{
                left: (step / 18) * 100 + "%",
                marginLeft: step === 0 ? "9px" : step === 18 ? "-9px" : "0px",
              }}
            >
              <div key={step} className={locked ? "tc-bounce" : ""}>
                <Rover stride={build.stride} />
              </div>
            </div>
            {Array.from({ length: 19 }, (_, n) => (
              <span
                key={n}
                className={
                  n === step
                    ? "here"
                    : (assisted || guided || landed || locked) &&
                        path.includes(n)
                      ? "mark"
                      : ""
                }
              >
                {n}
              </span>
            ))}
          </div>
        </section>
        <div className="tc-console">
          <section className="tc-panel tc-build">
            <h2>
              {landed ? (
                <>
                  <Check />
                  You taught me a run!
                </>
              ) : (
                <>
                  <Orbit />
                  Invent a test
                </>
              )}
            </h2>
            {landed ? (
              <>
                <div className="tc-path">{path.join("  →  ")}</div>
                <p>
                  {build.hops} {build.hops === 1 ? "hop" : "hops"} of{" "}
                  {build.stride} landed on <strong>{landing}</strong>.{" "}
                  {assisted || guided
                    ? "You followed the trail."
                    : "You predicted it!"}
                </p>
                <button className="mg-go" onClick={() => choose(target)}>
                  Try {target.stride} × {target.hops} <ArrowRight size={19} />
                </button>
                <button className="tc-link" onClick={() => choose(build)}>
                  Design my own test
                </button>
              </>
            ) : (
              <>
                <fieldset disabled={locked}>
                  {(["stride", "hops"] as const).map(k => (
                    <div
                      key={k}
                      className="tc-choices"
                      role="group"
                      aria-label={k === "stride" ? "Stride" : "Hops"}
                    >
                      <strong>
                        {k === "stride" ? "Steps per hop" : "Hops"}
                      </strong>
                      <div>
                        {Array.from(
                          { length: k === "stride" ? 3 : 6 },
                          (_, i) => (
                            <button
                              key={i}
                              aria-pressed={build[k] === i + 1}
                              onClick={() => choose({ ...build, [k]: i + 1 })}
                            >
                              {i + 1}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                  <div className="tc-answer">
                    <label>
                      My landing
                      <select
                        aria-label="My landing"
                        value={guess}
                        onChange={e => answer(Number(e.target.value))}
                      >
                        <option value={0}>?</option>
                        {Array.from({ length: 18 }, (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="mg-go"
                      disabled={!guess}
                      onClick={launch}
                    >
                      <Play size={18} />
                      {locked
                        ? "Hopping…"
                        : state === "miss"
                          ? "Try again"
                          : "Test it"}
                    </button>
                  </div>
                </fieldset>
                <div role="status">
                  {state === "miss" ? (
                    <p>
                      Our rover reached {landing}. Count the lit stops and try
                      again.
                    </p>
                  ) : assisted || guided ? (
                    <p>Count the stops · {path.join(" → ")}</p>
                  ) : (
                    <button
                      className="tc-link"
                      disabled={locked}
                      onClick={() => help(true)}
                    >
                      <Lightbulb size={17} />
                      Light the trail
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
          <section className="tc-panel tc-coach" aria-live="polite">
            <div className="tc-face">
              <i aria-hidden="true" />
              <div>
                <small>MathCool</small>
                <h2>{legend}</h2>
              </div>
            </div>
            {predictions.length ? (
              <>
                <p>
                  For{" "}
                  <b>
                    {target.hops} {target.hops === 1 ? "hop" : "hops"} of{" "}
                    {target.stride}
                  </b>
                  , my {predictions.length > 1 ? "guesses are" : "guess is"}
                </p>
                <div className="tc-fits">
                  {predictions.map(p => (
                    <b key={p.rule}>
                      {p.rule} → {p.prediction}
                    </b>
                  ))}
                </div>
                {notes.length > 1 ? (
                  <p>
                    Open the secret door. Show me only the first run. Does my
                    guess change?
                  </p>
                ) : (
                  <p>
                    The key is glowing! Open the secret door to see the row you
                    made.
                  </p>
                )}
              </>
            ) : pending ? (
              <p>Reading the rover table…</p>
            ) : notes.length ? (
              <button
                className="tc-btn"
                disabled={locked}
                onClick={() => run(notes, target, "all", true)}
              >
                Ask MathCool to predict
              </button>
            ) : (
              <>
                <p>Give me two examples and see if I can discover the rule.</p>
                <p>
                  Start with <b>2 hops of 2</b>. Pick your landing, then test it
                  to find a secret key.
                </p>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </section>
        </div>
        {main && <Discovery notes={notes} result={main} />}
        {notes.length > 0 && (
          <Market
            notes={notes}
            choose={x => {
              choose(x);
              window.scrollTo(0, 0);
            }}
            locked={locked}
          />
        )}
        <details className="tc-notes">
          <summary>
            <BookOpen size={18} /> My notebook · {notes.length} / 18 runs
          </summary>
          <p>
            MathCool remembers your builds, trails and retries. After a hint or
            retry it lights the next trail, then lets you try without it.
            Repeating a build replaces its earlier run. Predictions use just the
            rover numbers.
          </p>
          {notes.map(n => (
            <p key={n.stride + "-" + n.hops}>
              {n.hops} hops of {n.stride} → {n.landing} ·{" "}
              {n.assisted
                ? "with trail or retry"
                : n.guided
                  ? "with a suggested trail"
                  : "no trail or retry"}
            </p>
          ))}
          {owner ? (
            <label>
              <input
                type="checkbox"
                checked={keep}
                onChange={e => save(notes, e.target.checked)}
              />{" "}
              Remember on this device for 30 days after my last save. Use only
              on a private device. Uncheck to remove saved runs.
            </label>
          ) : (
            <p>This notebook lasts until you leave or reload the page.</p>
          )}
          {memoryError && (
            <p role="alert">
              Couldn’t update device storage. Check your browser’s site data.
            </p>
          )}
          <button className="tc-link" disabled={locked} onClick={reset}>
            <Trash2 size={17} />
            Forget runs and start over
          </button>
        </details>
      </main>
    </div>
  );
}
function Market({
  notes,
  choose,
  locked,
}: {
  notes: Note[];
  choose: (b: Build) => void;
  locked: boolean;
}) {
  const [goal, setGoal] = useState(6);
  const [pick, setPick] = useState(0);
  const routes = [2, 3].map(stride => ({ stride, hops: goal / stride }));
  const missing = routes.find(b => !notes.some(n => same(n, b)));
  return (
    <section className="tc-panel tc-market">
      <Bloom kind={1} />
      <div>
        <h2>
          <Store size={21} />
          Moon Market
        </h2>
        <p>
          A gardener pays 10 coins for a seed delivery. Each hop costs 1 coin.
          Which rover keeps more?
        </p>
        <div className="tc-market-row">
          Deliver to{" "}
          {[6, 12].map(n => (
            <button
              disabled={locked}
              key={n}
              aria-pressed={goal === n}
              onClick={() => {
                setGoal(n);
                setPick(0);
              }}
            >
              Flag {n}
            </button>
          ))}
        </div>
        {missing ? (
          <button
            disabled={locked}
            className="tc-btn"
            onClick={() => choose(missing)}
          >
            Test route · {missing.hops} hops of {missing.stride}{" "}
            <ArrowRight size={16} />
          </button>
        ) : (
          <>
            <div className="tc-market-row">
              {routes.map(b => (
                <button
                  key={b.stride}
                  aria-pressed={pick === b.stride}
                  onClick={() => setPick(b.stride)}
                >
                  {b.hops} hops of {b.stride}
                </button>
              ))}
            </div>
            {pick > 0 && (
              <p role="status">
                10 − {goal / pick} = {10 - goal / pick} coins left.{" "}
                {pick === 3
                  ? "Best profit! You saved " +
                    (goal / 2 - goal / 3) +
                    " coins by taking longer steps."
                  : "Try longer steps. Can you spend less?"}
              </p>
            )}
            {pick === 3 && (
              <a
                className="tc-link"
                href="/shop"
                target="_blank"
                rel="noopener noreferrer"
              >
                Explore the MathFuel shop <ArrowRight size={16} />
              </a>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Discovery({ notes, result }: { notes: Note[]; result: Receipt }) {
  const [audience, show] = useState<"Me" | "Family" | "Class">("Me");
  const first = notes[0];
  const proof = notes.find(n => n.stride + n.hops !== n.landing);
  if (
    first?.stride !== 2 ||
    first.hops !== 2 ||
    !proof ||
    result.output.candidates.length !== 1
  )
    return null;
  const { stride, hops, landing } = proof;
  const unseen = [
    { stride: 3, hops: 4 },
    { stride: 2, hops: 5 },
    { stride: 3, hops: 5 },
    { stride: 3, hops: 6 },
  ].find(b => !notes.some(n => same(n, b)));
  return (
    <section className="tc-panel tc-story">
      <div className="mg-kicker">
        <Sparkles size={18} /> My discovery
      </div>
      <h2>One more ride changed my robot’s mind.</h2>
      <div
        className="tc-switch"
        role="group"
        aria-label="Explain my discovery to"
      >
        {(["Me", "Family", "Class"] as const).map(a => (
          <button key={a} aria-pressed={audience === a} onClick={() => show(a)}>
            {a}
          </button>
        ))}
      </div>
      <div className="tc-proof">
        <div>
          <small>01 · Two possible rules</small>
          <strong>2 + 2 = 4</strong>
          <strong>2 × 2 = 4</strong>
        </div>
        <div>
          <small>02 · My test</small>
          <strong>
            {hops} hops of {stride}
          </strong>
          <strong>{trace(stride, hops).join(" → ")}</strong>
        </div>
        <div>
          <small>03 · What survived?</small>
          <span>Adding predicts {stride + hops}</span>
          <strong>
            {stride} × {hops} = {landing}
          </strong>
        </div>
      </div>
      <p aria-live="polite">
        {audience === "Me"
          ? "My first ride fit both rules. I found a ride where adding gave the wrong landing. Can I find another?"
          : audience === "Family"
            ? "Ask me why the first ride tricked MathCool. Then let me show you the decisive ride with toy cars, blocks or footsteps."
            : unseen
              ? "Ask the class to predict " +
                unseen.hops +
                " hops of " +
                unseen.stride +
                ". Have partners draw the jumps and explain why addition of the two inputs fails."
              : "Ask partners to explain why swapping stride and hops preserves the landing but changes the battery cost."}
      </p>
    </section>
  );
}
