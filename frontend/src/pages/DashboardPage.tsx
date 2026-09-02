import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  CalendarX2,
  Package,
  Receipt,
} from "lucide-react";

import { date, dateTime, Empty, ErrorBox, Loading, money, PageHeader } from "../components";
import { useLanguage } from "../i18n";
import { api } from "../lib/api";
import type { Dashboard, InventoryRow, Medicine, Sale } from "../types";

type StockFilter = "medicines" | "stock" | "low" | "expiring" | "expired" | "sales";

interface MedicineStockSummary {
  medicine: Medicine;
  nearestBatch?: InventoryRow;
  nearestExpiringBatch?: InventoryRow;
  nearestExpiredBatch?: InventoryRow;
  usableQuantity: number;
  totalQuantity: number;
  expiringQuantity: number;
  expiredQuantity: number;
  isLowStock: boolean;
}

const filterDescriptions: Record<StockFilter, string> = {
  medicines: "All saved medicines",
  stock: "Medicines that currently have stock",
  low: "Medicines at or below their reorder level",
  expiring: "Medicines with stock expiring within 90 days",
  expired: "Medicines with already-expired stock remaining",
  sales: "Medicines included in today's completed sales",
};

function pharmacyDateRange() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value ?? "";
  const today = `${value("year")}-${value("month")}-${value("day")}`;
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() + 90);
  return {today, expiringCutoff: cutoff.toISOString().slice(0, 10)};
}

