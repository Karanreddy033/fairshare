import { expect, test } from "@playwright/test";
import { register } from "./helpers.ts";

test("two people split a trip and settle up, live on both screens", async ({
  page: maya,
  browser,
  contextOptions,
}) => {
  await maya.goto("/");
  await register(maya, "Maya");
  await maya.getByRole("button", { name: "New group" }).click();
  await maya.getByLabel("Name").fill("Lisbon trip");
  await maya.getByRole("button", { name: "Create group" }).click();
  await expect(maya.getByRole("heading", { name: "Lisbon trip" })).toBeVisible();
  await expect(maya.getByText("Just you so far")).toBeVisible();

  await maya.getByRole("button", { name: "Invite" }).click();
  const link = await maya.getByLabel("Invite link").inputValue();
  await maya.getByRole("button", { name: "Close" }).click();

  // Ben follows the link without an account and still ends up at the invite.
  const ben = await (await browser.newContext(contextOptions)).newPage();
  await ben.goto(link);
  await register(ben, "Ben");
  await expect(ben.getByText("You will share expenses with Maya.")).toBeVisible();
  await ben.getByRole("button", { name: "Join group" }).click();
  await expect(maya.getByText("2 people")).toBeVisible();

  await maya.getByRole("button", { name: "Add expense" }).click();
  const dialog = maya.getByRole("dialog");
  await dialog.getByLabel("What was it for?").fill("Apartment");
  await dialog.getByLabel("Amount in USD").fill("240");
  await expect(dialog.getByText("$120.00")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await expect(dialog).toBeHidden();
  await expect(maya.getByLabel("Your balance")).toHaveText("You get back$120.00");

  await expect(ben.getByLabel("Your balance")).toHaveText("You owe$120.00");
  await expect(ben.getByRole("button", { name: /Apartment/ })).toContainText("you borrowed$120.00");
  await ben.getByRole("button", { name: "Mark paid: You pay Maya $120.00" }).click();
  await expect(ben.getByLabel("Your balance")).toHaveText("You’re settled up");
  await expect(maya.getByLabel("Your balance")).toHaveText("You’re settled up");

  await ben.getByRole("button", { name: "Undo" }).click();
  await expect(maya.getByLabel("Your balance")).toHaveText("You get back$120.00");

  // A payment can also be removed later, from the activity list.
  await ben.getByRole("button", { name: "Mark paid: You pay Maya $120.00" }).click();
  await maya.getByRole("button", { name: "Remove payment: Ben paid you $120.00" }).click();
  await maya.getByRole("button", { name: "Remove payment?" }).click();
  await expect(ben.getByLabel("Your balance")).toHaveText("You owe$120.00");
});
