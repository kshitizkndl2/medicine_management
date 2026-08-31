import { useState, type FormEvent } from "react";
import { HeartPulse, LockKeyhole, Pill, ShieldCheck } from "lucide-react";
import { Navigate } from "react-router-dom";

import { LanguageSelector } from "../components";
import { api, setAccessToken } from "../lib/api";
import { useLanguage } from "../i18n";
import { authenticated, useAppDispatch, useAppSelector } from "../store";
import type { AuthResponse } from "../types";

export function LoginPage() {
  const {t} = useLanguage();
  const user = useAppSelector(state => state.auth.user);
  const dispatch = useAppDispatch();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("Admin123!");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace/>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<AuthResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({username, password}),
      });
      setAccessToken(result.access_token);
      dispatch(authenticated(result.user));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("Could not sign in"));
    } finally {
      setBusy(false);
    }
  };

  return <div className="grid min-h-screen lg:grid-cols-[1.05fr_.95fr]">
    <section className="relative hidden overflow-hidden bg-[#102c2a] p-14 text-white lg:flex lg:flex-col">
      <div className="relative flex items-center gap-3"><div className="grid size-11 place-items-center rounded-xl bg-brand-500"><Pill/></div><div><b>{t("Arogya Pharmacy")}</b><div className="text-xs text-emerald-100/60">{t("Simple stock and sales")}</div></div></div>
      <div className="my-auto max-w-xl"><HeartPulse className="mb-6" size={48}/><h1 className="text-4xl font-bold leading-tight">{t("Buy, manage and sell medicine with confidence.")}</h1><p className="mt-5 max-w-md text-lg leading-8 text-emerald-50/65">{t("Direct batch entry, clear supplier details, FEFO sales, and complete sales history.")}</p><div className="mt-10 flex gap-8 text-sm text-emerald-50/60"><span className="flex gap-2"><ShieldCheck size={18}/>{t("Admin protected")}</span><span className="flex gap-2"><LockKeyhole size={18}/>{t("Stock safe")}</span></div></div>
    </section>
    <section className="relative flex items-center justify-center bg-[#f6f8f7] p-6">
      <div className="absolute right-6 top-5"><LanguageSelector/></div><div className="w-full max-w-md"><h2 className="text-3xl font-bold">{t("Admin sign in")}</h2><p className="mt-2 text-slate-500">{t("Sign in to manage the complete pharmacy.")}</p><form onSubmit={submit} className="mt-8 space-y-5"><div><label className="label">{t("Username")}</label><input className="field" value={username} onChange={event=>setUsername(event.target.value)}/></div><div><label className="label">{t("Password")}</label><input className="field" type="password" value={password} onChange={event=>setPassword(event.target.value)}/></div>{error&&<p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button className="btn-primary w-full" disabled={busy}>{busy?t("Signing in…"):t("Sign in as Admin")}</button></form><p className="mt-8 text-xs text-slate-400">{t("Default local account: admin / Admin123!")}</p></div>
    </section>
  </div>;
}
