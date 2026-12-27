import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { addExpense, type Person, shareGroup } from "./helpers.ts";

async function check(page: Page, name: string) {
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  const summary = violations.map(
    (v) => `${v.id}: ${v.nodes.map((node) => node.target.join(" ")).join(", ")}`,
  );
  expect.soft(summary, name).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect.soft(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`every screen is accessible in the ${colorScheme} theme`, async ({ browser, viewport }) => {
    const { people, path } = await shareGroup(browser, [
      "Maya",
      "Ben Alexander Featherstonehaugh-Montgomery",
      "Priya",
    ]);
    const [maya, ben] = people as [Person, Person];
    const { page } = maya;
    if (viewport) await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme });

    await page.goto(path);
    await expect(page.getByText("No expenses yet")).toBeVisible();
    await check(page, "empty group");
    await addExpense(maya, path, "Apartment", 24000, people);
    await addExpense(
      ben,
      path,
      "ReallyLongDescriptionWithoutAnySpacesThatStillHasToFitOnASmallPhoneScreen",
      99999999,
      people,
    );
    await page.getByRole("button", { name: "Mark paid" }).first().click();
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await check(page, "group");
    for (const [button, title] of [
      ["Add expense", "Add expense"],
      ["Apartment", "Edit expense"],
      ["Record a different payment", "Record a payment"],
      ["Invite", "Invite people"],
      ["Group settings", "Group settings"],
      ["Account", "Your account"],
    ] as const) {
      await page.getByRole("button", { name: button }).click();
      await expect(page.getByRole("dialog", { name: title })).toBeVisible();
      await check(page, title);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(page.getByRole("button", { name: button })).toBeFocused();
    }
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Your groups" })).toBeVisible();
    await check(page, "groups");
    await page.goto("/join/not-a-real-code");
    await expect(page.getByRole("heading", { name: "Invite not found" })).toBeVisible();
    await check(page, "bad invite");
    await page.request.post("/api/logout");
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await check(page, "sign in");
    for (const [path, title] of [
      ["/forgot-password", "Reset your password"],
      ["/reset-password#token", "Choose a new password"],
      ["/confirm-email#token", "Confirm your email address"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await check(page, title);
    }
  });
}
