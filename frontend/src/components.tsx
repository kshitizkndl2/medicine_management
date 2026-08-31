import type { ReactNode } from "react";
import { AlertCircle, Languages, LoaderCircle, PackageSearch } from "lucide-react";
import { currentLanguage, useLanguage } from "./i18n";
import {localizedDate, localizedDateTime} from "./lib/localization";

export function Loading({ label = "Loading…" }: { label?: string }) { const {t}=useLanguage(); return <div className="flex min-h-48 items-center justify-center gap-3 text-slate-500"><LoaderCircle className="animate-spin" size={20}/>{t(label)}</div>; }
export function ErrorBox({ error }: { error: unknown }) { const {t}=useLanguage(); return <div className="card flex items-center gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle size={20}/>{error instanceof Error ? error.message : t("Something went wrong")}</div>; }
export function Empty({ title, text }: { title: string; text: string }) { return <div className="py-14 text-center"><PackageSearch className="mx-auto mb-3 text-slate-300" size={36}/><p className="font-semibold text-slate-700">{title}</p><p className="mt-1 text-sm text-slate-500">{text}</p></div>; }
export function PageHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) { return <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-bold tracking-tight">{title}</h1><p className="mt-1 text-sm text-slate-500">{description}</p></div>{action}</div>; }
export function LanguageSelector() { const {language,setLanguage,t}=useLanguage(); return <div className="mt-1 flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium" aria-label={t("Language")}><Languages className="mx-1 text-slate-500" size={14}/>{(["en","ne"] as const).map(option=><button aria-pressed={language===option} className={`rounded-md px-2 py-1 transition ${language===option?"bg-white text-brand-700 shadow-sm":"text-slate-500 hover:text-slate-800"}`} key={option} onClick={()=>setLanguage(option)} type="button">{option==="en"?"English":"नेपाली"}</button>)}</div>; }
export function Status({ value }: { value: string }) { const {t}=useLanguage(); const good = ["signed", "approved", "posted", "released"].includes(value); return <span className={`badge ${good ? "bg-emerald-50 text-emerald-700" : value === "dispensed" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700"}`}>{t(value.replaceAll("_", " "))}</span>; }
const locale = () => currentLanguage() === "ne" ? "ne-NP" : "en-NP";
export const money = (value: string | number) => new Intl.NumberFormat(locale(), { style: "currency", currency: "NPR", maximumFractionDigits: 2 }).format(Number(value));
export const date = localizedDate;
export const dateTime = localizedDateTime;
