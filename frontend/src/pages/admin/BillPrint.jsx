/* Shared bill model and print renderer for Admin Orders. */
/* eslint-disable react-refresh/only-export-components */
import React from "react";
import productApi from "../../../api/productApi";
import logoUrl from "../../assets/newlogo.png";

const BUSINESS = {
  name: "Aroun Stores",
  type: "Wholesale | Retail",
  address: "48, Main Road, Pudupet, Puducherry-605008",
  gstin: "34ACLFA4769R1ZJ",
  fssai: "13524001000202",
  contact: "9894569813",
  ordersContact: "8438432000",
};
const PAYMENT_QR_PATH = "/images/aroun-stores-upi-qr.webp";

const money = (value) => Number.isFinite(Number(value))
  ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(Number(value))
  : "Not available";
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : null;
const text = (value) => value === undefined || value === null || value === "" ? "Not available" : String(value);
const snapshotFor = (item) => item?.billingSnapshot || item?.billing || item?.invoiceSnapshot || null;
const productIdFor = (item) => {
  const product = item?.product;
  if (product && typeof product === "object") return product._id || product.id || null;
  return product || item?.productId || item?.product_id || null;
};
const isProductId = (value) => /^[a-f\d]{24}$/i.test(String(value || ""));

const itemDetails = (item, productRecord = null) => {
  const snapshot = snapshotFor(item);
  const product = item?.product && typeof item.product === "object" ? item.product : productRecord;
  const quantity = number(item?.quantity) || 0;
  const rate = number(snapshot?.sellingRate ?? snapshot?.rate ?? item?.price);
  const amount = rate === null ? null : rate * quantity;
  const mrp = number(snapshot?.mrp ?? product?.mrp);
  const discount = number(snapshot?.discountPercent ?? snapshot?.discount ?? product?.discount);
  const taxableValue = number(snapshot?.taxableValue);
  const cgst = number(snapshot?.cgst);
  const sgst = number(snapshot?.sgst);
  const gstAmount = number(snapshot?.gstAmount ?? snapshot?.taxAmount);
  const gstRate = number(snapshot?.gstRate ?? snapshot?.gstPercentage);
  const savings = number(snapshot?.savings ?? snapshot?.savingAmount);
  return {
    name: item?.name || product?.title || product?.name || "Unnamed product",
    hsn: snapshot?.hsn || snapshot?.hsnCode || null,
    mrp, discount, rate, quantity, amount, gstRate, taxableValue, cgst, sgst, gstAmount, savings,
    hasTaxSnapshot: Boolean(snapshot && (snapshot.gstRate !== undefined || snapshot.gstPercentage !== undefined || snapshot.cgst !== undefined || snapshot.sgst !== undefined || snapshot.taxableValue !== undefined)),
  };
};

export const customerName = (order) => [order?.shipping?.firstName, order?.shipping?.lastName]
  .filter(Boolean).join(" ") || [order?.user?.firstName, order?.user?.lastName].filter(Boolean).join(" ") || "Not provided";
export const customerPhone = (order) => order?.shipping?.phone || order?.user?.phone || "Not available";
export const orderDate = (order) => order?.createdAt ? new Date(order.createdAt).toLocaleString("en-IN") : "Not available";
export const isPaid = (order) => order?.payment?.status === "paid";
export const isCancelled = (order) => String(order?.status || "").toLowerCase() === "cancelled";
export const eligiblePaidOrders = (orders = []) => orders.filter(order => isPaid(order) && !isCancelled(order));

const paymentLabel = (order) => {
  const method = String(order?.payment?.method || "").toLowerCase();
  if (method === "cod" || method === "cash") return "CASH";
  if (method === "razorpay") return "RAZORPAY";
  if (method === "upi") return "UPI";
  if (method === "card") return "CARD";
  return method ? method.toUpperCase() : "Not available";
};
const rowsFor = (orders = [], selectedItem, productRecords = {}) => (orders || []).flatMap(order => {
  const items = selectedItem ? [selectedItem] : (order.items || []);
  return items.map(item => ({ order, details: itemDetails(item, productRecords[String(productIdFor(item))]) }));
});

