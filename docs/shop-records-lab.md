# MathFuel: inspect the records your shop creates

**Goal:** choose a fictional T-shirt offer, welcome ten visitors, and follow the saved records behind the screen. Learners practise counting, money, ratios, and data relationships in the same activity. Teachers choose when to move from the shop to its records, and when to introduce SQL.

The `/shop` activity saves each signed-in account's rounds in MySQL. Its inspector returns selected columns from that account's saved rows. The shop's visitors and purchasing rules are invented teaching material. The records are real database records created by those fictional decisions.

## 1. Make a decision, then open its records

1. Open `/shop` in a running MathFuel environment and sign in with your MathFuel account. Learners, teachers, and parents can each explore their own shop.
2. Choose **blue**, set the price to **$10**, and select **Open this shop round**. The offer starts with ten shirts and assumes a $4 variable cost for each shirt sold.
3. Select **Welcome visitor 1**, then welcome visitor 2. Pause before the third visitor. Predict the number of visitors, buyers, and shirts sold.
4. Select **Inspect saved records**. Open **Visits** and select visitor 2 to follow its offer and sale line. Two visitors have bought three shirts: the second visitor requested two.
5. Welcome visitor 3. Its fictional card prefers red, so it makes no purchase from the blue offer. Its visit still appears in **Visits**; no sale line is created for it.
6. Continue through visitor 10. Reload the page or reopen the round from **Your saved rounds** to inspect the saved result. A completed round allows a new offer while retaining the old round's records.

The saved-round URL has the form `/shop?round=<round-id>`. Possessing that URL does not grant access to someone else's round. The server checks ownership for both reading and advancing a round. The history list shows up to ten recent rounds; an older owned round remains accessible through its saved URL. [Application and API sources](../client/src/pages/ShopPractice.tsx), [owner-scoped store](../server/shop/store.ts).

## 2. Decide what one row means

| Inspector tab | MySQL table | One row represents | Useful connection |
| --- | --- | --- | --- |
| Round | `shopRounds` | One attempt with a model version, status, and progress | Its `id` identifies the whole round. |
| Offer | `shopOffers` | The colour, price, cost, and starting stock used for that round | `roundId` identifies its round. |
| Visits | `shopVisits` | One admitted visitor, including a nonbuyer | `offerId` identifies the offer seen; `roundId` identifies the round. |
| Sale lines | `shopSaleLines` | The quantity purchased during one visit | `visitId` identifies the visit; `offerId` identifies the same offer. |

An ID is a label that connects rows. It is different from `visitorNumber`, which records the visitor's order from 1 to 10. MySQL foreign keys enforce the round → offer → visit → sale relationships, including that a visit and its sale use the same offer. Unique constraints prevent duplicate visitor positions, repeated actions, and multiple sale lines for one visit in this model. [Schema](../drizzle/0005_shop_records.sql).

Money is stored as integer cents: `unitPriceCents: 1000` means $10.00. A sale line keeps its own price and cost at the time of purchase. Opening a different offer later preserves those historical values. The inspector exposes the teaching fields; account details and internal request identifiers are excluded. [Returned field contract](../shared/shop.ts).

## 3. Trace an actual saved example

On **November 25, 2026 at 06:37:58 UTC**, real local HTTP requests completed this fictional blue $10 round:

```text
round.id: 887dbc74-e11a-4252-95ec-de7e0740772f
modelVersion: 1
status: completed
revision: 10
```

Independent SQL reads matched every returned round, offer, visit, and sale field, including timestamps. These IDs belong to the captured local example; a new round creates new IDs.

Visitor 2 demonstrates the join:

```text
shopVisits.id:         63fdde9b-302a-451c-a28e-5c1cc0116214
shopSaleLines.visitId: 63fdde9b-302a-451c-a28e-5c1cc0116214
```

