import { test, expect } from "playwright/test";

const twoMerchant = "I need black running shoes in size 10 and a black backpack. My budget is $250 and both must arrive within 3 days.";

async function capture(page: import("playwright/test").Page, path: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator("img").evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).complete ? Promise.resolve() : new Promise<void>(resolve => { image.addEventListener("load", () => resolve(), { once: true }); image.addEventListener("error", () => resolve(), { once: true }); }))));
  await page.screenshot({ path, fullPage: true });
}

async function missionId(page: import("playwright/test").Page) {
  const response = await page.request.get("/api/missions");
  expect(response.ok()).toBe(true);
  return ((await response.json()).missions[0].id as string);
}

test("one approval automatically completes two merchant orders after reload", async ({ page }) => {
  await page.goto("/missions");
  await expect(page.getByRole("heading", { name: "One objective. A coordinated purchase." })).toBeVisible();
  await page.getByLabel("Products, preferences, shared budget and delivery deadline").fill(twoMerchant);
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await expect(page.getByText("Optimized purchasing plan")).toBeVisible();
  await expect(page.getByText("Plan revision 1")).toHaveCount(0);
  await capture(page, "test-results/mission-plan-desktop.png");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await capture(page, "test-results/mission-plan-dark-desktop.png");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  const approval = page.waitForResponse(response => response.url().includes("/api/missions/") && response.url().endsWith("/action") && response.request().postDataJSON()?.action === "approve");
  await page.getByRole("button", { name: /Approve & execute mission/ }).click();
  expect((await approval).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("Mission completed")).toBeVisible({ timeout: 25000 });
  const id = await missionId(page);
  const detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.mission.status).toBe("completed");
  expect(detail.attempts.filter((attempt: { status: string }) => attempt.status === "confirmed")).toHaveLength(2);
  expect(new Set(detail.attempts.map((attempt: { itemId: string }) => attempt.itemId)).size).toBe(2);
  expect(detail.confirmedCents).toBeLessThanOrEqual(25000);
  await capture(page, "test-results/mission-recovery-desktop.png");
});

test("mobile mission shows infeasible budget without approval", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/missions");
  await page.getByRole("button", { name: /Budget constraint challenge/ }).click();
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await expect(page.getByText(/over the shared budget/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Approve & execute mission/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit requirements" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Use \$186.00 budget/ })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Purchase Missions" })).toBeInViewport();
  await capture(page, "test-results/mission-infeasible-mobile.png");
  await page.getByRole("button", { name: "Edit requirements" }).click();
  await expect(page.getByRole("region", { name: "Edit mission" })).toBeVisible();
  await capture(page, "test-results/mission-edit-mobile.png");
});

test("over-budget mission can be edited and approved within the same mission ID", async ({ page }) => {
  await page.goto("/missions");
  await page.getByRole("button", { name: /Budget constraint challenge/ }).click();
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await expect(page.getByText(/over the shared budget/)).toBeVisible();
  const id = await missionId(page);
  await page.getByRole("button", { name: "Edit requirements" }).click();
  await expect(page.getByRole("region", { name: "Edit mission" })).toBeVisible();
  await expect(page.getByLabel("Buyer objective and constraints")).toHaveValue(/budget is \$100/);
  await page.getByLabel("Buyer objective and constraints").fill(twoMerchant);
  await page.getByRole("button", { name: "Save and re-optimize" }).click();
  await expect(page.getByText("Revision 2", { exact: false }).first()).toBeVisible();
  const detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.mission.id).toBe(id);
  expect(detail.mission.budgetCents).toBe(25000);
  expect(detail.plans.map((plan: { revision: number }) => plan.revision)).toEqual([2, 1]);
  expect(detail.events.some((event: { stage: string }) => event.stage === "replanned")).toBe(true);
  await expect(page.getByRole("button", { name: /Approve & execute mission/ })).toBeVisible();
  await capture(page, "test-results/mission-edited-plan-desktop.png");
  await page.getByRole("button", { name: /Approve & execute mission/ }).click();
  await expect(page.getByText("Mission completed")).toBeVisible({ timeout: 25000 });
  await expect(page.getByRole("button", { name: "Edit mission" })).toHaveCount(0);
});

