const crypto = require('crypto');
const Attempt = require('../models/PaymentAttempt');
const { snapshotForFlutter, confirmCaptured } = require('../services/paymentConfirmation');

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{16,128}$/;

const canonicalize = value => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = canonicalize(value[key]);
      return result;
    }, {});
  }
  return value;
};

const checkoutFingerprint = value => crypto
  .createHash('sha256')
  .update(JSON.stringify(canonicalize(value)))
  .digest('hex');

const validRazorpayOrderId = value => typeof value === 'string' && /^order_[A-Za-z0-9]+$/.test(value);

const findOwnedAttempt = async (req, res) => {
  const razorpayOrderId = req.params.razorpayOrderId || req.body?.razorpayOrderId;
  if (!validRazorpayOrderId(razorpayOrderId)) {
    res.status(400).json({ message: 'A valid Razorpay order ID is required' });
    return null;
  }
  const attempt = await Attempt.findOne({ razorpayOrderId, user: req.user._id });
  if (!attempt) {
    res.status(404).json({ message: 'Payment attempt not found' });
    return null;
  }
  return { attempt, razorpayOrderId };
};

const getIdempotencyKey = req => {
  const bodyKey = req.body?.idempotencyKey;
  const headerKey = req.get?.('Idempotency-Key');
  if (bodyKey !== undefined && headerKey !== undefined && bodyKey !== headerKey) {
    return { error: 'Idempotency key mismatch' };
  }
  // The existing web checkout supplies a unique receipt but predates the
  // explicit idempotency field. Keep that caller compatible while requiring
  // Flutter and all new callers to send a validated key.
  const key = headerKey ?? bodyKey ?? req.body?.receipt;
  if (typeof key !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    return { error: 'A valid idempotency key is required' };
  }
  return { key };
};

const publicAttempt = attempt => ({
  id: attempt._id,
  idempotencyKey: attempt.idempotencyKey,
  status: attempt.creationStatus,
  paymentStatus: attempt.paymentStatus || 'pending',
  razorpayOrderId: attempt.razorpayOrderId,
});

const existingAttemptResponse = (attempt, res) => {
  if (attempt.paymentStatus === 'abandoned') {
    return res.status(409).json({
      message: 'This payment attempt was abandoned. Start a new checkout attempt.',
      retryable: false,
      status: 'abandoned',
      attempt: publicAttempt(attempt),
    });
  }
  if (attempt.creationStatus === 'ready' && attempt.razorpayOrderId) {
    return res.json({
      order: attempt.razorpayOrder || {
        id: attempt.razorpayOrderId,
        amount: attempt.amount,
        currency: attempt.currency,
      },
      attempt: publicAttempt(attempt),
    });
  }
  if (attempt.creationStatus === 'creating') {
    return res.status(409).json({
      message: 'Payment order creation is still in progress. Retry with the same idempotency key.',
      retryable: true,
      attempt: publicAttempt(attempt),
    });
  }
  if (attempt.creationStatus === 'expired') {
    return res.status(409).json({ message: 'This payment attempt has expired. Start a new checkout attempt.' });
  }
  return res.status(409).json({
    message: 'This payment attempt cannot be reused. Start a new checkout attempt.',
    retryable: false,
    attempt: publicAttempt(attempt),
  });
};

const reserveAttempt = async ({ user, idempotencyKey, fingerprint, amount, currency, orderSnapshot }) => {
  let attempt = await Attempt.findOne({ user, idempotencyKey });
  if (attempt) {
    if (attempt.checkoutFingerprint !== fingerprint) {
      const error = new Error('Idempotency key was already used with different checkout details');
      error.status = 409;
      throw error;
    }
    if (attempt.creationStatus === 'failed') {
      const reclaimed = await Attempt.findOneAndUpdate(
        { _id: attempt._id, creationStatus: 'failed' },
        { $set: { creationStatus: 'creating', paymentStatus: 'pending', creationError: undefined } },
        { new: true },
      );
      if (reclaimed) return { attempt: reclaimed, ownsCreation: true };
      attempt = await Attempt.findOne({ user, idempotencyKey });
    }
    return { attempt, ownsCreation: false };
  }

  try {
    attempt = await Attempt.create({
      user,
      idempotencyKey,
      checkoutFingerprint: fingerprint,
      amount,
      currency,
      orderSnapshot,
      creationStatus: 'creating',
      paymentStatus: 'pending',
    });
    return { attempt, ownsCreation: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    attempt = await Attempt.findOne({ user, idempotencyKey });
    if (!attempt) throw error;
    if (attempt.checkoutFingerprint !== fingerprint) {
      const conflict = new Error('Idempotency key was already used with different checkout details');
      conflict.status = 409;
      throw conflict;
    }
    return { attempt, ownsCreation: false };
  }
};

const razorpayRequest = async (path, body) => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    const error = new Error('Razorpay is not configured on the server');
    error.status = 503;
    throw error;
  }

  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.description || 'Razorpay request failed');
    error.status = response.status >= 500 ? 502 : response.status;
    throw error;
  }
  return data;
};