export const billModel = ({ orders = [], selectedItem, title, kind, productRecords = {} } = {}) => {
  const rows = rowsFor(orders, selectedItem, productRecords);
  const lineTotal = rows.reduce((sum, row) => sum + (row.details.amount || 0), 0);
  const storedOrderTotal = !selectedItem && orders.length === 1 ? number(orders[0]?.totalPrice) : null;
  const consolidatedTotal = !selectedItem && orders.length > 1
    ? orders.reduce((sum, order) => sum + (number(order.totalPrice) || 0), 0)
    : null;
  const firstOrder = orders[0] || {};
  const total = storedOrderTotal ?? consolidatedTotal ?? lineTotal;
  const hasAnyTaxSnapshot = rows.some(row => row.details.hasTaxSnapshot);
  return {
    title: title || "CashBill / COPY BILL",
    kind: kind || "order",
    rows,
    total,
    items: rows.reduce((sum, row) => sum + row.details.quantity, 0),
    taxable: rows.reduce((sum, row) => sum + (row.details.taxableValue || 0), 0),
    cgst: rows.reduce((sum, row) => sum + (row.details.cgst || 0), 0),
    sgst: rows.reduce((sum, row) => sum + (row.details.sgst || 0), 0),
    gst: rows.reduce((sum, row) => sum + (row.details.gstAmount || 0), 0),
    savings: rows.reduce((sum, row) => sum + (row.details.savings || 0), 0),
    taxableKnown: rows.length > 0 && rows.every(row => row.details.taxableValue !== null),
    cgstKnown: rows.length > 0 && rows.every(row => row.details.cgst !== null),
    sgstKnown: rows.length > 0 && rows.every(row => row.details.sgst !== null),
    gstKnown: rows.length > 0 && rows.every(row => row.details.gstAmount !== null),
    savingsKnown: rows.length > 0 && rows.every(row => row.details.savings !== null),
    hasAnyTaxSnapshot,
    customer: customerName(firstOrder),
    phone: customerPhone(firstOrder),
    customerCode: firstOrder.customerCode || firstOrder.shipping?.customerCode || firstOrder.user?.customerCode || null,
    points: firstOrder.customerPoints ?? firstOrder.points ?? firstOrder.user?.points ?? null,
    billReference: firstOrder.billNumber || firstOrder.invoiceNumber || null,
    date: firstOrder.createdAt ? new Date(firstOrder.createdAt).toLocaleDateString("en-IN") : null,
    time: firstOrder.createdAt ? new Date(firstOrder.createdAt).toLocaleTimeString("en-IN") : null,
    counter: firstOrder.counter || firstOrder.counterName || null,
    payment: paymentLabel(firstOrder),
    paymentStatus: firstOrder.payment?.status || null,
    amountReceived: number(firstOrder.payment?.amountReceived ?? firstOrder.amountReceived),
    balance: number(firstOrder.payment?.balance ?? firstOrder.balanceAmount),
    qrUrl: firstOrder.payment?.qrUrl || firstOrder.payment?.qrCode || null,
    business: BUSINESS,
  };
};

const needsProductLookup = (item) => {
  const snapshot = snapshotFor(item);
  const embeddedProduct = item?.product && typeof item.product === "object" ? item.product : null;
  return number(snapshot?.mrp) === null && number(embeddedProduct?.mrp) === null ||
    number(snapshot?.discount ?? snapshot?.discountPercent) === null && number(embeddedProduct?.discount) === null;
};

export const prepareBillModel = async (options = {}) => {
  const orders = options.orders || [];
  const selectedItems = options.selectedItem ? [options.selectedItem] : orders.flatMap(order => order.items || []);
  const productRecords = {};
  const ids = [...new Set(selectedItems
    .filter(needsProductLookup)
    .map(productIdFor)
    .filter(isProductId)
    .map(String))];

  await Promise.all(ids.map(async (id) => {
    try {
      const { data } = await productApi.getById(id);
      if (data) productRecords[id] = data;
    } catch (error) {
      console.warn(`Product ${id} could not be loaded for bill display`, error);
    }
  }));

  return billModel({ ...options, productRecords });
};

const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const display = (value) => escapeHtml(text(value));
const displayMoney = (value) => escapeHtml(money(value));
const dash = (value) => value === null || value === undefined || value === "" ? "&mdash;" : escapeHtml(value);
const dashMoney = (value) => value === null || value === undefined ? "&mdash;" : displayMoney(value);