That visit has a $24 budget, prefers blue, requests two shirts, and records `outcome: bought`. Its sale line stores `quantity: 2`, `unitPriceCents: 1000`, and `unitCostCents: 400`: one buying visitor, two units, $20 revenue, and $8 variable cost.

Visitor 3 has a $15 budget, prefers red, and requests one shirt. Its saved outcome is `preference`, with the reason “The card requests red; this offer is blue.” There is no corresponding sale line. Keeping this visit preserves the count of everyone who encountered the offer.

The completed example contains:

| Measure | Calculation from saved rows | Result |
| --- | --- | ---: |
| Visitors | Count every visit | 10 |
| Buyers | Count visits with a sale | 6 |
| Nonbuyers | Visitors − buyers | 4 |
| Units sold | Add sale quantities: 1 + 2 + 2 + 1 + 2 + 1 | 9 |
| Revenue | Add quantity × saved unit price | $90 |
| Variable costs | Add quantity × saved unit cost | $36 |
| Contribution | Revenue − variable costs | $54 |
| Remaining stock | Starting stock − units sold | 1 |
| Purchase rate | Buyers ÷ visitors × 100 | 60% |

Contribution is available toward fixed costs and other expenses; this activity does not calculate net profit. Before the first visit, purchase rate has no denominator and is shown as unavailable. Counting sale rows alone cannot recover the ten visitors. Counting buyers cannot recover the nine shirts.

Evidence: local generated artifacts `tmp/shop-teaching-capture.json` and `tmp/shop-http-verification.json`, captured at **2026-11-25T06:37:58.934Z** and verified at **2026-11-25T06:37:58.933Z** respectively. The table above preserves the essential result even when those temporary files are absent.

## 4. Inspect the same relationships with SQL or Excel

The inspector's **Download this table as CSV** exports the displayed columns and rows from the selected tab. Open the CSV in Excel to sort visits, add quantities, or calculate revenue. The exported file is a snapshot; editing it does not update MySQL. Direct Excel-to-MySQL setup is a separate exercise in the [MySQL and Excel lab](mysql-excel-lab.md).

For a teacher or developer using the local fictional lab database, this read query keeps visits even when no sale matches. Replace the example round ID with your own local round ID:

```sql
SELECT
  v.visitorNumber,
  v.outcome,
  v.requestedQuantity,
  s.quantity AS purchasedQuantity,
  s.quantity * s.unitPriceCents AS revenueCents,
  s.quantity * s.unitCostCents AS variableCostCents
FROM shopVisits AS v
LEFT JOIN shopSaleLines AS s
  ON s.visitId = v.id AND s.offerId = v.offerId
WHERE v.roundId = '887dbc74-e11a-4252-95ec-de7e0740772f'
ORDER BY v.visitorNumber;
```

`LEFT JOIN` retains all ten visit rows. The sale columns for a nonbuyer are `NULL`, meaning no matching sale exists. In Excel, leave that absence visible while summing the purchased quantities. Ask why replacing the query with a sale-only report would change the denominator.

This SQL exercise uses your local database tools. The web inspector provides a fixed set of permitted reads and no SQL execution box. Application ownership checks operate on authenticated requests; a direct database connection uses the privileges of its MySQL account.

## 5. Change an assumption and keep the evidence

Finish the first round, then try blue at $5. Both scenarios passed the live MySQL harness:

| Offer | Visitors | Buyers | Units | Revenue | Variable costs | Contribution | Stock left |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Blue, $10 | 10 | 6 | 9 | $90 | $36 | $54 | 1 |
| Blue, $5 | 10 | 7 | 10 | $50 | $40 | $10 | 0 |

More buyers and more units can coincide with less contribution. At $5, the tenth visitor encounters insufficient stock. Reopen the earlier $10 round and check that its offer and sale prices still say 1000 cents.

Model 1 always uses the same ten authored cards. Prices range from $5 to $20 in whole dollars. Each card requests one or two shirts. The model checks colour preference first, then whether the budget covers the **entire** request, then available stock. It records the first unmet condition and makes no partial sale. A single offer remains fixed throughout a round. [Versioned model and rules](../server/shop/model.ts).