test("minimum budget action creates a fresh unapproved revision", async ({ page }) => {
  await page.goto("/missions");
  await page.getByRole("button", { name: /Budget constraint challenge/ }).click();
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await expect(page.getByText(/over the shared budget/)).toBeVisible();
  const id = await missionId(page);
  await page.getByRole("button", { name: /Use \$186.00 budget/ }).click();
  await expect(page.getByText("Revision 2", { exact: false }).first()).toBeVisible();
  const detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.mission.budgetCents).toBe(18600);
  expect(detail.plans).toHaveLength(2);
  expect(detail.plans[0].status).toBe("proposed");
  expect(detail.plans[1].status).toBe("superseded");
  expect(detail.attempts).toHaveLength(0);
  expect(detail.items.map((item: { requirements: { color?: string; size?: string } }) => [item.requirements.color, item.requirements.size])).toEqual([["black", "10"], ["black", undefined]]);
  for (const budgetCents of [20000, 18600]) {
    const response = await page.request.post(`/api/missions/${id}/action`, { data: { action: "replan", budgetCents, strategy: "cost" } });
    expect(response.ok()).toBe(true);
    const repeated = await (await page.request.get(`/api/missions/${id}`)).json();
    expect(repeated.mission.budgetCents).toBe(budgetCents);
    expect(repeated.items.map((item: { requirements: { color?: string; size?: string } }) => [item.requirements.color, item.requirements.size])).toEqual([["black", "10"], ["black", undefined]]);
  }
  await expect(page.getByRole("button", { name: /Approve & execute mission/ })).toBeVisible();
});

test("controlled failure stops automatic execution and revised plan needs fresh approval", async ({ page }) => {
  test.skip(!process.env.DEMO_ADMIN_TOKEN, "Requires isolated local operator test token");
  let stepCalls = 0;
  let reachedSecond!: () => void;
  let releaseSecond!: () => void;
  const secondStepReached = new Promise<void>(resolve => { reachedSecond = resolve; });
  const secondStepRelease = new Promise<void>(resolve => { releaseSecond = resolve; });
  await page.route("**/api/missions/*/action", async route => {
    const body = route.request().postDataJSON();
    if (body?.action === "step" && ++stepCalls === 2) {
      reachedSecond();
      await secondStepRelease;
      const response = await route.fetch({
        postData: JSON.stringify({ ...body, injectFailure: true }),
        headers: { ...route.request().headers(), "x-demo-admin-token": process.env.DEMO_ADMIN_TOKEN! },
      });
      await route.fulfill({ response });
    } else await route.continue();
  });
  await page.goto("/missions");
  await page.getByLabel("Products, preferences, shared budget and delivery deadline").fill("I need a black backpack and comfortable black running shoes in size 9. My budget is $250 and everything must arrive within 4 days.");
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await expect(page.getByText("Optimized purchasing plan")).toBeVisible();
  await page.getByRole("button", { name: /Approve & execute mission/ }).click();
  await secondStepReached;
  await expect(page.getByText("1 of 2 orders confirmed")).toBeVisible();
  await capture(page, "test-results/mission-execution-desktop.png");
  releaseSecond();
  await expect(page.getByText("Partially Completed").first()).toBeVisible({ timeout: 25000 });
  await expect(page.getByText(/intentionally injected sandbox failure/)).toBeVisible();
  const id = await missionId(page);
  let detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.items.filter((item: { status: string }) => item.status === "confirmed")).toHaveLength(1);
  expect(detail.attempts.filter((attempt: { status: string }) => attempt.status === "failed")).toHaveLength(1);
  await capture(page, "test-results/mission-partial-desktop.png");
  await page.getByRole("button", { name: "Edit mission" }).first().click();
  await expect(page.getByLabel("Buyer objective and constraints")).toHaveValue(/budget is \$250/);
  await page.getByLabel("Buyer objective and constraints").fill("I need a black backpack and comfortable black running shoes in size 9. My budget is $300 and everything must arrive within 4 days.");
  await page.getByRole("button", { name: "Save and re-optimize" }).click();
  await expect(page.getByText("Revision 2", { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/from earlier confirmed orders remains preserved/)).toBeVisible();
  detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.confirmedCents).toBe(8000);
  expect(detail.plans[0].selections).toHaveLength(1);
  expect(detail.plans[0].selections[0].itemId).not.toBe(detail.items.find((item: { status: string }) => item.status === "confirmed").id);
  await capture(page, "test-results/mission-revised-plan-desktop.png");
  await page.getByRole("button", { name: /Approve & execute mission/ }).click();
  await expect(page.getByText("Mission completed")).toBeVisible({ timeout: 25000 });
  detail = await (await page.request.get(`/api/missions/${id}`)).json();
  expect(detail.mission.status).toBe("completed");
  expect(detail.attempts.filter((attempt: { status: string }) => attempt.status === "confirmed")).toHaveLength(2);
  expect(new Set(detail.attempts.filter((attempt: { status: string }) => attempt.status === "confirmed").map((attempt: { itemId: string }) => attempt.itemId)).size).toBe(2);
});

