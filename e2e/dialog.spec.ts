import { expect, test } from "@playwright/test";
import { PAID_COURSE, registerAndVerify, uniqueEmail } from "./helpers";

test("hộp thoại: focus vào trong, Tab không lọt ra ngoài, Escape đóng và trả focus về nút đã mở", async ({ page }) => {
  await registerAndVerify(page, uniqueEmail("dialog"), `/checkout/?course=${PAID_COURSE}`);
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  const opener = page.getByRole("button", { name: "Hủy đơn" });
  await opener.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden"); // trang phía sau không cuộn
  await expect(dialog).toHaveAccessibleName(/Hủy đơn LH/);
  // focus nằm trong hộp, và Tab nhiều lần vẫn ở trong hộp
  for (let i = 0; i < 6; i++) {
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe(""); // mở khóa cuộn khi đóng
  await expect(page.getByText("Đang chờ thanh toán")).toBeVisible(); // Escape = không hủy
});

test("trang học: đang mở hộp thoại xác nhận nộp bài → mũi tên không chuyển bài phía sau", async ({ page }) => {
  await page.goto(`/learn/${PAID_COURSE}/?lesson=0`); // bài xem thử, 5 câu, không cần đăng nhập
  const title = await page.getByRole("heading", { level: 1 }).textContent();
  await page.getByRole("radiogroup").first().getByRole("radio").first().click();
  await page.getByRole("button", { name: "Nộp bài" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(/câu chưa trả lời/);
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(800); // chuyển bài là router.replace bất đồng bộ
  await expect(page).toHaveURL(/lesson=0/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("ArrowRight"); // đóng hộp rồi thì chuyển bài lại hoạt động
  await expect(page).toHaveURL(/lesson=1/);
});
