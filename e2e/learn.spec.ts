import { expect, test } from "@playwright/test";
import { adminToken, api, FREE_COURSE, PAID_COURSE, PASSWORD, registerAndVerify, uniqueEmail } from "./helpers";

test("đăng ký → xác thực OTP → ghi danh khóa miễn phí → học và đánh dấu hoàn thành", async ({ page }) => {
  const email = uniqueEmail("hocvien");
  await registerAndVerify(page, email, `/courses/${FREE_COURSE}/`);

  // Trang chi tiết: ghi danh miễn phí
  await page.getByRole("button", { name: /Ghi danh|Bắt đầu học/ }).click();
  const start = page.getByRole("link", { name: /Vào học ngay/ });
  await expect(start).toBeVisible();
  await start.click();

  // Trang học: thấy bài 1, đánh dấu hoàn thành → sang bài 2, tiến độ 1/N
  await expect(page).toHaveURL(new RegExp(`/learn/${FREE_COURSE}`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Hoàn thành bài này" }).click();
  await expect(page).toHaveURL(/lesson=1/);
  // Khối tiến độ có bản desktop (sidebar) và bản mobile (ẩn theo breakpoint) → lấy bản đang hiển thị
  await expect(page.getByText(/Đã học 1\/\d+ bài/).locator("visible=true")).toBeVisible();

  // Ghi chú tự lưu
  await page.getByRole("button", { name: /Ghi chú của tôi/ }).click();
  await page.getByLabel("Nội dung ghi chú").fill("Ghi chú e2e");
  await expect(page.getByText("Đã lưu", { exact: true })).toBeVisible({ timeout: 10_000 });

  // Khóa học của tôi: thẻ khóa với nút học tiếp
  await page.goto("/my-courses/");
  await expect(page.getByRole("link", { name: /Học tiếp bài/ })).toBeVisible();
});

test("khóa chưa có bài học → trang học báo rõ, không lỗi", async ({ page }) => {
  const token = await adminToken();
  const slug = `e2e-rong-${Date.now()}`;
  const created = await api<{ id: number }>("/api/admin/courses", {
    method: "POST", body: JSON.stringify({ slug, title: "Khóa rỗng E2E", category: "free", price: 0, lessons: [] }),
  }, token);
  try {
    await page.goto(`/learn/${slug}/`);
    await expect(page.getByRole("heading", { level: 1, name: "Khóa học chưa có bài học" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Trang khóa học" })).toHaveAttribute("href", new RegExp(`/courses/${slug}`));
  } finally {
    await api(`/api/admin/courses/${created.id}`, { method: "DELETE" }, token);
  }
});

test("mũi tên trong trắc nghiệm chọn đáp án, không chuyển bài", async ({ page }) => {
  // Bài 0 của khóa trắc nghiệm là bài xem thử có 5 câu → không cần đăng nhập
  await page.goto(`/learn/${PAID_COURSE}/?lesson=0`);
  const title = await page.getByRole("heading", { level: 1 }).textContent();
  const options = page.getByRole("radiogroup").first().getByRole("radio");
  await expect(options.first()).toBeVisible();
  await options.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
  // Chuyển bài là router.replace bất đồng bộ → đợi một nhịp rồi mới khẳng định vẫn ở bài cũ
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/lesson=0/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
});

test("Khóa học của tôi: API lỗi → báo lỗi và nút Thử lại, không hiện như chưa ghi danh", async ({ page }) => {
  await page.route("**/api/courses/me/enrolled", (route) => route.abort("failed"));
  await registerAndVerify(page, uniqueEmail("mine"), "/my-courses/");
  await expect(page.getByRole("alert").filter({ hasText: "Không tải được danh sách khóa học" })).toBeVisible(); // Next còn route announcer role=alert trống
  await expect(page.getByText("Bạn chưa ghi danh khóa học nào.")).toHaveCount(0);
  await page.unroute("**/api/courses/me/enrolled");
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Bạn chưa ghi danh khóa học nào.")).toBeVisible();
});

test("bật giảm chuyển động → nộp trắc nghiệm cuộn tới kết quả không hiệu ứng mượt", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    (window as unknown as { __scrolls: unknown[] }).__scrolls = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg) {
      (window as unknown as { __scrolls: unknown[] }).__scrolls.push(arg);
      return orig.call(this, arg);
    };
  });
  await page.goto(`/learn/${PAID_COURSE}/?lesson=0`);
  await page.getByRole("radiogroup").first().getByRole("radio").first().click();
  await page.getByRole("button", { name: "Nộp bài" }).first().click();
  const dialogSubmit = page.getByRole("dialog").getByRole("button", { name: "Nộp bài" });
  if (await dialogSubmit.isVisible().catch(() => false)) await dialogSubmit.click();
  await expect(page.locator("#quiz-result")).toBeVisible();
  const scrolls = await page.evaluate(() => (window as unknown as { __scrolls: { behavior?: string }[] }).__scrolls);
  expect(scrolls.length).toBeGreaterThan(0);
  expect(scrolls.at(-1)?.behavior).toBe("auto");
});

test("ghi chú: tải lỗi → không cho gõ (tránh ghi đè bản trên server), Thử lại thì hiện đúng ghi chú cũ", async ({ page }) => {
  const email = uniqueEmail("ghichu");
  await registerAndVerify(page, email, `/courses/${FREE_COURSE}/`);
  await page.getByRole("button", { name: /Ghi danh|Bắt đầu học/ }).click();
  await expect(page.getByRole("link", { name: /Vào học ngay/ })).toBeVisible();
  // lưu sẵn một ghi chú trên server
  const { access_token } = await api<{ access_token: string }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: PASSWORD }) });
  await api(`/api/courses/${FREE_COURSE}/lessons/0/note`, { method: "PUT", body: JSON.stringify({ text: "Ghi chú cũ quan trọng" }) }, access_token);

  const noteUrl = `**/api/courses/${FREE_COURSE}/lessons/0/note`;
  await page.route(noteUrl, (route) => (route.request().method() === "GET" ? route.abort("failed") : route.continue()));
  await page.goto(`/learn/${FREE_COURSE}/?lesson=0`);
  await expect(page.getByRole("alert").filter({ hasText: "Không tải được ghi chú" })).toBeVisible();
  await expect(page.getByLabel("Nội dung ghi chú")).toHaveCount(0);
  await page.unroute(noteUrl);
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByLabel("Nội dung ghi chú")).toHaveValue("Ghi chú cũ quan trọng");
  const server = await api<{ text: string }>(`/api/courses/${FREE_COURSE}/lessons/0/note`, {}, access_token);
  expect(server.text).toBe("Ghi chú cũ quan trọng");
});

