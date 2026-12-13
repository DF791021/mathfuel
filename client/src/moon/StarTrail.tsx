import { useEffect, useRef } from "react";

// A single short spray of stars. Use a consistent trajectory on each replay.
export function StarTrail({ big = false }: { big?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (
      !el ||
      !el.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const scale = big
      ? Math.min(1.65, window.innerWidth / 860)
      : Math.min(1, window.innerWidth / 520);
    const motion = Array.from(el.children, (particle, i) => {
      const vx = (-1.1 + ((i * 13) % 21) / 17) * scale;
      const vy = (1 + ((i * 17) % 19) / 18) * scale;
      const path = Array.from({ length: 22 }, (_, s) => {
        const t = s / 21;
        return {
          transform:
            "translate(" +
            vx * 200 * t +
            "px," +
            (210 * t * t * scale - vy * 207 * t) +
            "px) rotate(" +
            (i * 24 + 180 * t) +
            "deg) scale(" +
            (1 - 0.75 * t) +
            ")",
          opacity: Math.min(1, t * 14, (1 - t) * 3),
        };
      });
      return particle.animate(path, {
        duration: 900 + ((i * 47) % 310),
        delay: big ? 260 + ((i * 13) % 110) : i * 5,
        easing: "linear",
      });
    });
    return () => motion.forEach(a => a.cancel());
  }, [big]);
  return (
    <div
      ref={root}
      className={big ? "ex-spray ex-trail" : "ex-spray"}
      aria-hidden="true"
    >
      {Array.from({ length: 21 }, (_, i) => (
        <i
          key={i}
          style={{
            color: ["#7effed", "#ffbf61", "#fa82df", "#fff6a5"][i % 4],
            fontSize: 10 + (i % 5) * 4,
          }}
        >
          {["✦", "+", "•", "✦", "•"][i % 5]}
        </i>
      ))}
    </div>
  );
}
