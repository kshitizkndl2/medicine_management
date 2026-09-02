import { lazy, Suspense, useEffect } from "react";
import { Navigate, NavLink, Outlet, Route, Routes } from "react-router-dom";
import { BarChart3, ClipboardList, History, LogOut, Menu, Package, Pill, ShoppingCart } from "lucide-react";

import { LanguageSelector, Loading } from "./components";
import { useLanguage } from "./i18n";
import { api, refreshSession, setAccessToken } from "./lib/api";
import { authenticated, signedOut, useAppDispatch, useAppSelector } from "./store";

const AuditLogPage = lazy(() => import("./pages/AuditLogPage").then(module => ({default: module.AuditLogPage})));
const DashboardPage = lazy(() => import("./pages/DashboardPage").then(module => ({default: module.DashboardPage})));
const InventoryPage = lazy(() => import("./pages/InventoryPage").then(module => ({default: module.InventoryPage})));
const LoginPage = lazy(() => import("./pages/LoginPage").then(module => ({default: module.LoginPage})));
const SalesHistoryPage = lazy(() => import("./pages/SalesHistoryPage").then(module => ({default: module.SalesHistoryPage})));
const SellPage = lazy(() => import("./pages/SellPage").then(module => ({default: module.SellPage})));

const nav = [
  {to: "/", label: "Overview", icon: BarChart3, permission: "dashboard.read"},
  {to: "/inventory", label: "Medicines & stock", icon: Package, permission: "inventory.read"},
  {to: "/sell", label: "Sell medicine", icon: ShoppingCart, permission: "sales.create"},
  {to: "/sales", label: "Sales history", icon: History, permission: "sales.read"},
  {to: "/audit", label: "Activity log", icon: ClipboardList, permission: "audit.read"},
];

function Shell() {
  const user = useAppSelector(state => state.auth.user)!;
  const dispatch = useAppDispatch();
  const {t} = useLanguage();
  const logout = async () => {
    await api<void>("/auth/logout", {method: "POST"}).catch(() => undefined);
    setAccessToken(null);
    dispatch(signedOut());
  };

  return <div className="min-h-screen lg:grid lg:grid-cols-[252px_1fr]">
    <aside className="hidden flex-col overflow-y-auto bg-[#102c2a] px-4 py-6 text-white lg:sticky lg:top-0 lg:flex lg:h-screen">
      <div className="mb-9 flex items-center gap-3 px-2"><div className="grid size-10 place-items-center rounded-xl bg-brand-500"><Pill size={22}/></div><div><div className="font-bold">{t("Arogya")}</div><div className="text-xs text-emerald-100/60">{t("Pharmacy System")}</div></div></div>
      <nav className="space-y-1">{nav.filter(item => user.permissions.includes(item.permission)).map(({to, label, icon: Icon}) => <NavLink key={to} to={to} end={to === "/"} className={({isActive}) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? "bg-white/12 text-white" : "text-emerald-50/65 hover:bg-white/6 hover:text-white"}`}><Icon size={19}/>{t(label)}</NavLink>)}</nav>
      <div className="mt-auto border-t border-white/10 pt-4"><div className="mb-3 px-3"><b className="text-sm">{user.full_name}</b><div className="text-xs text-emerald-100/55">{t("Admin")}</div></div><button onClick={logout} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-emerald-50/65 hover:bg-white/6"><LogOut size={18}/>{t("Sign out")}</button></div>
    </aside>
    <main className="min-w-0">
      <header className="flex min-h-17 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-2 lg:px-8">
        <div className="flex items-center gap-3"><Menu className="lg:hidden"/><span className="text-sm text-slate-500">{t("Direct inventory & sales")}</span></div>
        <div className="flex flex-col items-end"><div className="flex items-center gap-2 text-sm font-semibold"><div className="grid size-8 place-items-center rounded-full bg-brand-100 text-brand-700">{user.full_name[0]}</div>{user.full_name}</div><LanguageSelector/></div>
      </header>
      <div className="mx-auto max-w-[1500px] p-5 lg:p-8"><Outlet/></div>
    </main>
  </div>;
}

function Protected({permission}: {permission?: string}) {
  const {user, ready} = useAppSelector(state => state.auth);
  if (!ready) return <Loading/>;
  if (!user) return <Navigate to="/login" replace/>;
  if (permission && !user.permissions.includes(permission)) return <Navigate to="/" replace/>;
  return <Outlet/>;
}

export function App() {
  const dispatch = useAppDispatch();
  const ready = useAppSelector(state => state.auth.ready);
  useEffect(() => {
    refreshSession().then(response => {
      setAccessToken(response.access_token);
      dispatch(authenticated(response.user));
    }).catch(() => dispatch(signedOut()));
  }, [dispatch]);
  if (!ready) return <Loading/>;
  return <Suspense fallback={<Loading/>}><Routes><Route path="/login" element={<LoginPage/>}/><Route element={<Protected/>}><Route element={<Shell/>}><Route index element={<DashboardPage/>}/><Route element={<Protected permission="inventory.read"/>}><Route path="inventory" element={<InventoryPage/>}/></Route><Route element={<Protected permission="sales.create"/>}><Route path="sell" element={<SellPage/>}/></Route><Route element={<Protected permission="sales.read"/>}><Route path="sales" element={<SalesHistoryPage/>}/></Route><Route element={<Protected permission="audit.read"/>}><Route path="audit" element={<AuditLogPage/>}/></Route></Route></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes></Suspense>;
}
