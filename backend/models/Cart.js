const mongoose = require('mongoose');

const cartItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  name: { type: String },
  price: { type: Number },
  image: { type: String },
  quantity: {
    type: Number,
    default: 1,
    min: 1,
    max: 10000,
    validate: { validator: Number.isInteger, message: 'Quantity must be an integer' },
  },
}, { _id: false });

const cartSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items: [cartItemSchema],
  paymentCleanupAttempts: { type: [String], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('Cart', cartSchema);
