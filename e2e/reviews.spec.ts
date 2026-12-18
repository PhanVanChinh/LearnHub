import { expect, test } from "@playwright/test";
import { FREE_COURSE } from "./helpers";

const review = (id: number) => ({
  id, rating: 5, comment: `Nhận xét số ${id}`, created_at: "2026-01-01T00:00:00", updated_at: "2026-01-01T00:00:00",
  user_name: `Học viên ${id}`, user_initial: "H", mine: false,
});
const page1 = { summary: { count: 25, average: 5, distribution: { "5": 25 } }, total: 25, items: Array.from({ length: 10 }, (_, i) => review(i + 1)), mine: null, can_review: false };

test("đánh giá: bấm đúp 'Xem thêm' chỉ gửi một request, không nối trùng; lỗi mạng → báo lỗi và nút Thử lại", async ({ page }) => {
  let offset10 = 0;
  let fail = false;
  await page.route(`**/api/courses/${FREE_COURSE}/reviews**`, async (route) => {
    const u = new URL(route.request().url());
    const offset = Number(u.searchParams.get("offset") || 0);
    if (offset === 0) return route.fulfill({ json: page1 });
    offset10++;
    await new Promise((r) => setTimeout(r, 1500));
    if (fail) return route.abort("failed");
    await route.fulfill({ json: { ...page1, items: Array.from({ length: Math.min(10, 25 - offset) }, (_, i) => review(offset + i + 1)) } });
  });
  await page.goto(`/courses/${FREE_COURSE}/`);
  const more = page.getByRole("button", { name: /Xem thêm/ });
  await expect(more).toContainText("(15)");
  await expect(page.getByText(/^Nhận xét số \d+$/)).toHaveCount(10);

  await more.dblclick();
  await expect(page.getByRole("button", { name: "Đang tải…" })).toBeDisabled();
  await expect(page.getByText(/^Nhận xét số \d+$/)).toHaveCount(20);
  await page.waitForTimeout(500); // request thứ hai (nếu có) cũng đã về
  expect(offset10).toBe(1);
  await expect(page.getByText(/^Nhận xét số \d+$/)).toHaveCount(20);
  await expect(more).toContainText("(5)");

  fail = true;
  await more.click();
  await expect(page.getByRole("alert").filter({ hasText: "Không tải thêm được đánh giá" })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText(/^Nhận xét số \d+$/)).toHaveCount(25);
  await expect(more).toHaveCount(0);
});
