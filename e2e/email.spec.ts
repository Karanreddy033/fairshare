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
