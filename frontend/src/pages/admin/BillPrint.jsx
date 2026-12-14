/* The file intentionally exports the shared bill data/print helpers as well as the small button. */
/* eslint-disable react-refresh/only-export-components */
import React from "react";

const money = (value) => Number.isFinite(Number(value))
  ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value))
  : "Not available";

const number = (value) => Number.isFinite(Number(value)) ? Number(value) : null;

const snapshotFor = (item) => item?.billingSnapshot || item?.billing || item?.invoiceSnapshot || null;

const itemDetails = (item) => {
  const snapshot = snapshotFor(item);
  const quantity = number(item?.quantity) || 0;
  const rate = number(snapshot?.sellingRate ?? snapshot?.rate ?? item?.price);
  const amount = rate === null ? null : rate * quantity;
  const taxableValue = number(snapshot?.taxableValue);
  const cgst = number(snapshot?.cgst);
  const sgst = number(snapshot?.sgst);
  const gstAmount = number(snapshot?.gstAmount ?? snapshot?.taxAmount);
  const hasTaxSnapshot = Boolean(snapshot && (
    snapshot.gstRate !== undefined || snapshot.gstPercentage !== undefined ||
    snapshot.cgst !== undefined || snapshot.sgst !== undefined || snapshot.taxableValue !== undefined
  ));

  return {
    name: item?.name || "Unnamed product",
    hsn: snapshot?.hsn || snapshot?.hsnCode || null,
    mrp: number(snapshot?.mrp),
    discount: number(snapshot?.discount ?? snapshot?.discountAmount ?? snapshot?.discountPercent),
    rate,
    quantity,
    amount,
    gstRate: number(snapshot?.gstRate ?? snapshot?.gstPercentage),
    taxableValue,
    cgst,
    sgst,
    gstAmount,
    hasTaxSnapshot,
  };
};

const customerName = (order) => [order?.shipping?.firstName, order?.shipping?.lastName]
  .filter(Boolean).join(" ") || [order?.user?.firstName, order?.user?.lastName].filter(Boolean).join(" ") || "Not provided";

const customerPhone = (order) => order?.shipping?.phone || order?.user?.phone || "Not provided";

const orderDate = (order) => order?.createdAt ? new Date(order.createdAt).toLocaleString("en-IN") : "Not available";

const paymentLabel = (order) => `${order?.payment?.method || "Not available"} / ${order?.payment?.status || "pending"}`;

const isPaid = (order) => order?.payment?.status === "paid";
const isCancelled = (order) => String(order?.status || "").toLowerCase() === "cancelled";

export const eligiblePaidOrders = (orders) => orders.filter(order => isPaid(order) && !isCancelled(order));

const rowsFor = (orders = [], selectedItem) => (orders || []).flatMap(order => {
  const items = selectedItem ? [selectedItem] : (order.items || []);
  return items.map(item => ({ order, item, details: itemDetails(item) }));
});

const billModel = ({ orders = [], selectedItem, title, kind } = {}) => {
  const rows = rowsFor(orders, selectedItem);
  const total = rows.reduce((sum, row) => sum + (row.details.amount || 0), 0);
  const hasAnyTaxSnapshot = rows.some(row => row.details.hasTaxSnapshot);
  const taxable = rows.reduce((sum, row) => sum + (row.details.taxableValue || 0), 0);
  const cgst = rows.reduce((sum, row) => sum + (row.details.cgst || 0), 0);
  const sgst = rows.reduce((sum, row) => sum + (row.details.sgst || 0), 0);
  const gst = rows.reduce((sum, row) => sum + (row.details.gstAmount || 0), 0);
  const taxableKnown = rows.length > 0 && rows.every(row => row.details.taxableValue !== null);
  const cgstKnown = rows.length > 0 && rows.every(row => row.details.cgst !== null);
  const sgstKnown = rows.length > 0 && rows.every(row => row.details.sgst !== null);
  const gstKnown = rows.length > 0 && rows.every(row => row.details.gstAmount !== null);
  const firstOrder = orders[0];
  return {
    title,
    kind,
    rows,
    total,
    hasAnyTaxSnapshot,
    taxable,
    cgst,
    sgst,
    gst,
    taxableKnown,
    cgstKnown,
    sgstKnown,
    gstKnown,
    customer: customerName(firstOrder),
    phone: customerPhone(firstOrder),
    business: "Aroun Stores",
  };
};

const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