test("chuyển bài khi đang xem video → 'bài đang xem' là bài mới, không bị giây cuối của bài cũ ghi đè", async ({ page }) => {
  const ML = "video-nhap-mon-machine-learning";
  // Giả lập YouTube IFrame API: trình phát luôn ở giây 42 → lúc gỡ (chuyển bài) nó ghi giây cuối cho bài cũ
  await page.addInitScript(() => {
    (window as unknown as { YT: unknown }).YT = {
      Player: class { getCurrentTime() { return 42; } seekTo() {} destroy() {} },
      PlayerState: { PLAYING: 1, PAUSED: 2, ENDED: 0 },
    };
  });
  const email = uniqueEmail("video");
  await registerAndVerify(page, email, `/courses/${ML}/`);
  await page.getByRole("button", { name: /Ghi danh|Bắt đầu học/ }).click();
  await expect(page.getByRole("link", { name: /Vào học ngay/ })).toBeVisible();
  const puts: { index: number; seconds: number }[] = [];
  page.on("request", (r) => { if (r.method() === "PUT" && r.url().endsWith(`/api/courses/${ML}/position`)) puts.push(r.postDataJSON()); });
  await page.goto(`/learn/${ML}/?lesson=0`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("ArrowRight"); // → bài 2
  await expect(page).toHaveURL(/lesson=1/);
  await page.waitForTimeout(1500); // đủ để trình phát bài cũ bị gỡ (nó sẽ cố ghi giây 42 cho bài 1)
  expect(puts).toEqual([{ index: 1, seconds: 0 }]); // lệnh của bài cũ bị bỏ, không có PUT nào ghi index 0
  const { access_token } = await api<{ access_token: string }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password: PASSWORD }) });
  await expect.poll(async () => (await api<{ last_index: number }>(`/api/courses/${ML}/progress`, {}, access_token)).last_index).toBe(1);
});

test("auth nạp xong SAU khi đã chọn đáp án trắc nghiệm → đáp án không bị xóa", async ({ page }) => {
  await registerAndVerify(page, uniqueEmail("quizauth"), "/");
  // Giữ gia hạn phiên 3 giây: trang học hiện bài xem thử (5 câu) khi chưa biết người dùng, rồi mới "đăng nhập" xong
  await page.route("**/api/auth/refresh", async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.goto(`/learn/${PAID_COURSE}/?lesson=0`);
  const options = page.getByRole("radiogroup").first().getByRole("radio");
  await options.nth(1).click();
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
  const notes = page.getByRole("region", { name: "Ghi chú của tôi" }); // chỉ hiện khi đã biết người dùng
  await expect(notes).toHaveCount(0);
  await expect(notes).toBeVisible({ timeout: 10_000 }); // auth đã nạp xong → loggedIn đổi false → true
  await expect(options.nth(1)).toHaveAttribute("aria-checked", "true", { timeout: 200 });
});
