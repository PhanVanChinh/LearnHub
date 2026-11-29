import { expect, test } from "@playwright/test";

test("tra cứu chứng nhận: đang kiểm tra thì nút bận, bấm đúp chỉ gửi một request, mã sai báo lỗi", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/certificates/*", async (route) => {
    requests++;
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue();
  });
  await page.goto("/certificate/");
  await page.getByLabel("Mã chứng nhận").fill("LH-CERT-KHONGCO1");
  const button = page.getByRole("button", { name: "Xác thực" });
  await button.click();
  await expect(page.getByRole("button", { name: "Đang kiểm tra…" })).toBeDisabled();
  await expect(page.getByLabel("Mã chứng nhận")).toBeDisabled();
  await page.keyboard.press("Enter"); // gửi lại trong lúc đang chờ → bị bỏ qua
  await expect(page.getByRole("alert").filter({ hasText: "Mã chứng nhận không tồn tại" })).toBeVisible();
  expect(requests).toBe(1);
  await expect(page.getByRole("button", { name: "Xác thực" })).toBeEnabled();
});
