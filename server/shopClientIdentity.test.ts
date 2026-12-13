import { CancelledError, QueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createShopSession, type ShopSession } from "../client/src/lib/shopSession";
import { trpc } from "../client/src/lib/trpc";
import { UNAUTHED_ERR_MSG } from "../shared/const";

const authKey = getQueryKey(trpc.auth.me, undefined, "query");
const accountA = { id: 101, name: "Fictional account A" };
const accountB = { id: 202, name: "Fictional account B" };
const roundId = "a83f1fc3-22be-4fe9-a936-d9f00df9e601";
const savedRecords = { round: { id: roundId, revision: 1 }, visits: [{ visitorNumber: 1 }] };
const authClients: QueryClient[] = [];
const sessions: ShopSession[] = [];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function makeAuthClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
  client.setQueryData(authKey, accountA);
  authClients.push(client);
  return client;
}

function makeSession(auth: QueryClient, accountId = accountA.id) {
  const session = createShopSession(accountId, auth, authKey);
  session.activate();
  sessions.push(session);
  return session;
}

function unauthorized() {
  return Object.assign(new TRPCClientError(UNAUTHED_ERR_MSG), {
    data: { code: "UNAUTHORIZED" },
  });
}

afterEach(() => {
  for (const session of sessions.splice(0)) session.dispose();
  for (const client of authClients.splice(0)) client.clear();
});

