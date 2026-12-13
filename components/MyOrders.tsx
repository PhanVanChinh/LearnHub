"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import PageHeader from "@/components/PageHeader";
import { ApiError, Order, OrderStatus, ordersApi } from "@/lib/api";
import { formatVND } from "@/lib/site";
import { fmtDateTime } from "@/lib/date";


export const ORDER_STATUS: Record<OrderStatus, { label: string; cls: string }> = {
  pending: { label: "Chờ thanh toán", cls: "bg-amber-50 text-amber-700" },
  paid: { label: "Đã thanh toán", cls: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Đã hủy", cls: "bg-slate-100 text-slate-600" },
  expired: { label: "Hết hạn", cls: "bg-slate-100 text-slate-600" },
};

export default function MyOrders() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");

  // Tải lỗi (mất mạng, backend sập) phải báo rõ và cho thử lại — không được hiện như "chưa có đơn hàng nào"
  // (người vừa chuyển khoản thấy vậy sẽ tưởng mất đơn)
  const load = useCallback(() => {
    setError(""); setOrders(null);
    ordersApi.mine().then(setOrders).catch((e: ApiError) => setError(e.message || "Không tải được danh sách đơn hàng."));
  }, []);
  useEffect(() => {
    if (loading) return;
    if (!user) return router.replace("/login?next=/orders");
    load();
  }, [user, loading, router, load]);

  const pending = orders?.filter((o) => o.status === "pending").length ?? 0;

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Đơn hàng của tôi"
        subtitle={pending ? `Bạn có ${pending} đơn đang chờ thanh toán. Mở đơn để xem mã QR và nội dung chuyển khoản.` : "Lịch sử mua khóa học trả phí."} />
      <div className="container-x py-10">
        {error ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
            <p className="font-medium text-rose-700">Không tải được danh sách đơn hàng</p>
            <p className="mt-1 text-sm text-rose-600">{error}</p>
            <button type="button" onClick={load} className="btn-primary mt-4">Thử lại</button>
          </div>
        ) : orders === null ? (
          <div className="space-y-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-12 text-center">
            <p className="text-slate-600">Bạn chưa có đơn hàng nào.</p>
            <Link href="/courses" className="btn-primary mt-4">Xem khóa học</Link>
          </div>
        ) : (
          <ul className="space-y-3">
            {orders.map((o) => {
              const st = ORDER_STATUS[o.status];
              return (
                <li key={o.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className={`grid h-14 w-20 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-2xl ${o.course_color}`}>{o.course_emoji}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/courses/${o.course_slug}`} className="truncate font-semibold text-slate-900 hover:text-brand-700">{o.course_title}</Link>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        Mã <span className="font-mono font-semibold text-slate-700">{o.code}</span> · {fmtDateTime(o.created_at)}
                        {o.status === "pending" && <> · hết hạn {fmtDateTime(o.expires_at)}</>}
                        {o.status === "paid" && o.paid_at && <> · duyệt {fmtDateTime(o.paid_at)}</>}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="font-bold text-brand-700">{formatVND(o.amount)}</span>
                      {o.status === "pending" && <Link href={`/checkout?order=${o.code}`} className="btn-primary btn-sm">Thanh toán</Link>}
                      {o.status === "paid" && <Link href={`/learn/${o.course_slug}`} className="btn-success btn-sm">▶ Vào học</Link>}
                      {(o.status === "cancelled" || o.status === "expired") && <Link href={`/checkout?course=${o.course_slug}`} className="btn-outline btn-sm">Đặt lại</Link>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
