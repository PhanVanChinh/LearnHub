import { expect, test } from "@playwright/test";
import { adminToken, api, PAID_COURSE, registerAndVerify, uniqueEmail } from "./helpers";

test("đặt mua khóa trả phí → nhận mã đơn và QR → admin duyệt → trang thanh toán báo đã xác nhận", async ({ page }) => {
  const email = uniqueEmail("buyer");
  await registerAndVerify(page, email, `/checkout/?course=${PAID_COURSE}`);

  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.getByRole("heading", { name: "Chuyển khoản để hoàn tất" })).toBeVisible();
  const code = (await page.getByRole("heading", { level: 1 }).textContent())!.match(/LH[A-Z0-9]{6}/)![0];
  await expect(page.getByAltText(`QR chuyển khoản ${code}`)).toBeVisible();
  await expect(page.getByText("Đang chờ thanh toán")).toBeVisible();

  // Admin duyệt đơn qua API (như bấm "Đã nhận tiền" trong trang quản trị)
  const token = await adminToken();
  const list = await api<{ items: { id: number; code: string }[] }>(`/api/admin/orders?q=${code}`, {}, token);
  const order = list.items.find((o) => o.code === code);
  expect(order).toBeTruthy();
  await api(`/api/admin/orders/${order!.id}/confirm`, { method: "POST", body: JSON.stringify({ note: "e2e FT123" }) }, token);

  await page.getByRole("button", { name: "Kiểm tra lại" }).click();
  await expect(page.getByText("Thanh toán đã được xác nhận")).toBeVisible();
  await page.getByRole("link", { name: /Vào học ngay/ }).click();
  await expect(page).toHaveURL(new RegExp(`/learn/${PAID_COURSE}`));
});

// Bản tĩnh (props từ server) có thể cũ hơn DB khi admin đổi giá mà chưa Xuất bản. next dev render lại mỗi request nên không tạo
// được bản tĩnh cũ; thay vào đó chặn GET /api/courses/{slug} trong trình duyệt và trả giá khác để chắc trang hiện giá API, không phải giá tĩnh.
test("giá trên trang thanh toán lấy từ API (bản mới nhất), không phải bản tĩnh lúc build", async ({ page }) => {
  let newPrice = 0;
  await page.route((u) => u.pathname === `/api/courses/${PAID_COURSE}`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    newPrice = body.price + 10_000;
    await route.fulfill({ response: res, json: { ...body, price: newPrice } });
  });
  await registerAndVerify(page, uniqueEmail("price"), `/checkout/?course=${PAID_COURSE}`);
  await expect.poll(() => newPrice).toBeGreaterThan(0);
  const label = `${newPrice.toLocaleString("vi-VN")}đ`;
  await expect(page.getByRole("button", { name: /Xác nhận đặt hàng/ })).toContainText(label);
  await expect(page.getByText("Tổng").locator("..")).toContainText(label);
});

test("Đơn hàng của tôi: API lỗi → báo lỗi và nút Thử lại, không hiện như chưa có đơn", async ({ page }) => {
  await page.route("**/api/orders/me", (route) => route.abort("failed"));
  await registerAndVerify(page, uniqueEmail("orders"), "/orders/");
  await expect(page.getByRole("alert").filter({ hasText: "Không tải được danh sách đơn hàng" })).toBeVisible();
  await expect(page.getByText("Bạn chưa có đơn hàng nào.")).toHaveCount(0);
  await page.unroute("**/api/orders/me");
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Bạn chưa có đơn hàng nào.")).toBeVisible();
});

test("bấm 'Kiểm tra lại' (chậm) rồi 'Hủy đơn' → bản 'đang chờ' về muộn không đè lên 'Đơn đã hủy'", async ({ page }) => {
  await registerAndVerify(page, uniqueEmail("late"), `/checkout/?course=${PAID_COURSE}`);
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.getByText("Đang chờ thanh toán")).toBeVisible();
  // GET trạng thái đơn: lấy ngay (server còn "đang chờ") nhưng giữ phản hồi 2,5 giây; hủy (POST) trả về ngay
  await page.route("**/api/orders/LH*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    await new Promise((r) => setTimeout(r, 2500));
    await route.fulfill({ response: res });
  });
  await page.getByRole("button", { name: "Kiểm tra lại" }).click();
  await page.getByRole("button", { name: "Hủy đơn" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hủy đơn" }).click();
  await expect(page.getByText("Đơn đã hủy")).toBeVisible();
  await page.waitForTimeout(3500); // GET chậm đã về (poll 8 giây tiếp theo chưa tới)
  // Kiểm tra NGAY, không chờ: nếu chờ thì lần poll sau (GET trả "đã hủy") sẽ sửa lại UI và che mất lỗi
  await expect(page.getByText("Đang chờ thanh toán")).toHaveCount(0, { timeout: 200 });
  await expect(page.getByText("Đơn đã hủy")).toBeVisible({ timeout: 200 });
});
