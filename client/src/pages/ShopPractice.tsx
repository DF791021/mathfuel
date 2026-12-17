import { MathCoolGuide } from "@/components/MathCool";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Database,
  Download,
  Flame,
  Link2,
  RefreshCw,
  Shirt,
  Store,
  Users,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { createShopSession } from "@/lib/shopSession";
import {
  SHOP_MODEL_RULES,
  SHOP_STARTING_STOCK,
  SHOP_UNIT_COST_CENTS,
  SHOP_VARIANTS,
  SHOP_VISITOR_COUNT,
  type ShopAdmitInput,
  type ShopOverview,
  type ShopRoundView,
  type ShopStartInput,
  type ShopVariant,
} from "@shared/shop";
import "@/components/missions.css";
import "@/components/shop.css";

const roundIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100
  );
const shirtName = (variant: ShopVariant) =>
  SHOP_VARIANTS.find(item => item.id === variant)?.name ?? "T-shirt";
const percent = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value) +
  "%";
const isDenied = (code?: string) =>
  code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND";
const errorCode = (error: unknown) =>
  (error as { data?: { code?: string } } | null)?.data?.code;
type ScopedRequest<T> = { input: T; ticket: number };

const startStorageKey = (accountId: number) =>
  "mathfuel-shop-start:" + accountId;
const visitStorageKey = (accountId: number, roundId: string) =>
  "mathfuel-shop-visit:" + accountId + ":" + roundId;

function storePending(
  key: string,
  input: ShopStartInput | ShopAdmitInput | null
) {
  try {
    if (input) sessionStorage.setItem(key, JSON.stringify(input));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory request remains stable if browser storage is unavailable.
  }
}

