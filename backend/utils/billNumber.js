const Order = require('../models/Order');
const BillCounter = require('../models/BillCounter');

const financialYearFor = (date = new Date()) => {
  const value = date instanceof Date ? date : new Date(date);
  const year = value.getFullYear();
  const startYear = value.getMonth() >= 3 ? year : year - 1;
  return `${String(startYear).slice(-2)}-${String(startYear + 1).slice(-2)}`;
};

const nextBillNumber = async (date = new Date()) => {
  const financialYear = financialYearFor(date);
  const counter = await BillCounter.findOneAndUpdate(
    { _id: financialYear },
    { $inc: { sequence: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return `${financialYear}/${counter.sequence}`;
};

const hasCustomerBillNumber = (order) => typeof order?.billNumber === 'string' && order.billNumber.trim() !== '';

// Historical records are assigned once, only when they are real Mongoose documents.
// The conditional update makes concurrent reads safe: a loser reuses the winner's number.
const ensureBillNumber = async (order) => {
  if (!order || hasCustomerBillNumber(order) || !(order instanceof Order)) return order;

  const allocated = await nextBillNumber(order.createdAt || new Date());
  const saved = await Order.findOneAndUpdate(
    { _id: order._id, $or: [{ billNumber: { $exists: false } }, { billNumber: null }, { billNumber: '' }] },
    { $set: { billNumber: allocated } },
    { new: true },
  );
  if (saved?.billNumber) {
    order.billNumber = saved.billNumber;
  } else {
    const existing = await Order.findById(order._id);
    order.billNumber = existing?.billNumber || order.billNumber;
  }
  return order;
};

module.exports = { financialYearFor, nextBillNumber, ensureBillNumber };
