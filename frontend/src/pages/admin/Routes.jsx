import React, { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
// import DashboardHome from './DashboardHome';
const Products = lazy(() => import('./Products'));
const DeletedProducts = lazy(() => import('./DeletedProducts'));
const AdminOrders = lazy(() => import('./Orders'));
const OrderDetails = lazy(() => import('./OrderDetails'));

const AdminRoutes = () => {
  return (
    <Suspense fallback={<p role="status" className="p-6 text-gray-500">Loading admin page...</p>}>
    <Routes>
      {/* <Route path="/" element={<DashboardHome />} /> */}
      <Route path="/" element={<Products />} />
      <Route path="deleted-products" element={<DeletedProducts />} />
      <Route path="orders" element={<AdminOrders />} />
      <Route path="orders/all" element={<AdminOrders />} />
      <Route path="orders/:id" element={<OrderDetails />} />
      {/* <Route path="users" element={<div>Users Management (Coming Soon)</div>} />
      <Route path="settings" element={<div>Settings (Coming Soon)</div>} /> */}
    </Routes>
    </Suspense>
  );
};

export default AdminRoutes;