export const renderBillHtml = (model = {}) => {
  const bill = {
    ...billModel(),
    ...model,
    business: { ...BUSINESS, ...(model.business || {}) },
    rows: Array.isArray(model.rows) ? model.rows : [],
  };
  const rows = bill.rows.map(({ details }) => `
    <tr>
      <td class="product-cell"><b>${display(details.name)}</b><small>HSN: ${dash(details.hsn)} | GST: ${details.gstRate === null ? "&mdash;" : `${display(details.gstRate)}%`}</small></td>
      <td>${dashMoney(details.mrp)}</td>
      <td>${details.discount === null ? "&mdash;" : `${display(details.discount)}%`}</td>
      <td>${dashMoney(details.rate)}</td>
      <td>${dash(details.quantity)}</td>
      <td>${dashMoney(details.amount)}</td>
    </tr>`).join("");
  const taxGroups = new Map();
  bill.rows.forEach(({ details }) => {
    if (!details.hasTaxSnapshot) return;
    const key = details.gstRate === null ? "unknown" : String(details.gstRate);
    const current = taxGroups.get(key) || { rate: details.gstRate, rows: [] };
    current.rows.push(details);
    taxGroups.set(key, current);
  });
  const taxRows = taxGroups.size === 0 ? "<div class=\"tax-empty\">GST data not available for this order</div>" : `
    <div class="tax-grid tax-head"><b>GST %</b><b>Taxable Value</b><b>SGST</b><b>CGST</b><b>Total Amount</b></div>
    ${[...taxGroups.values()].map(group => {
      const known = field => group.rows.every(row => row[field] !== null);
      const total = group.rows.reduce((sum, row) => sum + (row.gstAmount || 0), 0);
      return `<div class="tax-grid tax-values"><span>${group.rate === null ? "&mdash;" : `${display(group.rate)}%`}</span><span>${known("taxableValue") ? displayMoney(group.rows.reduce((sum, row) => sum + row.taxableValue, 0)) : "&mdash;"}</span><span>${known("sgst") ? displayMoney(group.rows.reduce((sum, row) => sum + row.sgst, 0)) : "&mdash;"}</span><span>${known("cgst") ? displayMoney(group.rows.reduce((sum, row) => sum + row.cgst, 0)) : "&mdash;"}</span><b>${known("gstAmount") ? displayMoney(total) : "&mdash;"}</b></div>`;
    }).join("")}`;
  const qr = `<div class="qr-wrap"><div class="qr-label">SCAN TO PAY</div><img class="qr" src="${PAYMENT_QR_PATH}" alt="Aroun Stores UPI QR code"></div>`;
  const title = bill.kind === "product" ? "PRODUCT COPY" : `${bill.payment === "CASH" ? "CASH" : "PAYTM"} BILL`;
  const roundOff = Math.round((Math.round(bill.total) - bill.total) * 100) / 100;
  const netAmount = bill.total + roundOff;

  return `<!doctype html><html><head><meta charset="utf-8"><title></title><style>
    @page { size: 108mm 200mm; margin: 0; }
    html { width: 108mm; min-width: 108mm; margin: 0; padding: 0; } * { box-sizing: border-box; } body { width: 108mm; min-width: 108mm; margin: 0; padding: 0; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; font-size: 11px; font-weight: 500; overflow: visible; }
    .receipt { width: 95mm; max-width: 95mm; height: auto; min-height: 0; max-height: none; overflow: visible; margin: 0 5mm 0 8mm; padding: 4mm 0; }
    .center { text-align: center; } .logo { display: block; width: 54mm; max-height: 20mm; object-fit: contain; margin: 0 auto 1.5mm; }
    .address { line-height: 1.35; font-size: 9.5px; font-family: Georgia, "Times New Roman", serif; }
    .rule { border-top: 1px dashed #000; margin: 2.5mm 0 2mm; } .title { font-size: 15px; font-weight: 800; letter-spacing: .3px; line-height: 1.2; font-family: Georgia, "Times New Roman", serif; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 1.8px 4mm; margin-top: 2mm; line-height: 1.35; font-size: 9.5px; font-family: Georgia, "Times New Roman", serif; } .meta-item { min-width: 0; display: flex; gap: 1mm; } .meta-label { flex: 0 0 auto; font-weight: 800; } .meta-value { min-width: 0; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; margin-top: 2.5mm; table-layout: fixed; font-family: Arial, Helvetica, sans-serif; } th, td { padding: 1.4mm .3mm; border-bottom: 1px dotted #555; vertical-align: top; text-align: right; overflow-wrap: anywhere; }
    th { border-top: 1px solid #000; border-bottom: 1px solid #000; font-size: 8.5px; font-weight: 800; white-space: nowrap; } td { font-size: 10px; font-weight: 600; } th:first-child, td:first-child { width: 46%; text-align: left; } th:nth-child(2) { width: 10%; } th:nth-child(3) { width: 9%; } th:nth-child(4) { width: 13%; } th:nth-child(5) { width: 8%; } th:nth-child(6) { width: 14%; }
    .product-cell { text-align: left; overflow-wrap: anywhere; } .product-cell b { font-size: 10.5px; font-weight: 800; line-height: 1.25; } small { display: block; font-size: 8px; line-height: 1.22; font-weight: 500; overflow-wrap: anywhere; }
    .summary, .tax, .payment { margin-top: 3mm; border-top: 1px solid #000; padding-top: 1.5mm; font-family: Georgia, "Times New Roman", serif; } .summary-row, .payment-row { display: flex; justify-content: space-between; gap: 4mm; line-height: 1.45; font-size: 10px; font-weight: 600; }
    .summary .summary-row + .summary-row { margin-top: .8mm; } .summary-row span:last-child, .payment-row span:last-child { text-align: right; overflow-wrap: anywhere; } .grand { font-size: 10px; border-top: 1px dotted #000; margin-top: 1.8mm; padding-top: 1.2mm; } .net { font-size: 14px; font-weight: 800; border-top: 1px solid #000; margin-top: 1.8mm; padding-top: 1.4mm; } .savings { margin-top: 2.5mm; border-bottom: 1px solid #000; padding: 1.7mm 0; font-weight: 800; font-family: Georgia, "Times New Roman", serif; }
    .tax-grid { display: grid; grid-template-columns: 14% 28% 16% 16% 26%; gap: 0; text-align: right; align-items: baseline; } .tax-grid > * { min-width: 0; overflow-wrap: anywhere; } .tax-grid > :first-child { text-align: left; } .tax-head { margin-top: 1.5mm; padding-bottom: 1mm; border-bottom: 1px solid #000; font-size: 7.5px; font-weight: 800; } .tax-values { padding-top: 1.1mm; font-size: 8px; font-weight: 500; } .tax-empty { margin-top: 1.5mm; font-size: 8px; font-weight: 500; }
    .qr-wrap { width: 30mm; margin: 0; text-align: center; break-inside: avoid; page-break-inside: avoid; } .qr-label { font-size: 8.5px; font-weight: 800; margin-top: .8mm; } .qr { width: 28mm; height: 28mm; max-width: 100%; object-fit: contain; display: block; margin: 0 auto; image-rendering: pixelated; }
    .footer { display: grid; grid-template-columns: minmax(0, 1fr) 30mm; align-items: end; column-gap: 3mm; text-align: left; line-height: 1.4; margin-top: 3mm; font-size: 10px; font-weight: 600; font-family: Georgia, "Times New Roman", serif; } .footer-copy { align-self: center; } .footer .qr-wrap { justify-self: end; }
    tr, .summary, .tax, .payment, .footer { break-inside: avoid; page-break-inside: avoid; }
    @media screen { body { background: #f3f4f6; } .receipt { background: #fff; box-shadow: 0 0 10px #0002; } }
    @media print { @page { size: 108mm 200mm; margin: 0; } html, body { width: 108mm; min-width: 108mm; height: auto; min-height: 0; max-height: none; margin: 0; padding: 0; overflow: visible; color: #000; print-color-adjust: exact; -webkit-print-color-adjust: exact; } .receipt { width: 95mm; max-width: 95mm; margin: 0 5mm 0 8mm; padding: 4mm 0; box-shadow: none; } table th { font-size: 8.5px; font-weight: 800; } table td { font-size: 10px; font-weight: 600; } .product-cell b { font-size: 10.5px; font-weight: 800; } .product-cell small { font-size: 8px; font-weight: 500; } .summary-row, .payment-row { font-size: 10px; font-weight: 600; } .net { font-size: 14px; font-weight: 800; } .footer { font-size: 10px; font-weight: 600; } }
  </style></head><body><main class="receipt">
    <header class="center"><img class="logo" src="${escapeHtml(logoUrl)}" alt="Aroun Stores logo"><div class="address">${display(bill.business.address)}<br>GSTIN: ${display(bill.business.gstin)}<br>FSSAI: ${display(bill.business.fssai)}<br>Contact: ${display(bill.business.contact)}</div><div class="rule"></div><div class="title">${display(title)}</div></header>
    <section class="meta"><div class="meta-item"><span class="meta-label">NAME:</span><span class="meta-value">${display(bill.customer)}</span></div><div class="meta-item"><span class="meta-label">CODE:</span><span class="meta-value">${display(bill.customerCode)}</span></div><div class="meta-item"><span class="meta-label">MOBILE:</span><span class="meta-value">${display(bill.phone)}</span></div><div class="meta-item"><span class="meta-label">POINTS:</span><span class="meta-value">${display(bill.points)}</span></div><div class="meta-item"><span class="meta-label">BILL NO:</span><span class="meta-value">${display(bill.billReference)}</span></div><div class="meta-item"><span class="meta-label">DATE:</span><span class="meta-value">${display(bill.date)}</span></div><div class="meta-item"><span class="meta-label">COUNTER:</span><span class="meta-value">${display(bill.counter)}</span></div><div class="meta-item"><span class="meta-label">TIME:</span><span class="meta-value">${display(bill.time)}</span></div></section>
    <table><thead><tr><th>Product</th><th>MRP</th><th>Disc.</th><th>Rate</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No product data available</td></tr>'}</tbody></table>
    <section class="summary"><div class="summary-row"><span>Items</span><span>${display(bill.rows.length)}</span></div><div class="summary-row"><span>Total Quantity</span><span>${display(bill.items)}</span></div><div class="summary-row grand"><span>Total</span><span>${displayMoney(bill.total)}</span></div><div class="summary-row grand"><span>Round Off</span><span>${displayMoney(roundOff)}</span></div><div class="summary-row net"><b>NET AMOUNT</b><b>${displayMoney(netAmount)}</b></div></section>
    <section class="tax"><div class="center"><b>GST BREAKDOWN</b></div>${taxRows}</section>
    <div class="summary-row savings"><span>Today's Savings</span><span>${bill.savingsKnown ? displayMoney(bill.savings) : "&mdash;"}</span></div>
    <section class="payment"><div><b>Payment Details</b></div><div class="payment-row"><span>Method</span><span>${display(bill.payment)}</span></div><div class="payment-row"><span>Amount</span><span>${bill.amountReceived === null ? displayMoney(netAmount) : displayMoney(bill.amountReceived)}</span></div>${bill.balance === null ? "" : `<div class="payment-row"><span>Balance Amount</span><span>${displayMoney(bill.balance)}</span></div>`}</section>
    <section class="footer"><div class="footer-copy"><div>For Orders: ${display(bill.business.ordersContact)}</div><div>Free Door Delivery *</div><div>Thank You!!</div><div>Visit Again!!!</div></div>${qr}</section>
  </main></body></html>`;
};

