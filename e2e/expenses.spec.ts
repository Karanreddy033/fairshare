import { expect, test } from "@playwright/test";
import { addExpense, type Person, shareGroup } from "./helpers.ts";

test("split by exact amounts, then edit to shares, then delete", async ({ browser }) => {
  const { people, path } = await shareGroup(browser, ["Maya", "Ben"]);
  const { page } = people[0] as Person;
  await page.goto(path);
  await page.getByRole("button", { name: "Add expense" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What was it for?").fill("Groceries");
  await dialog.getByLabel("Amount in USD").fill("12,50");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Enter an amount such as 12.50");

  await dialog.getByLabel("Amount in USD").fill("1,250.00");
  await dialog.getByLabel("Exact amounts").check();
  await dialog.getByRole("textbox", { name: "Ben" }).fill("1000");
  await expect(dialog.getByText("$250.00 left to assign")).toBeVisible();
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The amounts must add up to the total");
  await dialog.getByRole("textbox", { name: "You" }).fill("250");
  await expect(dialog.getByText("Adds up exactly")).toBeVisible();
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByLabel("Your balance")).toHaveText("You get back$1,000.00");

  await page.getByRole("button", { name: /Groceries/ }).click();
  await expect(dialog.getByRole("textbox", { name: "Ben" })).toHaveValue("1000.00");
  await dialog.getByLabel("By shares").check();
  await dialog.getByRole("textbox", { name: "Ben" }).fill("4");
  await expect(dialog.getByText("$1,000.00")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Ben" }).fill("1");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Your balance")).toHaveText("You get back$625.00");

  await page.getByRole("button", { name: /Groceries/ }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete for everyone?" }).click();
  await expect(page.getByText("No expenses yet")).toBeVisible();
});

test("a stale edit is refused once, then can be saved on purpose", async ({ browser }) => {
  const { people, path } = await shareGroup(browser, ["Maya", "Ben"]);
  const [maya, ben] = people as [Person, Person];
  await addExpense(maya, path, "Taxi", 3000, people);
  await maya.page.goto(path);
  await maya.page.getByRole("button", { name: /Taxi/ }).click();
  await addExpense(ben, path, "Lunch", 2000, people);
  const dialog = maya.page.getByRole("dialog");
  await dialog.getByLabel("Amount in USD").fill("40");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Someone just changed this group");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(maya.page.getByLabel("Your balance")).toHaveText("You get back$10.00");
});

test("a lost response does not add the expense twice", async ({ browser }) => {
  const { people, path } = await shareGroup(browser, ["Maya", "Ben"]);
  const { page } = people[0] as Person;
  await page.goto(path);
  // The first request reaches the server, but its answer never arrives.
  await page.route(
    "**/expenses",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Add expense" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What was it for?").fill("Museum");
  await dialog.getByLabel("Amount in USD").fill("30");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Could not reach FairShare");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Museum/ })).toHaveCount(1);
  await expect(page.getByLabel("Your balance")).toHaveText("You get back$15.00");
});

test("part payments, export and leaving a settled group", async ({ browser }) => {
  const { people, path } = await shareGroup(browser, ["Maya", "Ben"], "JPY");
  const [maya, ben] = people as [Person, Person];
  await addExpense(maya, path, "Ramen", 3000, people);
  const { page } = ben;
  await page.goto(path);
  const pay = async (amount: string) => {
    await page.getByRole("button", { name: "Record a different payment" }).click();
    await page.getByLabel("Amount in JPY").fill(amount);
    await page.getByRole("button", { name: "Record payment" }).click();
  };
  await pay("1000");
  await expect(page.getByLabel("Your balance")).toHaveText("You owe¥500");
  await page.getByRole("button", { name: "Group settings" }).click();
  await expect(page.getByRole("button", { name: "Leave group" })).toBeDisabled();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toBe("lisbon-trip.csv");
  await page.keyboard.press("Escape");
  await pay("500");
  await expect(page.getByLabel("Your balance")).toHaveText("You’re settled up");
  await page.getByRole("button", { name: "Group settings" }).click();
  await page.getByRole("button", { name: "Leave group" }).click();
  await page.getByRole("button", { name: "Leave now?" }).click();
  await expect(page.getByRole("heading", { name: "Start with a group" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Group not found" })).toBeVisible();
});

test("signing out hides the last account's data", async ({ browser }) => {
  const { people, path } = await shareGroup(browser, ["Maya"]);
  const { page } = people[0] as Person;
  await page.goto(path);
  await page.getByRole("button", { name: /Account/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});
