import {
  CancelledError,
  QueryClient,
  type QueryKey,
} from "@tanstack/react-query";

let nextShopGeneration = 0;

/**
 * A shop mount owns its cache and async effects. Its requests must never write
 * another account's cache, clear another session, or navigate after unmount.
 */
export function createShopSession(
  accountId: number,
  authClient: QueryClient,
  authQueryKey: QueryKey
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const prefix = ["mathfuel-shop", accountId, ++nextShopGeneration] as const;
  const keys = {
    overview: [...prefix, "overview"] as const,
    round: (roundId: string) => [...prefix, "round", roundId] as const,
  };
  let active = true;
  let epoch = 1;
  let clientMounted = false;
  let unsubscribe: (() => void) | undefined;
  const sameAccount = () =>
    authClient.getQueryData<{ id: number } | null>(authQueryKey)?.id ===
    accountId;

  function dispose() {
    active = false;
    epoch++;
    unsubscribe?.();
    unsubscribe = undefined;
    if (clientMounted) {
      queryClient.unmount();
      clientMounted = false;
    }
    // Only this mount's cache is touched. A new account's mount may already
    // have started its reads when this cleanup runs.
    void queryClient.cancelQueries();
    queryClient.removeQueries();
    queryClient.getMutationCache().clear();
  }

  function activate() {
    if (!sameAccount()) {
      dispose();
      return;
    }
    if (!active) {
      active = true;
      epoch++;
    }
    if (!clientMounted) {
      queryClient.mount();
      clientMounted = true;
    }
    if (!unsubscribe) {
      unsubscribe = authClient.getQueryCache().subscribe(() => {
        if (!sameAccount()) dispose();
      });
    }
  }

  const capture = () => epoch;
  const isCurrent = (ticket: number) =>
    active && ticket === epoch && sameAccount();

  function commit(ticket: number, effect: () => void) {
    if (!isCurrent(ticket)) return false;
    effect();
    return true;
  }

  async function apply<T>(
    ticket: number,
    prepare: () => Promise<T>,
    effect: (value: T) => void
  ) {
    if (!isCurrent(ticket)) return false;
    const value = await prepare();
    return commit(ticket, () => effect(value));
  }

  async function read<T>(ticket: number, request: () => Promise<T>) {
    if (!isCurrent(ticket)) throw new CancelledError({ silent: true });
    try {
      const value = await request();
      if (!isCurrent(ticket)) throw new CancelledError({ silent: true });
      return value;
    } catch (error) {
      // A stale failure is a cancellation, including an old UNAUTHORIZED.
      if (!isCurrent(ticket)) throw new CancelledError({ silent: true });
      throw error;
    }
  }

  function expire(ticket: number) {
    return commit(ticket, () => {
      // The auth cache changes synchronously, invalidating this scope before
      // any queued old request can produce another side effect.
      authClient.setQueryData(authQueryKey, null);
      dispose();
    });
  }

  return {
    queryClient,
    keys,
    activate,
    dispose,
    capture,
    isCurrent,
    commit,
    apply,
    read,
    expire,
  };
}

export type ShopSession = ReturnType<typeof createShopSession>;
