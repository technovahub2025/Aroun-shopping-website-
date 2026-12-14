const Order = require('../models/Order');
const Attempt = require('../models/PaymentAttempt');
const Cart = require('../models/Cart');
const Product = require('../models/productModel');
const push = require('./pushService');

async function snapshotForFlutter(body) {
  if (!Array.isArray(body.cartItems)) return undefined; // Existing web checkout saves orders separately.
  const { cartItems, shippingDetails } = body;
  if (!cartItems.length || cartItems.length > 200 || cartItems.some(item =>
    !item || !/^[a-f\d]{24}$/i.test(item.id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000)) {
    throw Object.assign(new Error('Invalid cart items'), { status: 400 });
  }
  const customer = shippingDetails?.customer;
  const address = shippingDetails?.shippingAddress;
  if (![customer?.name, customer?.contact, address?.line1, address?.city, address?.state, address?.pincode, address?.country]
    .every(value => typeof value === 'string' && value.trim() && value.length <= 500)) {
    throw Object.assign(new Error('Invalid shipping details'), { status: 400 });
  }
  const products = await Product.find({ _id: { $in: cartItems.map(item => item.id) } });
  const items = cartItems.map(item => {
    const product = products.find(value => String(value._id) === item.id);
    if (!product) throw Object.assign(new Error('Product no longer available'), { status: 400 });
    return { product: product._id, name: product.title, image: product.images?.[0], price: product.price, quantity: item.quantity };
  });
  // Matches Flutter's current zero shipping charge. Never trust client prices.
  const amount = Math.round(items.reduce((total, item) => total + item.price * item.quantity, 0) * 100);
  if (body.currency !== 'INR' || !Number.isSafeInteger(amount) || amount <= 0 || amount !== body.amount) {
    throw Object.assign(new Error('Cart total changed; refresh your cart before paying'), { status: 400 });
  }
  return {
    items, totalPrice: amount / 100,
    shipping: { firstName: customer.name.trim(), phone: customer.contact.trim(),
      street: [address.line1, typeof address.line2 === 'string' ? address.line2.slice(0, 500) : ''].filter(Boolean).join(', '),
      city: address.city, state: address.state, zipcode: address.pincode, country: address.country },
  };
}

function purchasedQuantities(orderSnapshot) {
  const quantities = new Map();
  for (const item of orderSnapshot?.items || []) {
    const productId = item.product?.toString();
    const quantity = Number(item.quantity);
    if (!productId || !Number.isSafeInteger(quantity) || quantity < 1) continue;
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }
  return quantities;
}

async function clearPurchasedCart(userId, orderSnapshot, cleanupKey) {
  const quantities = purchasedQuantities(orderSnapshot);
  if (!quantities.size) return;
  if (!cleanupKey) throw new Error('Payment attempt cleanup key is missing');

  const increments = {};
  const arrayFilters = [];
  let index = 0;
  for (const [productId, quantity] of quantities) {
    const alias = `p${index++}`;
    increments[`items.$[${alias}].quantity`] = -quantity;
    arrayFilters.push({ [`${alias}.product`]: productId });
  }

  await Cart.findOneAndUpdate(
    { user: userId, paymentCleanupAttempts: { $ne: cleanupKey } },
    { $inc: increments, $pull: { items: { quantity: { $lte: 0 } } }, $addToSet: { paymentCleanupAttempts: cleanupKey } },
    { arrayFilters, new: true },
  );
}

async function ensureCartCleanup(attempt) {
  if (!attempt.orderSnapshot || !purchasedQuantities(attempt.orderSnapshot).size) return;
  if (attempt.cartCleanupStatus === 'completed') return;

  const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
  const claimed = await Attempt.findOneAndUpdate(
    { _id: attempt._id, $or: [
      { cartCleanupStatus: { $in: ['pending', 'failed', null] } },
      { cartCleanupStatus: 'processing', cartCleanupStartedAt: { $lt: staleBefore } },
    ] },
    { $set: { cartCleanupStatus: 'processing', cartCleanupStartedAt: new Date(), cartCleanupError: undefined } },
    { new: true },
  );

  if (!claimed) {
    const current = await Attempt.findById(attempt._id);
    if (current?.cartCleanupStatus === 'completed') return;
    throw Object.assign(new Error('Cart cleanup is already in progress'), {
      status: 503,
      code: 'CART_CLEANUP_IN_PROGRESS',
      retryable: true,
    });
  }

  try {
    await clearPurchasedCart(claimed.user, claimed.orderSnapshot, String(claimed._id));
    claimed.cartCleanupStatus = 'completed';
    claimed.cartCleanupAt = new Date();
    claimed.cartCleanupError = undefined;
    await claimed.save();
  } catch (error) {
    try {
      claimed.cartCleanupStatus = 'failed';
      claimed.cartCleanupError = error.message;
      await claimed.save();
    } catch (_) {
      // Preserve the original cleanup failure; the attempt remains retryable.
    }
    throw Object.assign(new Error('Order confirmed but cart cleanup failed'), {
      status: 503,
      code: 'CART_CLEANUP_FAILED',
      retryable: true,
      cause: error,
    });
  }
}

function lateCaptureError() {
  return Object.assign(new Error('Captured payment requires refund or reconciliation review'), {
    status: 409,
    code: 'LATE_CAPTURE_RECONCILIATION_REQUIRED',
    retryable: false,
  });
}

async function recordLateCapture(attempt, payment) {
  const lateCapture = {
    paymentId: payment.id,
    orderId: payment.order_id,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    capturedAt: new Date(),
    reconciliationStatus: 'requires_refund_or_manual_review',
  };
  await Attempt.findOneAndUpdate(
    { _id: attempt._id, $or: [
      { paymentStatus: { $in: ['abandoned', 'failed', 'cancelled', 'expired'] } },
      { creationStatus: { $in: ['failed', 'expired'] } },
    ],
      'lateCapture.paymentId': { $ne: payment.id } },
    { $set: { lateCapture } },
    { new: true },
  );
}

async function transitionToCaptured(attempt, payment) {
  if (attempt.paymentStatus === 'captured' && attempt.razorpayPaymentId === payment.id) return attempt;
  if (attempt.paymentVerified && attempt.razorpayPaymentId === payment.id) return attempt;
  if (['abandoned', 'failed', 'cancelled', 'expired'].includes(attempt.paymentStatus) ||
      ['failed', 'expired'].includes(attempt.creationStatus)) {
    await recordLateCapture(attempt, payment);
    throw lateCaptureError();
  }

  const captured = await Attempt.findOneAndUpdate(
    { _id: attempt._id, paymentStatus: { $in: ['pending', null] }, paymentVerified: { $ne: true },
      creationStatus: { $nin: ['failed', 'expired'] } },
    { $set: {
      paymentStatus: 'captured',
      razorpayPaymentId: payment.id,
      paymentVerified: true,
      paymentVerifiedAt: new Date(),
    } },
    { new: true },
  );
  if (captured) return captured;

  const current = await Attempt.findById(attempt._id);
  if (current?.paymentStatus === 'captured' && current.razorpayPaymentId === payment.id) return current;
  if (['abandoned', 'failed', 'cancelled', 'expired'].includes(current?.paymentStatus) ||
      ['failed', 'expired'].includes(current?.creationStatus)) {
    await recordLateCapture(current, payment);
    throw lateCaptureError();
  }
  throw Object.assign(new Error('Payment confirmation is already being processed'), {
    status: 409,
    code: 'PAYMENT_CONFIRMATION_IN_PROGRESS',
    retryable: true,
  });
}

async function confirmCaptured(payment, userId) {
  const attempt = await Attempt.findOne({ razorpayOrderId: payment.order_id });
  if (!attempt || (userId && String(attempt.user) !== String(userId))) {
    throw Object.assign(new Error('Payment order not found for this customer'), { status: 404 });
  }
  if (payment.status !== 'captured') {
    throw Object.assign(new Error('Payment has not been captured for the expected amount'), { status: 409 });
  }
  if (attempt.paymentVerified && attempt.razorpayPaymentId && attempt.razorpayPaymentId !== payment.id) {
    throw Object.assign(new Error('Payment ID does not match the verified payment attempt'), { status: 409 });
  }
  if (payment.status !== 'captured' || payment.amount !== attempt.amount || payment.currency !== attempt.currency) {
    throw Object.assign(new Error('Payment has not been captured for the expected amount'), { status: 409 });
  }
  const capturedAttempt = await transitionToCaptured(attempt, payment);
  let order;
  if (capturedAttempt.orderSnapshot) {
    const data = { ...capturedAttempt.orderSnapshot, razorpayOrderId: payment.order_id, user: capturedAttempt.user, status: 'Confirmed',
      payment: { method: 'razorpay', status: 'paid', transactionId: payment.id } };
    try {
      order = await Order.findOneAndUpdate({ razorpayOrderId: payment.order_id },
        { $setOnInsert: data }, { upsert: true, new: true, runValidators: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      order = await Order.findOne({ razorpayOrderId: payment.order_id });
    }
    await push.enqueue({ key: `order-confirmed:${order._id}`, user: capturedAttempt.user,
      title: 'Order confirmed', body: 'Your order has been confirmed.',
      data: { type: 'order_confirmed', orderId: String(order._id) } });
  }
  await ensureCartCleanup(capturedAttempt);
  await push.enqueue({ key: `payment:${payment.id}`, user: capturedAttempt.user,
    title: 'Payment received', body: 'Your payment was received successfully.',
    data: { type: 'payment_received', paymentId: payment.id, orderId: String(order?._id || payment.order_id) } });
  return order;
}
module.exports = { snapshotForFlutter, confirmCaptured, clearPurchasedCart, lateCaptureError };
