import { resolveImageUrl } from "../utils/imageUrl.js";
import React, { useCallback, useEffect, useState } from 'react';
import orderApi from '../../api/orderApi';
import { useSelector } from 'react-redux';
import { Navigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { orderStatus, orderStatuses } from '../utils/orderStatus';

const statusOptions = orderStatuses;

const Orders = () => {
  const user = useSelector((s) => s.user?.user);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [cancellingOrderId, setCancellingOrderId] = useState(null);
  const itemsPerPage = 10;

  const formatPrice = (value) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(value || 0);

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      const resp = user?.role === 'admin' ? await orderApi.listAll({ forceRefresh: true }) : await orderApi.myOrders({ forceRefresh: true });
      setOrders(resp.data || []);
    } catch (err) {
      console.error('Failed to load orders', err);
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    setCurrentPage(1);
  }, [orders.length]);

  const handleStatusChange = async (orderId, newStatus) => {
    try {
      const { data } = await orderApi.update(orderId, { status: newStatus });
      setOrders(current => current.map(order => order._id === orderId ? data : order));
      toast.success('Order status updated');
    } catch (err) {
      console.error(err);
      toast.error('Failed to update order');
    }
  };

  const handleCancelOrder = async (order) => {
    if (!window.confirm('Cancel this order? This cannot be undone.')) return;
    setCancellingOrderId(order._id);
    try {
      await orderApi.cancel(order._id);
      toast.success('Order cancelled successfully');
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel the order');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const totalPages = Math.ceil(orders.length / itemsPerPage);
  const currentOrders = orders.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  // Admins use the customer-wise Orders Management screen. Keep this route
  // available for normal customers while preventing an admin from seeing the
  // customer-facing order cards after navigating directly to /orders.
  if (user?.role === 'admin') return <Navigate to="/admin/orders" replace />;

  if (loading) return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold mb-6">My Orders</h1>
      <div className="bg-white rounded-lg shadow p-6 text-center text-gray-500">Loading orders...</div>
    </div>
  );

  if (!orders || orders.length === 0) return (
    <div className="max-w-7xl mx-auto  px-4 py-8">
      <h1 className="text-2xl font-bold mb-6">My Orders</h1>
      <div className="bg-white rounded-lg shadow h-[100vh] p-6 text-center text-gray-500">No orders yet.</div>
    </div>
  );

  return (
    <div className="max-w-7xl  mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold mb-6">Orders</h1>

      <div className="space-y-6">
        {currentOrders.map((order) => (
          <div key={order._id} className="bg-white rounded-lg shadow p-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <div className="text-sm text-gray-500">Order ID: <span className="font-mono text-xs">{order._id}</span></div>
                <div className="text-sm text-gray-500">Placed: {new Date(order.createdAt).toLocaleString()}</div>
                <div className="mt-2">
                  <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${order.payment?.status === 'paid' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
                    {order.payment?.status === 'paid' ? 'Paid' : order.payment?.status || 'Pending'}
                  </span>
                  <span className={`ml-3 inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${orderStatus(order.status) === 'Delivered' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>
                    {orderStatus(order.status)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right text-sm text-gray-700">
                  <div>Total</div>
                  <div className="text-xl font-semibold">{formatPrice(order.totalPrice)}</div>
                </div>
                {user?.role === 'admin' && (
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Change status</label>
                    <select value={orderStatus(order.status)} onChange={(e) => handleStatusChange(order._id, e.target.value)} className="border rounded px-2 py-1 text-sm">
                      {statusOptions.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                )}
                {user?.role !== 'admin' && ['Pending', 'Confirmed', 'Processing'].includes(orderStatus(order.status)) && (
                  <button
                    type="button"
                    onClick={() => handleCancelOrder(order)}
                    disabled={cancellingOrderId === order._id}
                    className="rounded border border-red-300 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
                  >
                    {cancellingOrderId === order._id ? 'Cancelling...' : 'Cancel order'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2 space-y-3">
                {order.items.map((it) => (
                  <div key={it.product} className="flex items-center gap-3 border-b pb-3">
                    <img src={resolveImageUrl(it.image || '/placeholder.png')} alt={it.name} className="w-16 h-16 object-cover rounded" />
                    <div className="flex-1">
                      <div className="font-medium">{it.name}</div>
                      <div className="text-sm text-gray-500">Qty: {it.quantity}</div>
                    </div>
                    <div className="text-right font-medium">
                      {formatPrice((it.price || 0) * (it.quantity || 1))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-gray-50 rounded p-3">
                <div className="text-sm text-gray-600">Ship To</div>
                <div className="font-medium">{order.shipping?.firstName} {order.shipping?.lastName}</div>
                <div className="text-sm text-gray-600">{order.shipping?.street}</div>
                <div className="text-sm text-gray-600">{order.shipping?.city} - {order.shipping?.zipcode}</div>
                <div className="text-sm text-gray-600">{order.shipping?.state} {order.shipping?.country}</div>
                <div className="text-sm text-gray-600">Phone: {order.shipping?.phone}</div>
                <div className="text-sm text-gray-600">Email: {order.shipping?.email}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex justify-center items-center gap-2 mt-10 flex-wrap">
          <button
            onClick={() => setCurrentPage(1)}
            disabled={currentPage === 1}
            className="px-3 py-2 bg-gray-200 rounded hover:bg-gray-300 disabled:opacity-50"
          >
            {"<<"}
          </button>

          <button
            onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
            disabled={currentPage === 1}
            className="px-3 py-2 bg-gray-200 rounded hover:bg-gray-300 disabled:opacity-50"
          >
            {"<"}
          </button>

          {Array.from({ length: 4 }, (_, i) => currentPage + i)
            .filter((page) => page <= totalPages)
            .map((page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`px-4 py-2 rounded-lg ${
                  currentPage === page
                    ? "bg-red-500 text-white"
                    : "bg-white border hover:bg-gray-100"
                }`}
              >
                {page}
              </button>
            ))}

          {currentPage + 4 < totalPages && (
            <span className="px-2 text-gray-500">...</span>
          )}

          {currentPage + 4 < totalPages && (
            <button
              onClick={() => setCurrentPage(totalPages)}
              className="px-4 py-2 border rounded hover:bg-gray-100"
            >
              {totalPages}
            </button>
          )}

          <button
            onClick={() =>
              setCurrentPage((prev) => Math.min(prev + 1, totalPages))
            }
            disabled={currentPage === totalPages}
            className="px-3 py-2 bg-gray-200 rounded hover:bg-gray-300 disabled:opacity-50"
          >
            {">"}
          </button>

          <button
            onClick={() => setCurrentPage(totalPages)}
            disabled={currentPage === totalPages}
            className="px-3 py-2 bg-gray-200 rounded hover:bg-gray-300 disabled:opacity-50"
          >
            {">>"}
          </button>
        </div>
      )}
    </div>
  );
};

export default Orders;
