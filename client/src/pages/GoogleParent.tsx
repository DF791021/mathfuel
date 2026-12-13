import { useEffect, useRef, useState } from "react";
import { useGoogleParentStatus } from "@/components/GoogleParentEntry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type GoogleId = {
  initialize(options: {
    client_id: string;
    nonce: string;
    auto_select: false;
    callback: (result: { credential: string }) => void;
  }): void;
  renderButton(el: HTMLElement, options: Record<string, string>): void;
};

async function post(path: "start" | "finish", data: object) {
  const response = await fetch("/api/google/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Unavailable");
  return response.json();
}

// Use a separate document so GIS never runs on the login or learner pages.
function loadGoogle(): Promise<GoogleId> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const timer = window.setTimeout(reject, 15000);
    script.onload = () => {
      clearTimeout(timer);
      const id = (
        window as unknown as { google?: { accounts: { id: GoogleId } } }
      ).google?.accounts?.id;
      if (id) resolve(id);
      else reject();
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject();
    };
    document.head.appendChild(script);
  });
}

export default function GoogleParent() {
  const status = useGoogleParentStatus();
  const button = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<"idle" | "busy" | "ready" | "error">(
    "idle"
  );
  const link = !!status?.signedIn;
  const back = link ? "/parent" : "/login";
  useEffect(() => {
    if (stage !== "ready") return;
    const timer = setTimeout(() => setStage("error"), 290000);
    return () => clearTimeout(timer);
  }, [stage]);

  async function start(password?: string) {
    setStage("busy");
    try {
      const { clientId, nonce } = await post(
        "start",
        link ? { intent: "link", password } : { intent: "login" }
      );
      const google = await loadGoogle();
      if (!button.current) return;
      google.initialize({
        client_id: clientId,
        nonce,
        auto_select: false,
        callback: async ({ credential }) => {
          if (!button.current) return;
          setStage("busy");
          try {
            const result = await post("finish", { credential });
            if (link ? !result.linked : !result.signedIn)
              throw Error("Incomplete");
            window.location.replace("/parent");
          } catch {
            setStage("error");
          }
        },
      });
      setStage("ready");
      google.renderButton(button.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: link ? "continue_with" : "signin_with",
      });
    } catch {
      setStage("error");
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-4 bg-background">
      <section className="max-w-md w-full rounded-2xl border shadow-sm bg-card p-6 space-y-5">
        <div className="text-primary font-bold">MathFuel · Parents</div>
        <h1 className="text-2xl font-bold">
          {link ? "Link Google" : "Sign in with Google"}
        </h1>
        {!status || stage === "busy" ? (
          <p role="status">Please wait…</p>
        ) : !status.enabled ? (
          <p>Google sign-in is unavailable.</p>
        ) : status.linked ? (
          <p>Google is already linked.</p>
        ) : stage === "error" ? (
          <div role="alert">
            We couldn’t complete Google sign-in. Your MathFuel password still
            works.{" "}
            <a className="underline" href="/google-parent">
              Try again
            </a>
          </div>
        ) : (
          stage === "idle" &&
          (link ? (
            <form
              className="space-y-4"
              onSubmit={event => {
                event.preventDefault();
                const field = event.currentTarget.elements.namedItem(
                  "password"
                ) as HTMLInputElement;
                const password = field.value;
                field.value = "";
                void start(password);
              }}
            >
              <p>
                Confirm your MathFuel password, then choose the Google account
                with the same email. You’ll keep your learners and progress.
              </p>
              <label className="block">
                MathFuel password
                <Input
                  required
                  autoComplete="current-password"
                  name="password"
                  type="password"
                  maxLength={128}
                />
              </label>
              <Button type="submit">Confirm and continue</Button>
            </form>
          ) : (
            <div className="space-y-4">
              <p>
                Use the Google account you linked in your Parent dashboard. To
                link for the first time, sign in with your MathFuel password
                first.
              </p>
              <Button onClick={() => void start()}>Show Google sign-in</Button>
            </div>
          ))
        )}
        <div
          className={stage === "ready" ? "flex justify-center" : "hidden"}
          ref={button}
        />
        <a href={back} className="block text-primary underline">
          {link ? "Back to Parent dashboard" : "Sign in with a password"}
        </a>
      </section>
    </main>
  );
}
