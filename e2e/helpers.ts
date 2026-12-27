import { type APIRequestContext, type Browser, expect, type Page } from "@playwright/test";

const PASSWORD = "browser-test-password";
const uniqueEmail = (name: string) =>
  `${name.split(" ")[0]?.toLowerCase()}-${crypto.randomUUID()}@example.com`;

/** Create an account through the form, starting from the page that is open. */
export async function register(page: Page, name: string) {
  const toggle = page.getByRole("button", { name: "Create an account" });
  const nameField = page.getByLabel("Name");
  await expect(toggle.or(nameField)).toBeVisible();
  if (await toggle.isVisible()) await toggle.click();
  await nameField.fill(name);
  await page.getByLabel("Email").fill(uniqueEmail(name));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
}

async function post(request: APIRequestContext, path: string, data: object) {
  const res = await request.post(`/api${path}`, { data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return res.json();
}

/** Set up signed-in people sharing a group through the API, for tests about something else. */
export async function shareGroup(browser: Browser, names: string[], currency = "USD") {
  const people = [];
  let path = "";
  for (const name of names) {
    const page = await (await browser.newContext()).newPage();
    const { id } = await post(page.request, "/register", {
      name,
      email: uniqueEmail(name),
      password: PASSWORD,
    });
    if (!path) {
      path = `/groups/${(await post(page.request, "/groups", { name: "Lisbon trip", currency })).id}`;
    } else {
      const group = await (await (people[0] as { page: Page }).page.request.get(`/api${path}`)).json();
      await post(page.request, `/invites/${group.inviteCode}`, {});
    }
    people.push({ id: id as number, name, page });
  }
  return { people, path };
}

export type Person = Awaited<ReturnType<typeof shareGroup>>["people"][number];

export async function addExpense(
  payer: Person,
  path: string,
  description: string,
  amountCents: number,
  among: Person[],
  spentOn = "2026-05-02",
) {
  return post(payer.page.request, `${path}/expenses`, {
    description,
    amountCents,
    paidBy: payer.id,
    spentOn,
    split: "even",
    parts: among.map(({ id }) => ({ userId: id, value: 1 })),
    requestId: crypto.randomUUID().replaceAll("-", ""),
  });
}
