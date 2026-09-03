import NepaliDateImport from "nepali-date-converter";

import {currentLanguage, translate, type Language} from "../i18n";
import type {AuditEvent} from "../types";

const PHARMACY_TIME_ZONE = "Asia/Kathmandu";
const DEVANAGARI_DIGITS = "०१२३४५६७८९";
// The package ships ESM and CommonJS builds. Normalize both shapes so browser,
// production bundling, and server-side verification all use the same class.
const NepaliDate = typeof NepaliDateImport === "function"
  ? NepaliDateImport
  : (NepaliDateImport as unknown as {default: typeof NepaliDateImport}).default;

const pharmacyDatePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: PHARMACY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function pharmacyDateParts(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return {year, month, day};
  }
  const parts = Object.fromEntries(
    pharmacyDatePartsFormatter
      .formatToParts(new Date(value))
      .map(part => [part.type, part.value]),
  );
  return {year: Number(parts.year), month: Number(parts.month), day: Number(parts.day)};
}

function nepaliCalendarDate(value: string) {
  const {year, month, day} = pharmacyDateParts(value);
  // Noon in the browser's local zone avoids an accidental day shift during AD → BS conversion.
  const adDate = new Date(year, month - 1, day, 12, 0, 0);
  return NepaliDate.fromAD(adDate).format("DD MMMM YYYY", "np");
}

function nepaliGregorianFallback(value: string, withTime: boolean) {
  return new Intl.DateTimeFormat("ne-NP", {
    dateStyle: "medium",
    ...(withTime ? {timeStyle: "medium" as const} : {}),
    timeZone: PHARMACY_TIME_ZONE,
  }).format(new Date(value));
}

export function localizedDate(value: string, language: Language = currentLanguage()) {
  if (language === "en") {
    return new Intl.DateTimeFormat("en-NP", {
      dateStyle: "medium",
      timeZone: PHARMACY_TIME_ZONE,
    }).format(new Date(value));
  }
  try {
    return `वि.सं. ${nepaliCalendarDate(value)}`;
  } catch {
    return nepaliGregorianFallback(value, false);
  }
}

export function localizedDateTime(value: string, language: Language = currentLanguage()) {
  if (language === "en") {
    const formatted = new Intl.DateTimeFormat("en-NP", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: PHARMACY_TIME_ZONE,
    }).format(new Date(value));
    return `${formatted} NPT`;
  }
  try {
    const time = new Intl.DateTimeFormat("ne-NP", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZone: PHARMACY_TIME_ZONE,
    }).format(new Date(value));
    return `वि.सं. ${nepaliCalendarDate(value)} · ${time} · नेपाली समय`;
  } catch {
    return `${nepaliGregorianFallback(value, true)} · नेपाली समय`;
  }
}

function nepaliDigits(value: string) {
  return value.replace(/\d/g, digit => DEVANAGARI_DIGITS[Number(digit)]);
}

function localizedName(value: string, language: Language) {
  if (value === "unknown medicine" || value === "Unknown client") {
    return translate(value, language);
  }
  return value;
}

interface AuditDetailPattern {
  action: string;
  expression: RegExp;
  key: string;
  values: (match: RegExpMatchArray, language: Language) => Record<string, string>;
}

