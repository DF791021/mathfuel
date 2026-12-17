import {
  guideOptions,
  guideReply,
  parseGuideRequest,
  type GuideReply,
  type GuideRequest,
} from "../shared/mathCoolIntelligence.ts";

// Future server-side provider contract. It can select a curated message,
// never generate text to display to a child. Do not enable a remote provider
// without separate privacy, consent, cost, and evaluation review.
export type MathCoolProvider = (
  request: Readonly<GuideRequest>,
  signal: AbortSignal,
) => Promise<unknown>;

export async function selectGuideReply(
  input: unknown,
  provider?: MathCoolProvider,
  timeoutMs = 1500,
): Promise<GuideReply | null> {
  const request = parseGuideRequest(input);
  if (!request) return null;
  const fallback = guideReply(request);
  if (!provider) return fallback;

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const selected = await Promise.race([
      Promise.resolve().then(() =>
        provider(Object.freeze({ ...request }), controller.signal),
      ),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(null);
        }, timeoutMs);
      }),
    ]);
    // Exact numeric allowlist; no arbitrary text, object, HTML, or URL.
    if (selected === 0 || selected === 1) {
      return {
        message: guideOptions(request)[selected],
        source: "provider-selected",
      };
    }
    return fallback;
  } catch {
    return fallback;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    controller.abort();
  }
}
