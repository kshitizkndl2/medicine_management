import type { ReactNode } from "react";
import { AlertCircle, Languages, LoaderCircle, PackageSearch } from "lucide-react";
import { currentLanguage, localizedErrorMessage, useLanguage } from "./i18n";
import {localizedDate, localizedDateTime} from "./lib/localization";

export function Loading({ label = "Loading…" }: { label?: string }) { const {t}=useLanguage(); return <div className="flex min-h-48 items-center justify-center gap-3 text-slate-500"><LoaderCircle className="animate-spin" size={20}/>{t(label)}</div>; }
export function ErrorBox({ error }: { error: unknown }) { const {language}=useLanguage(); return <div className="card flex items-center gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle size={20}/>{localizedErrorMessage(error, language)}</div>; }
export function Empty({ title, text }: { title: string; text: string }) { return <div className="py-14 text-center"><PackageSearch className="mx-auto mb-3 text-slate-300" size={36}/><p className="font-semibold text-slate-700">{title}</p><p className="mt-1 text-sm text-slate-500">{text}</p></div>; }
export function PageHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) { return <div className="mb-5 flex min-w-0 flex-wrap items-end justify-between gap-4 sm:mb-6"><div className="min-w-0"><h1 className="break-words text-xl font-bold tracking-tight sm:text-2xl">{title}</h1><p className="mt-1 break-words text-sm text-slate-500">{description}</p></div>{action && <div className="min-w-0 w-full sm:w-auto">{action}</div>}</div>; }
export function LanguageSelector() { const {language,setLanguage,t}=useLanguage(); return <div className="mt-1 flex shrink-0 items-center gap-0.5 rounded-lg bg-slate-100 p-1 text-[11px] font-medium sm:gap-1 sm:text-xs" aria-label={t("Language")}><Languages className="mx-0.5 text-slate-500 sm:mx-1" size={14}/>{(["en","ne"] as const).map(option=><button aria-pressed={language===option} className={`min-h-7 rounded-md px-1.5 py-1 transition sm:px-2 ${language===option?"bg-white text-brand-700 shadow-sm":"text-slate-500 hover:text-slate-800"}`} key={option} onClick={()=>setLanguage(option)} type="button">{option==="en"?"English":"नेपाली"}</button>)}</div>; }
export function Status({ value }: { value: string }) { const {t}=useLanguage(); const good = ["signed", "approved", "posted", "released"].includes(value); return <span className={`badge ${good ? "bg-emerald-50 text-emerald-700" : value === "dispensed" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700"}`}>{t(value.replaceAll("_", " "))}</span>; }
const locale = () => currentLanguage() === "ne" ? "ne-NP" : "en-NP";
export const money = (value: string | number) => new Intl.NumberFormat(locale(), { style: "currency", currency: "NPR", maximumFractionDigits: 2 }).format(Number(value));
export const date = localizedDate;
export const dateTime = localizedDateTime;
