import { MathCoolGuide } from "@/components/MathCool";
import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  ChevronLeft,
  Flame,
  Flag,
  Lightbulb,
  Minus,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  Leaf,
  Play,
  Check,
  Orbit,
  ShoppingBag,
  Compass,
  BookOpen,
  LogOut,
  Settings2,
} from "lucide-react";
import { Bloom, Rover } from "./Art";
import { sites, seeds, trace, advise } from "./flight";
import "./garden.css";

export function GardenHeader({
  logout,
  home = "/dashboard",
}: {
  logout?: () => void;
  home?: string;
}) {
  return (
    <header className="mg-head">
      <a href={home} className="mg-logo">
        <i>
          <Flame size={23} fill="#ffd15f" />
        </i>
        <span>
          Math<b>Fuel</b>
        </span>
      </a>
      <nav>
        {logout && <a href="/explore" aria-label="Explore MathFuel"><Orbit size={20} /> Explore</a>}
        {logout ? (
          <>
            <a href="/skills">
              <Compass size={19} />
              Skills
            </a>
            <a href="/parent">
              <BookOpen size={18} />
              Parent
            </a>
            <button aria-label="Log out" onClick={logout}>
              <LogOut size={18} />
            </button>
          </>
        ) : (
          <a href={home}>
            <ChevronLeft size={18} />
            Back to MathFuel
          </a>
        )}
      </nav>
    </header>
  );
}

export function GardenIntro({
  onStart,
  initial = 0,
}: {
  onStart?: (seed: number) => void;
  initial?: number;
}) {
  const [seed, setSeed] = useState(initial);
  return (
    <section className="mg-hero">
      <div className="mg-copy">
        <div className="mg-kicker">
          <Orbit size={19} />
          MathCool’s rover lab
        </div>
        <h1>
          Moon <span>Garden</span>
        </h1>
        <p>Can you grow a garden on the Moon?</p>
        <p>Pick a seed. Build a rover. Help it grow.</p>
        <div className="mg-choices" role="group" aria-label="Choose your seed">
          {seeds.map((s, i) => (
            <button
              type="button"
              key={s}
              aria-pressed={i === seed}
              onClick={() => setSeed(i)}
            >
              <Bloom kind={i} />
              <span>{s}</span>
              {seed === i && (
                <i>
                  <Check size={13} strokeWidth={4} />
                </i>
              )}
            </button>
          ))}
        </div>
        <button
          className="mg-go"
          onClick={() =>
            onStart
              ? onStart(seed)
              : window.location.assign("/moon-garden?seed=" + seed)
          }
        >
          Build my rover <ArrowRight size={23} />
        </button>
        <a href="/teach" className="mg-teach">
          Teach MathCool <ArrowRight size={18} />
        </a>
      </div>
    </section>
  );
}

export function ChildHome({
  name,
  logout,
  children,
}: {
  name: string;
  logout: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="mg-page">
      <div className="mg-wrap">
        <GardenHeader logout={logout} />
        <GardenIntro />
        <div className="mg-explore">
          <h2>Where to next, {name}?</h2>
          <a href="/skills">
            All skills <ArrowRight size={18} />
          </a>
        </div>
        <div className="mg-trails">
          {(
            [
              [
                "/missions/make-ten",
                "Fuel station",
                "Make ten",
                <span className="mg-mini" key="tank">
                  {Array.from({ length: 10 }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>,
              ],
              [
                "/missions/bridge-ten",
                "Star bridge",
                "Add past ten",
                <Orbit key="orbit" />,
              ],
              ["/shop", "My shop", "Run a store", <ShoppingBag key="bag" />],
              [
                "/practice",
                "Practice",
                "Pick a challenge",
                <Compass key="compass" />,
              ],
            ] as const
          ).map(([href, title, sub, icon]) => (
            <a key={href} href={href}>
              <i>{icon}</i>
              <span>
                <b>{title}</b>
                <small>{sub}</small>
              </span>
              <ArrowRight size={18} />
            </a>
          ))}
        </div>
        <details className="mg-details">
          <summary>
            <Settings2 size={18} />
            My progress, missions & family link
          </summary>
          <div className="space-y-5">{children}</div>
        </details>
      </div>
    </div>
  );
}
function chime(beat: number) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.frequency.value = 310 * Math.pow(2, beat / 8);
    g.gain.value = 0.035;
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.25);
    o.onended = () => void ctx.close();
  } catch {
    /* Quiet mode works without Web Audio. */
  }
}

