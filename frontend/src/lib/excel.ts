import writeXlsxFile, { type Cell, type Columns, type SheetData } from "write-excel-file";

import { translate, type Language } from "../i18n";
import {localizedDate, localizedDateTime} from "./localization";
import type { InventoryRow, Sale } from "../types";

const BRAND = "#0F766E";
const SLATE = "#475569";
const MONEY_FORMAT = '"NPR" #,##0.00';
const DATE_FORMAT = "yyyy-mm-dd";
const DATE_TIME_FORMAT = "yyyy-mm-dd hh:mm:ss";
const EXCEL_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const REPORT_BORDER = "#CBD5E1";
const reportBoxStyle = {
  borderColor: REPORT_BORDER,
  borderStyle: "thin" as const,
  alignVertical: "center" as const,
  height: 28,
};

const titleCell = (value: string): Cell => ({
  type: String,
  value,
  fontSize: 18,
  fontWeight: "bold",
  color: BRAND,
});

const labelCell = (value: string): Cell => ({
  type: String,
  value,
  fontWeight: "bold",
  color: SLATE,
});

const headerCell = (value: string): Cell => ({
  type: String,
  value,
  fontWeight: "bold",
  color: "#FFFFFF",
  backgroundColor: BRAND,
  align: "center",
  alignVertical: "center",
  wrap: true,
  height: 34,
});

const textCell = (value: string | null | undefined): Cell => ({
  type: String,
  value: value || "—",
  alignVertical: "top",
  wrap: true,
});
const excelText = (language: Language, key: string, values?: Record<string, string | number>) =>
  translate(key, language, values);
const localizedValue = (language: Language, value: string) =>
  language === "ne" ? translate(value, language) : value;

const integerCell = (value: number): Cell => ({type: Number, value, format: "#,##0"});
const moneyCell = (value: string | number | null, language: Language = "en"): Cell => value === null
  ? textCell(excelText(language, "Not recorded"))
  : {type: Number, value: Number(value), format: MONEY_FORMAT};
const pharmacyDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kathmandu",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const excelDate = (value: string, withTime: boolean) => {
  if (!withTime || value.length === 10) {
    const [year, month, day] = value.slice(0, 10).split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }
  const parts = Object.fromEntries(
    pharmacyDateTimeFormatter.formatToParts(new Date(value)).map(part => [part.type, part.value]),
  );
  return new Date(Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  ));
};
const dateCell = (value: string, withTime = false): Cell => ({
  type: Date,
  value: excelDate(value, withTime),
  format: withTime ? DATE_TIME_FORMAT : DATE_FORMAT,
});
const localizedDateCell = (value: string, withTime: boolean, language: Language): Cell =>
  language === "ne"
    ? textCell(withTime ? localizedDateTime(value, language) : localizedDate(value, language))
    : dateCell(value, withTime);
const formulaCell = (value: string, format?: string): Cell => ({
  type: "Formula",
  value,
  format,
  fontWeight: "bold",
});
const reportTitleCell = (value: string, span: number): Cell => ({
  type: String,
  value,
  span,
  fontSize: 18,
  fontWeight: "bold",
  color: "#FFFFFF",
  backgroundColor: BRAND,
  alignVertical: "center",
  height: 38,
});
const saleSectionCell = (value: string, span: number): Cell => ({
  type: String,
  value,
  span,
  fontSize: 14,
  fontWeight: "bold",
  color: BRAND,
  backgroundColor: "#ECFDF5",
  alignVertical: "center",
  height: 32,
});
const reportLabelCell = (value: string): Cell => ({
  type: String,
  value,
  ...reportBoxStyle,
  fontWeight: "bold",
  color: SLATE,
  backgroundColor: "#E2E8F0",
  wrap: true,
});
const reportTextCell = (value: string | null | undefined, span?: number): Cell => ({
  type: String,
  value: value || "—",
  ...reportBoxStyle,
  backgroundColor: "#FFFFFF",
  wrap: true,
  span,
});
const reportDateCell = (value: string, span: number | undefined, language: Language): Cell =>
  language === "ne"
    ? reportTextCell(localizedDateTime(value, language), span)
    : {
        type: Date,
        value: excelDate(value, true),
        format: DATE_TIME_FORMAT,
        ...reportBoxStyle,
        backgroundColor: "#FFFFFF",
        span,
      };
