import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit3, FileSpreadsheet, PackagePlus, Pill, Search, Trash2, X } from "lucide-react";

import { date, dateTime, Empty, ErrorBox, Loading, money, PageHeader, Status } from "../components";
import { useLanguage } from "../i18n";
import { api } from "../lib/api";
import { groupHistory } from "../lib/history";
import { exportBoughtListExcel } from "../lib/excel";
import { useAppSelector } from "../store";
import type { InventoryRow, Medicine } from "../types";

type MedicineFormData = {
  code: string; generic_name: string; brand_name: string; strength: string;
  base_uom: string; reorder_level: number;
  sale_price: number; cold_chain_required: boolean; min_temperature_c: number | null;
  max_temperature_c: number | null; is_active: boolean;
};
type BatchFormData = {
  medicine_id: string; batch_number: string; expiry_date: string; supplier_name: string;
  purchase_location: string; unit_cost: number; quantity: number;
  disposition: "released" | "quarantined" | "recalled";
};

const emptyMedicine: MedicineFormData = { code:"", generic_name:"", brand_name:"", strength:"", base_uom:"tablet", reorder_level:10, sale_price:0, cold_chain_required:false, min_temperature_c:null, max_temperature_c:null, is_active:true };
const emptyBatch: BatchFormData = { medicine_id:"", batch_number:"", expiry_date:"", supplier_name:"", purchase_location:"", unit_cost:0, quantity:1, disposition:"released" };
const pharmacyDateFormatter = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kathmandu", year:"numeric", month:"2-digit", day:"2-digit"});

