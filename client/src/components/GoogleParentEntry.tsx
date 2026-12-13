import { useEffect, useState } from "react";

type Status = { enabled: boolean; signedIn?: boolean; linked?: boolean };

export function useGoogleParentStatus() {
  const [status, setStatus] = useState<Status>();
  useEffect(() => {
    let active = true;
    fetch("/api/google/status", { cache: "no-store" })
      .then(res => (res.ok ? res.json() : { enabled: false }))
      .then(data => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) setStatus({ enabled: false });
      });
    return () => {
      active = false;
    };
  }, []);
  return status;
}

export function GoogleParentEntry({ link }: { link: boolean }) {
  const status = useGoogleParentStatus();
  if (!status?.enabled || status.signedIn !== link) return null;
  return (
    <div className="mt-4 rounded-xl border bg-card p-4 text-center text-sm">
      {status.linked ? (
        "Google sign-in is linked to this parent account."
      ) : (
        <a
          href="/google-parent"
          className="font-semibold text-primary underline underline-offset-4"
        >
          {link
            ? "Link Google to my parent account"
            : "Parent sign-in with Google"}
        </a>
      )}
    </div>
  );
}