const reportIntegerCell = (value: number, span?: number): Cell => ({
  type: Number,
  value,
  format: "#,##0",
  ...reportBoxStyle,
  backgroundColor: "#FFFFFF",
  span,
});
const reportMoneyCell = (value: string | number | null, span?: number, language: Language = "en"): Cell => value === null
  ? reportTextCell(excelText(language, "Not recorded"), span)
  : {
      type: Number,
      value: Number(value),
      format: MONEY_FORMAT,
      ...reportBoxStyle,
      backgroundColor: "#FFFFFF",
      span,
    };
const profitCell = (value: string | number | null, span?: number, language: Language = "en"): Cell => value === null
  ? reportTextCell(excelText(language, "Not recorded"), span)
  : {
      type: Number,
      value: Number(value),
      format: MONEY_FORMAT,
      ...reportBoxStyle,
      backgroundColor: "#FFFFFF",
      fontWeight: "bold",
      color: Number(value) < 0 ? "#DC2626" : "#047857",
      span,
    };

type WritableFileHandle = {
  createWritable(): Promise<{
    write(data: Blob): Promise<void>;
    close(): Promise<void>;
  }>;
};

type SavePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<WritableFileHandle>;
};

async function createAndSaveWorkbook(
  fileName: string,
  createBlob: () => Promise<Blob>,
  language: Language,
): Promise<boolean> {
  const picker = (window as SavePickerWindow).showSaveFilePicker;
  let handle: WritableFileHandle | undefined;
  if (picker) {
    try {
      handle = await picker({
        suggestedName: fileName,
        types: [{
          description: excelText(language, "Excel workbook"),
          accept: {[EXCEL_MIME]: [".xlsx"]},
        }],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return false;
      throw error;
    }
  }

  const blob = await createBlob();
  if (handle) {
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
  return true;
}

const overviewColumns: Columns = [{width: 28}, {width: 24}];

export async function exportBoughtListExcel(
  listNumber: number,
  rows: InventoryRow[],
  language: Language = "en",
): Promise<boolean> {
  const t = (key: string, values?: Record<string, string | number>) =>
    excelText(language, key, values);
  const purchasedSheet = t("Purchased Batches");
  const overviewSheet = t("Overview");
  const lastRow = rows.length + 1;
  const overview: SheetData = [
    [titleCell(t("Arogya Pharmacy — Medicine Bought List {number}", {number: listNumber}))],
    [],
    [labelCell(t("List number")), integerCell(listNumber)],
    [labelCell(t("Purchase records")), formulaCell(`COUNTA('${purchasedSheet}'!A2:A${lastRow})`, "#,##0")],
    [labelCell(t("Total purchase cost")), formulaCell(`SUM('${purchasedSheet}'!N2:N${lastRow})`, MONEY_FORMAT)],
    [labelCell(t("Total purchased quantity")), formulaCell(`SUM('${purchasedSheet}'!M2:M${lastRow})`, "#,##0")],
    [labelCell(t("Total remaining quantity")), formulaCell(`SUM('${purchasedSheet}'!O2:O${lastRow})`, "#,##0")],
    [labelCell(t("Generated at (NPT)")), localizedDateCell(new Date().toISOString(), true, language)],
  ];
  const headers = [
    "Record #", "Purchased Date & Time (NPT)", "Medicine Code", "Medicine Name", "Brand", "Strength",
    "Base Unit", "Batch Number", "Expiry Date", "Supplier", "Purchase Location",
    "Unit Cost (NPR)", "Purchased Quantity", "Purchase Total (NPR)", "Remaining Quantity",
    "Stock Status", "Cold Chain", "Selling Price (NPR)",
  ];
  const purchasedBatches: SheetData = [
    headers.map(header => headerCell(t(header))),
    ...rows.map((row, index) => [
      integerCell(index + 1),
      localizedDateCell(row.purchased_at, true, language),
      textCell(row.medicine_code),
      textCell(row.medicine_name),
      textCell(row.brand_name),
      textCell(row.strength),
      textCell(localizedValue(language, row.base_uom)),
      textCell(row.batch_number),
      localizedDateCell(row.expiry_date, false, language),
      textCell(row.supplier_name),
      textCell(row.purchase_location),
      moneyCell(row.unit_cost, language),
      integerCell(row.purchased_quantity),
      moneyCell(row.purchase_total, language),
      integerCell(row.on_hand_quantity),
      textCell(localizedValue(language, row.disposition)),
      textCell(t(row.cold_chain_required ? "Yes" : "No")),
      moneyCell(row.sale_price, language),
    ]),
  ];
  const dataColumns: Columns = [
    10, 28, 16, 24, 20, 14, 13, 18, 20, 26, 26, 17, 18, 20, 18, 16, 13, 18,
  ].map(width => ({width}));
  const fileName = `medicine-bought-list-${listNumber}.xlsx`;
  return createAndSaveWorkbook(fileName, () => writeXlsxFile(
    [purchasedBatches, overview],
    {
      sheets: [purchasedSheet, overviewSheet],
      columns: [dataColumns, overviewColumns],
      fontFamily: "Arial",
      fontSize: 11,
      orientation: "landscape",
      stickyRowsCount: 1,
      showGridLines: false,
    },
  ), language);
}

export async function exportSalesListExcel(
  listNumber: number,
  sales: Sale[],
  language: Language = "en",
): Promise<boolean> {
  const t = (key: string, values?: Record<string, string | number>) =>
    excelText(language, key, values);
  const recordsSheet = t("Sales Records");
  const salesTableSheet = t("Sales Table");
  const itemsSheet = t("Sale Items");
  const overviewSheet = t("Overview");
  const lastSaleRow = sales.length + 1;
  const overview: SheetData = [
    [titleCell(t("Arogya Pharmacy — Medicine Sales List {number}", {number: listNumber}))],
    [],
    [labelCell(t("List number")), integerCell(listNumber)],
    [labelCell(t("Sale records")), formulaCell(`COUNTA('${salesTableSheet}'!A2:A${lastSaleRow})`, "#,##0")],
    [labelCell(t("Total sales")), formulaCell(`SUM('${salesTableSheet}'!J2:J${lastSaleRow})`, MONEY_FORMAT)],
    [labelCell(t("Total discounts")), formulaCell(`SUM('${salesTableSheet}'!I2:I${lastSaleRow})`, MONEY_FORMAT)],
    [labelCell(t("Total cost")), formulaCell(`SUM('${salesTableSheet}'!K2:K${lastSaleRow})`, MONEY_FORMAT)],
    [labelCell(t("Total profit")), formulaCell(`SUM('${salesTableSheet}'!L2:L${lastSaleRow})`, MONEY_FORMAT)],
    [labelCell(t("Generated at (NPT)")), localizedDateCell(new Date().toISOString(), true, language)],
  ];
  const salesRecords: SheetData = [
    [reportTitleCell(t("Arogya Pharmacy — Medicine Sales List {number}", {number: listNumber}), 7), null, null, null, null, null, null],
    [
      reportLabelCell(t("List number")), reportIntegerCell(listNumber),
      reportLabelCell(t("Sales in this list")), reportIntegerCell(sales.length),
      reportLabelCell(t("Generated at (NPT)")), reportDateCell(new Date().toISOString(), 2, language), null,
    ],
    [],
  ];
  sales.forEach((sale, saleIndex) => {
    salesRecords.push(
      [
        saleSectionCell(t("Sale {number} — {customer}", {number: saleIndex + 1, customer: sale.customer?.customer_name || t("Walk-in customer")}), 7),
        null, null, null, null, null, null,
      ],
      [
        reportLabelCell(t("Sale total")), reportMoneyCell(sale.total_amount, 3, language), null, null,
        reportLabelCell(t("Profit")), profitCell(sale.profit_amount, 2, language), null,
      ],
      [
        reportLabelCell(t("Sale number")), reportTextCell(sale.sale_number, 3), null, null,
        reportLabelCell(t("Sold at (NPT)")), reportDateCell(sale.sold_at, 2, language), null,
      ],
      [
        reportLabelCell(t("Client name")), reportTextCell(sale.customer?.customer_name, 3), null, null,
        reportLabelCell(t("Phone")), reportTextCell(sale.customer?.phone_number, 2), null,
      ],
      [
        reportLabelCell(t("Address")), reportTextCell(sale.customer?.address, 3), null, null,
        reportLabelCell(t("Payment")), reportTextCell(localizedValue(language, sale.payment_method), 2), null,
      ],
      [
        reportLabelCell(t("Completed by")), reportTextCell(sale.pharmacist_name, 6),
        null, null, null, null, null,
      ],
      [
        {...headerCell(t("Medicine")), span: 2}, null,
        headerCell(t("Batch Number")), headerCell(t("Quantity")), headerCell(t("Base Unit")),
        headerCell(t("Unit Price (NPR)")), headerCell(t("Line Total (NPR)")),
      ],
      ...sale.lines.map(line => [
        reportTextCell(line.medicine_name, 2), null,
        reportTextCell(line.batch_number), reportIntegerCell(line.quantity), reportTextCell(localizedValue(language, line.base_uom)),
        reportMoneyCell(line.unit_price, undefined, language), reportMoneyCell(line.line_total, undefined, language),
      ]),
      [
        reportLabelCell(t("Subtotal")), reportMoneyCell(sale.subtotal_amount, 3, language), null, null,
        reportLabelCell(t("Discount amount")), reportMoneyCell(sale.discount_amount, 2, language), null,
      ],
      [
        reportLabelCell(t("Final sale total")), reportMoneyCell(sale.total_amount, 3, language), null, null,
        reportLabelCell(t("Cost")), reportMoneyCell(sale.cost_amount, 2, language), null,
      ],
      [
        reportLabelCell(t("Profit")), profitCell(sale.profit_amount, 6, language), null, null,
        null, null, null,
      ],
      [],
    );
  });
  const saleHeaders = [
    "Record #", "Sale Code", "Sold Date & Time (NPT)", "Client Name", "Phone Number", "Address",
    "Payment Method", "Subtotal (NPR)", "Discount Amount (NPR)",
    "Final Total (NPR)", "Cost (NPR)", "Profit (NPR)", "Completed By",
  ];
  const saleRows: SheetData = [
    saleHeaders.map(header => headerCell(t(header))),
    ...sales.map((sale, index) => [
      integerCell(index + 1),
      textCell(sale.sale_number),
      localizedDateCell(sale.sold_at, true, language),
      textCell(sale.customer?.customer_name),
      textCell(sale.customer?.phone_number),
      textCell(sale.customer?.address),
      textCell(localizedValue(language, sale.payment_method)),
      moneyCell(sale.subtotal_amount, language),
      moneyCell(sale.discount_amount, language),
      moneyCell(sale.total_amount, language),
      moneyCell(sale.cost_amount, language),
      moneyCell(sale.profit_amount, language),
      textCell(sale.pharmacist_name),
    ]),
  ];
  const itemHeaders = [
    "Item #", "Sale Code", "Sold Date & Time (NPT)", "Client Name", "Phone Number", "Address",
    "Payment Method", "Medicine", "Batch Number", "Base Unit", "Quantity",
    "Unit Selling Price (NPR)", "Gross Line Total (NPR)", "Sale Subtotal (NPR)",
    "Discount Amount (NPR)", "Final Sale Total (NPR)",
    "Sale Cost (NPR)", "Sale Profit (NPR)", "Completed By",
  ];
  let itemNumber = 0;
  const itemRows: SheetData = [
    itemHeaders.map(header => headerCell(t(header))),
    ...sales.flatMap(sale => sale.lines.map(line => {
      itemNumber += 1;
      return [
        integerCell(itemNumber),
        textCell(sale.sale_number),
        localizedDateCell(sale.sold_at, true, language),
        textCell(sale.customer?.customer_name),
        textCell(sale.customer?.phone_number),
        textCell(sale.customer?.address),
        textCell(localizedValue(language, sale.payment_method)),
        textCell(line.medicine_name),
        textCell(line.batch_number),
        textCell(localizedValue(language, line.base_uom)),
        integerCell(line.quantity),
        moneyCell(line.unit_price, language),
        moneyCell(line.line_total, language),
        moneyCell(sale.subtotal_amount, language),
        moneyCell(sale.discount_amount, language),
        moneyCell(sale.total_amount, language),
        moneyCell(sale.cost_amount, language),
        moneyCell(sale.profit_amount, language),
        textCell(sale.pharmacist_name),
      ];
    })),
  ];
  const salesColumns: Columns = [
    10, 28, 28, 24, 18, 28, 16, 18, 20, 18, 16, 16, 22,
  ].map(width => ({width}));
  const itemColumns: Columns = [
    10, 28, 28, 24, 18, 28, 16, 24, 18, 14, 12, 22, 22, 20, 22, 22, 18, 18, 22,
  ]
    .map(width => ({width}));
  const reportColumns: Columns = [16, 13, 12, 10, 13, 12, 14]
    .map(width => ({width}));
  const fileName = `medicine-sales-list-${listNumber}.xlsx`;
  return createAndSaveWorkbook(fileName, () => writeXlsxFile(
    [salesRecords, saleRows, itemRows, overview],
    {
      sheets: [recordsSheet, salesTableSheet, itemsSheet, overviewSheet],
      columns: [reportColumns, salesColumns, itemColumns, overviewColumns],
      fontFamily: "Arial",
      fontSize: 11,
      orientation: "landscape",
      stickyRowsCount: 1,
      showGridLines: false,
    },
  ), language);
}