test("cooldown countdown retries a safe step without another approval", async ({ page }) => {
  let firstStep = true;
  await page.route("**/api/missions/*/action", async route => {
    const body = route.request().postDataJSON();
    if (body?.action === "step" && firstStep) {
      firstStep = false;
      await route.fulfill({ status: 429, headers: { "content-type": "application/json", "Retry-After": "2" }, body: JSON.stringify({ status: "cooldown", retryAfterSeconds: 2, message: "Remote browser capacity cooldown" }) });
    } else await route.continue();
  });
  await page.goto("/missions");
  await page.getByLabel("Products, preferences, shared budget and delivery deadline").fill(twoMerchant);
  await page.getByRole("button", { name: "Build purchasing plan" }).click();
  await page.getByRole("button", { name: /Approve & execute mission/ }).click();
  await expect(page.getByText(/capacity cooldown: [12]s remaining/)).toBeVisible();
  await expect(page.getByText("Mission completed")).toBeVisible({ timeout: 25000 });
  expect(firstStep).toBe(false);
});

test("concurrent tabs do not duplicate approved item orders", async ({ browser }) => {
  const context = await browser.newContext();
  try {
    const created = await context.request.post("/api/missions", { data: { query: twoMerchant } });
    expect(created.ok()).toBe(true);
    const mission = await created.json();
    const approved = await context.request.post(`/api/missions/${mission.missionId}/action`, { data: { action: "approve", planId: mission.plan.id } });
    expect(approved.ok()).toBe(true);
    const first = await context.newPage();
    await first.goto("/missions");
    await first.evaluate(id => localStorage.setItem("commerce-mission-active", id), mission.missionId);
    const second = await context.newPage();
    await Promise.all([first.reload(), second.goto("/missions")]);
    await expect(first.getByText("Mission completed")).toBeVisible({ timeout: 25000 });
    const detail = await (await context.request.get(`/api/missions/${mission.missionId}`)).json();
    expect(detail.mission.status).toBe("completed");
    expect(detail.attempts.filter((attempt: { status: string }) => attempt.status === "confirmed")).toHaveLength(2);
    expect(new Set(detail.attempts.map((attempt: { itemId: string }) => attempt.itemId)).size).toBe(2);
  } finally { await context.close(); }
});

test("another visitor cannot read a mission", async ({ browser }) => {
  const owner = await browser.newContext(); const other = await browser.newContext();
  try {
    const created = await owner.request.post("/api/missions", { data: { query: twoMerchant } });
    expect(created.ok()).toBe(true);
    const id = (await created.json()).missionId;
    expect((await other.request.get(`/api/missions/${id}`)).status()).toBe(404);
  } finally { await owner.close(); await other.close(); }
});
