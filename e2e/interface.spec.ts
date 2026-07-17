import { expect, test } from "@playwright/test";

for (const width of [375, 768, 1440]) {
  test(`keeps the bilingual laboratory usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    await expect(page.locator(".speech-block")).toHaveCount(10);
    await expect(page.locator('.speech-block[lang="en"][dir="ltr"]')).toHaveCount(5);
    await expect(page.locator('.speech-block[lang="ar"][dir="rtl"]')).toHaveCount(5);
    await expect(page.locator(".speech-word")).toHaveCount(200);
    await expect(page.getByText("Pending", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true);
  });
}

test("supports keyboard focus and reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /speech laboratory home/i })).toBeFocused();
  expect(
    await page.getByRole("link", { name: /speech laboratory home/i }).evaluate(
      (element) => getComputedStyle(element).outlineWidth,
    ),
  ).not.toBe("0px");
  expect(
    await page.locator(".speech-word").first().evaluate(
      (element) => getComputedStyle(element).transitionDuration,
    ),
  ).toBe("1e-05s");
  await expect(page.getByText("Two decoders, one microphone", { exact: true })).toBeVisible();
});