type Trial = { stride: number; charges: number };
function Drive({ seed, reset }: { seed: number; reset: () => void }) {
  const [stage, setStage] = useState(0),
    [stride, setStride] = useState(2),
    [charges, setCharges] = useState(2);
  const [moving, setMoving] = useState(false),
    [step, setStep] = useState(0),
    [done, setDone] = useState(false);
  const [hint, setHint] = useState(false),
    [audio, setAudio] = useState(false),
    [history, setHistory] = useState<Trial[]>([]);
  const [finished, setFinished] = useState(false),
    [guess, setGuess] = useState<number | null>(null);
  const [garden, setGarden] = useState<number[]>([]);
  const [custom, setCustom] = useState(0),
    [designs, setDesigns] = useState<number[]>([]);
  const site = custom
      ? {
          flag: custom,
          limit: 6,
          hint: "Try other wheels. Count their steps until you reach the flag.",
        }
      : sites[stage],
    track = trace(stride, charges),
    max = Math.max(12, track.at(-1)!);
  const position = step * stride,
    win = done && position === site.flag,
    locked = moving || win;
  const last = history.at(-1);
  const solved = designs.length === 2;
  function invent(goal: number) {
    setCustom(goal);
    setDesigns([]);
    setStride(1);
    setCharges(2);
    setHistory([]);
    setHint(false);
    clear();
    setFinished(false);
  }
  const anchor = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!moving) return;
    const id = setTimeout(
      () => {
        if (step < charges) {
          setStep(n => n + 1);
          if (audio) chime(step + 1);
        } else {
          setMoving(false);
          setDone(true);
          setHistory(h => [...h.slice(-2), { stride, charges }]);
          if (position === site.flag) {
            if (custom)
              setDesigns(prev =>
                prev.includes(stride) ? prev : [...prev, stride]
              );
            else setGarden(g => [...g, (seed + stage) % 3]);
            if (audio) chime(10);
          }
        }
      },
      step === 0 ? 180 : 490
    );
    return () => clearTimeout(id);
  }, [
    step,
    moving,
    charges,
    stride,
    audio,
    position,
    stage,
    seed,
    site.flag,
    custom,
  ]);
  function clear() {
    setDone(false);
    setStep(0);
    setGuess(null);
  }
  function change(fn: () => void) {
    if (locked) return;
    clear();
    fn();
  }
  function run() {
    if (locked) return;
    setDone(false);
    setStep(0);
    setMoving(true);
    if (audio) chime(0);
  }
  function next() {
    if (custom && !solved) {
      clear();
      setStride(stride === 2 ? 3 : 2);
      setCharges(1);
      setHint(false);
      return;
    }
    if (stage === 2) {
      setFinished(true);
      return;
    }
    setStage(stage + 1);
    setHistory([]);
    setHint(false);
    setStride(1);
    setCharges(3);
    clear();
    anchor.current?.focus();
  }
  const goal = site.flag;
  const info =
    win && custom
      ? solved
        ? "Two different designs. One landing spot!"
        : "You got there! Now find another way with different wheels."
      : done
        ? advise(goal, stride, charges, site.limit)
        : moving
          ? `Hop ${step} of ${charges} · ${position} steps`
          : hint
            ? site.hint
            : custom
              ? "Find two ways to reach the same flag. Try changing both parts."
              : last
                ? `Last time you reached ${last.charges * last.stride}. What will change this time?`
                : stage === 0
                  ? "Can you park on the flag? Try changing one part."
                  : stage === 1
                    ? "Fewer batteries this time. Can you still go farther?"
                    : "Can you reach an odd number with just four batteries or less?";
  if (finished)
    return (
      <section className="mg-victory">
        <div className="mg-victory-art" />
        <div className="mg-recap">
          <div className="mg-kicker">3 deliveries complete</div>
          <h1>You grew a moon garden!</h1>
          <div className="mg-bouquet">
            {garden.map((kind, i) => (
              <div key={i}>
                <Bloom kind={kind} />
                <b>{seeds[kind]}</b>
              </div>
            ))}
          </div>
          <p>
            {custom
              ? "Which design used less power? How do you know?"
              : "Can you reach one flag two different ways?"}
          </p>
          <div className="mg-invent">
            <b>Pick a flag for your own challenge</b>
            <div>
              {[4, 6, 12].map(n => (
                <button key={n} onClick={() => invent(n)}>
                  <Flag size={16} /> {n}
                </button>
              ))}
            </div>
          </div>
          <button className="mg-go" onClick={reset}>
            Grow another garden <RotateCcw size={19} />
          </button>
          <a href="/teach">Teach MathCool <ArrowRight size={18} /></a>
          <a href="/missions/make-ten">
            Explore Make Ten <ArrowRight size={18} />
          </a>
        </div>
      </section>
    );
  return (
    <section>
      <div className="mg-mast">
        <div>
          <div className="mg-brow">
            Moon Garden ·{" "}
            {custom ? "Inventor mode" : "Delivery " + (stage + 1) + " of 3"}
          </div>
          <h1 tabIndex={-1} ref={anchor}>
            {custom ? (
              <>
                Reach <em>{goal}</em> two ways.
              </>
            ) : (
              <>
                Bring {seeds[(seed + stage) % 3]} to flag <em>{goal}</em>.
              </>
            )}
          </h1>
        </div>
        <div className="mg-tools">
          <button
            onClick={() => setAudio(!audio)}
            aria-label={audio ? "Mute chimes" : "Turn on chimes"}
            aria-pressed={audio}
          >
            {audio ? <Volume2 /> : <VolumeX />}
          </button>
          <button disabled={moving} onClick={reset} aria-label="Restart garden">
            <RotateCcw />
          </button>
        </div>
      </div>
      <div
        className="mg-land"
        aria-label={`Rover position ${position}. Flag at ${goal}.`}
      >
        <div className="mg-sky">
          <span>
            <Leaf size={17} />
            {garden.length} / 3
          </span>
          {garden.map(k => (
            <Bloom kind={k} key={k} />
          ))}
        </div>
        <div className="mg-lane">
          <div className="mg-flag" style={{ left: (goal / max) * 100 + "%" }}>
            {win ? (
              <Bloom kind={(seed + stage) % 3} />
            ) : (
              <b>
                <Flag fill="currentColor" size={18} /> {goal}
              </b>
            )}
          </div>
          <div
            className={"mg-rig " + (moving ? "mg-moving" : "")}
            style={{ left: (position / max) * 100 + "%" }}
          >
            <div key={step} className={moving && step ? "mg-hop" : ""}>
              <Rover stride={stride} seed={(seed + stage) % 3} />
            </div>
          </div>
          <div className="mg-line" />
          {Array.from({ length: max + 1 }, (_, n) => (
            <span
              key={n}
              style={{ left: (n / max) * 100 + "%" }}
              className={
                "mg-mark " +
                (n === goal ? "goal " : "") +
                (n === position ? "here " : "") +
                (track.slice(0, step).includes(n) ? "visited " : "") +
                (guess === n ? "guessed " : "") +
                (max > 12 && n % 2 ? "odd" : "")
              }
            >
              {n}
            </span>
          ))}
        </div>
      </div>
      <div className={"mg-voice " + (win ? "won" : "")}>
        <div className="mg-face" aria-hidden="true" />
        <div role="status">
          <b>MathCool</b> {info}
          {done && guess !== null && (
            <span>
              {" "}
              You predicted {guess}
              {guess === position ? " — spot on!" : "."}
            </span>
          )}
        </div>
        {!win && (
          <button
            aria-pressed={hint}
            disabled={moving}
            onClick={() => {
              setHint(!hint);
              if (done) clear();
            }}
          >
            <Lightbulb size={18} />
            {hint ? "Hide clue" : "Clue"}
          </button>
        )}
      </div>
      {win ? (
        <div className="mg-success">
          <div>
            <strong>{track.join(" → ")}</strong>
            <p>
              {custom
                ? designs.length + " of 2 designs found"
                : stage < 2
                  ? "Your next seed is ready."
                  : "All three seeds have sprouted!"}
            </p>
          </div>
          <button className="mg-go" onClick={next}>
            {custom && !solved
              ? "Try another way"
              : stage === 2
                ? "See my garden"
                : "Next delivery"}{" "}
            <ArrowRight size={21} />
          </button>
        </div>
      ) : (
        <div className="mg-controls">
          <fieldset disabled={locked}>
            <legend>1. Pick wheels</legend>
            <div className="mg-wheels">
              {[1, 2, 3].map(n => (
                <button
                  key={n}
                  disabled={custom > 0 && designs.includes(n)}
                  aria-pressed={n === stride}
                  onClick={() => change(() => setStride(n))}
                >
                  <i style={{ width: 20 + n * 4, height: 20 + n * 4 }} />
                  {n} {n === 1 ? "step" : "steps"}
                </button>
              ))}
            </div>
            <small>Each wheel sets the hop size.</small>
          </fieldset>
          <fieldset disabled={locked}>
            <legend>2. Set power</legend>
            <div className="mg-power">
              <button
                disabled={charges === 1}
                onClick={() => change(() => setCharges(charges - 1))}
                aria-label="Less power"
              >
                <Minus />
              </button>
              <strong>
                {charges} {charges === 1 ? "hop" : "hops"}
              </strong>
              <button
                disabled={charges >= site.limit}
                onClick={() => change(() => setCharges(charges + 1))}
                aria-label="More power"
              >
                <Plus />
              </button>
            </div>
            <div
              className="mg-battery"
              aria-label={`${charges} of ${site.limit} batteries`}
            >
              {Array.from({ length: site.limit }, (_, i) => (
                <i key={i} className={i < charges && i >= step ? "lit" : ""} />
              ))}
            </div>
            <small>Up to {site.limit} hops this trip</small>
          </fieldset>
          <fieldset disabled={locked}>
            <legend>3. Test it</legend>
            <label className="mg-predict">
              My guess{" "}
              <select
                aria-label="Predict your landing"
                value={guess ?? ""}
                onChange={e =>
                  setGuess(
                    e.target.value === "" ? null : Number(e.target.value)
                  )
                }
              >
                <option value="">?</option>
                {Array.from({ length: 19 }, (_, i) => (
                  <option value={i} key={i}>
                    {i}
                  </option>
                ))}
              </select>
            </label>
            <button className="mg-go" onClick={run}>
              <Play size={18} fill="currentColor" />
              {moving ? "Rolling…" : done ? "Test again" : "Go, rover!"}
            </button>
          </fieldset>
        </div>
      )}
      {custom > 0 && designs.length > 0 && (
        <div className="mg-found">
          Your designs{" "}
          {designs.map(n => (
            <b key={n}>
              {goal / n} × {n} = {goal}
            </b>
          ))}
        </div>
      )}
      <div className="mg-log">
        {history.length > 0 && (
          <div>
            <b>Test log</b>
            {history.slice(-3).map((t, i) => (
              <span key={i}>
                {t.charges} × {t.stride} = {t.stride * t.charges}
              </span>
            ))}
          </div>
        )}
        <small>Free play · No scores or personal details saved</small>
      </div>
    </section>
  );
}
export default function Garden() {
  const raw = new URLSearchParams(window.location.search).get("seed");
  const [seed, setSeed] = useState<number | null>(
    raw && /^[012]$/.test(raw) ? Number(raw) : null
  );
  useEffect(() => {
    document.title = "Moon Garden · MathFuel";
    window.scrollTo(0, 0);
  }, [seed]);
  return (
    <div className="mg-page">
      <div className="mg-wrap">
        <GardenHeader home={raw ? "/dashboard" : "/explore"} />
        <MathCoolGuide context="garden" />
        {seed === null ? (
          <>
            <GardenIntro onStart={setSeed} />
            <p className="mg-free">
              Free play · Three deliveries · No sign-in needed
            </p>
          </>
        ) : (
          <Drive seed={seed} reset={() => setSeed(null)} />
        )}
      </div>
    </div>
  );
}
