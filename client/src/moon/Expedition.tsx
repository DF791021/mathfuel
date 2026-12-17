import { MathCoolConversation } from "@/components/MathCool";
import { StarTrail } from "./StarTrail";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowDown,
  Play,
  Users,
  Compass,
  GraduationCap,
  Orbit,
  Flame,
  KeyRound,
  ChevronRight,
  Printer,
  Leaf,
  Store,
  Sparkles,
  BookOpen,
  Copy,
  Check,
  MessageCircle,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Rover } from "./Art";
import { FlightDeck } from "./FlightDeck";
import "./expedition.css";

export type Audience = "kids" | "parents" | "teachers";
const doors = [
  { key: "kids", label: "Kids", icon: Compass },
  { key: "parents", label: "Parents", icon: Users },
  { key: "teachers", label: "Teachers", icon: GraduationCap },
] as const;
function readAudience(): Audience {
  const hash = location.hash.slice(1);
  return doors.find(d => d.key === hash)?.key ?? "kids";
}
const copy = {
  kids: {
    tag: "You take the wheel",
    line: "Ride with",
    accent: "MathCool",
    body: "MathCool thinks 3 hops of 2 will land on 5. Where do you think you’ll land?",
    start: "Let’s ride",
    secondary: "Pick a mission",
    section: "Choose your next adventure",
  },
  parents: {
    tag: "Ages 6–8  ·  Play together",
    line: "See how your",
    accent: "child thinks.",
    body: "Step through a robot’s mistake. Then let your child take the wheel and explain it to you.",
    start: "See a sample replay",
    secondary: "Family guide",
    section: "Three ways to play together",
  },
  teachers: {
    tag: "Grades 1–2  ·  5 minutes",
    line: "One rover.",
    accent: "Many ideas.",
    body: "Put a rover on the board. Ask for predictions, reveal the jumps and let partners defend their thinking.",
    start: "Start class activity",
    secondary: "Lesson plan",
    section: "Take the idea further",
  },
};
const missions = [
  {
    name: "Moon Garden",
    url: "/moon-garden",
    art: "garden",
    icon: Leaf,
    type: "Engineering",
    kids: "Build a rover and deliver three tiny seeds.",
    parents: "Ask which rover can reach the flower using fewer hops.",
    teachers:
      "Compare routes to the same flag. Count the batteries each route uses.",
  },
  {
    name: "Teach MathCool",
    url: "/teach",
    art: "valley",
    icon: Orbit,
    type: "Math & AI",
    kids: "Invent a test. Find the key to the robot’s secret door.",
    parents: "Let your child show you which run changed the robot’s guess.",
    teachers:
      "Use two examples to test a rule. Open the SQL lab and hide one row.",
  },
  {
    name: "My Shop",
    url: "/shop",
    art: "market",
    icon: Store,
    type: "Business",
    kids: "Set a price and meet ten pretend shoppers.",
    parents: "Compare two price ideas. Which visitors would buy a shirt?",
    teachers: "Use ten fictional customers to explore prices and total sales.",
  },
];
export default function Expedition() {
  const [audience, setAudience] = useState<Audience>(readAudience);
  const [play, setPlay] = useState(false);
  const [pilot, setPilot] = useState(false);
  const pilotButton = useRef<HTMLButtonElement>(null);
  function launch() {
    setPilot(false);
    setPlay(true);
  }
  const me = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const home = me.data?.userType === "parent" ? "/parent" : "/dashboard";
  const guide = useRef<HTMLElement>(null);
  const missionsRef = useRef<HTMLElement>(null);
  const text = copy[audience];
  useEffect(() => {
    const sync = () => {
      setAudience(readAudience());
      setPlay(false);
      setPilot(false);
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  useEffect(() => {
    document.title =
      "MathFuel · " +
      (audience === "kids"
        ? "Ride with MathCool"
        : audience === "teachers"
          ? "For teachers"
          : "For parents");
  }, [audience]);
  useEffect(() => {
    if (me.data && location.pathname === "/" && !location.hash)
      window.location.replace(home);
  }, [me.data, home]);
  function jump() {
    const spot = audience === "kids" ? missionsRef.current : guide.current;
    spot?.focus({ preventScroll: true });
    spot?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <div className="ex-page" data-group={audience}>
      <header className="ex-wrap ex-nav">
        <a className="ex-brand" href="/explore" aria-label="MathFuel home">
          <span>
            <Flame fill="#ffae32" strokeWidth={2.35} size={34} />
            <i />
          </span>
          Math<b>Fuel</b>
        </a>
        <nav aria-label="Choose your view">
          {doors.map(({ key, label, icon: Icon }) => (
            <a
              key={key}
              href={"/explore#" + key}
              aria-current={audience === key ? "page" : undefined}
              onClick={e => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                if (audience !== key || location.pathname !== "/explore")
                  history.pushState(null, "", "/explore#" + key);
                setAudience(key);
                setPilot(false);
              }}
            >
              <Icon size={18} />
              {label}
            </a>
          ))}
        </nav>
        <a className="ex-sign" href={me.data ? home : "/login"}>
          {me.data ? "Dashboard" : "Sign in"}
          <ArrowRight size={17} />
        </a>
      </header>
      <main>
        <section className="ex-hero">
          <div className="ex-backdrop">
            <img
              src="/moon/liftoff.webp"
              alt="A young explorer launches her rover off a glowing ridge in a spray of stars with MathCool beside her."
              fetchPriority="high"
              className="ex-art"
            />
            {audience === "kids" && <StarTrail big />}
            <button
              className="ex-pilot"
              aria-label="Meet MathCool"
              ref={pilotButton}
              aria-expanded={pilot}
              onClick={() => setPilot(!pilot)}
            >
              <span>
                <MessageCircle size={17} /> MathCool
              </span>
            </button>
          </div>
          {pilot && (
            <div
              className={audience === "kids" ? "ex-hello ex-hello-guide" : "ex-hello"}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  setPilot(false);
                  pilotButton.current?.focus();
                }
              }}
            >
              <button
                className="ex-dismiss"
                aria-label="Close introduction"
                autoFocus
                onClick={() => {
                  setPilot(false);
                  pilotButton.current?.focus();
                }}
              >
                <X size={19} />
              </button>
              <b>Hi, I’m MathCool!</b>
              {audience === "kids" ? (
                <MathCoolConversation context="rover" />
              ) : (
                <p>
                  You're driving. I'm counting. I added 3 and 2 to get 5. Does a
                  rover work that way? Let’s find out.
                </p>
              )}
              <button onClick={launch} className="ex-quiet">
                {text.start}
                <ArrowRight size={18} />
              </button>
            </div>
          )}
          <div className="ex-wrap ex-intro" key={audience}>
            <div className="ex-kicker">
              <Sparkles size={18} />
              {text.tag}
            </div>
            <h1>
              {text.line}
              <br />
              <em>
                {text.accent}
                {audience === "kids" && (
                  <svg aria-hidden="true" viewBox="0 0 330 23">
                    <path
                      fill="currentColor"
                      d="M3 21C79 3 215 -8 304 8Q326 12 327 20C308 9 198 7 118 13Q37 19 3 21Z"
                    />
                  </svg>
                )}
              </em>
            </h1>
            <p>{text.body}</p>
            <div className="ex-actions">
              <button className="ex-launch" onClick={launch}>
                <Play size={22} fill="currentColor" />
                {text.start}
              </button>
              <button className="ex-quiet" onClick={jump}>
                {text.secondary}
                <ArrowDown size={17} />
              </button>
            </div>
            <small>
              {audience === "teachers"
                ? "One shared screen · No student logins"
                : audience === "kids"
                  ? "Play right away · No sign-in needed"
                  : "Try it without creating an account"}
            </small>
          </div>
        </section>
        <div className="ex-wrap ex-below">
          {audience !== "kids" && (
            <section className="ex-guide" tabIndex={-1} ref={guide}>
              {audience === "teachers" ? (
                <Lesson onPlay={launch} />
              ) : (
                <Family onPlay={launch} />
              )}
            </section>
          )}
          <section
            className="ex-worlds"
            tabIndex={-1}
            ref={missionsRef}
            aria-label="Missions"
          >
            <h2>
              <Compass size={28} />
              {text.section}
            </h2>
            <div className="ex-cards">
              {missions.map(
                ({ name, url, art, icon: Icon, type, ...descriptions }) => (
                  <a className={"ex-card ex-" + art} key={name} href={url}>
                    <div className="ex-poster">
                      <img
                        src={"/moon/" + art + ".webp"}
                        loading="lazy"
                        alt=""
                      />
                      {art === "valley" && (
                        <div className="ex-model">
                          <Rover stride={2} seed={1} />
                        </div>
                      )}
                      <span>
                        <Icon size={16} />
                        {type}
                      </span>
                    </div>
                    <div className="ex-caption">
                      <h3>
                        {name}
                        <ChevronRight size={23} />
                      </h3>
                      <p>{descriptions[audience]}</p>
                      {url === "/shop" && !me.data && (
                        <small>Sign in to run a shop</small>
                      )}
                    </div>
                  </a>
                )
              )}
            </div>
          </section>
          <a href="/workshop" className="ex-secret">
            <span>
              <KeyRound size={25} />
            </span>
            <div>
              <h3>Found the secret workshop?</h3>
              <p>Solve two clues to see how a database works.</p>
            </div>
            <ArrowRight />
          </a>
        </div>
      </main>
      <footer className="ex-wrap ex-footer">
        <b>MathFuel</b>
        <a href="/explore#parents">For parents</a>
        <a href="/explore#teachers">For teachers</a>
        <a href={me.data ? home : "/signup"}>
          {me.data ? "Dashboard" : "Create an account"}
        </a>
      </footer>
      {play && <FlightDeck audience={audience} close={() => setPlay(false)} />}
    </div>
  );
}
function Family({ onPlay }: { onPlay: () => void }) {
  return (
    <>
      <div className="ex-kicker">
        <Users size={17} />
        Family guide
      </div>
      <h2>“Show me how you figured it out.”</h2>
      <p>
        Put six buttons on the table. Let your child move two at a time, once
        for each hop. Pause after two hops. How many more will the last hop add?
      </p>
      <div className="ex-prompts">
        <div>
          <b>Look for</b>Counting by twos, making pairs or drawing the jumps.
          All three can explain six.
        </div>
        <div>
          <b>Try a twist</b>Keep the six buttons. Could a rover that jumps three
          at a time get to the same place?
        </div>
      </div>
      <div className="ex-actions">
        <button className="ex-launch" onClick={onPlay}>
          <Play size={17} />
          Replay the example
        </button>
        <a href="/teach" className="ex-quiet">
          Play together <ArrowRight size={16} />
        </a>
      </div>
      <p className="ex-fine">
        The replay uses a sample problem. Guest play is temporary. A signed-in
        learner can opt to remember rover runs on this device.
      </p>
    </>
  );
}
function Lesson({ onPlay }: { onPlay: () => void }) {
  const [status, setStatus] = useState("");
  async function share() {
    try {
      await navigator.clipboard.writeText(
        location.origin + "/explore#teachers"
      );
      setStatus("Copied");
    } catch {
      setStatus("Copy this link");
    }
  }
  return (
    <>
      <div className="ex-kicker">
        <BookOpen size={17} />
        Five-minute lesson plan
      </div>
      <h2>Can a robot be right for the wrong reason?</h2>
      <p>
        Students use equal jumps on a number line to test a prediction. Use one
        screen and paper, or give each pair 12 counters.
      </p>
      <ol className="ex-prompts">
        <li>
          <b>1 min · Predict</b>Start at zero. Show two jumps of two. Can we
          tell whether the rover adds the two numbers or takes equal steps?
        </li>
        <li>
          <b>2 min · Test</b>Change to three jumps of two. Ask partners to draw
          a path to defend 5 or 6. Reveal the hops after both ideas are heard.
        </li>
        <li>
          <b>2 min · Transfer</b>Try four jumps of three. Ask each child to draw
          the jumps and explain the landing to a partner.
        </li>
      </ol>
      <details>
        <summary>Teacher notes and answers</summary>
        <p>
          Both rules give 4 on the first run. On the second run, 2 + 3 gives 5,
          while 2 + 2 + 2 gives 6. Listen for a child counting zero as the first
          jump. The final path is 0 → 3 → 6 → 9 → 12.
        </p>
      </details>
      <div className="ex-actions">
        <button className="ex-launch" onClick={onPlay}>
          <Play size={17} />
          Project the activity
        </button>
        <button className="ex-quiet" onClick={() => window.print()}>
          <Printer size={18} />
          Print lesson
        </button>
        <button className="ex-quiet" onClick={share}>
          {status === "Copied" ? <Check size={18} /> : <Copy size={18} />}
          <span aria-live="polite">{status || "Copy class link"}</span>
        </button>
      </div>
      {status === "Copy this link" && (
        <input
          readOnly
          aria-label="Class link"
          onFocus={e => e.target.select()}
          value={location.origin + "/explore#teachers"}
        />
      )}
    </>
  );
}