export function DashboardPage() {
  const {t} = useLanguage();
  const [stockFilter, setStockFilter] = useState<StockFilter>("medicines");
  const dashboard = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api<Dashboard>("/dashboard"),
  });
  const inventory = useQuery({
    queryKey: ["inventory"],
    queryFn: () => api<InventoryRow[]>("/inventory"),
  });
  const medicines = useQuery({
    queryKey: ["medicines"],
    queryFn: () => api<Medicine[]>("/medicines"),
  });
  const sales = useQuery({
    queryKey: ["sales"],
    queryFn: () => api<Sale[]>("/sales"),
    retry: false,
  });

  const stockSummaries = useMemo(() => {
    const {today, expiringCutoff} = pharmacyDateRange();

    return (medicines.data ?? []).map<MedicineStockSummary>(medicine => {
      const batches = (inventory.data ?? []).filter(row => row.medicine_id === medicine.id);
      const stockedBatches = batches
        .filter(row => row.on_hand_quantity > 0)
        .sort((left, right) => left.expiry_date.localeCompare(right.expiry_date));
      const usableBatches = stockedBatches.filter(row =>
        row.disposition === "released" && row.expiry_date >= today
      );
      const expiringBatches = stockedBatches.filter(
        row => row.expiry_date >= today && row.expiry_date <= expiringCutoff,
      );
      const expiredBatches = stockedBatches.filter(row => row.expiry_date < today);
      const usableQuantity = usableBatches.reduce(
        (sum, row) => sum + row.on_hand_quantity,
        0,
      );
      return {
        medicine,
        nearestBatch: usableBatches[0] ?? stockedBatches[0] ?? batches[0],
        nearestExpiringBatch: expiringBatches[0],
        nearestExpiredBatch: expiredBatches[0],
        usableQuantity,
        totalQuantity: stockedBatches.reduce((sum, row) => sum + row.on_hand_quantity, 0),
        expiringQuantity: expiringBatches.reduce(
          (sum, row) => sum + row.on_hand_quantity,
          0,
        ),
        expiredQuantity: expiredBatches.reduce(
          (sum, row) => sum + row.on_hand_quantity,
          0,
        ),
        isLowStock: usableQuantity <= medicine.reorder_level,
      };
    });
  }, [inventory.data, medicines.data]);

  const visibleMedicines = useMemo(() => {
    const soldToday = new Set(dashboard.data?.today_sold_medicine_ids ?? []);
    return stockSummaries.filter(summary => {
      if (stockFilter === "stock") return summary.totalQuantity > 0;
      if (stockFilter === "low") return summary.isLowStock;
      if (stockFilter === "expiring") return summary.expiringQuantity > 0;
      if (stockFilter === "expired") return summary.expiredQuantity > 0;
      if (stockFilter === "sales") return soldToday.has(summary.medicine.id);
      return true;
    });
  }, [dashboard.data?.today_sold_medicine_ids, stockFilter, stockSummaries]);

  if (dashboard.isLoading || inventory.isLoading || medicines.isLoading) return <Loading/>;
  if (dashboard.error || inventory.error || medicines.error || !dashboard.data) {
    return <ErrorBox error={dashboard.error ?? inventory.error ?? medicines.error}/>;
  }

  const d = dashboard.data;
  const stats: Array<{
    filter: StockFilter;
    label: string;
    value: number | string;
    icon: typeof Package;
  }> = [
    {filter: "medicines", label: t("Medicines"), value: d.medicine_count, icon: Package},
    {filter: "stock", label: t("Units in stock"), value: d.total_units.toLocaleString(), icon: Boxes},
    {filter: "low", label: t("Low stock"), value: d.low_stock_count, icon: AlertTriangle},
    {filter: "expiring", label: t("Expiring soon"), value: d.expiring_batch_count, icon: CalendarClock},
    {filter: "expired", label: t("Already expired"), value: d.expired_medicine_count, icon: CalendarX2},
    {filter: "sales", label: t("Today's sales"), value: d.today_sale_count, icon: Receipt},
  ];

  const quantityHeading = stockFilter === "sales"
    ? t("Sold today")
    : stockFilter === "expired"
      ? t("Expired stock")
      : stockFilter === "expiring"
        ? t("Expiring stock")
        : stockFilter === "stock"
          ? t("Total stock")
          : t("Usable stock");

  const displayedBatch = (summary: MedicineStockSummary) => {
    if (stockFilter === "expired") return summary.nearestExpiredBatch;
    if (stockFilter === "expiring") return summary.nearestExpiringBatch;
    return summary.nearestBatch;
  };

  const displayedQuantity = (summary: MedicineStockSummary) => {
    if (stockFilter === "sales") return d.today_sold_quantities[summary.medicine.id] ?? 0;
    if (stockFilter === "expired") return summary.expiredQuantity;
    if (stockFilter === "expiring") return summary.expiringQuantity;
    if (stockFilter === "stock") return summary.totalQuantity;
    return summary.usableQuantity;
  };

  return <>
    <PageHeader title={t("Pharmacy overview")} description={t("Today's revenue: {amount}", {amount: money(d.today_revenue)})}/>
    <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-6">
      {stats.map(({filter, label, value, icon: Icon}) => <button
        aria-pressed={stockFilter === filter}
        className={`card cursor-pointer p-4 text-left transition hover:border-brand-500 hover:shadow-md sm:p-5 ${stockFilter === filter ? "border-brand-500 ring-3 ring-brand-100" : ""}`}
        key={filter}
        onClick={() => setStockFilter(filter)}
      ><div className="flex justify-between"><div><p className="text-sm text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold">{value}</p></div><div className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon size={20}/></div></div></button>)}
    </div>
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <section className="card overflow-hidden">
        <div className="p-5"><h2 className="font-bold">{t("Medicine stock")}</h2><p className="text-sm text-slate-500">{t(filterDescriptions[stockFilter])}</p></div>
        <div className="max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[620px]"><thead className="bg-slate-50"><tr><th>{t("Medicine")}</th><th>{t("Supplier")}</th><th>{t("Expiry")}</th><th>{quantityHeading}</th></tr></thead><tbody>{visibleMedicines.map(summary => {const batch=displayedBatch(summary);return <tr key={summary.medicine.id}><td><b>{summary.medicine.generic_name}</b><span className="block text-xs text-slate-400">{summary.medicine.strength}{batch ? ` · ${batch.batch_number}` : ` · ${t("No batch")}`}</span></td><td>{batch?.supplier_name ?? "—"}</td><td>{batch ? date(batch.expiry_date) : "—"}</td><td><b>{displayedQuantity(summary)}</b> {t(summary.medicine.base_uom)}</td></tr>})}</tbody></table></div>
        {!visibleMedicines.length && <Empty title={t("No matching medicines")} text={t(filterDescriptions[stockFilter])}/>} 
      </section>
      <section className="card p-4 sm:p-5"><h2 className="font-bold">{t("Recent sales")}</h2><p className="mb-4 text-sm text-slate-500">{t("Latest customers, sales, profit, and sale time")}</p>{sales.data?.slice(0,5).map(x=><div className="flex min-w-0 flex-col gap-2 border-b border-slate-100 py-3 min-[440px]:flex-row min-[440px]:justify-between min-[440px]:gap-4" key={x.id}><div className="min-w-0"><b className="break-words">{x.customer?.customer_name || t("Walk-in customer")}</b><p className="break-all text-xs text-slate-400">{x.sale_number} · {dateTime(x.sold_at)}</p></div><div className="shrink-0 min-[440px]:text-right"><b>{money(x.total_amount)}</b><p className={`text-xs font-semibold ${Number(x.profit_amount ?? 0) < 0 ? "text-red-600" : "text-emerald-700"}`}>{x.profit_amount === null ? t("Profit not recorded") : t("Profit {amount}", {amount: money(x.profit_amount)})}</p></div></div>)}{sales.isError&&<p className="py-8 text-center text-sm text-slate-400">{t("Sales are visible to the administrator.")}</p>}</section>
    </div>
  </>;
}