const waitForWindowLoad = (popup) => new Promise(resolve => {
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    resolve();
  };
  popup.addEventListener("load", finish, { once: true });
  if (popup.document.readyState === "complete") queueMicrotask(finish);
});

const waitForImages = async (popup) => {
  const images = Array.from(popup.document.images || []);
  await Promise.all(images.map(image => image.complete
    ? Promise.resolve()
    : new Promise(resolve => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", resolve, { once: true });
    })));
};

const waitForLayout = (popup) => new Promise(resolve => {
  const frame = popup.requestAnimationFrame || (callback => popup.setTimeout(callback, 0));
  frame(() => frame(resolve));
});

export const openBillPrint = (modelOrPromise) => {
  // Give the 108mm receipt enough screen viewport room for an honest 100% preview.
  // This affects only the preview window, not print dimensions or scale.
  const popup = window.open("", "_blank", "popup,width=900,height=900");
  if (!popup) {
    window.alert("The bill preview was blocked. Please allow pop-ups for this site and try again.");
    return false;
  }
  const writeHtml = (html) => {
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    return waitForWindowLoad(popup);
  };
  const loadingHtml = `<!doctype html><html><body style="font-family:Arial,sans-serif;padding:24px">Preparing bill preview...</body></html>`;
  try { writeHtml(loadingHtml); } catch (error) {
    console.error("Unable to open bill preview", error);
    popup.close();
    return false;
  }
  Promise.resolve(modelOrPromise).then(model => {
    if (!popup.closed) {
      const loaded = writeHtml(renderBillHtml(model));
      return loaded.then(async () => {
        await waitForImages(popup);
        if (popup.document.fonts?.ready) await popup.document.fonts.ready;
        await waitForLayout(popup);
        if (!popup.closed) {
          popup.focus();
          popup.print();
        }
      });
    }
  }).catch(error => {
    console.error("Unable to prepare bill preview", error);
    if (!popup.closed) {
      writeHtml("<!doctype html><html><body style=\"font-family:Arial,sans-serif;padding:24px\"><p>Unable to prepare bill preview.</p></body></html>");
    }
  });
  return true;
};

export default function BillPrint({ model }) {
  return <button type="button" onClick={() => openBillPrint(model)}>Print Bill</button>;
}
