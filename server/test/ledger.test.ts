import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityItem, Expense } from "@fairshare/shared";
import { balances, expense, groupOfThree, signUp, startApp } from "./helpers.ts";

const app = startApp();

test("each way of splitting gives the right balances", async () => {
  const { ana, ben, cy, path } = await groupOfThree(app);
  const parts = (...values: number[]) => [ana, ben, cy].map((p, i) => ({ userId: p.id, value: values[i] }));
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana, ben, cy], 1000));
  assert.deepEqual(balances(await ben.group(path)), [666, -333, -333]);
  await ben.call(
    201,
    "POST",
    `${path}/expenses`,
    expense(ben, [], 1000, { split: "shares", parts: parts(1, 1, 2) }),
  );
  assert.deepEqual(balances(await ben.group(path)), [416, 417, -833]);
  await cy.call(
    201,
    "POST",
    `${path}/expenses`,
    expense(cy, [], 900, { split: "exact", parts: parts(100, 200, 600) }),
  );
  assert.deepEqual(balances(await ben.group(path)), [316, 217, -533]);

  const { items } = await ben.activity(path);
  const [exact, shares] = items as [Expense, Expense];
  assert.deepEqual(exact.parts, parts(100, 200, 600));
  assert.deepEqual(shares.parts, parts(1, 1, 2));
  assert.equal(shares.createdBy, ben.id);
});

test("editing or deleting an expense updates everyone's balance", async () => {
  const { ana, ben, cy, path } = await groupOfThree(app);
  const { id } = await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana, ben, cy], 900));
  const edited = {
    ...expense(ben, [ana, ben], 5000, { description: "Better hotel" }),
    revision: (await ana.group(path)).revision,
  };
  await cy.call(204, "PUT", `${path}/expenses/${id}`, edited);
  assert.deepEqual(balances(await ana.group(path)), [-2500, 2500, 0]);
  assert.equal(((await ana.activity(path)).items[0] as Expense).description, "Better hotel");

  await ana.call(409, "DELETE", `${path}/expenses/${id}`, { revision: edited.revision });
  await ana.call(204, "DELETE", `${path}/expenses/${id}`, { revision: edited.revision + 1 });
  assert.deepEqual(balances(await ana.group(path)), [0, 0, 0]);
  await ana.call(404, "DELETE", `${path}/expenses/${id}`, { revision: edited.revision + 2 });
});

test("a payment can be undone", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ben], 700));
  const { revision, settlement } = await ana.group(path);
  assert.deepEqual(settlement, [{ from: ben.id, to: ana.id, cents: 700 }]);
  const payment = { from: ben.id, to: ana.id, amountCents: 700, paidOn: "2026-03-15", revision };
  const { id } = await ana.call(201, "POST", `${path}/payments`, payment);
  assert.deepEqual((await ana.group(path)).settlement, []);
  await ben.call(204, "DELETE", `${path}/payments/${id}`);
  assert.deepEqual((await ana.group(path)).settlement, settlement);
  await ben.call(404, "DELETE", `${path}/payments/${id}`);
});

test("two people settling the same debt at once record it only once", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ben], 700));
  const { revision } = await ana.group(path);
  const payment = { from: ben.id, to: ana.id, amountCents: 700, paidOn: "2026-03-15", revision };
  const results = await Promise.all(
    [ana, ben, ana, ben].map((who) => who.raw("POST", `${path}/payments`, payment)),
  );
  assert.deepEqual(results.map((res) => res.status).sort(), [201, 409, 409, 409]);
  assert.deepEqual(balances(await ana.group(path)), [0, 0, 0]);
});

test("retrying a request adds the expense only once", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  const body = expense(ana, [ben]);
  const ids = await Promise.all(
    [1, 2, 3].map(async () => (await ana.call(201, "POST", `${path}/expenses`, body)).id),
  );
  assert.equal(new Set(ids).size, 1);
  assert.equal((await ana.activity(path)).items.length, 1);
});

