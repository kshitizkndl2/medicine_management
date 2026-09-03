import { useQuery } from "@tanstack/react-query";

import { dateTime, Empty, ErrorBox, Loading, PageHeader } from "../components";
import { useLanguage } from "../i18n";
import { api } from "../lib/api";
import {localizedAuditDetails} from "../lib/localization";
import type { AuditEvent } from "../types";

const actionLabels: Record<string, string> = {
  "medicine.created": "Added medicine",
  "medicine.updated": "Edited medicine",
  "medicine.deleted": "Deleted medicine",
  "batch.purchased": "Added purchased batch",
  "batch.updated": "Edited purchased batch",
  "batch.deleted": "Deleted purchased batch",
  "sale.line_quantity_removed": "Removed quantity from sale",
  "sale.line_deleted": "Removed item from sale",
  "sale.deleted": "Deleted sale",
};

export function AuditLogPage() {
  const {language, t} = useLanguage();
  const events = useQuery({
    queryKey: ["audit", "inventory"],
    queryFn: () => api<AuditEvent[]>("/audit/inventory"),
  });

  if (events.isLoading) return <Loading label="Loading activity log…"/>;
  if (events.error) return <ErrorBox error={events.error}/>;

  return <>
    <PageHeader
      title={t("Activity log")}
      description={t("Admin-only history of medicine, purchased-batch, and sale deletion activity.")}
    />
    <section className="card overflow-hidden">
      <div className="divide-y divide-slate-100 md:hidden">
        {events.data?.map(event => <article className="space-y-3 p-4" key={event.id}>
          <div className="flex flex-col gap-2 min-[400px]:flex-row min-[400px]:items-start min-[400px]:justify-between"><div><b>{t(event.actor_name)}</b><span className="block break-all text-xs text-slate-400">@{event.actor_username}</span></div><span className="badge w-fit bg-brand-50 text-brand-700">{t(actionLabels[event.action] ?? event.action)}</span></div>
          <p className="break-words text-sm">{localizedAuditDetails(event, language)}</p>
          <p className="text-xs text-slate-400">{dateTime(event.occurred_at)}</p>
        </article>)}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[820px]">
          <thead className="bg-slate-50"><tr><th>{t("Date and time")}</th><th>{t("Changed by")}</th><th>{t("Action")}</th><th>{t("Details")}</th></tr></thead>
          <tbody>{events.data?.map(event => <tr key={event.id}>
            <td className="whitespace-nowrap">{dateTime(event.occurred_at)}</td>
            <td><b>{t(event.actor_name)}</b><span className="block text-xs text-slate-400">@{event.actor_username}</span></td>
            <td><span className="badge bg-brand-50 text-brand-700">{t(actionLabels[event.action] ?? event.action)}</span></td>
            <td>{localizedAuditDetails(event, language)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!events.data?.length && <Empty title={t("No activity yet")} text={t("Future medicine, purchased-batch, and sale deletion activity will appear here.")}/>} 
    </section>
  </>;
}