describe("shop account identity across delayed QueryClient work", () => {
  it("cannot restore old-account records after the new account is denied the same round", async () => {
    const auth = makeAuthClient();
    const oldShop = makeSession(auth);
    const ticket = oldShop.capture();
    const response = deferred<typeof savedRecords>();
    const started = deferred<void>();
    const navigate = vi.fn();
    const mutation = oldShop.queryClient.getMutationCache().build(oldShop.queryClient, {
      mutationFn: () => {
        started.resolve();
        return response.promise;
      },
      onSuccess: async records => {
        await oldShop.apply(
          ticket,
          () => oldShop.queryClient.cancelQueries({ queryKey: oldShop.keys.round(roundId) }),
          () => {
            oldShop.queryClient.setQueryData(oldShop.keys.round(roundId), records);
            navigate(roundId);
          }
        );
      },
    });
    const pending = mutation.execute(undefined);
    await started.promise;

    auth.setQueryData(authKey, accountB);
    const currentShop = makeSession(auth, accountB.id);
    const denied = Object.assign(new Error("Round not found"), { data: { code: "NOT_FOUND" } });
    await expect(currentShop.queryClient.fetchQuery({
      queryKey: currentShop.keys.round(roundId),
      queryFn: () => currentShop.read(currentShop.capture(), () => Promise.reject(denied)),
    })).rejects.toBe(denied);

    response.resolve(savedRecords);
    await pending;

    expect(currentShop.queryClient.getQueryState(currentShop.keys.round(roundId))).toMatchObject({
      status: "error",
      error: denied,
      data: undefined,
    });
    expect(oldShop.queryClient.getQueryData(oldShop.keys.round(roundId))).toBeUndefined();
    expect(auth.getQueryData(authKey)).toEqual(accountB);
    expect(navigate).not.toHaveBeenCalled();
    expect(oldShop.keys.round(roundId)).not.toEqual(currentShop.keys.round(roundId));
  });

  it("rechecks identity after an awaited preparation before cache writes or navigation", async () => {
    const auth = makeAuthClient();
    const oldShop = makeSession(auth);
    const preparing = deferred<typeof savedRecords>();
    const started = deferred<void>();
    const navigate = vi.fn();
    const applyOldResult = oldShop.apply(oldShop.capture(), () => {
      started.resolve();
      return preparing.promise;
    }, records => {
      oldShop.queryClient.setQueryData(oldShop.keys.round(roundId), records);
      navigate(roundId);
    });
    await started.promise;

    auth.setQueryData(authKey, accountB);
    const currentShop = makeSession(auth, accountB.id);
    preparing.resolve(savedRecords);

    expect(await applyOldResult).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(oldShop.queryClient.getQueryData(oldShop.keys.round(roundId))).toBeUndefined();
    expect(auth.getQueryData(authKey)).toEqual(accountB);

    // A current result must still work; blocking every completion would hide the race.
    const currentRecords = { ...savedRecords, round: { ...savedRecords.round, revision: 2 } };
    expect(await currentShop.apply(currentShop.capture(), () => Promise.resolve(currentRecords), records => {
      currentShop.queryClient.setQueryData(currentShop.keys.round(roundId), records);
    })).toBe(true);
    expect(currentShop.queryClient.getQueryData(currentShop.keys.round(roundId))).toEqual(currentRecords);
  });

  it("keeps old UNAUTHORIZED mutations away from the current auth state and global redirect listeners", async () => {
    const auth = makeAuthClient();
    const oldShop = makeSession(auth);
    const ticket = oldShop.capture();
    const response = deferred<never>();
    const started = deferred<void>();
    const redirect = vi.fn();
    const observeError = (error: unknown) => {
      if (error instanceof TRPCClientError && error.message === UNAUTHED_ERR_MSG) redirect();
    };
    const stopQueries = auth.getQueryCache().subscribe(event => {
      if (event.type === "updated" && event.action.type === "error") observeError(event.query.state.error);
    });
    const stopMutations = auth.getMutationCache().subscribe(event => {
      if (event.type === "updated" && event.action.type === "error") observeError(event.mutation.state.error);
    });
    const oldFailure = unauthorized();
    const mutation = oldShop.queryClient.getMutationCache().build(oldShop.queryClient, {
      mutationFn: () => {
        started.resolve();
        return response.promise;
      },
      onError: () => { oldShop.expire(ticket); },
    });
    // Attach rejection handling before switching identity and releasing the old response.
    const pending = mutation.execute(undefined).then(() => undefined, error => error);
    await started.promise;
    auth.setQueryData(authKey, accountB);
    makeSession(auth, accountB.id);
    response.reject(oldFailure);

    expect(await pending).toBe(oldFailure);
    expect(auth.getQueryData(authKey)).toEqual(accountB);
    expect(redirect).not.toHaveBeenCalled();

    // Global errors still reach the existing listener: only shop work is isolated.
    const normalFailure = unauthorized();
    const normalMutation = auth.getMutationCache().build(auth, {
      mutationFn: () => Promise.reject(normalFailure),
    });
    await expect(normalMutation.execute(undefined)).rejects.toBe(normalFailure);
    expect(redirect).toHaveBeenCalledTimes(1);
    stopQueries();
    stopMutations();
  });

  it.each(["success", "UNAUTHORIZED"] as const)("cancels an old account's delayed %s read", async outcome => {
    const auth = makeAuthClient();
    const oldShop = makeSession(auth);
    const response = deferred<typeof savedRecords>();
    const ticket = oldShop.capture();
    const result = oldShop.read(ticket, () => response.promise).then(
      data => ({ data, error: undefined }),
      error => ({ data: undefined, error })
    );
    auth.setQueryData(authKey, accountB);
    if (outcome === "success") response.resolve(savedRecords);
    else response.reject(unauthorized());

    const settled = await result;
    expect(settled.error).toBeInstanceOf(CancelledError);
    expect(settled.data).toBeUndefined();
    expect(auth.getQueryData(authKey)).toEqual(accountB);
  });

  it("lets old-mount cleanup remove only its own cache, even for the same account", () => {
    const auth = makeAuthClient();
    const oldShop = makeSession(auth);
    const newShop = makeSession(auth);
    oldShop.queryClient.setQueryData(oldShop.keys.round(roundId), savedRecords);
    newShop.queryClient.setQueryData(newShop.keys.round(roundId), savedRecords);

    oldShop.dispose();

    expect(oldShop.queryClient.getQueryData(oldShop.keys.round(roundId))).toBeUndefined();
    expect(newShop.queryClient.getQueryData(newShop.keys.round(roundId))).toEqual(savedRecords);
    expect(newShop.isCurrent(newShop.capture())).toBe(true);
    expect(oldShop.keys.overview).not.toEqual(newShop.keys.overview);
    expect(oldShop.queryClient).not.toBe(newShop.queryClient);
    expect(auth.getQueryData(authKey)).toEqual(accountA);
  });

  it("rejects pre-cleanup tickets after reactivation while accepting new work", async () => {
    const auth = makeAuthClient();
    const shop = makeSession(auth);
    const oldTicket = shop.capture();
    const response = deferred<typeof savedRecords>();
    const oldRead = shop.read(oldTicket, () => response.promise).then(
      () => undefined,
      error => error
    );
    const effect = vi.fn();

    shop.dispose();
    shop.activate();
    response.resolve(savedRecords);

    expect(await oldRead).toBeInstanceOf(CancelledError);
    expect(shop.commit(oldTicket, effect)).toBe(false);
    expect(shop.commit(shop.capture(), effect)).toBe(true);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(auth.getQueryData(authKey)).toEqual(accountA);
  });

  it("expires the current account and prevents its queued work from restoring private records", () => {
    const auth = makeAuthClient();
    const shop = makeSession(auth);
    const ticket = shop.capture();
    shop.queryClient.setQueryData(shop.keys.round(roundId), savedRecords);

    expect(shop.expire(ticket)).toBe(true);
    expect(auth.getQueryData(authKey)).toBeNull();
    expect(shop.queryClient.getQueryData(shop.keys.round(roundId))).toBeUndefined();
    expect(shop.expire(ticket)).toBe(false);
    expect(shop.commit(ticket, () => {
      shop.queryClient.setQueryData(shop.keys.round(roundId), savedRecords);
    })).toBe(false);
    expect(shop.queryClient.getQueryData(shop.keys.round(roundId))).toBeUndefined();
  });
});
