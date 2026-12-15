import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Printer, RefreshCw, Search } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import orderApi from '../../../api/orderApi';
import NumberedPagination from '../../components/NumberedPagination';
import { orderAmount, orderCustomer, orderDate, orderStatus } from '../../utils/orderStatus';
import { customerName, customerPhone, eligiblePaidOrders, isCancelled, isPaid, openBillPrint, prepareBillModel } from './BillPrint';

const customerKey = (order) => order.user?._id || `${customerPhone(order)}|${customerName(order)}`;
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value || 0);
const uniqueOrders = (items) => {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(order => {
    const id = String(order?._id || '');
    if (!id || seen.has(id)) return !id;
    seen.add(id);
    return true;
  });
};

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedCustomer = searchParams.get('customer') || '';
  const isAllOrdersPage = location.pathname.replace(/\/$/, '').endsWith('/orders/all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [datePreset, setDatePreset] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await orderApi.listAll({ forceRefresh: true });
      setOrders(uniqueOrders(data));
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

  const customers = useMemo(() => {
    const map = new Map();
    orders.forEach(order => {
      const key = customerKey(order);
      if (!map.has(key)) map.set(key, { key, name: customerName(order), phone: customerPhone(order), orders: [] });
      map.get(key).orders.push(order);
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [orders]);

  const customerResults = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return customers.filter(customer => !needle || [customer.name, customer.phone, ...customer.orders.map(order => order._id)]
      .some(value => String(value || '').toLowerCase().includes(needle)));
  }, [customers, query]);

  useEffect(() => { setPage(1); }, [query, selectedCustomer, statusFilter, datePreset, fromDate, toDate]);

  const selected = customers.find(customer => customer.key === selectedCustomer);
  const selectedOrders = useMemo(() => selected ? orders.filter(order => {
    if (customerKey(order) !== selected.key) return false;
    if (statusFilter !== 'all' && orderStatus(order.status) !== statusFilter) return false;
    const createdAt = order.createdAt ? new Date(order.createdAt) : null;
    return !range || (createdAt && createdAt >= range.start && createdAt <= range.end);
  }) : [], [orders, range, selected, statusFilter]);
  const paidSelectedOrders = eligiblePaidOrders(selectedOrders);
  const completeCustomerTotal = paidSelectedOrders.reduce((total, order) => total + (Number(order.totalPrice) || 0), 0);

  const printProduct = (order, item) => openBillPrint(prepareBillModel({
    orders: [order],
    selectedItem: item,
    title: isPaid(order) && !isCancelled(order) ? 'Individual Product Receipt' : 'Individual Product Receipt - PAYMENT NOT COMPLETED',
    kind: 'product',
  }));
  const printAll = () => {
    if (paidSelectedOrders.length) openBillPrint(prepareBillModel({ orders: paidSelectedOrders, title: 'Customer Consolidated Paid-Order Statement', kind: 'customer' }));
  };

  const openCustomer = (key) => setSearchParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('customer', key);
    return next;
  });
  const clearSelection = () => setSearchParams(previous => {
    const next = new URLSearchParams(previous);
    next.delete('customer');
    return next;
  });

  return (
    <section className="min-h-full min-w-0 overflow-x-hidden rounded-2xl bg-white p-3 text-gray-800 sm:p-6">
      <div className="mx-auto w-full max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-xs uppercase tracking-[0.2em] text-gray-500">Admin billing</p><h1 className="mt-1 text-2xl font-semibold text-gray-900">{isAllOrdersPage ? 'All Orders' : 'Orders Management'}</h1></div>
          <div className="flex flex-wrap items-center gap-2">{isAllOrdersPage ? <Link to="/admin/orders" className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm hover:bg-gray-50">Back to Orders</Link> : <Link to="/admin/orders/all" className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm hover:bg-gray-50">All Orders</Link>}<button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button></div>
        </div>

        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error} <button type="button" className="ml-2 underline" onClick={load}>Retry</button></p>}

        {loading ? <p role="status" className="rounded-xl border border-gray-200 bg-white p-6 text-gray-500 shadow-sm">Loading orders...</p> : !error && <>
          {!selected && <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
            <label htmlFor="order-search" className="sr-only">Search customer name, mobile or order ID</label>
            <div className="relative"><Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" /><input id="order-search" value={query} onChange={event => setQuery(event.target.value)} className="w-full rounded-full border border-gray-300 bg-white px-11 py-3 text-sm text-gray-800 outline-none placeholder:text-gray-400 shadow-sm focus:border-green-500 focus:ring-2 focus:ring-green-100" placeholder="Search customer name, mobile or Order ID..." /></div>
            <div className="mt-5 grid gap-4 border-b border-gray-200 pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-medium text-gray-500">Customer<select value={selectedCustomer} onChange={event => event.target.value ? openCustomer(event.target.value) : clearSelection()} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-800 outline-none"><option value="">All Customers</option>{customerResults.map(customer => <option key={customer.key} value={customer.key}>{customer.name}</option>)}</select></label>
              <label className="text-xs font-medium text-gray-500">Order Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-800 outline-none"><option value="all">All Statuses</option>{['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map(status => <option key={status} value={status}>{status}</option>)}</select></label>
              <label className="text-xs font-medium text-gray-500">Date range<select value={datePreset} onChange={event => setDatePreset(event.target.value)} className="mt-1 block w-full bg-transparent text-sm font-semibold text-gray-800 outline-none"><option value="all">All Orders</option><option value="today">Today</option><option value="month">This Month</option><option value="custom">Custom Range</option></select></label>
              {datePreset === 'custom' && <div className="flex min-w-0 gap-2 text-xs font-medium text-gray-500"><label className="min-w-0 flex-1">From<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} className="mt-1 w-full min-w-0 rounded border border-gray-300 bg-white px-2 py-1 text-gray-700" /></label><label className="min-w-0 flex-1">To<input type="date" value={toDate} onChange={event => setToDate(event.target.value)} className="mt-1 w-full min-w-0 rounded border border-gray-300 bg-white px-2 py-1 text-gray-700" /></label></div>}
            </div>

            {!isAllOrdersPage && <><h2 className="mt-5 text-sm font-semibold text-gray-800">Customer results</h2>
            <div className="mt-3 space-y-3">
              {customerResults.length === 0 ? <p className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-500">No customers match this search.</p> : customerResults.map(customer => {
                const customerPaid = eligiblePaidOrders(customer.orders).length > 0;
                return <article key={customer.key} className="rounded-xl border border-gray-200 bg-gray-50 p-4 shadow-sm transition hover:border-green-200 hover:bg-white">
                  <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold text-gray-900">{customer.name}</h3><p className="mt-1 break-words text-xs text-gray-600">Mobile: {customer.phone} · {customer.orders.length} orders</p><p className="mt-2 text-xs text-gray-600">Total orders: {customer.orders.length}</p></div>{customerPaid && <span className="shrink-0 rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-700">Paid</span>}</div>
                  <button type="button" onClick={() => openCustomer(customer.key)} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-green-700 hover:text-green-800">View Customer Orders <ChevronRight size={15} /></button>
                </article>;
              })}
            </div></>}
          </div>}

          {selected && <section className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4"><div><h2 className="text-base font-semibold text-gray-900">Customer: {selected.name}</h2><p className="mt-2 text-xs text-gray-500">Mobile: {selected.phone} · {selected.orders.length} total orders</p></div><button type="button" onClick={clearSelection} className="text-xs text-gray-500 hover:text-gray-800">Back to customers</button></div>
            <div className="mt-2">
              {selectedOrders.length === 0 ? <p className="py-6 text-sm text-gray-500">No orders match the selected filters.</p> : selectedOrders.map(order => <article key={order._id} className="border-b border-gray-200 py-5 last:border-b-0"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-semibold text-gray-900">Order #{order._id}</h3><p className="mt-3 break-words text-sm text-gray-800">{order.items?.map(item => item.name).join(', ') || 'No product information'}</p><p className="mt-2 text-lg font-semibold text-gray-900">{money(order.totalPrice)}</p><p className="mt-2 text-xs text-gray-500">{orderDate(order)} · {order.payment?.status || 'pending'} · {orderStatus(order.status)}</p></div></div><div className="mt-4 space-y-2">{(order.items || []).map((item, index) => <div key={`${order._id}-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600"><span className="min-w-0 break-words">{item.name} × {item.quantity}</span><button type="button" onClick={() => printProduct(order, item)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"><Printer size={14} /> Product Bill</button></div>)}</div></article>)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-5"><span className="font-semibold text-gray-900">Complete Customer Total</span><strong className="text-lg text-gray-900">{money(completeCustomerTotal)}</strong></div>
            <button type="button" onClick={printAll} disabled={!paidSelectedOrders.length} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-green-600 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"><Printer size={16} /> Print All Products Bill</button>
            <p className="mt-3 text-xs text-gray-500">The complete total and consolidated print include only paid, non-cancelled orders in the selected date/status range. Original order references are retained.</p>
          </section>}

          {!selected && isAllOrdersPage && <section className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold text-gray-900">All Orders</h2><span className="text-xs text-gray-500">{filteredOrders.length} matching</span></div>{filteredOrders.length === 0 ? <p className="py-5 text-sm text-gray-500">No orders match the selected filters.</p> : <div className="mt-3 max-w-full overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500"><tr>{['Order ID', 'Customer', 'Products', 'Amount', 'Payment', 'Date', 'Status', 'Action'].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{filteredOrders.slice((page - 1) * 20, page * 20).map(order => <tr key={order._id} className="border-b border-gray-100 text-gray-700"><td className="p-3 font-mono text-xs">#{order._id}</td><td className="p-3">{orderCustomer(order)}</td><td className="p-3">{order.items?.map((item, index) => <div key={index}>{item.name} × {item.quantity}</div>)}</td><td className="p-3 whitespace-nowrap">{orderAmount(order.totalPrice)}</td><td className="p-3 capitalize">{order.payment?.status || 'pending'}</td><td className="p-3">{orderDate(order.createdAt)}</td><td className="p-3">{orderStatus(order.status)}</td><td className="p-3"><div className="flex flex-col gap-2"><Link to={`/admin/orders/${order._id}`} className="text-red-600 hover:underline">View</Link>{(order.items || []).map((item, index) => <button key={`${order._id}-product-${index}`} type="button" onClick={() => printProduct(order, item)} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900"><Printer size={13} /> Product Bill</button>)}</div></td></tr>)}</tbody></table></div>}{filteredOrders.length > 20 && <NumberedPagination label="Order pages" page={page} totalPages={Math.ceil(filteredOrders.length / 20)} onPageChange={setPage} loading={loading} />}</section>}
        </>}
      </div>
    </section>
  );
}
