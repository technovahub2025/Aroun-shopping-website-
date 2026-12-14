import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Printer, RefreshCw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import orderApi from '../../../api/orderApi';
import NumberedPagination from '../../components/NumberedPagination';
import { orderAmount, orderCustomer, orderDate, orderStatus } from '../../utils/orderStatus';
import { billModel, customerName, customerPhone, eligiblePaidOrders, isCancelled, isPaid, openBillPrint } from './BillPrint';

const customerKey = (order) => order.user?._id || `${customerPhone(order)}|${customerName(order)}`;
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value || 0);

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [datePreset, setDatePreset] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await orderApi.listAll({ forceRefresh: true });
      setOrders(data || []);
      setPage(1);
    } catch {
      setError('Unable to load orders. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const range = useMemo(() => {
    const now = new Date();
    if (datePreset === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { start, end: new Date(start.getTime() + 86400000) };
    }
    if (datePreset === 'month') {
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
    }
    if (datePreset === 'custom' && fromDate) {
      return {
        start: new Date(`${fromDate}T00:00:00`),
        end: new Date(`${toDate || fromDate}T23:59:59.999`),
      };
    }
    return null;
  }, [datePreset, fromDate, toDate]);

  const filteredOrders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return orders.filter(order => {
      const matchesCustomer = !selectedCustomer || customerKey(order) === selectedCustomer;
      const matchesSearch = !needle || [customerName(order), customerPhone(order), order._id]
        .some(value => String(value || '').toLowerCase().includes(needle));
      const matchesStatus = statusFilter === 'all' || orderStatus(order.status) === statusFilter;
      const createdAt = order.createdAt ? new Date(order.createdAt) : null;
      const matchesDate = !range || (createdAt && createdAt >= range.start && createdAt <= range.end);
      return matchesCustomer && matchesSearch && matchesStatus && matchesDate;
    });
  }, [orders, query, selectedCustomer, statusFilter, range]);

  const customerResults = useMemo(() => {
    const map = new Map();
    orders.filter(order => {
      const needle = query.trim().toLowerCase();
      return !needle || [customerName(order), customerPhone(order), order._id]
        .some(value => String(value || '').toLowerCase().includes(needle));
    }).forEach(order => {
      const key = customerKey(order);
      if (!map.has(key)) map.set(key, { key, name: customerName(order), phone: customerPhone(order), orders: [] });
      map.get(key).orders.push(order);
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [orders, query]);

  useEffect(() => { setPage(1); }, [query, selectedCustomer, statusFilter, datePreset, fromDate, toDate]);

  const selected = customerResults.find(customer => customer.key === selectedCustomer);
  const selectedOrders = selected ? filteredOrders.filter(order => customerKey(order) === selected.key) : [];
  const paidSelectedOrders = eligiblePaidOrders(selectedOrders);
  const completeCustomerTotal = paidSelectedOrders.reduce((total, order) => total + (Number(order.totalPrice) || 0), 0);

  const printProduct = (order, item) => openBillPrint(billModel({
    orders: [order],
    selectedItem: item,
    title: isPaid(order) && !isCancelled(order) ? 'Individual Product Receipt' : 'Individual Product Receipt - PAYMENT NOT COMPLETED',
    kind: 'product',
  }));
  const printOrder = (order) => openBillPrint(billModel({
    orders: [order],
    title: isPaid(order) && !isCancelled(order) ? 'Order Bill' : 'Order Receipt - NOT A PAID TAX INVOICE',
    kind: 'order',
  }));
  const printAll = () => {
    if (paidSelectedOrders.length) openBillPrint(billModel({ orders: paidSelectedOrders, title: 'Customer Consolidated Paid-Order Statement', kind: 'customer' }));
  };

  const clearSelection = () => setSelectedCustomer('');

  return (
    <section className="min-h-full rounded-2xl bg-[#050505] p-4 text-gray-100 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-xs uppercase tracking-[0.24em] text-gray-500">Admin billing</p><h1 className="text-2xl font-semibold">Orders Management</h1></div>
          <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-[#303030] px-3 py-2 text-sm text-gray-300 hover:bg-[#171717] disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button>
        </div>

        {error && <p role="alert" className="rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-200">{error} <button type="button" className="ml-2 underline" onClick={load}>Retry</button></p>}

        {loading ? <p role="status" className="rounded-xl border border-[#292929] p-6 text-gray-400">Loading orders...</p> : !error && <>
          <div className="rounded-xl border border-[#292929] bg-[#050505] p-3 sm:p-5">
            <label htmlFor="order-search" className="sr-only">Search customer name, mobile or order ID</label>
            <div className="relative"><Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" /><input id="order-search" value={query} onChange={event => setQuery(event.target.value)} className="w-full rounded-full border border-[#2b2b2b] bg-black px-11 py-3 text-sm text-gray-100 outline-none placeholder:text-gray-600 focus:border-gray-500" placeholder="Search customer name, mobile or Order ID..." /></div>
            <div className="mt-5 grid gap-4 border-b border-[#292929] pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs text-gray-400">Customer<select value={selectedCustomer} onChange={event => setSelectedCustomer(event.target.value)} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-200 outline-none"><option className="bg-[#111]" value="">All Customers</option>{customerResults.map(customer => <option className="bg-[#111]" key={customer.key} value={customer.key}>{customer.name}</option>)}</select></label>
              <label className="text-xs text-gray-400">Order Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-200 outline-none"><option className="bg-[#111]" value="all">All Statuses</option>{['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map(status => <option className="bg-[#111]" key={status} value={status}>{status}</option>)}</select></label>
              <label className="text-xs text-gray-400">Date range<select value={datePreset} onChange={event => setDatePreset(event.target.value)} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-200 outline-none"><option className="bg-[#111]" value="all">All Orders</option><option className="bg-[#111]" value="today">Today</option><option className="bg-[#111]" value="month">This Month</option><option className="bg-[#111]" value="custom">Custom Range</option></select></label>
              {datePreset === 'custom' && <div className="flex gap-2 text-xs text-gray-400"><label>From<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} className="mt-1 w-full rounded border border-[#303030] bg-black px-2 py-1 text-gray-200" /></label><label>To<input type="date" value={toDate} onChange={event => setToDate(event.target.value)} className="mt-1 w-full rounded border border-[#303030] bg-black px-2 py-1 text-gray-200" /></label></div>}
            </div>

            <h2 className="mt-5 text-sm font-semibold">Customer results</h2>
            <div className="mt-3 space-y-3">
              {customerResults.length === 0 ? <p className="rounded-lg border border-[#303030] p-4 text-sm text-gray-500">No customers match this search.</p> : customerResults.map(customer => {
                const customerPaid = eligiblePaidOrders(customer.orders).length > 0;
                return <article key={customer.key} className={`rounded-lg border p-4 transition ${selectedCustomer === customer.key ? 'border-green-600 bg-[#292929]' : 'border-[#444] bg-[#2b2b2b] hover:border-gray-500'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-gray-200">{customer.name}</h3><p className="mt-1 text-xs text-gray-300">Mobile: {customer.phone} · {customer.orders.length} orders</p><p className="mt-2 text-xs text-gray-300">Total orders: {customer.orders.length}</p></div>{customerPaid && <span className="rounded-full bg-green-900/80 px-2 py-1 text-xs font-medium text-green-300">Paid</span>}</div>
                  <button type="button" onClick={() => setSelectedCustomer(customer.key)} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-green-400 hover:text-green-300">View Customer Orders <ChevronRight size={15} /></button>
                </article>;
              })}
            </div>
          </div>

          {selected && <section className="rounded-xl border border-[#292929] bg-black p-3 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#292929] pb-4"><div><h2 className="text-base font-semibold">Customer: {selected.name}</h2><p className="mt-2 text-xs text-gray-400">Mobile: {selected.phone} · {selected.orders.length} total orders</p></div><button type="button" onClick={clearSelection} className="text-xs text-gray-500 hover:text-gray-200">Back to customers</button></div>
            <div className="mt-2">
              {selectedOrders.length === 0 ? <p className="py-6 text-sm text-gray-500">No orders match the selected filters.</p> : selectedOrders.map(order => <article key={order._id} className="border-b border-[#292929] py-5 last:border-b-0"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Order #{order._id}</h3><p className="mt-3 text-sm text-gray-200">{order.items?.map(item => item.name).join(', ') || 'No product information'}</p><p className="mt-2 text-lg font-semibold text-gray-100">{money(order.totalPrice)}</p><p className="mt-2 text-xs text-gray-500">{orderDate(order)} · {order.payment?.status || 'pending'} · {orderStatus(order.status)}</p></div><button type="button" onClick={() => printOrder(order)} className="inline-flex items-center gap-1 rounded-full border border-[#333] px-3 py-1.5 text-xs text-gray-300 hover:bg-[#171717]"><Printer size={14} /> Order Bill</button></div><div className="mt-4 space-y-2">{(order.items || []).map((item, index) => <div key={`${order._id}-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-400"><span>{item.name} × {item.quantity}</span><button type="button" onClick={() => printProduct(order, item)} className="inline-flex items-center gap-1 rounded-full border border-[#333] px-3 py-1.5 text-xs text-gray-300 hover:bg-[#171717]"><Printer size={14} /> Product Bill</button></div>)}</div></article>)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#292929] pt-5"><span className="font-semibold">Complete Customer Total</span><strong className="text-lg">{money(completeCustomerTotal)}</strong></div>
            <button type="button" onClick={printAll} disabled={!paidSelectedOrders.length} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#151515] py-2.5 text-sm font-medium text-gray-300 hover:bg-[#202020] disabled:cursor-not-allowed disabled:opacity-50"><Printer size={16} /> Print All Products Bill</button>
            <p className="mt-3 text-xs text-gray-500">The complete total and consolidated print include only paid, non-cancelled orders in the selected date/status range. Original order references are retained.</p>
          </section>}

          <section className="rounded-xl border border-[#292929] bg-[#050505] p-3 sm:p-5"><div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">All Orders</h2><span className="text-xs text-gray-500">{filteredOrders.length} matching</span></div>{filteredOrders.length === 0 ? <p className="py-5 text-sm text-gray-500">No orders match the selected filters.</p> : <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-[#292929] text-xs uppercase tracking-wide text-gray-500"><tr>{['Order ID', 'Customer', 'Products', 'Amount', 'Payment', 'Date', 'Status', 'Action'].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{filteredOrders.slice((page - 1) * 20, page * 20).map(order => <tr key={order._id} className="border-b border-[#1f1f1f] text-gray-300"><td className="p-3 font-mono text-xs">#{order._id}</td><td className="p-3">{orderCustomer(order)}</td><td className="p-3">{order.items?.map((item, index) => <div key={index}>{item.name} × {item.quantity}</div>)}</td><td className="p-3 whitespace-nowrap">{orderAmount(order.totalPrice)}</td><td className="p-3 capitalize">{order.payment?.status || 'pending'}</td><td className="p-3">{orderDate(order.createdAt)}</td><td className="p-3">{orderStatus(order.status)}</td><td className="p-3"><div className="flex flex-col gap-2"><Link to={`/admin/orders/${order._id}`} className="text-red-400 hover:underline">View</Link><button type="button" onClick={() => printOrder(order)} className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-white"><Printer size={13} /> Print</button></div></td></tr>)}</tbody></table></div>}{filteredOrders.length > 20 && <NumberedPagination label="Order pages" page={page} totalPages={Math.ceil(filteredOrders.length / 20)} onPageChange={setPage} loading={loading} />}</section>
        </>}
      </div>
    </section>
  );
}
