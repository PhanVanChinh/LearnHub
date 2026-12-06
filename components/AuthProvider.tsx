"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ApiError, authApi, Token, tokenStore, tryRefresh, User } from "@/lib/api";

type Ctx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (full_name: string, email: string, password: string, captcha_token?: string | null) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  logout: () => void;
  /** Thu hồi mọi phiên trên mọi thiết bị, giữ lại phiên hiện tại */
  logoutAll: () => Promise<void>;
  /** Đổi mật khẩu; server thu hồi token cũ và trả token mới cho phiên này */
  changePassword: (current: string, next: string) => Promise<void>;
  /** Đặt mật khẩu lần đầu cho tài khoản Google */
  setPassword: (next: string) => Promise<void>;
  /** Tải lại thông tin user từ server (sau khi xác thực email...) */
  refresh: () => Promise<void>;
  setUser: (u: User) => void;
};

const AuthContext = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Phiên bị xóa giữa chừng (đổi mật khẩu / đăng xuất mọi thiết bị ở nơi khác, cookie hết hạn) → về trạng thái khách ngay,
  // thay vì vẫn hiện tên người dùng trong khi mọi request đều 401
  useEffect(() => tokenStore.onClear(() => setUser(null)), []);

  useEffect(() => {
    // Access token không lưu trên đĩa → mỗi lần tải trang: có phiên thì lấy token mới từ cookie refresh rồi tải user
    if (!tokenStore.hasSession()) return setLoading(false);
    tryRefresh().then((ok) => (ok ? authApi.me().then(setUser) : Promise.resolve()))
      // /me lỗi 401/403 → phiên không còn dùng được; lỗi tạm thời (5xx, mất mạng) thì giữ phiên để lần sau thử lại
      .catch((e: ApiError) => { if (e.status === 401 || e.status === 403) tokenStore.clear(); })
      .finally(() => setLoading(false));
  }, []);

  const accept = (t: Token) => { tokenStore.set(t.access_token, t.refresh_token); setUser(t.user); };

  const login = useCallback(async (email: string, password: string) => accept(await authApi.login({ email, password })), []);
  const register = useCallback(
    async (full_name: string, email: string, password: string, captcha_token?: string | null) =>
      accept(await authApi.register({ full_name, email, password, accept_terms: true, captcha_token })), []);
  const loginWithGoogle = useCallback(async (credential: string) => accept(await authApi.google(credential)), []);
  const logout = useCallback(() => { void authApi.logout().catch(() => {}); tokenStore.clear(); setUser(null); }, []);
  const logoutAll = useCallback(async () => accept(await authApi.logoutAll()), []);
  const changePassword = useCallback(async (current: string, next: string) => accept(await authApi.changePassword(current, next)), []);
  const setPassword = useCallback(async (next: string) => accept(await authApi.setPassword(next)), []);
  const refresh = useCallback(async () => { if (tokenStore.get()) setUser(await authApi.me()); }, []);

  return <AuthContext.Provider value={{ user, loading, login, register, loginWithGoogle, logout, logoutAll, changePassword, setPassword, refresh, setUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth phải nằm trong <AuthProvider>");
  return ctx;
}