const auditDetailPatterns: AuditDetailPattern[] = [
  {
    action: "medicine.created",
    expression: /^Created medicine (.+) \((.+)\)$/,
    key: "Created medicine {medicine} ({code})",
    values: match => ({medicine: match[1], code: match[2]}),
  },
  {
    action: "medicine.updated",
    expression: /^Updated medicine (.+) \((.+)\)$/,
    key: "Updated medicine {medicine} ({code})",
    values: match => ({medicine: match[1], code: match[2]}),
  },
  {
    action: "medicine.deleted",
    expression: /^Deleted medicine (.+) \((.+)\)$/,
    key: "Deleted medicine {medicine} ({code})",
    values: match => ({medicine: match[1], code: match[2]}),
  },
  {
    action: "batch.purchased",
    expression: /^Added batch (.+) for (.+): (\d+) units from (.+)$/,
    key: "Added batch {batch} for {medicine}: {quantity} units from {supplier}",
    values: match => ({
      batch: match[1], medicine: match[2], quantity: nepaliDigits(match[3]), supplier: match[4],
    }),
  },
  {
    action: "batch.updated",
    expression: /^Updated batch (.+) for (.+); stock set to (\d+)$/,
    key: "Updated batch {batch} for {medicine}; stock set to {quantity}",
    values: match => ({batch: match[1], medicine: match[2], quantity: nepaliDigits(match[3])}),
  },
  {
    action: "batch.deleted",
    expression: /^Deleted unsold batch (.+) for (.+)$/,
    key: "Deleted unsold batch {batch} for {medicine}",
    values: (match, language) => ({batch: match[1], medicine: localizedName(match[2], language)}),
  },
  {
    action: "sale.line_deleted",
    expression: /^Removed (\d+) of (.+), batch (.+), from (.+) for (.+); restored stock; discount amount ([-\d.]+) to ([-\d.]+); sale total ([-\d.]+) to ([-\d.]+); profit ([-\d.]+) to ([-\d.]+)$/,
    key: "Removed {quantity} of {medicine}, batch {batch}, from {sale} for {client}; restored stock; discount amount {previousDiscount} to {discount}; sale total {previousTotal} to {total}; profit {previousProfit} to {profit}",
    values: (match, language) => ({
      quantity: nepaliDigits(match[1]),
      medicine: match[2],
      batch: match[3],
      sale: match[4],
      client: localizedName(match[5], language),
      previousDiscount: nepaliDigits(match[6]),
      discount: nepaliDigits(match[7]),
      previousTotal: nepaliDigits(match[8]),
      total: nepaliDigits(match[9]),
      previousProfit: nepaliDigits(match[10]),
      profit: nepaliDigits(match[11]),
    }),
  },
  {
    action: "sale.line_quantity_removed",
    expression: /^Removed (\d+) of (.+), batch (.+), from (.+) for (.+); restored stock; discount amount ([-\d.]+) to ([-\d.]+); sale total ([-\d.]+) to ([-\d.]+); profit ([-\d.]+) to ([-\d.]+)$/,
    key: "Removed {quantity} of {medicine}, batch {batch}, from {sale} for {client}; restored stock; discount amount {previousDiscount} to {discount}; sale total {previousTotal} to {total}; profit {previousProfit} to {profit}",
    values: (match, language) => ({
      quantity: nepaliDigits(match[1]),
      medicine: match[2],
      batch: match[3],
      sale: match[4],
      client: localizedName(match[5], language),
      previousDiscount: nepaliDigits(match[6]),
      discount: nepaliDigits(match[7]),
      previousTotal: nepaliDigits(match[8]),
      total: nepaliDigits(match[9]),
      previousProfit: nepaliDigits(match[10]),
      profit: nepaliDigits(match[11]),
    }),
  },
  {
    action: "sale.deleted",
    expression: /^Deleted (.+) for (.+); total ([-\d.]+); restored (\d+) sold items to their batches$/,
    key: "Deleted {sale} for {client}; total {total}; restored {quantity} sold items to their batches",
    values: (match, language) => ({
      sale: match[1],
      client: localizedName(match[2], language),
      total: nepaliDigits(match[3]),
      quantity: nepaliDigits(match[4]),
    }),
  },
];

export function localizedAuditDetails(event: AuditEvent, language: Language) {
  if (!event.details) return translate("No details recorded", language);
  if (language === "en") return event.details;
  const pattern = auditDetailPatterns.find(candidate => candidate.action === event.action);
  const match = pattern?.expression.exec(event.details);
  if (!pattern || !match) return translate("Activity details could not be translated.", language);
  return translate(pattern.key, language, pattern.values(match, language));
}
