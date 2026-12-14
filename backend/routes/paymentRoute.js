const express = require('express');
const router = express.Router();
const {
  processPayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
  getRazorpayPaymentStatus,
  recoverRazorpayPayment,
  abandonRazorpayPayment,
} = require('../controllers/paymentController');
const { protect } = require('../middleware/authmiddleware');
router.post('/webhook', require('../controllers/paymentController').razorpayWebhook);

// Protected payment endpoint (dummy)
router.post('/payment/create-order', protect, processPayment);

router.post('/create-order', protect, createRazorpayOrder);
router.post('/verify', protect, verifyRazorpayPayment);
router.get('/status/:razorpayOrderId', protect, getRazorpayPaymentStatus);
router.post('/recover/:razorpayOrderId', protect, recoverRazorpayPayment);
router.post('/abandon/:razorpayOrderId', protect, abandonRazorpayPayment);

// Legacy dummy payment endpoint
router.post('/', protect, processPayment);

module.exports = router;
