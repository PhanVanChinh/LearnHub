import { expect, test } from "@playwright/test";
import { api, loginUi, PASSWORD, uniqueEmail } from "./helpers";

test.describe("Đăng nhập", () => {
  test("sai mật khẩu → báo lỗi, không chuyển trang", async ({ page }) => {
    await loginUi(page, "admin@example.com", "sai-mat-khau");
    // Next còn có route announcer role=alert trống → chỉ lấy thông báo lỗi của form
    await expect(page.locator('p[role="alert"]')).toContainText(/không đúng|sai/i);
    await expect(page).toHaveURL(/\/login/);
  });

  test("đúng tài khoản → về trang chủ, menu hiện tên, đăng xuất được", async ({ page }) => {
    await loginUi(page, "admin@example.com", "admin123");
    await expect(page).toHaveURL(/\/$/);
    const menu = page.getByRole("button", { name: /Admin/ });
    await expect(menu).toBeVisible();
    await menu.click();
    await expect(page.getByRole("menu")).toContainText("Khóa học của tôi");
    await page.getByRole("menuitem", { name: "Đăng xuất" }).click();
    await expect(page.getByRole("link", { name: "Đăng nhập" }).first()).toBeVisible();
  });

  test("?next= trỏ ra web ngoài → bỏ qua, về trang chủ (chống open redirect)", async ({ page }) => {
    for (const next of ["https://example.com/", "//example.com/", "/\\example.com"]) {
      await loginUi(page, "admin@example.com", "admin123", next);
      await expect(page).toHaveURL(/^http:\/\/localhost:3010\/$/);
      await page.getByRole("button", { name: /Admin/ }).click();
      await page.getByRole("menuitem", { name: "Đăng xuất" }).click();
      await expect(page.getByRole("link", { name: "Đăng nhập" }).first()).toBeVisible();
    }
  });
});

test("menu tài khoản: bấm ra ngoài thì đóng, Escape đóng và trả focus về nút", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123");
  await expect(page).toHaveURL(/\/$/); // chờ chuyển trang xong, không thì menu bị đóng theo đổi trang
  const button = page.getByRole("button", { name: /Tài khoản Admin/ });
  await button.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole("menu")).toBeHidden();

  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(button).toBeFocused();
});

test("menu tài khoản: mở bằng bàn phím focus mục đầu, mũi tên / Home / End di chuyển", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123");
  await expect(page).toHaveURL(/\/$/); // chờ chuyển trang xong, không thì menu bị đóng theo đổi trang
  const button = page.getByRole("button", { name: /Tài khoản Admin/ });
  await button.focus();
  await page.keyboard.press("Enter");
  const items = page.getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await expect(items.first()).toHaveText("Khóa học của tôi");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Đơn hàng của tôi" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "Đăng xuất" })).toBeFocused();
  await page.keyboard.press("ArrowDown"); // vòng về đầu
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowUp"); // vòng về cuối
  await expect(page.getByRole("menuitem", { name: "Đăng xuất" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("sau khi xóa tài khoản, trang chủ báo đã xóa và bỏ tham số khỏi URL", async ({ page }) => {
  await page.goto("/?deleted=1");
  await expect(page.getByRole("status").filter({ hasText: "Tài khoản của bạn đã được xóa" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByText("Tài khoản của bạn đã được xóa")).toHaveCount(0);
});

test("tài khoản chưa xác thực: dải nhắc hiện ra không đẩy nội dung trang xuống (lần tải sau)", async ({ page }) => {
  const email = uniqueEmail("chuaxacthuc");
  await api("/api/auth/register", { method: "POST", body: JSON.stringify({ email, full_name: "Chưa XT", password: PASSWORD, accept_terms: true }) });
  await loginUi(page, email, PASSWORD);
  await expect(page.getByText("Bạn chưa xác thực email")).toBeVisible(); // lần này đã ghi nhớ chiều cao dải
  // lần tải sau: /api/auth/me về chậm → trang vẽ trước khi biết user
  await page.route((u) => u.pathname.endsWith("/api/auth/me"), async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
  await page.goto("/");
  await expect(page.getByTestId("verify-banner-placeholder")).toBeAttached();
  const before = (await page.locator("main").boundingBox())!.y;
  await expect(page.getByText("Bạn chưa xác thực email")).toBeVisible();
  const after = (await page.locator("main").boundingBox())!.y;
  expect(after).toBe(before);
  expect(before).toBeGreaterThan(0);
});

test("đăng ký: mật khẩu quá 72 ký tự / 72 byte → checklist báo chưa đạt, không gửi lên server", async ({ page }) => {
  await page.goto("/register/");
  await page.getByLabel("Họ và tên").fill("Dài E2E");
  await page.getByLabel("Email").fill(uniqueEmail("dai"));
  const pw = page.getByLabel("Mật khẩu", { exact: true });
  const lenRule = page.locator("li", { hasText: /ký tự|byte/ }).first();
  await pw.fill("Abc1" + "x".repeat(68)); // đúng 72 byte → vẫn đạt
  await expect(lenRule).toContainText("Từ 8 đến 72 ký tự");
  await expect(lenRule).toHaveClass(/text-emerald/);
  await pw.fill("Abc1" + "x".repeat(69)); // 73 ký tự
  await expect(lenRule).not.toHaveClass(/text-emerald/);
  await pw.fill("Mật1" + "ớ".repeat(40)); // 44 ký tự nhưng ~85 byte → nhãn giải thích
  await expect(lenRule).toContainText("chữ có dấu tính 2–3 byte");
  await expect(lenRule).not.toHaveClass(/text-emerald/);
  await page.getByLabel("Nhập lại mật khẩu").fill("Mật1" + "ớ".repeat(40));
  await page.getByRole("checkbox").check();
  // Form còn lỗi phía client → nút gửi bị khóa, không có request lên server
  await expect(page.getByRole("button", { name: "Đăng ký" })).toBeDisabled();
  await pw.blur();
  await expect(page.getByText("Mật khẩu chưa đạt yêu cầu bên dưới")).toBeVisible();
});

test("máy chủ lỗi 503 lúc gia hạn phiên → không bị đăng xuất, lần tải sau vẫn đăng nhập", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123");
  await expect(page.getByRole("button", { name: /Admin/ })).toBeVisible();
  await page.route("**/api/auth/refresh", (r) => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "bảo trì" }) }));
  await page.reload();
  // lúc này chưa lấy được token → hiện như khách, nhưng dấu phiên trên trình duyệt phải còn
  await expect(page.getByRole("link", { name: "Đăng nhập" }).first()).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("learnhub_session"))).toBe("1");
  await page.unroute("**/api/auth/refresh");
  await page.reload();
  await expect(page.getByRole("button", { name: /Admin/ })).toBeVisible();
});

test("phiên bị thu hồi giữa chừng (API 401, gia hạn 401) → về trạng thái khách ngay, không còn hiện tên", async ({ page }) => {
  await loginUi(page, "admin@example.com", "admin123");
  await expect(page.getByRole("button", { name: /Admin/ })).toBeVisible();
  const deny = (r: import("@playwright/test").Route) => r.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Phiên đăng nhập đã hết hạn" }) });
  await page.route("**/api/courses/me/enrolled", deny);
  await page.route("**/api/auth/refresh", deny);
  await page.getByRole("button", { name: /Admin/ }).click();
  await page.getByRole("menuitem", { name: "Khóa học của tôi" }).click();
  await expect(page).toHaveURL(/\/my-courses/);
  await expect(page.getByRole("link", { name: "Đăng nhập" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Admin/ })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("learnhub_session"))).toBeNull();
});
