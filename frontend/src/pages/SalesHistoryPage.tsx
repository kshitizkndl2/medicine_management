import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useLanguage } from "../i18n";
import { exportSalesListExcel } from "../lib/excel";
import { groupHistory } from "../lib/history";
import type { Sale, SaleLine } from "../types";
import { dateTime,Empty,ErrorBox,Loading,money,PageHeader } from "../components";

const pharmacyDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kathmandu",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function pharmacyDate(value: string) {
  const parts = Object.fromEntries(
    pharmacyDateFormatter.formatToParts(new Date(value)).map(part => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function SalesHistoryPage() {
  const {language, t} = useLanguage();
  const queryClient = useQueryClient();
  const [clientName, setClientName] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleCode, setSaleCode] = useState("");
  const [exportingListNumber, setExportingListNumber] = useState<number | null>(null);
  const [exportError, setExportError] = useState<Error | null>(null);
  const query = useQuery({queryKey:["sales"], queryFn:() => api<Sale[]>("/sales")});
  const deleteSale = useMutation({
    mutationFn: (saleId: string) => api<void>(`/sales/${saleId}`, {method:"DELETE"}),
    onSuccess: () => {
      queryClient.invalidateQueries({queryKey:["sales"]});
      queryClient.invalidateQueries({queryKey:["inventory"]});
      queryClient.invalidateQueries({queryKey:["dashboard"]});
      queryClient.invalidateQueries({queryKey:["audit"]});
    },
  });
  const deleteSaleLine = useMutation({
    mutationFn: ({saleId, lineId}: {saleId: string; lineId: string}) =>
      api<void>(`/sales/${saleId}/lines/${lineId}`, {method:"DELETE"}),
    onSuccess: () => {
      queryClient.invalidateQueries({queryKey:["sales"]});
      queryClient.invalidateQueries({queryKey:["inventory"]});
      queryClient.invalidateQueries({queryKey:["dashboard"]});
      queryClient.invalidateQueries({queryKey:["audit"]});
    },
  });
  const removeSale = (sale: Sale) => {
    if (window.confirm(t("Delete {sale}? This permanently removes the sale and restores its sold quantities to the original purchased batches.", {sale: sale.sale_number}))) {
      deleteSale.mutate(sale.id);
    }
  };
  const removeSaleLine = (sale: Sale, line: SaleLine) => {
    const lastItemWarning = sale.lines.length === 1
      ? t("This is the last item, so the entire sale will be deleted.")
      : t("The sale total, discount, cost, and profit will be recalculated.");
    if (window.confirm(
      t("Remove {count} {unit} of {medicine} from {sale}? The quantity will be restored to batch {batch}. {warning}", {
        count: line.quantity,
        unit: t(line.base_uom),
        medicine: line.medicine_name,
        sale: sale.sale_number,
        batch: line.batch_number,
        warning: lastItemWarning,
      }),
    )) {
      deleteSaleLine.mutate({saleId: sale.id, lineId: line.id});
    }
  };
  const exportList = async (listNumber: number) => {
    setExportError(null);
    setExportingListNumber(listNumber);
    try {
      await exportSalesListExcel(
        listNumber,
        allSales.filter(sale => sale.sales_list_number === listNumber),
        language,
      );
    } catch (error) {
      setExportError(error instanceof Error ? error : new Error(t("Excel export failed")));
    } finally {
      setExportingListNumber(null);
    }
  };
  const allSales = query.data ?? [];
  const sales = useMemo(() => {
    const normalizedClient = clientName.trim().toLowerCase();
    const normalizedCode = saleCode.trim().toLowerCase();
    return allSales.filter(sale =>
      (!normalizedClient || (sale.customer?.customer_name ?? "").toLowerCase().includes(normalizedClient))
      && (!saleDate || pharmacyDate(sale.sold_at) === saleDate)
      && (!normalizedCode || sale.sale_number.toLowerCase().includes(normalizedCode))
    );
  }, [allSales, clientName, saleCode, saleDate]);
  if (query.isLoading) return <Loading/>;
  if (query.error) return <ErrorBox error={query.error}/>;
  const groups = groupHistory(sales, sale => sale.sales_list_number);
  const allSalesTotal = sales.reduce((sum, sale) => sum + Number(sale.total_amount), 0);
  const allProfitTotal = sales.reduce((sum, sale) => sum + Number(sale.profit_amount ?? 0), 0);
  const hasFilters = Boolean(clientName || saleDate || saleCode);
  return <>
    <PageHeader title={t("Sales history")} description={t("Find sales by customer, sale date, or sale code.")}/>
    <div className="card mb-5 p-5"><div className="grid items-end gap-4 md:grid-cols-3 xl:grid-cols-[1fr_220px_1fr_auto]"><div><label className="label" htmlFor="client-name-filter">{t("Filter by client name")}</label><input id="client-name-filter" className="field" type="search" placeholder={t("Type a client name…")} value={clientName} onChange={event => setClientName(event.target.value)}/></div><div><label className="label" htmlFor="sale-date-filter">{t("Filter by date")}</label><input id="sale-date-filter" className="field" type="date" value={saleDate} onChange={event => setSaleDate(event.target.value)}/></div><div><label className="label" htmlFor="sale-code-filter">{t("Filter by sale code")}</label><input id="sale-code-filter" className="field font-mono" type="search" placeholder="SALE-260828150121-997F" value={saleCode} onChange={event => setSaleCode(event.target.value)}/></div>{hasFilters && <button className="btn-secondary" onClick={() => {setClientName("");setSaleDate("");setSaleCode("")}}>{t("Clear filters")}</button>}</div><p className="mt-3 text-sm text-slate-500">{t("Showing {shown} of {total} sales", {shown: sales.length, total: allSales.length})}</p></div>
    {(deleteSale.error || deleteSaleLine.error || exportError) && <div className="mb-5"><ErrorBox error={deleteSale.error ?? deleteSaleLine.error ?? exportError}/></div>}
    <div className="card mb-5 flex flex-wrap items-center justify-between gap-4 p-5"><div><h2 className="font-bold">{t("All recorded sales")}</h2><p className="text-sm text-slate-500">{t("{count} completed sale records", {count: sales.length})}</p></div><div className="flex gap-8"><div className="text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("Total sales amount")}</p><b className="text-xl text-brand-700">{money(allSalesTotal)}</b></div><div className="text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("Total profit")}</p><b className={`text-xl ${allProfitTotal < 0 ? "text-red-600" : "text-emerald-700"}`}>{money(allProfitTotal)}</b></div></div></div>
    <div className="space-y-5">{groups.map(group => {
      const groupTotal = group.items.reduce((sum, sale) => sum + Number(sale.total_amount), 0);
      const groupProfit = group.items.reduce((sum, sale) => sum + Number(sale.profit_amount ?? 0), 0);
      return <section className="space-y-4" key={group.listNumber}>
        <div className="card flex flex-wrap items-center justify-between gap-3 p-5"><div><h2 className="font-bold">{t("Medicine Sales List {number}", {number: group.listNumber})}</h2><p className="text-sm text-slate-500">{t("{count} of 90 sales records", {count: group.items.length})}</p></div><div className="flex flex-wrap items-center gap-6"><div className="text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("List sales total")}</p><b className="text-xl text-brand-700">{money(groupTotal)}</b></div><div className="text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("List profit")}</p><b className={`text-xl ${groupProfit < 0 ? "text-red-600" : "text-emerald-700"}`}>{money(groupProfit)}</b></div><button className="btn border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100" disabled={exportingListNumber !== null} onClick={()=>exportList(group.listNumber)}><FileSpreadsheet size={16}/>{t(exportingListNumber === group.listNumber ? "Creating Excel…" : "Create Excel document")}</button></div></div>
        {group.items.map(sale => <article className="card p-5" key={sale.id}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-lg font-bold text-brand-700">{sale.customer?.customer_name||t("Walk-in customer")}</h3><p className="mt-1 text-sm text-slate-500">{sale.sale_number} · {dateTime(sale.sold_at)} · <span className="capitalize">{t(sale.payment_method)}</span></p></div><div className="flex gap-6 text-right"><div><p className="text-xs text-slate-400">{t("Sale total")}</p><b className="text-xl text-brand-700">{money(sale.total_amount)}</b>{Number(sale.discount_amount) > 0 && <p className="text-xs text-slate-400">{t("Discount amount")}: {money(sale.discount_amount)}</p>}</div><div><p className="text-xs text-slate-400">{t("Profit")}</p><b className={`text-xl ${Number(sale.profit_amount ?? 0) < 0 ? "text-red-600" : "text-emerald-700"}`}>{sale.profit_amount === null ? t("Not recorded") : money(sale.profit_amount)}</b></div></div></div>{sale.customer&&(sale.customer.phone_number||sale.customer.address)&&<div className="mt-4 rounded-xl bg-blue-50/60 p-3 text-sm">{sale.customer.phone_number&&<b>{sale.customer.phone_number}</b>}{sale.customer.address&&<span className="block text-xs text-slate-500">{sale.customer.address}</span>}</div>}<div className="mt-4 grid gap-2 md:grid-cols-2">{sale.lines.map(line => {
          const deletingLine = deleteSaleLine.isPending
            && deleteSaleLine.variables?.saleId === sale.id
            && deleteSaleLine.variables?.lineId === line.id;
          return <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm" key={line.id}><span><b>{line.medicine_name}</b><span className="block text-xs text-slate-400">{t("Batch {batch} · {count} {unit}", {batch: line.batch_number, count: line.quantity, unit: t(line.base_uom)})}</span></span><div className="flex items-center gap-3"><b>{money(line.line_total)}</b><button aria-label={t("Remove item")} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50" disabled={deleteSaleLine.isPending || deleteSale.isPending} onClick={() => removeSaleLine(sale, line)} type="button"><Trash2 size={13}/>{t(deletingLine ? "Removing…" : "Remove item")}</button></div></div>;
        })}</div><div className="mt-4 flex justify-end border-t border-slate-100 pt-4"><button className="btn border border-red-200 bg-white text-red-700 hover:bg-red-50" disabled={deleteSale.isPending && deleteSale.variables === sale.id || deleteSaleLine.isPending} onClick={() => removeSale(sale)}><Trash2 size={15}/>{t(deleteSale.isPending && deleteSale.variables === sale.id ? "Deleting…" : "Delete sale")}</button></div></article>)}
      </section>;
    })}{!sales.length && <div className="card"><Empty title={t("No matching sales")} text={t(hasFilters ? "Change or clear the filters to see other sales." : "Completed sales will appear here.")}/></div>}</div>
  </>;
}