const inspectRazorpayPaymentState = async (razorpayOrderId, attempt) => {
  const razorpayOrder = await razorpayRequest(`/orders/${encodeURIComponent(razorpayOrderId)}`);
  if (razorpayOrder.id !== razorpayOrderId || razorpayOrder.amount !== attempt.amount || razorpayOrder.currency !== attempt.currency) {
    const error = new Error('Razorpay order does not match the payment attempt');
    error.status = 409;
    error.retryable = false;
    throw error;
  }
  const payments = await razorpayRequest(`/orders/${encodeURIComponent(razorpayOrderId)}/payments`);
  const items = Array.isArray(payments.items) ? payments.items : [];
  const capturedPayments = items.filter(payment => payment.order_id === razorpayOrderId && payment.status === 'captured');
  const matchingCaptured = capturedPayments.find(payment =>
    payment.amount === attempt.amount && payment.currency === attempt.currency);
  const terminalPayments = items.length > 0 && items.every(payment =>
    ['failed', 'cancelled', 'expired'].includes(payment.status));
  const terminalOrder = ['failed', 'cancelled', 'expired'].includes(razorpayOrder.status);
  return {
    razorpayOrder,
    items,
    capturedPayments,
    matchingCaptured,
    safelyAbandonable: !capturedPayments.length && (terminalOrder || terminalPayments),
  };
};

const abandonedResponse = (res, razorpayOrderId, attempt) => res.json({
  success: true,
  status: 'abandoned',
  abandoned: true,
  paymentStatus: attempt.paymentStatus,
  razorpayOrderId,
});

exports.createRazorpayOrder = async (req, res) => {
  let attempt;
  let razorpayOrderCreated = false;
  try {
    const { amount, currency = 'INR', receipt, notes } = req.body;
    const idempotency = getIdempotencyKey(req);
    if (idempotency.error) return res.status(400).json({ message: idempotency.error });
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Amount must be a positive integer in paise' });
    }
    const orderSnapshot = await snapshotForFlutter({ ...req.body, currency });
    const fingerprint = checkoutFingerprint({ amount, currency, orderSnapshot, receipt, notes });
    const reservation = await reserveAttempt({
      user: req.user._id,
      idempotencyKey: idempotency.key,
      fingerprint,
      amount,
      currency,
      orderSnapshot,
    });
    attempt = reservation.attempt;
    if (!reservation.ownsCreation) {
      const response = existingAttemptResponse(attempt, res);
      if (response) return response;
    }
    const order = await razorpayRequest('/orders', {
      amount,
      currency,
      ...(receipt ? { receipt: String(receipt).slice(0, 40) } : {}),
      ...(notes && typeof notes === 'object' ? { notes } : {}),
    });
    razorpayOrderCreated = true;
    attempt.razorpayOrderId = order.id;
    attempt.amount = order.amount;
    attempt.currency = order.currency;
    attempt.razorpayOrder = order;
    attempt.creationStatus = 'ready';
    attempt.creationError = undefined;
    await attempt.save();
    return res.json({ order, attempt: publicAttempt(attempt) });
  } catch (err) {
    if (attempt && !razorpayOrderCreated && attempt.creationStatus === 'creating') {
      try {
        attempt.creationStatus = 'failed';
        attempt.paymentStatus = 'failed';
        attempt.creationError = err.message;
        await attempt.save();
      } catch (_) {
        // Preserve the creating reservation if its state cannot be persisted.
      }
    }
    console.error('Razorpay order creation failed:', err.message);
    return res.status(err.status || 502).json({
      message: razorpayOrderCreated
        ? 'Payment order was created but could not be saved. Retry with the same idempotency key.'
        : err.message || 'Unable to create payment order',
      retryable: razorpayOrderCreated || (err.status || 502) >= 500,
    });
  }
};

