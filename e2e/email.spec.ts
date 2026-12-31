import { expect, test } from "@playwright/test";
import { linkFromEmail, PASSWORD, register, uniqueEmail } from "./helpers.ts";

test("confirm an address from the email, on another device", async ({ page, browser, contextOptions }) => {
  const email = uniqueEmail("Maya");
  await page.goto("/");
  await register(page, "Maya", email);
  await expect(page.getByText(`Confirm ${email}`)).toBeVisible();
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("alert")).toContainText("We already sent you a link");

  const phone = await (await browser.newContext(contextOptions)).newPage();
  await phone.goto(await linkFromEmail(email, "Confirm your email address"));
  await expect(phone).toHaveURL(/\/confirm-email$/); // the token has left the address bar
  await phone.getByRole("button", { name: "Confirm email address" }).click();
  await expect(phone.getByRole("heading", { name: "Email address confirmed" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Start with a group" })).toBeVisible();
  await expect(page.getByText(`Confirm ${email}`)).toBeHidden();
});

test("get back in after forgetting the password", async ({ page }) => {
  const email = uniqueEmail("Ben");
  await page.goto("/");
  await register(page, "Ben", email);
  await page.getByRole("button", { name: /Account/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to sign in" })).toBeVisible();

  const link = await linkFromEmail(email, "Reset your FairShare password");
  await page.goto(link);
  await page.getByLabel("New password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("heading", { name: "Start with a group" })).toBeVisible();
  await expect(page.getByText("Password changed.")).toBeVisible();

  await page.goto(link);
  await page.getByLabel("New password").fill("yet-another-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert")).toContainText("already used");
  await page.getByRole("link", { name: "Ask for a new link" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();

  await page.goto(await linkFromEmail(email, "Your FairShare password was changed"));
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByRole("link", { name: "Go to your groups" }).click();
  await expect(page.getByRole("heading", { name: "Start with a group" })).toBeVisible();

  await page.request.post("/api/logout");
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password");
  await page.getByLabel("Password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Start with a group" })).toBeVisible();
});

test("a site without email does not offer to send a reset link", async ({ page }) => {
  await page.route("**/api/session", (route) => route.fulfill({ json: { user: null, emailEnabled: false } }));
  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeHidden();

  await page.goto("/reset-password#expired");
  await page.getByLabel("New password").fill(PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("alert")).toHaveText("This link has expired or was already used.");
  await expect(page.getByRole("link", { name: "Ask for a new link" })).toBeHidden();
  await page.getByRole("link", { name: "Go to FairShare" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});