export const renderBillHtml = (model = {}) => {
  const printable = {
    title: "Aroun Stores Bill",
    business: "Aroun Stores",
    customer: "Not available",
    phone: "Not available",
    kind: "order",
    total: 0,
    rows: [],
    hasAnyTaxSnapshot: false,
    taxableKnown: false,
    cgstKnown: false,
    sgstKnown: false,
    gstKnown: false,
    ...model,
  };
  printable.rows = Array.isArray(model.rows) ? model.rows : [];
  const rows = printable.rows.map(({ order, details }) => `
    <tr>
      <td>${escapeHtml(details.name)}<small>Order #${escapeHtml(order?._id)}<br>${escapeHtml(orderDate(order))}<br>Payment: ${escapeHtml(paymentLabel(order))}</small></td>
      <td>${escapeHtml(details.hsn || "Not available")}</td>
      <td>${details.mrp === null ? "Not available" : escapeHtml(money(details.mrp))}</td>
      <td>${details.discount === null ? "Not available" : escapeHtml(details.discount)}</td>
      <td>${escapeHtml(money(details.rate))}</td>
      <td>${details.gstRate === null ? "Not available" : escapeHtml(`${details.gstRate}%`)}</td>
      <td>${escapeHtml(details.quantity)}</td>
      <td>${escapeHtml(money(details.amount))}</td>
    </tr>`).join("");
  const tax = printable.hasAnyTaxSnapshot ? `
    <div class="tax-grid"><span>Taxable value</span><b>${printable.taxableKnown ? escapeHtml(money(printable.taxable)) : "Not available"}</b>
    <span>CGST</span><b>${printable.cgstKnown ? escapeHtml(money(printable.cgst)) : "Not available"}</b>
    <span>SGST</span><b>${printable.sgstKnown ? escapeHtml(money(printable.sgst)) : "Not available"}</b>
    <span>Total GST</span><b>${printable.gstKnown ? escapeHtml(money(printable.gst)) : "Not available"}</b></div>` :
    `<p class="notice">GST/HSN billing snapshot is not available for these historical items. No tax values have been invented.</p>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(printable.title)}</title>
    <style>
      @page { size: A4; margin: 12mm; }
      * { box-sizing: border-box; } body { font-family: Arial, sans-serif; color: #111; margin: 0; font-size: 12px; }
      .bill { max-width: 780px; margin: auto; } header { text-align: center; border-bottom: 2px solid #111; padding-bottom: 10px; }
      h1 { margin: 0 0 4px; font-size: 24px; } h2 { margin: 12px 0 4px; font-size: 15px; }
      .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 20px; margin: 12px 0; }
      table { width: 100%; border-collapse: collapse; margin-top: 10px; } th, td { border: 1px solid #444; padding: 6px; text-align: left; vertical-align: top; }
      th { background: #f1f1f1; } td:nth-child(n+3), th:nth-child(n+3) { text-align: right; } small { display: block; color: #555; margin-top: 3px; }
      .totals { margin: 12px 0 0 auto; width: 280px; display: grid; grid-template-columns: 1fr auto; gap: 5px; }
      .tax-grid { margin-top: 12px; border-top: 1px solid #444; padding-top: 8px; display: grid; grid-template-columns: 1fr auto; gap: 5px; width: 300px; margin-left: auto; }
      .notice { border: 1px solid #b45309; background: #fff7ed; padding: 8px; margin-top: 12px; }
      footer { margin-top: 28px; border-top: 1px solid #444; padding-top: 8px; text-align: center; }
      .copy { font-weight: bold; text-transform: uppercase; } @media print { .no-print { display: none; } }
    </style></head><body><main class="bill">
      <header><h1>${escapeHtml(printable.business)}</h1><div class="copy">${escapeHtml(printable.title)}</div><div>Business details not configured in the order system</div></header>
      <section class="meta"><div><b>Customer:</b> ${escapeHtml(printable.customer)}</div><div><b>Mobile:</b> ${escapeHtml(printable.phone)}</div>
      <div><b>Original order reference:</b> ${escapeHtml(printable.rows[0]?.order?._id || "Not available")}</div>
      <div><b>Payment:</b> ${escapeHtml(printable.kind === "customer" ? "See each original order reference below" : (printable.rows[0] ? paymentLabel(printable.rows[0].order) : "Not available"))}</div></section>
      <table><thead><tr><th>Product</th><th>HSN</th><th>MRP</th><th>Discount</th><th>Rate</th><th>GST %</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${rows || '<tr><td colspan="8">No eligible items</td></tr>'}</tbody></table>
      ${tax}<div class="totals"><span>Total amount</span><b>${escapeHtml(money(printable.total))}</b></div>
      <footer>Payment status and invoice references remain those of the original order. This printout does not create a new bill number or payment.<br>Contact and QR details are not configured in the current system.</footer>
    </main></body></html>`;
};

export const openBillPrint = (model) => {
  const popup = window.open("", "_blank", "popup,width=900,height=800");
  if (!popup) {
    window.alert("The bill preview was blocked. Please allow pop-ups for this site and try again.");
    return false;
  }

  try {
    popup.document.open();
    popup.document.write(renderBillHtml(model));
    popup.document.close();
  } catch (error) {
    console.error("Unable to render bill preview", error);
    popup.close();
    return false;
  }

  let printed = false;
  const printWhenReady = async () => {
    if (printed || popup.closed) return;
    printed = true;
    if (popup.document.fonts?.ready) await popup.document.fonts.ready;
    window.setTimeout(() => {
      if (!popup.closed) {
        popup.focus();
        popup.print();
      }
    }, 100);
  };

  popup.addEventListener("load", printWhenReady, { once: true });
  window.setTimeout(printWhenReady, 250);
  return true;
};

export default function BillPrint({ model }) {
  return <button type="button" onClick={() => openBillPrint(model)}>Print Bill</button>;
}

export { billModel, customerName, customerPhone, orderDate, isPaid, isCancelled };