exports.getRazorpayPaymentStatus = async (req, res) => {
  try {
    const found = await findOwnedAttempt(req, res);
    if (!found) return;
    const { attempt, razorpayOrderId } = found;
    return res.json({
      razorpayOrderId,
      creationStatus: attempt.creationStatus,
      paymentStatus: attempt.paymentStatus || 'pending',
      paymentVerified: attempt.paymentVerified === true,
      paymentId: attempt.paymentVerified ? attempt.razorpayPaymentId : undefined,
      cartCleanupStatus: attempt.cartCleanupStatus,
      lateCapture: attempt.lateCapture || null,
    });
  } catch (error) {
    console.error('Razorpay payment status lookup failed:', error.message);
    return res.status(500).json({ message: 'Unable to retrieve payment status', retryable: true });
  }
};

exports.recoverRazorpayPayment = async (req, res) => {
  try {
    const found = await findOwnedAttempt(req, res);
    if (!found) return;
    const { attempt, razorpayOrderId } = found;
    if (!attempt.orderSnapshot) {
      return res.status(409).json({ message: 'Payment attempt cannot be recovered', retryable: false });
    }
    const providerState = await inspectRazorpayPaymentState(razorpayOrderId, attempt);
    if (providerState.capturedPayments.length && !providerState.matchingCaptured) {
      return res.status(409).json({ message: 'Captured payment does not match the payment attempt', retryable: false, status: 'unknown' });
    }
    if (!providerState.matchingCaptured) {
      if (attempt.paymentStatus === 'abandoned') {
        return res.status(409).json({ message: 'Payment attempt was abandoned without a captured payment', retryable: false, status: 'abandoned' });
      }
      return res.status(409).json({ message: 'No captured payment was found for this order', retryable: true });
    }

    const order = await confirmCaptured(providerState.matchingCaptured, req.user._id);
    return res.json({ success: true, recovered: true, status: 'captured', orderId: order?._id,
      payment: { id: providerState.matchingCaptured.id, orderId: razorpayOrderId, verified: true } });
  } catch (error) {
    console.error('Razorpay payment recovery failed:', error.message);
    const status = error.status || 502;
    return res.status(status).json({
      message: error.message || 'Unable to recover payment',
      retryable: error.retryable ?? status >= 500,
    });
  }
};

exports.abandonRazorpayPayment = async (req, res) => {
  try {
    const found = await findOwnedAttempt(req, res);
    if (!found) return;
    const { attempt, razorpayOrderId } = found;
    const providerState = await inspectRazorpayPaymentState(razorpayOrderId, attempt);

    if (providerState.capturedPayments.length) {
      if (!providerState.matchingCaptured) {
        return res.status(409).json({ message: 'Captured payment does not match the payment attempt', retryable: false, status: 'unknown' });
      }
      const order = await confirmCaptured(providerState.matchingCaptured, req.user._id);
      return res.json({ success: true, status: 'captured', recovered: true, orderId: order?._id,
        payment: { id: providerState.matchingCaptured.id, orderId: razorpayOrderId, verified: true } });
    }

    if (!providerState.safelyAbandonable) {
      return res.status(409).json({
        message: 'Payment status is pending or unknown; the attempt was preserved',
        retryable: true,
        status: 'pending',
      });
    }

    if (attempt.paymentStatus === 'abandoned') return abandonedResponse(res, razorpayOrderId, attempt);

    const abandoned = await Attempt.findOneAndUpdate(
      { _id: attempt._id, user: req.user._id, paymentStatus: { $in: ['pending', null] }, paymentVerified: { $ne: true } },
      { $set: {
        paymentStatus: 'abandoned',
        abandonedAt: new Date(),
        abandonmentReason: 'provider-confirmed-noncapture',
      } },
      { new: true },
    );
    if (abandoned) return abandonedResponse(res, razorpayOrderId, abandoned);

    const current = await Attempt.findOne({ _id: attempt._id, user: req.user._id });
    if (current?.paymentStatus === 'abandoned') return abandonedResponse(res, razorpayOrderId, current);
    if (current?.paymentStatus === 'captured') {
      const refreshed = await inspectRazorpayPaymentState(razorpayOrderId, current);
      if (refreshed.matchingCaptured) {
        const order = await confirmCaptured(refreshed.matchingCaptured, req.user._id);
        return res.json({ success: true, status: 'captured', recovered: true, orderId: order?._id,
          payment: { id: refreshed.matchingCaptured.id, orderId: razorpayOrderId, verified: true } });
      }
    }
    return res.status(409).json({ message: 'Payment state changed during abandonment; retry status check', retryable: true, status: 'unknown' });
  } catch (error) {
    console.error('Razorpay payment abandonment failed:', error.message);
    const status = error.status || 502;
    return res.status(status).json({
      message: error.message || 'Unable to abandon payment attempt',
      retryable: error.retryable ?? status >= 500,
      status: error.code === 'LATE_CAPTURE_RECONCILIATION_REQUIRED' ? 'late_capture' : 'unknown',
    });
  }
};

