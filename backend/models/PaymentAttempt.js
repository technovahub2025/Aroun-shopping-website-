const mongoose = require('mongoose');
const paymentAttemptSchema = new mongoose.Schema({
  razorpayOrderId: { type: String, unique: true, sparse: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: Number,
  currency: String,
  orderSnapshot: mongoose.Schema.Types.Mixed,
  razorpayPaymentId: { type: String, unique: true, sparse: true },
  paymentVerified: { type: Boolean, default: false },
  paymentVerifiedAt: Date,
  paymentStatus: {
    type: String,
    enum: ['pending', 'captured', 'failed', 'cancelled', 'expired', 'abandoned'],
    default: 'pending',
  },
  abandonedAt: Date,
  abandonmentReason: String,
  lateCapture: mongoose.Schema.Types.Mixed,
  idempotencyKey: String,
  checkoutFingerprint: String,
  creationStatus: { type: String, enum: ['creating', 'failed', 'ready', 'expired'], default: 'creating' },
  razorpayOrder: mongoose.Schema.Types.Mixed,
  creationError: String,
  cartCleanupStatus: { type: String, enum: ['pending', 'processing', 'completed', 'failed'], default: 'pending' },
  cartCleanupStartedAt: Date,
  cartCleanupError: String,
  cartCleanupAt: Date,
}, { timestamps: true });

paymentAttemptSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

module.exports = mongoose.model('PaymentAttempt', paymentAttemptSchema);