function readPendingObject(key: string): Record<string, unknown> | null {
  try {
    const saved = sessionStorage.getItem(key);
    const input: unknown = saved ? JSON.parse(saved) : null;
    return input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function readPendingStart(accountId: number): ShopStartInput | null {
  const input = readPendingObject(startStorageKey(accountId));
  if (
    !input ||
    typeof input.requestId !== "string" ||
    !roundIdPattern.test(input.requestId) ||
    (input.variant !== "blue" && input.variant !== "red") ||
    typeof input.unitPriceCents !== "number" ||
    !Number.isInteger(input.unitPriceCents) ||
    input.unitPriceCents < 500 ||
    input.unitPriceCents > 2000 ||
    input.unitPriceCents % 100 !== 0
  )
    return null;
  return {
    requestId: input.requestId,
    variant: input.variant,
    unitPriceCents: input.unitPriceCents,
  };
}

function readPendingVisit(
  accountId: number,
  roundId: string | null
): ShopAdmitInput | null {
  if (!roundId) return null;
  const input = readPendingObject(visitStorageKey(accountId, roundId));
  if (
    !input ||
    input.roundId !== roundId ||
    typeof input.actionId !== "string" ||
    !roundIdPattern.test(input.actionId) ||
    typeof input.expectedRevision !== "number" ||
    !Number.isInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    input.expectedRevision >= SHOP_VISITOR_COUNT
  )
    return null;
  return {
    roundId,
    expectedRevision: input.expectedRevision,
    actionId: input.actionId,
  };
}

export default function ShopPractice() {
  const auth = useAuth();
  useEffect(() => {
    document.title = "Ten visitors · MathFuel shop";
  }, []);
  return (
    <div className="mf-page sp-page">
      <header className="mf-header">
        <div className="mf-shell mf-header-inner">
          <Link href="/" className="mf-brand" aria-label="MathFuel home">
            <span className="mf-brand-icon">
              <Flame size={25} aria-hidden="true" />
            </span>
            MathFuel
          </Link>
          <nav className="mf-header-nav" aria-label="Shop navigation">
            <Link href="/workshop" className="mf-header-link">
              <BookOpen size={17} aria-hidden="true" />
              Workshop
            </Link>
            <Link
              href={auth.user?.userType === "parent" ? "/parent" : "/dashboard"}
              className="mf-header-link"
            >
              My account
            </Link>
          </nav>
        </div>
      </header>
      <main className="mf-shell mf-main">
        <section
          className="mf-hero sp-hero"
          aria-labelledby="shop-page-heading"
        >
          <div className="mf-hero-copy">
            <p className="mf-eyebrow">A fictional shop · A real data lesson</p>
            <h1 id="shop-page-heading">
              Ten visitors.
              <br />
              What will you learn?
            </h1>
            <p className="mf-hero-description">
              Choose an offer, welcome each visitor, and look inside the records
              your decisions create.
            </p>
          </div>
          <div className="sp-hero-art" aria-hidden="true">
            <Store size={108} strokeWidth={1.15} />
            <span>10</span>
          </div>
        </section>
        {import.meta.env.MF_ROVER_PREVIEW && <MathCoolGuide context="shop" />}
        {auth.loading ? (
          <LoadingPanel message="Checking your account…" />
        ) : auth.error ? (
          <section className="mf-panel">
            <h2>Your account could not be checked.</h2>
            <p className="mf-muted">Try again to open your saved shop.</p>
            <div className="mf-actions">
              <button
                className="mf-button mf-button-primary"
                onClick={() => void auth.refresh()}
                type="button"
              >
                Try again
              </button>
            </div>
          </section>
        ) : !auth.isAuthenticated || !auth.user ? (
          <ShopInvitation />
        ) : (
          <SavedShop key={auth.user.id} accountId={auth.user.id} />
        )}
        <p className="mf-footer">
          Teachers, you guide the learning. Explore the counting, the choices,
          or the records when your learners are ready.
        </p>
      </main>
    </div>
  );
}

function ShopInvitation() {
  return (
    <div className="sp-layout">
      <section className="mf-panel sp-invitation">
        <span className="sp-section-symbol">
          <Shirt size={28} aria-hidden="true" />
        </span>
        <h2>A small shop with something to teach.</h2>
        <p className="mf-muted">
          Ten invented visitor cards have different budgets, colour preferences,
          and shopping lists. Choose your shirt and price, then discover what
          happens under the lesson’s rules.
        </p>
        <p className="mf-muted">
          Sign in to save your own round and inspect its visitor and sale
          records. Learners, teachers, and parents can each explore their own
          shop.
        </p>
        <div className="mf-actions">
          <Link href="/login" className="mf-button mf-button-amber">
            Sign in to save a round
          </Link>
          <Link href="/workshop" className="mf-button mf-button-quiet">
            Explore the workshop
          </Link>
        </div>
      </section>
      <ModelNotes rules={SHOP_MODEL_RULES} />
    </div>
  );
}

function SavedShop({ accountId }: { accountId: number }) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const authClient = useQueryClient();
  const [session] = useState(() =>
    createShopSession(
      accountId,
      authClient,
      getQueryKey(trpc.auth.me, undefined, "query")
    )
  );
  useLayoutEffect(() => {
    session.activate();
    return () => session.dispose();
  }, [session]);
  const requestedId = new URLSearchParams(search).get("round");
  const roundId =
    requestedId && roundIdPattern.test(requestedId) ? requestedId : null;
  const selectedIdRef = useRef(roundId);
  selectedIdRef.current = roundId;
  const [initialPending] = useState(() => ({
    start: readPendingStart(accountId),
    visit: readPendingVisit(accountId, roundId),
  }));
  const startRequest = useRef<ShopStartInput | null>(initialPending.start);
  const visitRequest = useRef<ShopAdmitInput | null>(initialPending.visit);
  const [startError, setStartError] = useState(
    initialPending.start
      ? "A previous round opening needs confirmation. Retry the same offer to find its saved result."
      : ""
  );
  const [saveError, setSaveError] = useState(
    initialPending.visit
      ? "A previous visitor save needs confirmation. Retry this save before continuing."
      : ""
  );
  const [retryVisit, setRetryVisit] = useState<ShopAdmitInput | null>(
    initialPending.visit
  );
  const [notice, setNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const overview = useQuery(
    {
      queryKey: session.keys.overview,
      queryFn: ({ signal }) =>
        session.read(session.capture(), () =>
          utils.client.shop.getOverview.query(undefined, { signal })
        ),
      retry: false,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
    session.queryClient
  );
  const round = useQuery(
    {
      queryKey: session.keys.round(roundId ?? ""),
      queryFn: ({ signal }) =>
        session.read(session.capture(), () =>
          utils.client.shop.getRound.query(
            { roundId: roundId ?? "" },
            { signal }
          )
        ),
      enabled: !!roundId,
      retry: false,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
    },
    session.queryClient
  );

  function openSaved(id: string) {
    if (!session.isCurrent(session.capture())) return;
    setSaveError("");
    setRetryVisit(null);
    visitRequest.current = null;
    setNotice("");
    navigate("/shop?round=" + encodeURIComponent(id), { replace: true });
  }

  const start = useMutation(
    {
      retry: false,
      mutationFn: ({ input, ticket }: ScopedRequest<ShopStartInput>) =>
        session.read(ticket, () => utils.client.shop.start.mutate(input)),
      async onSuccess(data, { ticket }) {
        await session.apply(
          ticket,
          () =>
            session.queryClient.cancelQueries({
              queryKey: session.keys.round(data.round.id),
              exact: true,
            }),
          () => {
            startRequest.current = null;
            storePending(startStorageKey(accountId), null);
            setStartError("");
            session.queryClient.setQueryData(
              session.keys.round(data.round.id),
              data
            );
            openSaved(data.round.id);
            void session.queryClient.invalidateQueries({
              queryKey: session.keys.overview,
            });
          }
        );
      },
      async onError(error, { ticket }) {
        if (!session.isCurrent(ticket)) return;
        const code = errorCode(error);
        if (code === "UNAUTHORIZED") {
          startRequest.current = null;
          storePending(startStorageKey(accountId), null);
          session.expire(ticket);
          return;
        }
        if (code === "CONFLICT") {
          startRequest.current = null;
          storePending(startStorageKey(accountId), null);
          setSyncing(true);
          try {
            await session.apply(
              ticket,
              async () => {
                await session.queryClient.cancelQueries({
                  queryKey: session.keys.overview,
                  exact: true,
                });
                return session.read(ticket, () =>
                  utils.client.shop.getOverview.query()
                );
              },
              latest => {
                session.queryClient.setQueryData(session.keys.overview, latest);
                if (latest.activeRoundId) {
                  setStartError("");
                  openSaved(latest.activeRoundId);
                  setNotice("Your existing round is ready to continue.");
                } else {
                  setStartError(
                    "Your saved shop changed. Choose an offer to open a new round."
                  );
                }
              }
            );
          } catch (error) {
            if (!session.isCurrent(ticket)) return;
            if (errorCode(error) === "UNAUTHORIZED") session.expire(ticket);
            else
              setStartError(
                "Your saved shop changed, but its latest state could not be loaded. Try again."
              );
          } finally {
            session.commit(ticket, () => setSyncing(false));
          }
          return;
        }
        if (code === "BAD_REQUEST" || code === "FORBIDDEN") {
          startRequest.current = null;
          storePending(startStorageKey(accountId), null);
        }
        setStartError(
          "We could not confirm that your round opened. Retry to check the same offer safely."
        );
      },
    },
    session.queryClient
  );

  async function reloadAfterConflict(id: string, ticket = session.capture()) {
    if (!session.isCurrent(ticket) || selectedIdRef.current !== id) return;
    setSyncing(true);
    try {
      await session.apply(
        ticket,
        async () => {
          await session.queryClient.cancelQueries({
            queryKey: session.keys.round(id),
            exact: true,
          });
          return session.read(ticket, () =>
            utils.client.shop.getRound.query({ roundId: id })
          );
        },
        latest => {
          if (selectedIdRef.current !== id) return;
          session.queryClient.setQueryData(session.keys.round(id), latest);
          setSaveError("");
          setNotice("The latest saved round is loaded. Continue from here.");
          void session.queryClient.invalidateQueries({
            queryKey: session.keys.overview,
          });
        }
      );
    } catch (error) {
      if (!session.isCurrent(ticket) || selectedIdRef.current !== id) return;
      const code = errorCode(error);
      if (code === "UNAUTHORIZED") session.expire(ticket);
      else
        setSaveError(
          isDenied(code)
            ? "This saved round is not available to this account."
            : "The latest saved round could not be loaded. Try reloading it."
        );
    } finally {
      session.commit(ticket, () => setSyncing(false));
    }
  }

  const admit = useMutation(
    {
      retry: false,
      mutationFn: ({ input, ticket }: ScopedRequest<ShopAdmitInput>) =>
        session.read(ticket, () =>
          utils.client.shop.admitVisitor.mutate(input)
        ),
      async onSuccess(data, { input, ticket }) {
        await session.apply(
          ticket,
          () =>
            session.queryClient.cancelQueries({
              queryKey: session.keys.round(data.round.id),
              exact: true,
            }),
          () => {
            storePending(visitStorageKey(accountId, input.roundId), null);
            if (selectedIdRef.current !== input.roundId) return;
            session.queryClient.setQueryData(
              session.keys.round(data.round.id),
              data
            );
            visitRequest.current = null;
            setRetryVisit(null);
            setSaveError("");
            setNotice("");
            void session.queryClient.invalidateQueries({
              queryKey: session.keys.overview,
            });
          }
        );
      },
      async onError(error, { input, ticket }) {
        if (!session.isCurrent(ticket)) return;
        const code = errorCode(error);
        if (isDenied(code) || code === "CONFLICT" || code === "BAD_REQUEST") {
          storePending(visitStorageKey(accountId, input.roundId), null);
        }
        if (code === "UNAUTHORIZED") {
          session.expire(ticket);
          return;
        }
        if (selectedIdRef.current !== input.roundId) return;
        if (code === "CONFLICT") {
          visitRequest.current = null;
          setRetryVisit(null);
          await reloadAfterConflict(input.roundId, ticket);
          return;
        }
        if (isDenied(code) || code === "BAD_REQUEST") {
          visitRequest.current = null;
          setRetryVisit(null);
          setSaveError(
            "This step could not be accepted. Reload the saved round before continuing."
          );
          return;
        }
        // An uncertain response may follow a committed write. Retain the
        // exact input so its retry cannot become another visitor.
        setRetryVisit(input);
        setSaveError(
          "We could not confirm that this visitor was saved. Retry this save before welcoming another visitor."
        );
      },
    },
    session.queryClient
  );

  useEffect(() => {
    if (
      errorCode(overview.error) === "UNAUTHORIZED" ||
      errorCode(round.error) === "UNAUTHORIZED"
    ) {
      session.expire(session.capture());
    }
  }, [overview.error, round.error, session]);

  useEffect(() => {
    if (
      session.isCurrent(session.capture()) &&
      !requestedId &&
      !startRequest.current &&
      !overview.isFetching &&
      !overview.error &&
      overview.data?.activeRoundId
    ) {
      navigate(
        "/shop?round=" + encodeURIComponent(overview.data.activeRoundId),
        { replace: true }
      );
    }
  }, [
    requestedId,
    overview.data?.activeRoundId,
    overview.isFetching,
    overview.error,
    navigate,
    session,
  ]);

  useEffect(() => {
    const pending = readPendingVisit(accountId, roundId);
    setSaveError(
      pending
        ? "A previous visitor save needs confirmation. Retry this save before continuing."
        : ""
    );
    setRetryVisit(pending);
    visitRequest.current = pending;
    setInspectorOpen(false);
  }, [accountId, roundId]);

  const busy = start.isPending || admit.isPending || syncing;
  const availableOverview =
    !overview.isFetching && !overview.error ? overview.data : undefined;
  const view =
    !round.isFetching && !round.error && !saveError && !syncing
      ? round.data
      : undefined;

  function openRound(variant: ShopVariant, unitPriceCents: number) {
    if (busy || !session.isCurrent(session.capture())) return;
    const input = startRequest.current ?? {
      requestId: crypto.randomUUID(),
      variant,
      unitPriceCents,
    };
    startRequest.current = input;
    storePending(startStorageKey(accountId), input);
    setStartError("");
    start.mutate({ input, ticket: session.capture() });
  }

  function welcomeVisitor() {
    if (
      !view ||
      !session.isCurrent(session.capture()) ||
      busy ||
      visitRequest.current ||
      view.round.status === "completed"
    )
      return;
    const input: ShopAdmitInput = {
      roundId: view.round.id,
      expectedRevision: view.round.revision,
      actionId: crypto.randomUUID(),
    };
    visitRequest.current = input;
    storePending(visitStorageKey(accountId, input.roundId), input);
    setNotice("");
    setSaveError("");
    admit.mutate({ input, ticket: session.capture() });
  }

  if (requestedId && !roundId)
    return (
      <section className="mf-panel">
        <h2>This round link is incomplete.</h2>
        <p className="mf-muted">
          Open your shop to choose one of your saved rounds.
        </p>
        <div className="mf-actions">
          <Link href="/shop" className="mf-button mf-button-primary">
            Open my shop
          </Link>
        </div>
      </section>
    );
  if (overview.isLoading)
    return <LoadingPanel message="Loading your saved shop…" />;
  if (overview.error)
    return (
      <LoadError
        title="Your saved shop could not be loaded."
        retry={() => void overview.refetch()}
        busy={overview.isFetching}
      />
    );
  if (syncing)
    return <LoadingPanel message="Checking the latest saved records…" />;
  if (saveError)
    return (
      <section className="mf-panel" role="alert">
        <h2>Let’s check the saved step.</h2>
        <p className="mf-muted">{saveError}</p>
        <div className="mf-actions">
          {retryVisit ? (
            <button
              type="button"
              className="mf-button mf-button-amber"
              disabled={admit.isPending}
              onClick={() => {
                const ticket = session.capture();
                if (session.isCurrent(ticket))
                  admit.mutate({ input: retryVisit, ticket });
              }}
            >
              {admit.isPending
                ? "Checking the save…"
                : "Retry saving this visitor"}
            </button>
          ) : (
            <button
              type="button"
              className="mf-button mf-button-primary"
              onClick={() => roundId && void reloadAfterConflict(roundId)}
            >
              Reload saved round
            </button>
          )}
          <Link href="/shop" className="mf-button mf-button-quiet">
            Back to my shop
          </Link>
        </div>
      </section>
    );
  if (roundId && round.error)
    return (
      <LoadError
        title={
          isDenied(errorCode(round.error))
            ? "This round is not available to this account."
            : "This saved round could not be loaded."
        }
        retry={() => void round.refetch()}
        busy={round.isFetching}
      />
    );
  if (roundId && (round.isLoading || round.isFetching || !view))
    return <LoadingPanel message="Reading your saved round…" />;
  if (
    !roundId &&
    (!availableOverview ||
      (availableOverview.activeRoundId && !startRequest.current))
  )
    return <LoadingPanel message="Opening your current shop…" />;

  return (
    <>
      {notice && (
        <div className="mf-notice sp-notice" role="status">
          <p>{notice}</p>
        </div>
      )}
      {view ? (
        <>
          <div className="sp-layout">
            <section
              className="mf-panel sp-round"
              aria-labelledby="round-heading"
              aria-busy={admit.isPending}
            >
              <div className="sp-round-heading">
                <div>
                  <p className="mf-eyebrow">
                    {view.round.status === "completed"
                      ? "Round complete"
                      : "Your shop is open"}
                  </p>
                  <h2 id="round-heading">
                    {shirtName(view.offer.variant)} ·{" "}
                    {money(view.offer.unitPriceCents)}
                  </h2>
                </div>
                <div
                  className={"sp-shirt sp-shirt-" + view.offer.variant}
                  aria-hidden="true"
                >
                  <Shirt size={42} strokeWidth={1.5} />
                </div>
              </div>
              <p className="sp-offer-note">
                This round keeps the same offer: {view.offer.startingStock}{" "}
                shirts to start, with {money(view.offer.unitCostCents)} variable
                cost per shirt sold.
              </p>
              <div className="sp-visitor-progress">
                <div>
                  <strong>
                    {view.summary.visitors} of {view.round.totalVisitors}{" "}
                    visitors
                  </strong>
                  <span>{view.summary.remainingStock} shirts remain</span>
                </div>
                <div
                  className="sp-visitor-dots"
                  role="img"
                  aria-label={
                    view.summary.visitors +
                    " of " +
                    view.round.totalVisitors +
                    " visitors saved"
                  }
                >
                  {Array.from(
                    { length: view.round.totalVisitors },
                    (_, index) => (
                      <span
                        className={
                          index < view.summary.visitors ? "sp-visitor-done" : ""
                        }
                        key={index}
                      >
                        <Users size={16} aria-hidden="true" />
                      </span>
                    )
                  )}
                </div>
              </div>
              <LatestVisitor view={view} saving={admit.isPending} />
              <div className="mf-actions">
                {view.round.status === "in_progress" ? (
                  <button
                    type="button"
                    className="mf-button mf-button-amber"
                    onClick={welcomeVisitor}
                    disabled={busy}
                  >
                    <ArrowRight size={19} aria-hidden="true" />
                    {admit.isPending
                      ? "Saving this visitor…"
                      : "Welcome visitor " + (view.summary.visitors + 1)}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="mf-button mf-button-amber"
                    onClick={() => {
                      setNotice("");
                      navigate("/shop", { replace: true });
                    }}
                    disabled={busy || overview.isFetching}
                  >
                    Choose the next offer
                  </button>
                )}
                <button
                  type="button"
                  className="mf-button mf-button-quiet"
                  onClick={() => setInspectorOpen(value => !value)}
                  aria-expanded={inspectorOpen}
                  aria-controls="shop-record-inspector"
                >
                  <Database size={18} aria-hidden="true" />
                  {inspectorOpen
                    ? "Close record inspector"
                    : "Inspect saved records"}
                </button>
              </div>
              <p className="mf-save-status" role="status">
                <Cloud size={17} aria-hidden="true" />
                {admit.isPending
                  ? "Waiting for the server to confirm this visit."
                  : "These results come from your saved round."}
              </p>
            </section>
            <ShopTotals view={view} />
          </div>
          {inspectorOpen && <RecordInspector key={view.round.id} view={view} />}
          <div className="sp-below-layout">
            <ModelNotes rules={view.modelRules} />
            <RoundHistory
              overview={availableOverview}
              currentId={roundId}
              onChoose={openSaved}
              busy={busy || !!visitRequest.current}
            />
          </div>
        </>
      ) : (
        <>
          <div className="sp-layout">
            <ShopSetup
              pending={startRequest.current}
              onStart={openRound}
              busy={busy}
              locked={!!startRequest.current}
              retrying={!!startRequest.current && !!startError}
              error={startError}
            />
            <ModelNotes rules={SHOP_MODEL_RULES} />
          </div>
          <RoundHistory
            overview={availableOverview}
            currentId={null}
            onChoose={openSaved}
            busy={busy || !!startRequest.current}
          />
        </>
      )}
    </>
  );
}

function ShopSetup({
  pending,
  onStart,
  busy,
  locked,
  retrying,
  error,
}: {
  pending: ShopStartInput | null;
  onStart: (variant: ShopVariant, unitPriceCents: number) => void;
  busy: boolean;
  locked: boolean;
  retrying: boolean;
  error: string;
}) {
  const [variant, setVariant] = useState<ShopVariant>(
    pending?.variant ?? "blue"
  );
  const [price, setPrice] = useState((pending?.unitPriceCents ?? 1000) / 100);
  function submit(event: FormEvent) {
    event.preventDefault();
    onStart(variant, price * 100);
  }
  return (
    <section className="mf-panel sp-setup" aria-labelledby="shop-setup-heading">
      <p className="mf-eyebrow">Make an offer</p>
      <h2 id="shop-setup-heading">Set up your T-shirt shop.</h2>
      <p className="mf-muted">
        Choose one colour and a price. Keep them fixed for this round so every
        visitor sees the same offer.
      </p>
      <form onSubmit={submit}>
        <fieldset className="sp-variants" disabled={busy || locked}>
          <legend>Your shirt colour</legend>
          {SHOP_VARIANTS.map(item => (
            <label
              key={item.id}
              className={variant === item.id ? "sp-variant-selected" : ""}
            >
              <input
                type="radio"
                name="shop-variant"
                value={item.id}
                checked={variant === item.id}
                onChange={() => setVariant(item.id)}
              />
              <span className={"sp-shirt sp-shirt-" + item.id}>
                <Shirt size={30} aria-hidden="true" />
              </span>
              <span>{item.name}</span>
              {variant === item.id && (
                <CheckCircle2 size={18} aria-hidden="true" />
              )}
            </label>
          ))}
        </fieldset>
        <div className="sp-price">
          <label htmlFor="shop-unit-price">Price for one shirt</label>
          <output htmlFor="shop-unit-price">{money(price * 100)}</output>
          <input
            id="shop-unit-price"
            type="range"
            min={5}
            max={20}
            step={1}
            value={price}
            onChange={event => setPrice(Number(event.target.value))}
            aria-valuetext={money(price * 100) + " per shirt"}
            disabled={busy || locked}
          />
          <div className="sp-range-labels" aria-hidden="true">
            <span>$5</span>
            <span>$20</span>
          </div>
        </div>
        <dl className="sp-setup-facts">
          <div>
            <dt>Starting stock</dt>
            <dd>{SHOP_STARTING_STOCK} shirts</dd>
          </div>
          <div>
            <dt>Variable cost per shirt sold</dt>
            <dd>{money(SHOP_UNIT_COST_CENTS)}</dd>
          </div>
          <div>
            <dt>Fictional visitors</dt>
            <dd>{SHOP_VISITOR_COUNT}</dd>
          </div>
        </dl>
        <div className="mf-actions">
          <button
            type="submit"
            className="mf-button mf-button-amber"
            disabled={busy}
          >
            <Store size={19} aria-hidden="true" />
            {busy
              ? "Opening your shop…"
              : retrying
                ? "Retry opening this round"
                : "Open this shop round"}
          </button>
        </div>
        {error && (
          <div className="mf-error" role="alert">
            <p>{error}</p>
          </div>
        )}
      </form>
    </section>
  );
}

function LatestVisitor({
  view,
  saving,
}: {
  view: ShopRoundView;
  saving: boolean;
}) {
  const visit = view.visits[view.visits.length - 1];
  const sale = visit
    ? view.saleLines.find(line => line.visitId === visit.id)
    : undefined;
  if (!visit)
    return (
      <div className="sp-latest sp-latest-empty">
        <Users size={30} aria-hidden="true" />
        <h3>Your first visitor is ready.</h3>
        <p>
          Welcome a visitor to save their card and the outcome. A visitor record
          will be kept even when no shirt is bought.
        </p>
      </div>
    );
  return (
    <div
      className={
        "sp-latest " + (visit.outcome === "bought" ? "sp-latest-bought" : "")
      }
      aria-live="polite"
      aria-atomic="true"
      aria-busy={saving}
    >
      <div className="sp-latest-top">
        <h3>Visitor {visit.visitorNumber}</h3>
        <span className="sp-outcome">
          {sale
            ? "Bought " +
              sale.quantity +
              (sale.quantity === 1 ? " shirt" : " shirts")
            : visit.outcome === "bought"
              ? "Purchase recorded"
              : "No purchase"}
        </span>
      </div>
      <dl className="sp-visitor-card">
        <div>
          <dt>Card’s budget</dt>
          <dd>{money(visit.budgetCents)}</dd>
        </div>
        <div>
          <dt>Colour preference</dt>
          <dd>
            {visit.preferredVariant === "any"
              ? "Either colour"
              : visit.preferredVariant === "blue"
                ? "Blue"
                : "Red"}
          </dd>
        </div>
        <div>
          <dt>Requested quantity</dt>
          <dd>
            {visit.requestedQuantity}{" "}
            {visit.requestedQuantity === 1 ? "shirt" : "shirts"}
          </dd>
        </div>
      </dl>
      <p>{visit.reason}</p>
      {sale && (
        <p className="sp-sale-equation">
          {sale.quantity} × {money(sale.unitPriceCents)} ={" "}
          {money(sale.quantity * sale.unitPriceCents)} revenue from this visit
        </p>
      )}
      <p className="sp-card-caption">
        An invented visitor card, evaluated using this lesson’s stated rules.
      </p>
    </div>
  );
}

function ShopTotals({ view }: { view: ShopRoundView }) {
  const totals = view.summary;
  return (
    <aside className="mf-panel sp-totals" aria-labelledby="shop-totals-heading">
      <p className="mf-eyebrow">Count the right things</p>
      <h2 id="shop-totals-heading">Your saved totals</h2>
      <dl className="sp-counts">
        <div>
          <dt>Visitors</dt>
          <dd>{totals.visitors}</dd>
        </div>
        <div>
          <dt>Buyers</dt>
          <dd>{totals.buyers}</dd>
        </div>
        <div>
          <dt>Shirts sold</dt>
          <dd>{totals.unitsSold}</dd>
        </div>
      </dl>
      <p className="sp-count-explanation">
        Visitors count encounters. Buyers count visitors who purchased. Shirts
        sold add up the quantities on sale lines.
      </p>
      <div className="sp-conversion">
        <span>Visitors who bought</span>
        <strong>
          {totals.conversionPercent === null
            ? "No visits yet"
            : percent(totals.conversionPercent)}
        </strong>
        <p>
          {totals.visitors === 0
            ? "We need at least one visit before dividing buyers by visitors."
            : totals.buyers + " buyers ÷ " + totals.visitors + " visitors"}
        </p>
      </div>
      <dl className="sp-money-totals">
        <div>
          <dt>Revenue</dt>
          <dd>{money(totals.revenueCents)}</dd>
        </div>
        <div>
          <dt>Variable costs</dt>
          <dd>− {money(totals.variableCostCents)}</dd>
        </div>
        <div className="sp-contribution">
          <dt>Contribution</dt>
          <dd>{money(totals.contributionCents)}</dd>
        </div>
      </dl>
      <p className="sp-contribution-note">
        Contribution is revenue minus the variable cost of the shirts sold.
        Fixed costs and other expenses still need to be covered.
      </p>
      <div className="sp-data-insight">
        <Database size={20} aria-hidden="true" />
        <p>
          {totals.visitors === 0
            ? "Your round and offer are saved. Visit and sale tables begin empty."
            : totals.nonBuyers +
              " " +
              (totals.nonBuyers === 1 ? "visitor has" : "visitors have") +
              " no purchase. Keeping their visit records preserves the denominator."}
        </p>
      </div>
    </aside>
  );
}

function ModelNotes({ rules }: { rules: string[] }) {
  return (
    <aside className="mf-panel sp-model-notes">
      <div className="sp-note-heading">
        <BookOpen size={23} aria-hidden="true" />
        <h2>Understand the model</h2>
      </div>
      <p className="mf-muted">
        This lesson uses invented customers and explicit rules. It helps us
        explore a decision and its records; its results do not predict real
        customer demand.
      </p>
      <details>
        <summary>
          Show the assumptions and rules{" "}
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <ol>
          {rules.map(rule => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </details>
      <p className="sp-model-prompt">
        Try a new offer after finishing a round. What changed in the records?
        Which assumption helps explain it?
      </p>
    </aside>
  );
}

function RoundHistory({
  overview,
  currentId,
  onChoose,
  busy,
}: {
  overview?: ShopOverview;
  currentId: string | null;
  onChoose: (id: string) => void;
  busy: boolean;
}) {
  return (
    <section
      className="mf-panel sp-history"
      aria-labelledby="shop-history-heading"
    >
      <div className="sp-note-heading">
        <Cloud size={23} aria-hidden="true" />
        <h2 id="shop-history-heading">Your saved rounds</h2>
      </div>
      {!overview ? (
        <p className="mf-muted" role="status">
          Refreshing saved rounds…
        </p>
      ) : !overview.rounds.length ? (
        <p className="mf-muted">
          Your first round will appear here. You can return to its records after
          closing the page.
        </p>
      ) : (
        <ul>
          {overview.rounds.map(item => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onChoose(item.id)}
                disabled={busy}
                aria-pressed={currentId === item.id}
              >
                <span className={"sp-history-swatch sp-shirt-" + item.variant}>
                  <Shirt size={20} aria-hidden="true" />
                </span>
                <span>
                  <strong>
                    {shirtName(item.variant)} · {money(item.unitPriceCents)}
                  </strong>
                  <span>
                    {item.summary.visitors} visits · {item.summary.buyers}{" "}
                    buyers · {item.summary.unitsSold} shirts
                  </span>
                  <time dateTime={item.createdAt}>
                    {displayDate(item.createdAt)}
                  </time>
                </span>
                <span className="sp-history-status">
                  {currentId === item.id
                    ? "Viewing"
                    : item.status === "completed"
                      ? "Inspect"
                      : "Continue"}
                  <ArrowRight size={16} aria-hidden="true" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="sp-small-note">
        Each offer keeps its original price and cost in the saved records.
      </p>
    </section>
  );
}

type TableName = "round" | "offer" | "visits" | "sales";
type Cell = string | number | null;
type Field = { key: string; description: string; cents?: boolean };
type RecordTable = {
  name: string;
  meaning: string;
  fields: Field[];
  rows: Array<Record<string, Cell>>;
};

function RecordInspector({ view }: { view: ShopRoundView }) {
  const [tableName, setTableName] = useState<TableName>("visits");
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState("");
  const selectedVisit = view.visits.find(visit => visit.id === selectedVisitId);
  const selectedSale = selectedVisit
    ? view.saleLines.find(line => line.visitId === selectedVisit.id)
    : undefined;
  const idField = { key: "id", description: "The stable ID of this record." };
  const roundField = {
    key: "roundId",
    description: "Connects this record to the shop round.",
  };
  const offerField = {
    key: "offerId",
    description: "Connects this record to the offer the visitor saw.",
  };
  const createdField = {
    key: "createdAt",
    description: "When MySQL saved the record, shown in UTC.",
  };
  const priceField = {
    key: "unitPriceCents",
    description: "The saved price of one shirt in integer cents.",
    cents: true,
  };
  const costField = {
    key: "unitCostCents",
    description: "The saved variable cost of one shirt in integer cents.",
    cents: true,
  };
  const tables: Record<TableName, RecordTable> = {
    round: {
      name: "shopRounds",
      meaning:
        "One row represents one saved round, with its progress and model version.",
      fields: [
        idField,
        {
          key: "modelVersion",
          description: "Identifies the version of the fictional visitor model.",
        },
        {
          key: "status",
          description: "Whether the round is in progress or completed.",
        },
        {
          key: "revision",
          description:
            "The saved revision used to keep simultaneous changes in order.",
        },
        createdField,
        {
          key: "completedAt",
          description:
            "When the round finished. NULL means it is not complete.",
        },
      ],
      rows: [
        {
          id: view.round.id,
          modelVersion: view.round.modelVersion,
          status: view.round.status,
          revision: view.round.revision,
          createdAt: view.round.createdAt,
          completedAt: view.round.completedAt,
        },
      ],
    },
    offer: {
      name: "shopOffers",
      meaning:
        "One row represents the shirt, price, cost, and starting stock for this round.",
      fields: [
        idField,
        roundField,
        {
          key: "variant",
          description: "The colour offered for this whole round.",
        },
        priceField,
        costField,
        {
          key: "startingStock",
          description:
            "The number of shirts available before the first visitor.",
        },
        createdField,
      ],
      rows: [{ ...view.offer }],
    },
    visits: {
      name: "shopVisits",
      meaning:
        "One row represents one admitted visitor, including someone who does not buy.",
      fields: [
        {
          key: "visitorNumber",
          description:
            "This visitor's order within the round. Select it to trace the links.",
        },
        idField,
        roundField,
        offerField,
        {
          key: "budgetCents",
          description: "The budget assumed by this fictional visitor card.",
          cents: true,
        },
        {
          key: "preferredVariant",
          description:
            "The card's assumed colour preference; any means either colour.",
        },
        {
          key: "requestedQuantity",
          description: "How many shirts this visitor card asks for.",
        },
        {
          key: "outcome",
          description:
            "Bought, or the first unmet condition under the stated model rules.",
        },
        {
          key: "reason",
          description: "The model's explanation of its recorded outcome.",
        },
        createdField,
      ],
      rows: view.visits.map(row => ({ ...row })),
    },
    sales: {
      name: "shopSaleLines",
      meaning:
        "One row represents the shirts bought during one visit. Quantity can be greater than one.",
      fields: [
        idField,
        {
          key: "visitId",
          description: "Links the sale to exactly one visit record.",
        },
        offerField,
        {
          key: "quantity",
          description: "The number of shirts in this purchase.",
        },
        priceField,
        costField,
        createdField,
      ],
      rows: view.saleLines.map(row => ({ ...row })),
    },
  };
  const active = tables[tableName];
  function highlighted(row: Record<string, Cell>) {
    if (!selectedVisit) return false;
    return tableName === "visits"
      ? row.id === selectedVisit.id
      : tableName === "sales"
        ? row.visitId === selectedVisit.id
        : tableName === "offer"
          ? row.id === selectedVisit.offerId
          : row.id === selectedVisit.roundId;
  }
  function exportRows() {
    downloadRows(active, view.round.id);
    setExportNotice(
      "CSV created from the data rows shown in " + active.name + "."
    );
  }
  return (
    <section
      className="mf-panel sp-inspector"
      id="shop-record-inspector"
      aria-labelledby="record-inspector-heading"
    >
      <div className="sp-inspector-heading">
        <div>
          <p className="mf-eyebrow">Look behind the screen</p>
          <h2 id="record-inspector-heading">
            <Database size={26} aria-hidden="true" />
            The records you created
          </h2>
        </div>
        <span className="sp-saved-badge">
          <Cloud size={16} aria-hidden="true" />
          Saved in MySQL
        </span>
      </div>
      <p className="mf-muted">
        These are selected columns from your own saved round. A visitor record
        and a sale record have different jobs. Select a visitor number to follow
        the connection.
      </p>
      <div
        className="sp-table-tabs"
        role="group"
        aria-label="Choose a record table"
      >
        {(Object.keys(tables) as TableName[]).map(name => (
          <button
            type="button"
            key={name}
            onClick={() => {
              setTableName(name);
              setExportNotice("");
            }}
            aria-pressed={name === tableName}
          >
            <span>
              {name === "round"
                ? "Round"
                : name === "offer"
                  ? "Offer"
                  : name === "visits"
                    ? "Visits"
                    : "Sale lines"}
            </span>
            <strong>{tables[name].rows.length}</strong>
          </button>
        ))}
      </div>
      <div className="sp-row-meaning">
        <code>{active.name}</code>
        <p>{active.meaning}</p>
      </div>
      {active.rows.length ? (
        <div
          className="sp-table-scroll"
          role="region"
          aria-label={active.name + " saved records"}
          tabIndex={0}
        >
          <table>
            <caption className="sr-only">
              Selected saved columns from {active.name} for this round
            </caption>
            <thead>
              <tr>
                {active.fields.map(field => (
                  <th key={field.key} scope="col">
                    {field.key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.rows.map((row, index) => (
                <tr
                  key={String(row.id ?? index)}
                  className={highlighted(row) ? "sp-linked-row" : undefined}
                >
                  {active.fields.map(field => (
                    <td
                      key={field.key}
                      className={
                        field.key === "id" || field.key.endsWith("Id")
                          ? "sp-id-cell"
                          : typeof row[field.key] === "number"
                            ? "sp-number-cell"
                            : undefined
                      }
                    >
                      {tableName === "visits" &&
                      field.key === "visitorNumber" ? (
                        <button
                          type="button"
                          className="sp-trace-button"
                          onClick={() => setSelectedVisitId(String(row.id))}
                          aria-pressed={selectedVisitId === row.id}
                          aria-label={
                            "Trace records for visitor " + row.visitorNumber
                          }
                        >
                          <Link2 size={15} aria-hidden="true" />
                          Visitor {row.visitorNumber}
                        </button>
                      ) : row[field.key] === null ? (
                        <span className="sp-null">NULL</span>
                      ) : field.cents && typeof row[field.key] === "number" ? (
                        <>
                          <strong>{money(row[field.key] as number)}</strong>
                          <small>{String(row[field.key])} cents</small>
                        </>
                      ) : (
                        String(row[field.key])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="sp-empty-records">
          <Database size={25} aria-hidden="true" />
          <p>
            {tableName === "sales"
              ? "There are no sale lines in this round yet. Visits without a purchase remain in the Visits table."
              : "No visitor records have been saved yet. Welcome your first visitor to create one."}
          </p>
        </div>
      )}
      <div className="sp-inspector-actions">
        <button
          type="button"
          className="mf-button mf-button-quiet"
          onClick={exportRows}
        >
          <Download size={17} aria-hidden="true" />
          Download this table as CSV
        </button>
        <p>
          Exports only the columns and records displayed above. Money stays in
          integer cents; NULL cells are blank.
        </p>
      </div>
      {exportNotice && (
        <p className="sp-export-notice" role="status">
          {exportNotice}
        </p>
      )}
      <details className="sp-field-guide">
        <summary>
          What do these fields mean?{" "}
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <dl>
          {active.fields.map(field => (
            <div key={field.key}>
              <dt>
                <code>{field.key}</code>
              </dt>
              <dd>{field.description}</dd>
            </div>
          ))}
        </dl>
      </details>
      {selectedVisit ? (
        <section
          className="sp-trace"
          aria-labelledby="shop-trace-heading"
          aria-live="polite"
        >
          <div className="sp-note-heading">
            <Link2 size={23} aria-hidden="true" />
            <h3 id="shop-trace-heading">
              Follow visitor {selectedVisit.visitorNumber}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedVisitId(null)}
              className="sp-clear-trace"
            >
              Clear selection
            </button>
          </div>
          <div className="sp-trace-records">
            <div>
              <span>Visit</span>
              <code>{selectedVisit.id}</code>
              <p>This row keeps the encounter and its modeled outcome.</p>
            </div>
            <div>
              <span>Offer seen</span>
              <code>{selectedVisit.offerId}</code>
              <p>The visit’s offerId matches the offer’s id.</p>
            </div>
            <div>
              <span>{selectedSale ? "Matching sale line" : "Sale line"}</span>
              {selectedSale ? (
                <>
                  <code>{selectedSale.id}</code>
                  <p>
                    Its visitId matches this visit. It records{" "}
                    {selectedSale.quantity}{" "}
                    {selectedSale.quantity === 1 ? "shirt" : "shirts"} at{" "}
                    {money(selectedSale.unitPriceCents)} each.
                  </p>
                </>
              ) : (
                <>
                  <strong>No matching sale</strong>
                  <p>
                    {selectedVisit.outcome === "bought"
                      ? "The saved purchase is missing its returned sale line. Reload this round to check its records."
                      : "This visitor did not buy. Their visit still belongs in the visitor count."}
                  </p>
                </>
              )}
            </div>
          </div>
          <p className="sp-trace-reason">
            <strong>Saved model explanation:</strong> {selectedVisit.reason}
          </p>
        </section>
      ) : (
        <p className="sp-trace-hint">
          <Link2 size={18} aria-hidden="true" />
          Open Visits and select a visitor number to trace its offer and any
          sale.
        </p>
      )}
    </section>
  );
}

function downloadRows(table: RecordTable, roundId: string) {
  const cell = (value: Cell) => {
    const raw = value === null ? "" : String(value);
    const safe =
      typeof value === "string" && /^(?:\s*[=+\-@]|[\t\r\n])/.test(raw)
        ? "'" + raw
        : raw;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const lines: Cell[][] = [
    table.fields.map(field => field.key),
    ...table.rows.map(row => table.fields.map(field => row[field.key])),
  ];
  const csv =
    "\uFEFF" + lines.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8;" })
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "mathfuel-" + table.name + "-" + roundId + ".csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
        timeZoneName: "short",
      }).format(date);
}

function LoadingPanel({ message }: { message: string }) {
  return (
    <section className="mf-panel">
      <p className="mf-loading" role="status">
        <RefreshCw size={18} className="mf-spinning" aria-hidden="true" />
        {message}
      </p>
    </section>
  );
}

function LoadError({
  title,
  retry,
  busy,
}: {
  title: string;
  retry: () => void;
  busy: boolean;
}) {
  return (
    <section className="mf-panel">
      <h2>{title}</h2>
      <p className="mf-muted">
        Check your connection and try again. Each account can open only its own
        shop records.
      </p>
      <div className="mf-actions">
        <button
          type="button"
          className="mf-button mf-button-primary"
          onClick={retry}
          disabled={busy}
        >
          Try again
        </button>
        <Link href="/shop" className="mf-button mf-button-quiet">
          Back to my shop
        </Link>
      </div>
    </section>
  );
}