exports.verifyRazorpayPayment = async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return res.status(503).json({ message: 'Razorpay is not configured on the server' });
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ message: 'Missing Razorpay payment details' });
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest();
  let received;
  try {
    received = Buffer.from(razorpay_signature, 'hex');
  } catch {
    return res.status(400).json({ message: 'Invalid payment signature' });
  }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    return res.status(400).json({ message: 'Payment verification failed' });
  }
  try {
    const payment = await razorpayRequest(`/payments/${encodeURIComponent(razorpay_payment_id)}`);
    if (payment.order_id !== razorpay_order_id) return res.status(400).json({ message: 'Payment order mismatch' });
    const order = await confirmCaptured(payment, req.user._id);
    return res.json({ success: true, orderId: order?._id,
      payment: { id: razorpay_payment_id, orderId: razorpay_order_id, verified: true } });
  } catch (error) {
    return res.status(error.status || 502).json({ message: error.message || 'Unable to confirm payment' });
  }
};

exports.razorpayWebhook = async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || /^https?:\/\//i.test(secret.trim())) {
    console.error('Razorpay webhook configuration invalid', { code: 'INVALID_WEBHOOK_SECRET' });
    return res.sendStatus(503);
  }
  const signature = req.headers['x-razorpay-signature'];
  if (!Buffer.isBuffer(req.body) || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return res.sendStatus(400);
  const expected = crypto.createHmac('sha256', secret).update(req.body).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return res.sendStatus(400);
  try {
    const event = JSON.parse(req.body.toString('utf8'));
    if (event.event === 'payment.captured') {
      await confirmCaptured(event.payload.payment.entity);
    }
    return res.sendStatus(200);
  } catch (error) {
    if (error.code === 'LATE_CAPTURE_RECONCILIATION_REQUIRED') return res.sendStatus(200);
    // Non-2xx lets Razorpay retry transient DB/queue failures.
    console.error('Payment webhook failed:', error.name);
    return res.sendStatus(500);
  }
};

// Legacy dummy payment controller to simulate payment gateway
exports.processPayment = async (req, res) => {
  try {
    const { amount, currency = 'INR', paymentMethod = 'card', simulate = 'success' } = req.body;

    // Basic validation
    if (!amount || amount <= 0) return res.status(400).json({ message: 'Invalid amount' });

    // Simulate delay
    await new Promise((r) => setTimeout(r, 500));

    if (simulate === 'fail') {
      return res.status(402).json({ status: 'failed', message: 'Payment declined (simulated)' });
    }

    // Return dummy transaction data
    const transaction = {
      id: 'tx_' + Math.random().toString(36).slice(2, 10),
      amount,
      currency,
      method: paymentMethod,
      status: 'success',
      createdAt: new Date(),
    };

    res.json({ status: 'success', transaction });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Payment processing failed' });
  }
};
