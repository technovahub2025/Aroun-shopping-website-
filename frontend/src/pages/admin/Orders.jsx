import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import orderApi from '../../../api/orderApi';
import NumberedPagination from '../../components/NumberedPagination';
import { orderAmount, orderCustomer, orderDate, orderStatus } from '../../utils/orderStatus';
import { billModel, customerName, customerPhone, eligiblePaidOrders, isCancelled, isPaid, openBillPrint } from './BillPrint';

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [datePreset, setDatePreset] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await orderApi.listAll({ forceRefresh: true });
      setOrders(data);
      setPage(current => Math.min(current, Math.max(1, Math.ceil(data.length / 20))));
    } catch {
      setError('Unable to load orders. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const customers = useMemo(() => {
    const map = new Map();
    orders.forEach(order => {
      const key = order.user?._id || `${customerPhone(order)}|${customerName(order)}`;
      if (!map.has(key)) map.set(key, { key, name: customerName(order), phone: customerPhone(order), orders: [] });
      map.get(key).orders.push(order);
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [orders]);

  const range = useMemo(() => {
    const now = new Date();
    if (datePreset === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { start, end: new Date(start.getTime() + 86400000) };
    }
    if (datePreset === 'month') return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
    if (datePreset === 'custom' && fromDate) {
      const start = new Date(`${fromDate}T00:00:00`);
      const end = toDate ? new Date(`${toDate}T23:59:59.999`) : new Date(`${fromDate}T23:59:59.999`);
      return { start, end };
    }
    return null;
  }, [datePreset, fromDate, toDate]);

  const filteredOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orders.filter(order => {
      const customerMatch = !selectedCustomer || (order.user?._id || `${customerPhone(order)}|${customerName(order)}`) === selectedCustomer;
      const textMatch = !needle || [customerName(order), customerPhone(order), order._id].some(value => String(value || '').toLowerCase().includes(needle));
      const date = order.createdAt ? new Date(order.createdAt) : null;
      const dateMatch = !range || (date && date >= range.start && date <= range.end);
      return customerMatch && textMatch && dateMatch;
    });
  }, [orders, query, selectedCustomer, range]);

  useEffect(() => { setPage(1); }, [query, selectedCustomer, datePreset, fromDate, toDate]);

  const selected = customers.find(customer => customer.key === selectedCustomer);
  const selectedOrders = selected ? filteredOrders.filter(order => (order.user?._id || `${customerPhone(order)}|${customerName(order)}`) === selected.key) : [];
  const printOrder = (order) => openBillPrint(billModel({ orders: [order], title: isPaid(order) && !isCancelled(order) ? 'Order Bill' : 'Order Receipt - NOT A PAID TAX INVOICE', kind: 'order' }));
  const printProduct = (order, item) => openBillPrint(billModel({ orders: [order], selectedItem: item, title: isPaid(order) && !isCancelled(order) ? 'Individual Product Receipt' : 'Individual Product Receipt - PAYMENT NOT COMPLETED', kind: 'product' }));
  const printCustomer = () => {
    const eligible = eligiblePaidOrders(selectedOrders);
    if (eligible.length) openBillPrint(billModel({ orders: eligible, title: 'Customer Consolidated Paid-Order Statement', kind: 'customer' }));
  };

  return <section className="space-y-6">
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-bold text-gray-800">Orders</h1>
      <button onClick={load} disabled={loading} className="rounded border bg-white px-4 py-2 disabled:opacity-50">Refresh</button>
    </div>
    {error && <p role="alert" className="rounded bg-red-50 p-4 text-red-700">{error} <button className="underline" onClick={load}>Retry</button></p>}
    {loading ? <p role="status" className="rounded-lg bg-white p-6 text-gray-500">Loading orders...</p> : !error && <>
      <div className="grid gap-3 rounded-lg bg-gray-50 p-4 md:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm">Search customer, mobile or order ID<input value={query} onChange={event => setQuery(event.target.value)} className="mt-1 w-full rounded border px-3 py-2" placeholder="Search" /></label>
        <label className="text-sm">Customer<select value={selectedCustomer} onChange={event => setSelectedCustomer(event.target.value)} className="mt-1 w-full rounded border px-3 py-2"><option value="">All customers</option>{customers.map(customer => <option key={customer.key} value={customer.key}>{customer.name} — {customer.phone}</option>)}</select></label>
        <label className="text-sm">Date<select value={datePreset} onChange={event => setDatePreset(event.target.value)} className="mt-1 w-full rounded border px-3 py-2"><option value="all">All orders</option><option value="today">Today</option><option value="month">This month</option><option value="custom">Custom range</option></select></label>
        {datePreset === 'custom' && <div className="flex gap-2 text-sm"><label>From<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} className="mt-1 w-full rounded border px-2 py-2" /></label><label>To<input type="date" value={toDate} onChange={event => setToDate(event.target.value)} className="mt-1 w-full rounded border px-2 py-2" /></label></div>}
      </div>
      {selected && <div className="rounded-lg border border-red-100 bg-red-50 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">{selected.name}</h2><p className="text-sm">{selected.phone} · {selectedOrders.length} order(s) in selected range</p></div><button type="button" onClick={printCustomer} disabled={!eligiblePaidOrders(selectedOrders).length} className="rounded bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">Print All Products Bill</button></div><p className="mt-2 text-xs text-gray-600">Only paid, non-cancelled orders are included in the consolidated paid-order statement. Original order references are retained.</p></div>}
      {filteredOrders.length === 0 ? <p className="rounded-lg bg-white p-6 text-gray-500">No orders match the selected customer, search or date range.</p> : <div className="overflow-x-auto rounded-lg bg-white shadow">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50 text-gray-600"><tr>{['Order ID', 'Customer', 'Products', 'Amount', 'Payment', 'Date', 'Status', 'Action'].map(label => <th key={label} scope="col" className="p-4">{label}</th>)}</tr></thead>
          <tbody>{filteredOrders.slice((page - 1) * 20, page * 20).map(order => <tr key={order._id} className="border-t">
            <td className="p-4 font-mono text-xs">#{order._id}</td>
            <td className="p-4">{orderCustomer(order)}</td>
            <td className="p-4">{order.items.map((item, index) => <div key={index}>{item.name} × {item.quantity}</div>)}</td>
            <td className="whitespace-nowrap p-4">{orderAmount(order.totalPrice)}</td>
            <td className="p-4 capitalize">{order.payment?.status || 'pending'}</td>
            <td className="p-4">{orderDate(order.createdAt)}</td>
            <td className="p-4">{orderStatus(order.status)}</td>
            <td className="p-4"><div className="flex flex-col gap-2"><Link to={`/admin/orders/${order._id}`} aria-label={`View order ${order._id}`} className="font-medium text-red-600 hover:underline">View</Link><button type="button" onClick={() => printOrder(order)} className="rounded border border-red-600 px-2 py-1 text-xs text-red-600 hover:bg-red-50">Print Bill</button></div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {filteredOrders.length > 20 && <NumberedPagination label="Order pages" page={page} totalPages={Math.ceil(filteredOrders.length / 20)} onPageChange={setPage} loading={loading} />}
    </>}
    {selected && <section className="rounded-lg bg-white p-4 shadow"><h2 className="mb-4 text-lg font-semibold">Customer order history</h2>{selectedOrders.map(order => <article key={`history-${order._id}`} className="mb-4 rounded border p-4 last:mb-0"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">Order #{order._id}</p><p className="text-sm text-gray-500">{orderDate(order)} · {order.payment?.status || 'pending'} · {orderStatus(order.status)}</p></div><button type="button" onClick={() => printOrder(order)} className="rounded bg-red-600 px-3 py-2 text-sm text-white">Print Order Bill</button></div><div className="mt-3 space-y-2">{(order.items || []).map((item, index) => <div key={`${order._id}-${index}`} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm"><span>{item.name} × {item.quantity}</span><button type="button" onClick={() => printProduct(order, item)} className="rounded border border-gray-500 px-2 py-1 text-xs">Print Product Bill</button></div>)}</div></article>)}</section>}
  </section>;
}
