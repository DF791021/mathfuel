import { query, labUrl } from "@shared/roverLab";
import { useRef, useState } from "react";
import { ArrowRight, KeyRound, X, Database, Braces, Play } from "lucide-react";
import type {
  Build,
  Experiment,
  Prediction,
  Selection,
} from "@shared/roverLab";

export type Receipt = {
  input: Experiment;
  output: Prediction;
  status: number;
  elapsed: number;
};
export async function ask(
  input: Experiment,
  signal: AbortSignal
): Promise<Receipt> {
  const start = performance.now();
  const url = new URL(labUrl(input), window.location.origin);
  const request = new Request(url, {
    credentials: "same-origin",
    mode: "same-origin",
    signal,
    headers: { Accept: "application/json" },
  });
  const response = await window.fetch(request);
  if (!response.ok) throw Error("HTTP " + response.status);
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Expected JSON");
  const output: Prediction = await response.json().catch(() => {
    throw Error("Unreadable JSON");
  });
  if (
    !Array.isArray(output?.database?.rows) ||
    !Array.isArray(output.candidates)
  )
    throw Error("Unexpected result");
  return {
    input,
    output,
    status: response.status,
    elapsed: Math.round(performance.now() - start),
  };
}

const options: Record<Selection, string> = {
  all: "All runs",
  first: "First run only",
  latest: "Last run only",
};
type Props = {
  receipt: Receipt | null;
  pending: boolean;
  error: string;
  target: Build;
  run: (target: Build, select: Selection) => void;
  count: number;
  examples: Experiment["examples"];
};
export function EngineRoom({
  receipt,
  pending,
  error,
  target,
  run,
  count,
  examples,
}: Props) {
  const door = useRef<HTMLDialogElement>(null);
  const [choice, pick] = useState<Selection>("all");
  const [test, setTest] = useState<Build>(target);
  const [tab, setTab] = useState<"sql" | "api">("sql");
  const [opened, setOpened] = useState(false);
  const db = receipt?.output.database;
  return (
    <>
      <button
        className={"tc-key" + (count ? " lit" : "")}
        onClick={() => {
          pick(receipt?.input.select ?? "all");
          setTest(receipt?.input.challenge ?? target);
          setTab("sql");
          door.current?.showModal();
          door.current?.scrollTo(0, 0);
          if (count) setOpened(true);
        }}
      >
        <KeyRound size={21} />
        {opened ? "Engine room" : count ? "Open secret door" : "Secret door"}
      </button>
      <dialog className="tc-door" ref={door} aria-labelledby="door-title">
        <div className="tc-top">
          <h2 id="door-title">
            {count ? "Inside MathCool" : "A key is missing"}
          </h2>
          <button
            aria-label="Close secret door"
            onClick={() => door.current?.close()}
          >
            <X />
          </button>
        </div>
        {!count ? (
          <>
            <p>
              Teach me one landing to light up the key. Then you can open my
              database and see my code at work.
            </p>
            <button className="tc-btn" onClick={() => door.current?.close()}>
              Back to my rover
            </button>
          </>
        ) : (
          <>
            <p>
              {count > 1
                ? "Can you bring back an old guess? Try the first run, then all runs."
                : "This is your first row. Teach me a second run to see what changes."}
            </p>
            <div className="tc-switch" style={{ marginBottom: 12 }}>
              <button
                aria-pressed={tab === "sql"}
                onClick={() => setTab("sql")}
              >
                <Database size={18} />
                SQL lab
              </button>
              <button
                aria-pressed={tab === "api"}
                onClick={() => setTab("api")}
              >
                <Braces size={18} />
                AI API
              </button>
            </div>
            {tab === "sql" && (
              <pre aria-label="SQL to run">{query[choice]}</pre>
            )}
            <div className="tc-config">
              <label>
                Read
                <select
                  value={choice}
                  onChange={e => pick(e.target.value as Selection)}
                >
                  {Object.entries(options).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {(["stride", "hops"] as const).map(k => (
                <label key={k}>
                  {k === "stride" ? "Stride" : "Hops"}
                  <select
                    value={test[k]}
                    onChange={e =>
                      setTest({ ...test, [k]: Number(e.target.value) })
                    }
                  >
                    {Array.from({ length: k === "stride" ? 3 : 6 }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                disabled={pending}
                className="tc-btn"
                onClick={() => run(test, choice)}
              >
                <Play size={16} />
                {pending
                  ? "Running…"
                  : tab === "sql"
                    ? "Run SQL"
                    : "Send request"}
              </button>
            </div>
            {error && (
              <a
                className="tc-link"
                href={labUrl({ examples, challenge: test, select: choice })}
                target="_blank"
                rel="noopener noreferrer"
              >
                View the API result in a new tab <ArrowRight size={17} />
              </a>
            )}
            <div aria-live="polite">
              {error ||
                (pending
                  ? "Waiting for MathCool…"
                  : receipt &&
                    db && (
                      <>
                        Last result · {options[receipt.input.select]} ·{" "}
                        {receipt.input.challenge.stride} steps ×{" "}
                        {receipt.input.challenge.hops} hops
                        <div className="tc-fits">
                          {receipt.output.candidates.map(r => (
                            <b key={r.rule}>
                              {r.rule} → {r.prediction}
                            </b>
                          ))}
                        </div>
                      </>
                    ))}
            </div>
            {receipt &&
              db &&
              !pending &&
              !error &&
              (tab === "sql" ? (
                <>
                  <h3>1 · Build a table</h3>
                  <p>
                    {db.engine} creates a fresh practice database for each
                    request. It closes after the calculation. Your account and
                    shop are separate.
                  </p>
                  <pre>{db.create}</pre>
                  <h3>
                    2 · Put in {db.bindings.length}{" "}
                    {db.bindings.length === 1 ? "run" : "runs"}
                  </h3>
                  <p>Each ? takes one number from a row below.</p>
                  <pre>
                    {db.insert}
                    {"\n"}
                    {db.bindings.map(v => v.join(", ")).join("\n")}
                  </pre>
                  <h3>3 · Choose the evidence</h3>
                  <pre>{db.select}</pre>
                  <table>
                    <caption>What MathCool actually read</caption>
                    <thead>
                      <tr>
                        {["id", "stride", "hops", "landing"].map(k => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {db.rows.map(r => (
                        <tr key={r.id}>
                          <td>{r.id}</td>
                          <td>{r.stride}</td>
                          <td>{r.hops}</td>
                          <td>{r.landing}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p>
                    ORDER BY puts the runs in order. DESC flips it. LIMIT 1
                    keeps just the top row.
                  </p>
                  <button
                    className="tc-btn"
                    onClick={() => {
                      setTab("api");
                      door.current?.scrollTo(0, 0);
                    }}
                  >
                    Follow the numbers to the API <ArrowRight size={17} />
                  </button>
                </>
              ) : (
                <>
                  <h3>MathCool’s prediction API</h3>
                  <p>
                    The browser sends a question to MathFuel. A small learning
                    program keeps every rule that matches all the selected runs.
                    It tests addition, multiplication, stride alone and hops
                    alone. It uses no chatbot.
                  </p>
                  <p>
                    The URL carries only the experiment. The browser can send
                    cookies to this MathFuel site so the preview opens. The
                    rule learner uses only the rover numbers. Cookies and
                    headers stay out of this view.
                  </p>
                  <h3>Sent · GET</h3>
                  <pre>{labUrl(receipt.input)}</pre>
                  <p>
                    Each run gives the steps per hop, hop count and landing. For
                    example, 2x3-6 means three hops of two landed on six.
                  </p>
                  <h3>Unpacked question</h3>
                  <pre>{JSON.stringify(receipt.input, null, 2)}</pre>
                  <h3>
                    Received · HTTP {receipt.status} · {receipt.elapsed} ms
                  </h3>
                  <pre>{JSON.stringify(receipt.output, null, 2)}</pre>
                  <p>
                    “next” is a new test the program picked to separate as many
                    rules as possible. If it runs out of new tests, it returns
                    null.
                  </p>
                </>
              ))}
            <a
              className="tc-link"
              href="/workshop"
              target="_blank"
              rel="noopener noreferrer"
            >
              Explore the original workshop <ArrowRight size={17} />
            </a>
          </>
        )}
      </dialog>
    </>
  );
}
