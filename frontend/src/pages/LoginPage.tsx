import { useState, type FormEvent } from "react";
import { HeartPulse, LockKeyhole, Pill, ShieldCheck } from "lucide-react";
import { Navigate } from "react-router-dom";

import { LanguageSelector } from "../components";
import { api, setAccessToken } from "../lib/api";
import { localizedErrorMessage, useLanguage } from "../i18n";
import { authenticated, useAppDispatch, useAppSelector } from "../store";
import type { AuthResponse } from "../types";

export function LoginPage() {
  const {language, t} = useLanguage();
  const user = useAppSelector(state => state.auth.user);
  const dispatch = useAppDispatch();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace/>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<AuthResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify({username, password}),
      });
      setAccessToken(result.access_token);
      dispatch(authenticated(result.user));
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error("Could not sign in"));
    } finally {
      setBusy(false);
    }
  };

  return <div className="grid min-h-screen min-h-dvh lg:grid-cols-[1.05fr_.95fr]">
    <section className="relative hidden overflow-hidden bg-[#102c2a] p-14 text-white lg:flex lg:flex-col">
      <div className="relative flex items-center gap-3"><div className="grid size-11 place-items-center rounded-xl bg-brand-500"><Pill/></div><div><b>{t("Arogya Pharmacy")}</b><div className="text-xs text-emerald-100/60">{t("Simple stock and sales")}</div></div></div>
      <div className="my-auto max-w-xl"><HeartPulse className="mb-6" size={48}/><h1 className="text-4xl font-bold leading-tight">{t("Buy, manage and sell medicine with confidence.")}</h1><p className="mt-5 max-w-md text-lg leading-8 text-emerald-50/65">{t("Direct batch entry, clear supplier details, FEFO sales, and complete sales history.")}</p><div className="mt-10 flex gap-8 text-sm text-emerald-50/60"><span className="flex gap-2"><ShieldCheck size={18}/>{t("Admin protected")}</span><span className="flex gap-2"><LockKeyhole size={18}/>{t("Stock safe")}</span></div></div>
    </section>
    <section className="relative flex items-center justify-center bg-[#f6f8f7] px-4 pb-8 pt-24 sm:p-6">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-5"><LanguageSelector/></div><div className="w-full max-w-md"><h2 className="text-2xl font-bold sm:text-3xl">{t("Admin sign in")}</h2><p className="mt-2 text-slate-500">{t("Sign in to manage the complete pharmacy.")}</p><form onSubmit={submit} className="mt-7 space-y-5 sm:mt-8"><div><label className="label">{t("Username")}</label><input className="field" autoComplete="username" value={username} onChange={event=>setUsername(event.target.value)}/></div><div><label className="label">{t("Password")}</label><input className="field" type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)}/></div>{error ? <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{localizedErrorMessage(error, language)}</p> : null}<button className="btn-primary w-full" disabled={busy}>{busy?t("Signing in…"):t("Sign in as Admin")}</button></form></div>
    </section>
  </div>;
}