function pharmacyDate(value: string) {
  const parts = Object.fromEntries(pharmacyDateFormatter.formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function InventoryPage() {
  const {t} = useLanguage();
  const qc = useQueryClient();
  const canManage = useAppSelector(s => s.auth.user?.permissions.includes("inventory.manage"));
  const [panel, setPanel] = useState<"medicines" | "batches">("medicines");
  const [queryText, setQueryText] = useState("");
  const [batchMedicineId, setBatchMedicineId] = useState("all");
  const [batchNameFilter, setBatchNameFilter] = useState("");
  const [batchNumberFilter, setBatchNumberFilter] = useState("");
  const [batchDateFilter, setBatchDateFilter] = useState("");
  const [modal, setModal] = useState<"medicine" | "batch" | null>(null);
  const [editingMedicine, setEditingMedicine] = useState<string | null>(null);
  const [editingBatch, setEditingBatch] = useState<string | null>(null);
  const [medicineForm, setMedicineForm] = useState<MedicineFormData>(emptyMedicine);
  const [batchForm, setBatchForm] = useState<BatchFormData>(emptyBatch);

  const inventory = useQuery({ queryKey:["inventory"], queryFn:() => api<InventoryRow[]>("/inventory") });
  const medicines = useQuery({ queryKey:["medicines"], queryFn:() => api<Medicine[]>("/medicines") });
  const refresh = () => {
    qc.invalidateQueries({queryKey:["inventory"]});
    qc.invalidateQueries({queryKey:["medicines"]});
    qc.invalidateQueries({queryKey:["dashboard"]});
    qc.invalidateQueries({queryKey:["audit"]});
    setModal(null);
  };
  const saveMedicine = useMutation({
    mutationFn: () => {
      const createFields = {...medicineForm, is_active: undefined};
      return api<Medicine>(editingMedicine ? `/medicines/${editingMedicine}` : "/medicines", {
        method: editingMedicine ? "PUT" : "POST",
        body: JSON.stringify(editingMedicine ? medicineForm : createFields),
      });
    },
    onSuccess: refresh,
  });
  const saveBatch = useMutation({
    mutationFn: () => {
      const {medicine_id, ...createFields} = batchForm;
      return api<InventoryRow>(editingBatch ? `/batches/${editingBatch}` : `/medicines/${medicine_id}/batches`, {
        method: editingBatch ? "PUT" : "POST",
        body: JSON.stringify(editingBatch ? batchForm : createFields),
      });
    },
    onSuccess: refresh,
  });
  const deleteMedicine = useMutation({
    mutationFn: (id:string) => api<void>(`/medicines/${id}`, {method:"DELETE"}),
    onSuccess: refresh,
  });
  const deleteBatch = useMutation({
    mutationFn: (id:string) => api<void>(`/batches/${id}`, {method:"DELETE"}),
    onSuccess: refresh,
  });

  const filteredMedicines = useMemo(() => medicines.data?.filter(item =>
    `${item.generic_name} ${item.brand_name ?? ""}`.toLowerCase().includes(queryText.trim().toLowerCase())) ?? [], [medicines.data, queryText]);
  const filteredBatches = useMemo(() => inventory.data?.filter(item =>
    (batchMedicineId === "all" || item.medicine_id === batchMedicineId) &&
    item.medicine_name.toLowerCase().includes(batchNameFilter.trim().toLowerCase()) &&
    item.batch_number.toLowerCase().includes(batchNumberFilter.trim().toLowerCase()) &&
    (!batchDateFilter || pharmacyDate(item.purchased_at) === batchDateFilter)) ?? [], [inventory.data, batchMedicineId, batchNameFilter, batchNumberFilter, batchDateFilter]);
  const stockByMedicine = useMemo(() => {
    const result = new Map<string, {quantity:number; batches:number}>();
    for (const row of inventory.data ?? []) {
      const current = result.get(row.medicine_id) ?? {quantity:0, batches:0};
      result.set(row.medicine_id, {quantity:current.quantity + row.on_hand_quantity, batches:current.batches + 1});
    }
    return result;
  }, [inventory.data]);

  const openNewMedicine = () => { setEditingMedicine(null); setMedicineForm(emptyMedicine); setModal("medicine"); };
  const openEditMedicine = (item: Medicine) => {
    setEditingMedicine(item.id);
    setMedicineForm({ code:item.code, generic_name:item.generic_name, brand_name:item.brand_name ?? "", strength:item.strength, base_uom:item.base_uom, reorder_level:item.reorder_level, sale_price:Number(item.sale_price), cold_chain_required:item.cold_chain_required, min_temperature_c:item.min_temperature_c ? Number(item.min_temperature_c) : null, max_temperature_c:item.max_temperature_c ? Number(item.max_temperature_c) : null, is_active:item.is_active });
    setModal("medicine");
  };
  const openNewBatch = () => { setEditingBatch(null); setBatchForm({...emptyBatch, medicine_id:medicines.data?.[0]?.id ?? ""}); setModal("batch"); };
  const openEditBatch = (row: InventoryRow) => {
    setEditingBatch(row.batch_id);
    setBatchForm({ medicine_id:row.medicine_id, batch_number:row.batch_number, expiry_date:row.expiry_date, supplier_name:row.supplier_name, purchase_location:row.purchase_location, unit_cost:Number(row.unit_cost), quantity:row.on_hand_quantity, disposition:row.disposition });
    setModal("batch");
  };
  const removeMedicine = (item: Medicine) => {
    if (window.confirm(t("Delete {name}? You must delete its purchased batches first.", {name: item.generic_name}))) {
      deleteMedicine.mutate(item.id);
    }
  };
  const removeBatch = (row: InventoryRow) => {
    if (window.confirm(t("Delete purchased batch {batch}? A batch used in a sale cannot be deleted.", {batch: row.batch_number}))) {
      deleteBatch.mutate(row.batch_id);
    }
  };

  if (inventory.isLoading || medicines.isLoading) return <Loading/>;
  if (inventory.error || medicines.error) return <ErrorBox error={inventory.error ?? medicines.error}/>;
  return <>
    <PageHeader title={t("Medicines & purchased stock")} description={t("Medicine definitions and purchased batches are managed separately.")} action={panel === "medicines" ? <div className="w-full sm:w-80"><label className="label">{t("Filter by medicine name")}</label><div className="flex min-w-0 items-center gap-2"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Search size={17}/></span><input className="field" type="search" placeholder={t("Type a medicine name…")} value={queryText} onChange={e => setQueryText(e.target.value)}/></div></div> : undefined}/>
    <div className="mb-5 grid gap-4 md:grid-cols-2">
      <button onClick={() => {setPanel("medicines");setQueryText("")}} className={`card cursor-pointer p-5 text-left transition ${panel === "medicines" ? "border-brand-500 ring-3 ring-brand-100" : "hover:border-brand-200"}`}><div className="flex items-center justify-between"><div><h2 className="font-bold">{t("Medicine List")}</h2><p className="mt-1 text-sm text-slate-500">{t("Every saved medicine, including those without stock")}</p></div><div className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Pill size={21}/></div></div><p className="mt-4 text-2xl font-bold">{medicines.data?.length ?? 0}</p></button>
      <button onClick={() => {setPanel("batches");setQueryText("")}} className={`card cursor-pointer p-5 text-left transition ${panel === "batches" ? "border-brand-500 ring-3 ring-brand-100" : "hover:border-brand-200"}`}><div className="flex items-center justify-between"><div><h2 className="font-bold">{t("Purchased Batches")}</h2><p className="mt-1 text-sm text-slate-500">{t("Supplier, location, expiry, cost and quantity")}</p></div><div className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-700"><PackagePlus size={21}/></div></div><p className="mt-4 text-2xl font-bold">{inventory.data?.length ?? 0}</p></button>
    </div>
    {(deleteMedicine.error || deleteBatch.error) && <div className="mb-5"><ErrorBox error={deleteMedicine.error ?? deleteBatch.error}/></div>}
    {panel === "medicines" ? <MedicinePanel items={filteredMedicines} stock={stockByMedicine} canManage={!!canManage} add={openNewMedicine} edit={openEditMedicine} remove={removeMedicine} deletingId={deleteMedicine.isPending ? deleteMedicine.variables : undefined}/> : <BatchPanel rows={filteredBatches} allRows={inventory.data ?? []} medicines={medicines.data ?? []} selectedMedicineId={batchMedicineId} selectMedicine={setBatchMedicineId} nameFilter={batchNameFilter} setNameFilter={setBatchNameFilter} numberFilter={batchNumberFilter} setNumberFilter={setBatchNumberFilter} dateFilter={batchDateFilter} setDateFilter={setBatchDateFilter} canManage={!!canManage} add={openNewBatch} edit={openEditBatch} remove={removeBatch} deletingId={deleteBatch.isPending ? deleteBatch.variables : undefined}/>} 
    {modal && <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/35 p-2 sm:p-4"><div className="card mx-auto my-2 max-w-3xl p-4 sm:my-8 sm:p-6"><div className="mb-5 flex min-w-0 justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-lg font-bold">{t(modal === "medicine" ? (editingMedicine ? "Edit medicine" : "Add medicine") : (editingBatch ? "Edit purchased batch" : "Add purchased batch"))}</h2><p className="break-words text-sm text-slate-500">{t(modal === "medicine" ? "Change medicine definition and selling information" : "Change the medicine, supplier, source and stock information")}</p></div><button aria-label={t("Close")} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl hover:bg-slate-100" onClick={() => setModal(null)} type="button"><X/></button></div>{modal === "medicine" ? <MedicineForm value={medicineForm} setValue={setMedicineForm} submit={e => {e.preventDefault();saveMedicine.mutate()}} busy={saveMedicine.isPending} error={saveMedicine.error}/> : <BatchForm value={batchForm} setValue={setBatchForm} medicines={medicines.data ?? []} editing={!!editingBatch} submit={e => {e.preventDefault();saveBatch.mutate()}} busy={saveBatch.isPending} error={saveBatch.error}/>}</div></div>}
  </>;
}

function MedicinePanel({items, stock, canManage, add, edit, remove, deletingId}:{items:Medicine[];stock:Map<string,{quantity:number;batches:number}>;canManage:boolean;add:()=>void;edit:(item:Medicine)=>void;remove:(item:Medicine)=>void;deletingId?:string}) {
  const {t} = useLanguage();
  return <div className="card overflow-hidden"><div className="flex flex-col items-stretch gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><h2 className="font-bold">{t("Medicine List")}</h2><p className="text-sm text-slate-500">{t("Master information used by every purchased batch")}</p></div>{canManage && <button className="btn-primary w-full sm:w-auto" onClick={add}><Pill size={17}/>{t("Add medicine")}</button>}</div><div className="max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[950px]"><thead className="bg-slate-50"><tr><th>{t("Code & medicine")}</th><th>{t("Base unit")}</th><th>{t("Selling price")}</th><th>{t("Reorder level")}</th><th>{t("Current stock")}</th><th>{t("State")}</th>{canManage && <th>{t("Action")}</th>}</tr></thead><tbody>{items.map(item => {const summary=stock.get(item.id)??{quantity:0,batches:0};return <tr key={item.id}><td><b>{item.generic_name} {item.strength}</b><span className="block text-xs text-slate-400">{item.code} · {item.brand_name || t("No brand")}</span></td><td>{t(item.base_uom)}</td><td><b>{money(item.sale_price)}</b></td><td>{item.reorder_level} {t(item.base_uom)}</td><td><b>{summary.quantity}</b> {t(item.base_uom)}<span className="block text-xs text-slate-400">{t(summary.batches === 1 ? "{count} purchased batch" : "{count} purchased batches", {count: summary.batches})}</span></td><td><span className={`badge ${item.is_active?"bg-emerald-50 text-emerald-700":"bg-slate-100 text-slate-600"}`}>{t(item.is_active?"active":"inactive")}</span></td>{canManage && <td><div className="flex gap-2"><button className="btn-secondary" onClick={() => edit(item)}><Edit3 size={15}/>{t("Edit")}</button><button className="btn border border-red-200 bg-white text-red-700 hover:bg-red-50" disabled={deletingId===item.id} onClick={() => remove(item)}><Trash2 size={15}/>{t(deletingId===item.id?"Deleting…":"Delete")}</button></div></td>}</tr>})}</tbody></table></div>{!items.length && <Empty title={t("No medicines found")} text={t("Add a medicine or change your search.")}/>}</div>;
}
function BatchPanel({rows, allRows, medicines, selectedMedicineId, selectMedicine, nameFilter, setNameFilter, numberFilter, setNumberFilter, dateFilter, setDateFilter, canManage, add, edit, remove, deletingId}:{rows:InventoryRow[];allRows:InventoryRow[];medicines:Medicine[];selectedMedicineId:string;selectMedicine:(id:string)=>void;nameFilter:string;setNameFilter:(value:string)=>void;numberFilter:string;setNumberFilter:(value:string)=>void;dateFilter:string;setDateFilter:(value:string)=>void;canManage:boolean;add:()=>void;edit:(row:InventoryRow)=>void;remove:(row:InventoryRow)=>void;deletingId?:string}) {
  const {language, t} = useLanguage();
  const [exportingListNumber, setExportingListNumber] = useState<number | null>(null);
  const [exportError, setExportError] = useState<Error | null>(null);
  const groups = groupHistory(rows, row => row.purchase_list_number);
  const allPurchaseCost = rows.reduce((sum, row) => sum + Number(row.purchase_total), 0);
  const hasFilters = Boolean(nameFilter || numberFilter || dateFilter);
  const exportList = async (listNumber: number) => {
    setExportError(null);
    setExportingListNumber(listNumber);
    try {
      await exportBoughtListExcel(
        listNumber,
        allRows.filter(row => row.purchase_list_number === listNumber),
        language,
      );
    } catch (error) {
      setExportError(error instanceof Error ? error : new Error(t("Excel export failed")));
    } finally {
      setExportingListNumber(null);
    }
  };
  return <div className="min-w-0 space-y-5">
    <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
      <div><h2 className="font-bold">{t("Purchased Batches")}</h2><p className="text-sm text-slate-500">{t("Every 90 purchases form a numbered medicine-bought list.")}</p></div>
      <div className="flex w-full flex-col items-stretch gap-4 sm:w-auto sm:flex-row sm:flex-wrap sm:items-end"><div className="min-w-0 sm:min-w-56"><label className="label">{t("Show batches for")}</label><select className="field" value={selectedMedicineId} onChange={event=>selectMedicine(event.target.value)}><option value="all">{t("All medicines")}</option>{medicines.map(medicine=><option key={medicine.id} value={medicine.id}>{medicine.generic_name} {medicine.strength}</option>)}</select></div><div className="sm:text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("Filtered purchase cost")}</p><b className="text-xl text-brand-700">{money(allPurchaseCost)}</b></div>{canManage && <button className="btn-primary w-full sm:w-auto" onClick={add}><PackagePlus size={17}/>{t("Add purchased batch")}</button>}</div>
    </div>
    <div className="card p-5"><div className="grid items-end gap-4 md:grid-cols-3 xl:grid-cols-[1fr_1fr_1fr_auto]"><div><label className="label">{t("Filter by medicine name")}</label><input className="field" type="search" placeholder={t("Type a medicine name…")} value={nameFilter} onChange={event=>setNameFilter(event.target.value)}/></div><div><label className="label">{t("Filter by batch number")}</label><input className="field font-mono" type="search" placeholder={t("Type a batch number…")} value={numberFilter} onChange={event=>setNumberFilter(event.target.value)}/></div><div><label className="label">{t("Filter by purchase date")}</label><input className="field" type="date" value={dateFilter} onChange={event=>setDateFilter(event.target.value)}/></div>{hasFilters && <button className="btn-secondary" onClick={()=>{setNameFilter("");setNumberFilter("");setDateFilter("")}}>{t("Clear filters")}</button>}</div></div>
    {exportError && <ErrorBox error={exportError}/>} 
    {groups.map(group => {
      const groupTotal = group.items.reduce((sum, row) => sum + Number(row.purchase_total), 0);
      return <section className="card min-w-0 overflow-hidden" key={group.listNumber}>
        <div className="flex flex-col items-stretch gap-3 border-b border-slate-100 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5"><div><h3 className="font-bold">{t("Medicine Bought List {number}", {number: group.listNumber})}</h3><p className="text-sm text-slate-500">{t("{count} of 90 purchase records", {count: group.items.length})}</p></div><div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4"><div className="sm:text-right"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t("List purchase cost")}</p><b className="text-xl text-brand-700">{money(groupTotal)}</b></div><button className="btn w-full border border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 sm:w-auto" disabled={exportingListNumber !== null} onClick={()=>exportList(group.listNumber)}><FileSpreadsheet size={16}/>{t(exportingListNumber === group.listNumber ? "Creating Excel…" : "Create Excel document")}</button></div></div>
        <div className="max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[980px]"><thead className="bg-slate-50"><tr><th>{t("Medicine")}</th><th>{t("Purchase details")}</th><th>{t("Batch & expiry")}</th><th>{t("Purchase cost")}</th><th>{t("Stock")}</th>{canManage && <th>{t("Action")}</th>}</tr></thead><tbody>{group.items.map(row => <tr key={row.batch_id}><td><b>{row.medicine_name}</b><span className="block text-xs text-slate-400">{row.brand_name || t("No brand")} · {row.strength}</span></td><td><b className="text-xs">{row.supplier_name}</b><span className="block text-xs text-slate-400">{row.purchase_location}</span><span className="block text-xs text-slate-400">{t("Bought {date}", {date: dateTime(row.purchased_at)})}</span></td><td><b className="font-mono text-xs">{row.batch_number}</b><span className="block text-xs text-slate-400">{t("Expires {date}", {date: date(row.expiry_date)})}</span></td><td><b>{money(row.purchase_total)}</b><span className="block text-xs text-slate-400">{row.purchased_quantity} × {money(row.unit_cost)}</span></td><td><b>{row.on_hand_quantity}</b> {t(row.base_uom)}<span className="mb-1 block text-xs text-slate-400">{t("of {count} bought", {count: row.purchased_quantity})}</span><Status value={row.disposition}/></td>{canManage && <td><div className="flex gap-2"><button className="btn-secondary" onClick={() => edit(row)}><Edit3 size={15}/>{t("Edit")}</button><button className="btn border border-red-200 bg-white text-red-700 hover:bg-red-50" disabled={deletingId===row.batch_id} onClick={() => remove(row)}><Trash2 size={15}/>{t(deletingId===row.batch_id?"Deleting…":"Delete")}</button></div></td>}</tr>)}</tbody></table></div>
      </section>;
    })}
    {!rows.length && <div className="card"><Empty title={t("No purchased batches found")} text={t("Choose another medicine, add a batch, or change your search.")}/></div>}
  </div>;
}

function MedicineForm({value,setValue,submit,busy,error}:{value:MedicineFormData;setValue:(value:MedicineFormData)=>void;submit:(event:FormEvent)=>void;busy:boolean;error:Error|null}) {
  const {t} = useLanguage();
  return <form onSubmit={submit}><div className="grid gap-4 sm:grid-cols-2"><Field label="Code" value={value.code} set={code=>setValue({...value,code})}/><Field label="Generic name" value={value.generic_name} set={generic_name=>setValue({...value,generic_name})}/><Field label="Brand name" value={value.brand_name} set={brand_name=>setValue({...value,brand_name})}/><Field label="Strength" value={value.strength} set={strength=>setValue({...value,strength})}/><Field label="Base unit" value={value.base_uom} set={base_uom=>setValue({...value,base_uom})}/><NumberField label="Reorder level" value={value.reorder_level} set={reorder_level=>setValue({...value,reorder_level})}/><NumberField label="Selling price" value={value.sale_price} set={sale_price=>setValue({...value,sale_price})} step="0.01"/><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={value.cold_chain_required} onChange={e=>setValue({...value,cold_chain_required:e.target.checked,min_temperature_c:e.target.checked?2:null,max_temperature_c:e.target.checked?8:null})}/>{t("Cold-chain medicine")}</label><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={value.is_active} onChange={e=>setValue({...value,is_active:e.target.checked})}/>{t("Active medicine")}</label>{value.cold_chain_required&&<><NumberField label="Minimum temperature °C" value={value.min_temperature_c??2} set={min_temperature_c=>setValue({...value,min_temperature_c})} step="0.1"/><NumberField label="Maximum temperature °C" value={value.max_temperature_c??8} set={max_temperature_c=>setValue({...value,max_temperature_c})} step="0.1"/></>}</div>{error&&<div className="mt-4"><ErrorBox error={error}/></div>}<button className="btn-primary mt-6 w-full" disabled={busy}>{t(busy?"Saving…":"Save medicine")}</button></form>;
}
function BatchForm({value,setValue,medicines,editing,submit,busy,error}:{value:BatchFormData;setValue:(value:BatchFormData)=>void;medicines:Medicine[];editing:boolean;submit:(event:FormEvent)=>void;busy:boolean;error:Error|null}) {
  const {t} = useLanguage();
  return <form onSubmit={submit}><div className="grid gap-4 sm:grid-cols-2"><div className="sm:col-span-2"><label className="label">{t("Medicine")}</label><select className="field" required value={value.medicine_id} onChange={e=>setValue({...value,medicine_id:e.target.value})}><option value="">{t("Select medicine")}</option>{medicines.map(item=><option key={item.id} value={item.id}>{item.generic_name} {item.strength}</option>)}</select>{editing&&<p className="mt-1 text-xs text-slate-400">{t("The medicine can be changed only before this batch has sales history.")}</p>}</div><Field label="Batch number" value={value.batch_number} set={batch_number=>setValue({...value,batch_number})}/><div><label className="label">{t("Expiry date")}</label><input className="field" required type="date" value={value.expiry_date} onChange={e=>setValue({...value,expiry_date:e.target.value})}/></div><Field label="Purchased from" value={value.supplier_name} set={supplier_name=>setValue({...value,supplier_name})}/><Field label="Purchase location" value={value.purchase_location} set={purchase_location=>setValue({...value,purchase_location})}/><NumberField label="Unit cost" value={value.unit_cost} set={unit_cost=>setValue({...value,unit_cost})} step="0.01"/><NumberField label="Available quantity" value={value.quantity} set={quantity=>setValue({...value,quantity})}/><div><label className="label">{t("Stock status")}</label><select className="field" value={value.disposition} onChange={e=>setValue({...value,disposition:e.target.value as BatchFormData["disposition"]})}><option value="released">{t("Released")}</option><option value="quarantined">{t("Quarantined")}</option><option value="recalled">{t("Recalled")}</option></select></div></div>{error&&<div className="mt-4"><ErrorBox error={error}/></div>}<button className="btn-primary mt-6 w-full" disabled={busy}>{t(busy?"Saving…":"Save purchased batch")}</button></form>;
}
function Field({label,value,set}:{label:string;value:string;set:(value:string)=>void}) { const {t}=useLanguage(); return <div><label className="label">{t(label)}</label><input className="field" required value={value} onChange={e=>set(e.target.value)}/></div>; }
function NumberField({label,value,set,step="1"}:{label:string;value:number;set:(value:number)=>void;step?:string}) { const {t}=useLanguage(); return <div><label className="label">{t(label)}</label><input className="field" required min="0" type="number" step={step} value={value} onChange={e=>set(Number(e.target.value))}/></div>; }
