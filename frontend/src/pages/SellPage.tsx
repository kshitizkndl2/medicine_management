import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from "lucide-react";

import { dateTime, ErrorBox, Loading, money, PageHeader } from "../components";
import { useLanguage } from "../i18n";
import { api } from "../lib/api";
import { createRequestId } from "../lib/requestId";
import type { InventoryRow, Sale } from "../types";

const roundToTwo = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function SellPage() {
  const {t} = useLanguage();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [payment, setPayment] = useState<"cash" | "online">("cash");
  const [discountAmount, setDiscountAmount] = useState(0);
  const [medicineSearch, setMedicineSearch] = useState("");
  const [customer, setCustomer] = useState({customer_name:"", phone_number:"", address:""});
  const [confirming, setConfirming] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const inventory = useQuery({
    queryKey: ["inventory"],
    queryFn: () => api<InventoryRow[]>("/inventory"),
  });

  const products = useMemo(() => {
    const grouped = new Map<string, {
      id: string;
      name: string;
      strength: string;
      uom: string;
      price: number;
      available: number;
    }>();
    for (const row of inventory.data ?? []) {
      const item = grouped.get(row.medicine_id) ?? {
        id: row.medicine_id,
        name: row.medicine_name,
        strength: row.strength,
        uom: row.base_uom,
        price: Number(row.sale_price),
        available: 0,
      };
      if (row.disposition === "released" && new Date(row.expiry_date) >= new Date()) {
        item.available += row.on_hand_quantity;
      }
      grouped.set(row.medicine_id, item);
    }
    return [...grouped.values()];
  }, [inventory.data]);
  const visibleProducts = useMemo(() => {
    const search = medicineSearch.trim().toLowerCase();
    if (!search) return products;
    return products.filter(product => product.name.toLowerCase().includes(search));
  }, [medicineSearch, products]);
  const updateCart = (nextCart: Record<string, number>) => {
    const nextSubtotal = products.reduce(
      (sum, product) => sum + (nextCart[product.id] ?? 0) * product.price,
      0,
    );
    setCart(nextCart);
    setDiscountAmount(current => roundToTwo(Math.min(nextSubtotal, current)));
  };

  const sale = useMutation({
    mutationFn: () => api<Sale>("/sales", {
      method: "POST",
      body: JSON.stringify({
        payment_method: payment,
        discount_amount: discountAmount,
        idempotency_key: createRequestId(),
        customer: Object.fromEntries(
          Object.entries(customer).map(([key, value]) => [key, value.trim()]),
        ),
        items: Object.entries(cart).map(([medicine_id, quantity]) => ({
          medicine_id,
          quantity,
        })),
      }),
    }),
    onSuccess: data => {
      setReceipt(data);
      setCart({});
      setCustomer({customer_name:"", phone_number:"", address:""});
      setDiscountAmount(0);
      queryClient.invalidateQueries({queryKey: ["inventory"]});
      queryClient.invalidateQueries({queryKey: ["sales"]});
      queryClient.invalidateQueries({queryKey: ["dashboard"]});
    },
  });

  const selectedProducts = products.filter(product => cart[product.id]);
  const subtotal = products.reduce(
    (sum, product) => sum + (cart[product.id] ?? 0) * product.price,
    0,
  );
  const updateDiscountAmount = (rawValue: string) => {
    const amount = roundToTwo(Math.min(subtotal, Math.max(0, Number(rawValue) || 0)));
    setDiscountAmount(amount);
  };
  const total = subtotal - discountAmount;
  const customerComplete = customer.customer_name.trim().length >= 2
    && customer.phone_number.trim().length >= 5
    && customer.address.trim().length >= 2;

  if (inventory.isLoading) return <Loading/>;
  if (inventory.error) return <ErrorBox error={inventory.error}/>;

  if (receipt) return <>
    <PageHeader title={t("Sale completed")} description={t("Stock was removed using earliest-expiry batches.")}/>
    <div className="card mx-auto max-w-2xl p-4 sm:p-8">
      <CheckCircle2 className="mx-auto text-emerald-600" size={54}/>
      <h2 className="mt-4 break-all text-center text-lg font-bold sm:text-xl">{receipt.sale_number}</h2>
      <p className="mt-1 text-center text-sm font-medium text-slate-600">{t("Sold {date}", {date: dateTime(receipt.sold_at)})}</p>
      <p className="text-center text-sm text-slate-500">{t("Sold by {name}", {name: receipt.pharmacist_name})}</p>
      {receipt.customer && <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm"><p className="mb-2 font-semibold">{t("Customer details")}</p><p>{receipt.customer.customer_name || t("Name not provided")}</p>{receipt.customer.phone_number && <p className="text-slate-500">{receipt.customer.phone_number}</p>}{receipt.customer.address && <p className="text-slate-500">{receipt.customer.address}</p>}</div>}
      <div className="my-6 border-y border-dashed border-slate-200 py-3">
        {receipt.lines.map(line => <div className="flex min-w-0 flex-col gap-1 py-2 text-sm min-[420px]:flex-row min-[420px]:justify-between min-[420px]:gap-3" key={line.id}><span className="min-w-0 break-words"><b>{line.medicine_name}</b> · {t("batch")} {line.batch_number} × {line.quantity} {t(line.base_uom)}</span><b className="shrink-0">{money(line.line_total)}</b></div>)}
      </div>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between"><span>{t("Subtotal")}</span><b>{money(receipt.subtotal_amount)}</b></div>
        <div className="flex justify-between"><span>{t("Discount amount")}</span><b>- {money(receipt.discount_amount)}</b></div>
        <div className="flex justify-between border-t border-slate-100 pt-3 text-xl"><b>{t("Total")}</b><b>{money(receipt.total_amount)}</b></div>
        {receipt.profit_amount !== null && <div className="flex justify-between rounded-xl bg-emerald-50 p-3 text-emerald-800"><b>{t("Profit from this sale")}</b><b>{money(receipt.profit_amount)}</b></div>}
      </div>
      <button className="btn-primary mt-6 w-full" onClick={() => setReceipt(null)}>{t("New sale")}</button>
    </div>
  </>;

  return <>
    <PageHeader title={t("Sell medicine")} description={t("Add medicine, confirm payment, and FEFO will choose the batches.")}/>
    <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
      <section className="card min-w-0 overflow-hidden">
        <div className="border-b border-slate-100 p-4">
          <label className="label" htmlFor="sell-medicine-search">{t("Filter by medicine name")}</label>
          <div className="flex max-w-md items-center gap-2"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Search size={17}/></span><input id="sell-medicine-search" className="field" type="search" placeholder={t("Type a medicine name…")} value={medicineSearch} onChange={event => setMedicineSearch(event.target.value)}/></div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProducts.map(product => <div className="min-w-0 rounded-xl border border-slate-100 p-4" key={product.id}>
            <b className="break-words">{product.name}</b>
            <p className="text-xs text-slate-400">{product.strength} · {t("{count} {unit} available", {count: product.available, unit: t(product.uom)})}</p>
            <div className="mt-4 flex items-center justify-between gap-2"><b className="min-w-0 break-words text-brand-700">{money(product.price)}</b><button className="btn-primary shrink-0 px-3 py-2" disabled={product.available === 0} onClick={() => updateCart({...cart, [product.id]:Math.min((cart[product.id] ?? 0) + 1, product.available)})}><Plus size={16}/>{t("Add")}</button></div>
          </div>)}
          {!visibleProducts.length && <div className="py-10 text-center text-sm text-slate-400 sm:col-span-2 lg:col-span-3">{t("No medicine matches “{search}”.", {search: medicineSearch.trim()})}</div>}
        </div>
      </section>
      <aside className="card h-fit p-4 sm:p-5">
        <div className="flex items-center gap-2"><ShoppingCart size={20}/><h2 className="font-bold">{t("Current sale")}</h2></div>
        <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4"><h3 className="text-sm font-bold">{t("Customer details")}</h3><p className="mt-1 text-xs text-slate-500">{t("All customer fields are required.")}</p><div className="mt-3 space-y-3"><div><label className="label">{t("Customer name")}</label><input className="field" required minLength={2} maxLength={160} placeholder={t("Full name")} value={customer.customer_name} onChange={event=>setCustomer({...customer,customer_name:event.target.value})}/></div><div><label className="label">{t("Phone number")}</label><input className="field" required minLength={5} maxLength={30} type="tel" placeholder={t("Phone number")} value={customer.phone_number} onChange={event=>setCustomer({...customer,phone_number:event.target.value})}/></div><div><label className="label">{t("Address")}</label><textarea className="field resize-none" required minLength={2} maxLength={240} rows={2} placeholder={t("Customer address")} value={customer.address} onChange={event=>setCustomer({...customer,address:event.target.value})}/></div></div></div>
        <div className="my-5 space-y-3">
          {selectedProducts.map(product => <div className="rounded-xl bg-slate-50 p-3" key={product.id}>
            <div className="flex min-w-0 justify-between gap-2"><b className="min-w-0 break-words text-sm">{product.name}</b><button aria-label={t("Remove item")} className="grid size-10 shrink-0 place-items-center rounded-lg bg-white" onClick={() => {const next={...cart};delete next[product.id];updateCart(next)}} type="button"><Trash2 size={15}/></button></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><button aria-label={t("Decrease quantity")} className="grid size-10 place-items-center rounded-lg bg-white" onClick={() => updateCart({...cart, [product.id]:Math.max(1, cart[product.id] - 1)})} type="button"><Minus size={14}/></button><b>{cart[product.id]}</b><button aria-label={t("Increase quantity")} className="grid size-10 place-items-center rounded-lg bg-white" onClick={() => updateCart({...cart, [product.id]:Math.min(cart[product.id] + 1, product.available)})} type="button"><Plus size={14}/></button></div><b>{money(cart[product.id] * product.price)}</b></div>
          </div>)}
          {!selectedProducts.length && <p className="py-8 text-center text-sm text-slate-400">{t("Add medicine to begin.")}</p>}
        </div>
        <div className="border-t border-slate-100 pt-4">
          <div className="mb-4"><label className="label" htmlFor="discount-amount">{t("Discount amount")}</label><div className="flex min-w-0 w-full overflow-hidden rounded-xl border border-slate-200 bg-white transition focus-within:border-brand-500 focus-within:ring-3 focus-within:ring-brand-100"><span className="flex shrink-0 items-center border-r border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-500">NPR</span><input id="discount-amount" className="min-w-0 w-full bg-white px-3.5 py-2.5 text-sm outline-none" type="number" inputMode="decimal" min={0} max={subtotal} step="0.01" value={discountAmount} onChange={event => updateDiscountAmount(event.target.value)}/></div></div>
          <div className="space-y-2 text-sm"><div className="flex justify-between"><span>{t("Subtotal")}</span><b>{money(subtotal)}</b></div><div className="flex justify-between text-slate-500"><span>{t("Discount amount")}</span><b>- {money(discountAmount)}</b></div><div className="flex justify-between border-t border-slate-100 pt-3 text-xl"><b>{t("Total")}</b><b>{money(total)}</b></div></div>
          <div className="mt-4 flex gap-2">{(["cash", "online"] as const).map(method => <button key={method} onClick={() => setPayment(method)} className={`btn flex-1 capitalize ${payment === method ? "bg-slate-800 text-white" : "border border-slate-200"}`}>{t(method)}</button>)}</div>
          {!customerComplete && <p className="mt-3 text-sm text-amber-700">{t("Enter the customer name, phone number, and address to continue.")}</p>}
          {sale.error && <ErrorBox error={sale.error}/>}
          <button className="btn-primary mt-4 w-full" disabled={!selectedProducts.length || !customerComplete || sale.isPending} onClick={() => setConfirming(true)}>{t(sale.isPending ? "Selling safely…" : "Review and complete sale")}</button>
        </div>
      </aside>
    </div>
    {confirming && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-2 sm:p-4">
      <div className="card my-2 w-full max-w-md p-4 sm:p-6">
        <div className="flex items-start gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700"><AlertTriangle size={22}/></div><div><h2 className="text-lg font-bold">{t("Confirm this sale?")}</h2><p className="mt-1 text-sm text-slate-500">{t("Completing the sale will permanently reduce stock using FEFO batches.")}</p></div></div>
        <div className="my-5 rounded-xl bg-slate-50 p-4"><div className="mb-3 border-b border-slate-200 pb-3 text-sm"><span className="text-slate-500">{t("Customer")}</span><b className="ml-2">{customer.customer_name.trim()}</b><span className="mt-1 block text-xs text-slate-500">{customer.phone_number.trim()} · {customer.address.trim()}</span></div><div className="flex justify-between text-sm"><span>{t("Payment")}</span><b className="capitalize">{t(payment)}</b></div><div className="mt-2 flex justify-between text-sm"><span>{t("Subtotal")}</span><b>{money(subtotal)}</b></div><div className="mt-2 flex justify-between text-sm"><span>{t("Discount amount")}</span><b>- {money(discountAmount)}</b></div><div className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-lg"><b>{t("Total")}</b><b>{money(total)}</b></div></div>
        <div className="flex flex-col gap-3 min-[380px]:flex-row"><button className="btn-secondary flex-1" onClick={() => setConfirming(false)}>{t("Cancel")}</button><button className="btn-primary flex-1" onClick={() => {setConfirming(false);sale.mutate()}}>{t("Confirm sale")}</button></div>
      </div>
    </div>}
  </>;
}
