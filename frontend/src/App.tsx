import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, NavLink, Outlet, Route, Routes } from "react-router-dom";
import { BarChart3, ClipboardList, History, LogOut, Menu, Package, Pill, ShoppingCart, X } from "lucide-react";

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
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [menuOpen]);

  const logout = async () => {
    await api<void>("/auth/logout", {method: "POST"}).catch(() => undefined);
    setAccessToken(null);
    dispatch(signedOut());
  };
  const navigation = (onNavigate?: () => void) => nav
    .filter(item => user.permissions.includes(item.permission))
    .map(({to, label, icon: Icon}) => <NavLink
      key={to}
      to={to}
      end={to === "/"}
      onClick={onNavigate}
      className={({isActive}) => `flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? "bg-white/12 text-white" : "text-emerald-50/65 hover:bg-white/6 hover:text-white"}`}
    ><Icon size={19}/>{t(label)}</NavLink>);

  return <div className="min-h-screen min-w-0 lg:grid lg:grid-cols-[252px_minmax(0,1fr)]">
    <aside className="hidden flex-col overflow-y-auto bg-[#102c2a] px-4 py-6 text-white lg:sticky lg:top-0 lg:flex lg:h-screen">
      <div className="mb-9 flex items-center gap-3 px-2"><div className="grid size-10 place-items-center rounded-xl bg-brand-500"><Pill size={22}/></div><div><div className="font-bold">{t("Arogya")}</div><div className="text-xs text-emerald-100/60">{t("Pharmacy System")}</div></div></div>
      <nav className="space-y-1">{navigation()}</nav>
      <div className="mt-auto border-t border-white/10 pt-4"><div className="mb-3 px-3"><b className="text-sm">{user.full_name}</b><div className="text-xs text-emerald-100/55">{t("Admin")}</div></div><button onClick={logout} className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-emerald-50/65 hover:bg-white/6"><LogOut size={18}/>{t("Sign out")}</button></div>
    </aside>
    {menuOpen && <div className="fixed inset-0 z-50 lg:hidden">
      <button aria-label={t("Close menu")} className="absolute inset-0 cursor-default bg-slate-950/50" onClick={() => setMenuOpen(false)} type="button"/>
      <aside aria-label={t("Main navigation")} aria-modal="true" className="relative flex h-full w-[min(86vw,320px)] flex-col overflow-y-auto bg-[#102c2a] px-4 py-5 text-white shadow-2xl" role="dialog">
        <div className="mb-7 flex items-center justify-between gap-3 px-2"><div className="flex items-center gap-3"><div className="grid size-10 place-items-center rounded-xl bg-brand-500"><Pill size={22}/></div><div><div className="font-bold">{t("Arogya")}</div><div className="text-xs text-emerald-100/60">{t("Pharmacy System")}</div></div></div><button aria-label={t("Close menu")} className="grid size-11 place-items-center rounded-xl text-emerald-50/70 hover:bg-white/10 hover:text-white" onClick={() => setMenuOpen(false)} type="button"><X size={22}/></button></div>
        <nav className="space-y-1">{navigation(() => setMenuOpen(false))}</nav>
        <div className="mt-auto border-t border-white/10 pt-4"><div className="mb-3 px-3"><b className="block break-words text-sm">{user.full_name}</b><div className="text-xs text-emerald-100/55">{t("Admin")}</div></div><button onClick={logout} className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-emerald-50/65 hover:bg-white/6"><LogOut size={18}/>{t("Sign out")}</button></div>
      </aside>
    </div>}
    <main className="min-w-0">
      <header className="flex min-h-17 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:gap-4 sm:px-5 lg:px-8">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3"><button aria-expanded={menuOpen} aria-label={t("Open menu")} className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} type="button"><Menu size={22}/></button><span className="hidden truncate text-sm text-slate-500 min-[430px]:inline">{t("Direct inventory & sales")}</span></div>
        <div className="flex min-w-0 items-center gap-2 sm:flex-col sm:items-end sm:gap-0"><div className="flex min-w-0 items-center gap-2 text-sm font-semibold"><div className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">{user.full_name[0]}</div><span className="hidden max-w-40 truncate sm:inline">{user.full_name}</span></div><LanguageSelector/></div>
      </header>
      <div className="mx-auto min-w-0 max-w-[1500px] p-3 sm:p-5 lg:p-8"><Outlet/></div>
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