The reasons explain this model's decisions. They do not reveal real consumer motives. These scenarios support arithmetic and controlled comparisons of stated assumptions; they do not estimate real demand or establish an optimal real-world price. The [classroom shop lesson](applied-math-shop-lesson.md) provides additional discussion prompts and a separate paper exercise.

## 6. What was verified

The **November 25, 2026** local run used Oracle MySQL **8.4.13**, six journaled migrations, and 27 application tables plus the migration tracking table.

| Evidence | Observed result |
| --- | --- |
| `tmp/shop-mysql-verification.json`, finished `06:36:43.366Z` | All **11** checks passed using actual authenticated shop routes, real transactions, independent SQL, and separate Node/MySQL workers. |
| `tmp/shop-http-verification.json`, verified `06:37:58.933Z` | All **5** checks passed through real Express/tRPC HTTP requests and cookies; all exposed persisted fields matched independent SQL. |
| `tmp/shop-mission-regression-report.json`, finished `06:36:53.558Z` | All **12** existing mission, authentication, parent-link, persistence, and concurrency checks passed with the added migration. |
| `tmp/shop-full-tests-final.log`, suite started `06:45:08Z` | `npm test`: **233 tests passed across 16 files**. |
| `tmp/shop-typecheck-final.log` | `npm run check` passed for both application code and the MySQL verification scripts. |
| `tmp/shop-build-final.log` | `npm run build` passed: Vite client build and esbuild server bundle. |

All times in this evidence table are UTC on **November 25, 2026**. The test runner's local start time, `00:45:08` in Chicago, is `06:45:08Z`.

The shop checks covered durable reloads, nonbuyers, two-unit purchases, independently calculated totals, owner-only access, guest denial, invalid input causing no writes, repeated starts and actions causing no duplicate effects, and one accepted update plus one stale-revision conflict under a real database row lock. They also checked completion at exactly ten visits, preserved earlier offers, stock exhaustion, and database rejection of orphaned, duplicate, or mismatched relationships. Authenticated HTTP shop responses used `Cache-Control: private, no-store`.

Eight [client identity regression tests](../server/shopClientIdentity.test.ts), included in the 233-test total, also passed using actual QueryClient caches: private shop caches and guards against late responses prevent results or `UNAUTHORIZED` errors from a previous account from affecting the current account, including across cleanup and remounting.

The write harness cleaned up its two exact fictional fixture accounts and their associated shop rows. It did not drop or truncate tables. The HTTP teaching example was captured separately in the development lab.

**Verification boundary:** the attempted cloud-browser walkthrough could not reach the local server (`ERR_CONNECTION_REFUSED`); the browser's URL policy then blocked further inspection. Browser interactions, CSV download in a browser, and Excel import remain unverified. The HTTP and MySQL results establish backend persistence and permission behaviour. The full project tests, type checks, and build also passed. These results do not establish a deployment to MathFuel.org.

### Repeat the database checks

Apply the seven reviewed migrations using the journaled migration workflow in the [local setup guide](mysql-excel-lab.md). With that guide's explicitly named local test database configuration loaded, run:

```sh
npm run test:mysql:shop
```

The [harness](../scripts/verify-shop-mysql.ts) requires a loopback `DATABASE_URL` selecting exactly `MATHFUEL_TEST_DATABASE_NAME`, a `mathfuel_test_*` database name, a non-production environment, and local authentication settings. Its [guard](../scripts/mysql-verification/guard.ts) also rejects URL query overrides. It creates narrowly scoped fictional fixtures, verifies the existing migration journal, and writes `tmp/shop-mysql-verification.json`.

Finish the lesson with three questions: **What does one row represent? Why must a nonbuyer remain in our data? Which saved facts must stay unchanged when we try a new offer?**