test("invalid input is rejected and leaves nothing behind", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  const eve = await signUp(app, "Eve");
  const bad: object[] = [
    { amountCents: 0 },
    { amountCents: 1.5 },
    { amountCents: 1e12 },
    { description: " " },
    { parts: [] },
    { spentOn: "2026-02-30" },
    { split: "random" },
    { paidBy: eve.id },
    { requestId: "1" },
    {
      parts: [
        { userId: ana.id, value: 1 },
        { userId: ana.id, value: 1 },
      ],
    },
    {
      parts: [
        { userId: ana.id, value: 1 },
        { userId: eve.id, value: 1 },
      ],
    },
    { split: "exact", parts: [{ userId: ana.id, value: 999 }] },
    { split: "shares", parts: [{ userId: ana.id, value: 0 }] },
  ];
  for (const change of bad)
    await ana.call(400, "POST", `${path}/expenses`, expense(ana, [ana], 1000, change));
  const { revision } = await ana.group(path);
  const payment = { from: ana.id, to: ana.id, amountCents: 5, paidOn: "2026-03-15", revision };
  await ana.call(400, "POST", `${path}/payments`, payment);
  await ana.call(400, "POST", `${path}/payments`, { ...payment, to: eve.id });
  await ben.call(400, "GET", `${path}/activity?after=nonsense`);
  assert.equal((await ana.group(path)).revision, revision);
  assert.equal((await ana.activity(path)).items.length, 0);
});

test("the database refuses shares that do not add up", async () => {
  const { ana, path } = await groupOfThree(app);
  const { id } = await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ana]));
  await assert.rejects(
    app.pool.query("UPDATE expense_shares SET share_cents = 1 WHERE expense_id = $1", [id]),
    /do not add up/,
  );
  await assert.rejects(
    app.pool.query("UPDATE expenses SET amount_cents = 1 WHERE id = $1", [id]),
    /do not add up/,
  );
});

test("activity comes newest first, in pages without gaps or repeats", async () => {
  const { ana, ben, path } = await groupOfThree(app);
  for (let i = 0; i < 85; i++) {
    const spentOn = `2026-01-${String(1 + (i % 9)).padStart(2, "0")}`;
    await ana.call(201, "POST", `${path}/expenses`, expense(ana, [ben], 100, { spentOn }));
  }
  const all: ActivityItem[] = [];
  const sizes: number[] = [];
  let next: string | null = "";
  while (next !== null) {
    const page = await ana.call(
      200,
      "GET",
      `${path}/activity${next && `?after=${encodeURIComponent(next)}`}`,
    );
    all.push(...page.items);
    sizes.push(page.items.length);
    next = page.next;
  }
  assert.deepEqual(sizes, [40, 40, 5]);
  assert.equal(new Set(all.map((item) => item.id)).size, 85);
  const days = all.map((item) => (item as Expense).spentOn);
  assert.deepEqual(days, days.toSorted().reverse());
});

test("the CSV export balances and is safe to open in a spreadsheet", async () => {
  const { ana, ben, cy, path } = await groupOfThree(app);
  await ana.call(
    201,
    "POST",
    `${path}/expenses`,
    expense(ana, [ana, ben, cy], 1000, { description: '=HYPERLINK("x"), y' }),
  );
  const { revision } = await ana.group(path);
  await ana.call(201, "POST", `${path}/payments`, {
    from: ben.id,
    to: ana.id,
    amountCents: 333,
    paidOn: "2026-03-15",
    revision,
  });
  const res = await ana.raw("GET", `${path}/export.csv`);
  assert.match(res.headers.get("content-disposition") ?? "", /trip\.csv/);
  assert.equal(
    await res.text(), // fetch drops the byte order mark
    [
      "Date,Type,Description,Paid by,Amount,Currency,Ana,Ben,Cy",
      `2026-03-14,Expense,"'=HYPERLINK(""x""), y",Ana,10.00,USD,6.66,-3.33,-3.33`,
      "2026-03-15,Payment,Payment to Ana,Ben,3.33,USD,-3.33,3.33,0.00",
      "",
    ].join("\r\n"),
  );
});
