import { expect, test } from "@playwright/test";
import { loginUi } from "./helpers";

test("admin: thanh tab không làm trang tràn ngang ở 360px, phím mũi tên chuyển tab", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await loginUi(page, "admin@example.com", "admin123", "/admin/");
  await expect(page).toHaveURL(/\/admin/);
  const tabs = page.getByRole("tablist", { name: "Khu quản trị" });
  await expect(tabs).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const orders = page.getByRole("tab", { name: /Đơn hàng/ });
  await expect(orders).toHaveAttribute("aria-selected", "true");
  await orders.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Doanh thu" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Doanh thu" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Nhật ký" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toBeVisible();
});

test("admin: tab nằm trên URL, tải lại vẫn mở đúng tab", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123", "/admin/");
  await expect(page).toHaveURL(/\/admin/);
  await page.getByRole("tab", { name: "Doanh thu" }).click();
  await expect(page).toHaveURL(/\?tab=revenue/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Doanh thu" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Đơn hàng/ }).click();
  await expect(page).not.toHaveURL(/tab=/);
});

test("admin: gõ tìm kiếm nhanh, phản hồi cũ về muộn không đè lên kết quả mới", async ({ page }) => {
  // lần tải đầu (không có q) bị giữ 1,5 giây; tìm kiếm có q trả về ngay
  await page.route((u) => u.pathname.endsWith("/api/admin/users") && !u.searchParams.get("q"), async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await loginUi(page, "admin@example.com", "admin123", "/admin/?tab=users");
  await expect(page.getByRole("tab", { name: "Người dùng" })).toHaveAttribute("aria-selected", "true");
  await page.getByPlaceholder("Tìm email / họ tên…").fill("khong-co-ai-ten-nay");
  await expect(page.getByText("Không có người dùng nào.")).toBeVisible();
  await page.waitForTimeout(2000); // chờ phản hồi cũ về
  await expect(page.getByText("Không có người dùng nào.")).toBeVisible();
  await expect(page.getByRole("table").getByText("admin@example.com")).toHaveCount(0);
});

test("admin: bảng người dùng có caption, mọi cột có scope và cột thao tác có tên cho trình đọc màn hình", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await loginUi(page, "admin@example.com", "admin123", "/admin/?tab=users");
  const table = page.getByRole("table", { name: "Danh sách người dùng" });
  await expect(table).toBeVisible();
  // nhãn sr-only là position:absolute → phải neo trong ô, không được đẩy trang tràn ngang
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const headers = table.locator("thead th");
  expect(await headers.count()).toBeGreaterThan(0);
  for (const th of await headers.all()) {
    await expect(th).toHaveAttribute("scope", "col");
    expect((await th.textContent())?.trim()).not.toBe("");
  }
  await expect(table.getByRole("columnheader", { name: "Thao tác" })).toBeAttached();
});

test("admin: đổi chỗ dòng trong ô Bài học thì trắc nghiệm đi theo #mã của bài, không dính theo số dòng", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123", "/admin/?tab=courses");
  await page.getByPlaceholder("Tìm tiêu đề / slug…").fill("trac-nghiem-triet-hoc-mac-lenin");
  await page.getByRole("row", { name: /trac-nghiem-triet-hoc-mac-lenin/ }).getByRole("button", { name: "Sửa" }).click();
  const dialog = page.getByRole("dialog");
  const box = dialog.getByRole("textbox", { name: /^Bài học/ });
  const lines = (await box.inputValue()).split("\n");
  expect(lines.length).toBeGreaterThanOrEqual(3);
  expect(lines[0]).toMatch(/#[a-z0-9]{4,}/); // server đã cấp mã cho từng bài
  // dãy nút chọn bài của phần trắc nghiệm: bài 1 có 5 câu, bài 3 chưa có trắc nghiệm
  const quiz = dialog.locator("label", { hasText: "Trắc nghiệm theo bài" });
  const chip = (n: number) => quiz.locator("button", { hasText: new RegExp(`^${n}\\. `) });
  await expect(chip(1)).toHaveText(/^1\. Giới thiệu.*5 câu$/);
  await expect(chip(3)).toHaveText(/^3\. Chương 2/);
  await expect(chip(3)).not.toHaveText(/câu/);
  // đưa dòng 3 lên đầu
  await box.fill([lines[2], lines[0], lines[1], ...lines.slice(3)].join("\n"));
  await expect(chip(1)).toHaveText(/^1\. Chương 2/);
  await expect(chip(1)).not.toHaveText(/câu/);
  await expect(chip(2)).toHaveText(/^2\. Giới thiệu.*5 câu$/);
  await dialog.getByRole("button", { name: "Hủy" }).click();
});

test("admin: bảng khóa học — ô trống trải đủ 8 cột; nút ẩn/hiện có aria-pressed, bấm đúp chỉ gửi một request", async ({ page }) => {
  let toggles = 0;
  await page.route("**/api/admin/courses/*/hidden", async (route) => {
    toggles++;
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await loginUi(page, "admin@example.com", "admin123", "/admin/?tab=courses");
  const table = page.getByRole("table").first();
  await expect(table.getByRole("columnheader").first()).toBeVisible();
  const columns = await table.getByRole("columnheader").count();
  const search = page.getByPlaceholder(/Tìm/).first();
  await search.fill("khong-co-khoa-nao-ten-nay");
  const empty = page.getByRole("cell", { name: "Không có khóa học nào." });
  await expect(empty).toBeVisible();
  expect(await empty.getAttribute("colspan")).toBe(String(columns));

  await search.fill("trac-nghiem-triet-hoc-mac-lenin");
  const row = page.getByRole("row", { name: /trac-nghiem-triet-hoc-mac-lenin/ }).first();
  const toggle = row.getByRole("button", { name: "Hiện trên website" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const star = row.getByRole("button", { name: "Nổi bật" });
  expect(["true", "false"]).toContain(await star.getAttribute("aria-pressed"));

  await toggle.dblclick();
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute("aria-pressed", "false", { timeout: 10_000 });
  await page.waitForTimeout(2000); // request thứ hai (nếu có) cũng đã về và tải lại bảng
  expect(toggles).toBe(1);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click(); // trả về trạng thái hiện cho các test khác
  await expect(toggle).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
});
