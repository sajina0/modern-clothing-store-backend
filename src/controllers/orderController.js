const pool = require('../dbconfig');

const parseJson = (value) => {
  if (!value) return [];
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (error) {
      return [];
    }
  }
  return value;
};

const formatOrder = (row) => ({
  id: row.id,
  user: row.user_id,
  items: parseJson(row.items),
  shippingAddress: row.shipping_address,
  paymentMethod: row.payment_method,
  subtotal: Number(row.subtotal || 0),
  shippingCost: Number(row.shipping_cost || 0),
  tax: Number(row.tax || 0),
  discount: Number(row.discount || 0),
  total: Number(row.total || 0),
  status: row.status,
  isPaid: Boolean(row.is_paid),
  paidAt: row.paid_at,
  isDelivered: Boolean(row.is_delivered),
  deliveredAt: row.delivered_at,
  trackingNumber: row.tracking_number,
  cancelledAt: row.cancelled_at,
  cancellationReason: row.cancellation_reason,
  paymentResult: row.payment_result,
  notes: row.notes,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const getCartItems = async (userId) => {
  const [cartRows] = await pool.execute('SELECT id FROM carts WHERE user_id = ? LIMIT 1', [userId]);
  const cart = cartRows[0];
  if (!cart) return [];

  const [rows] = await pool.execute(
    'SELECT id, product_id, size, color, quantity, price FROM cart_items WHERE cart_id = ? ORDER BY id ASC',
    [cart.id]
  );
  return rows;
};

const getProductById = async (productId) => {
  const [rows] = await pool.execute('SELECT id, name, sizes, stock FROM products WHERE id = ? LIMIT 1', [productId]);
  return rows[0];
};

const updateProductStock = async (productId, size, quantity, operation) => {
  const product = await getProductById(productId);
  if (!product) return;

  const sizes = parseJson(product.sizes);
  const sizeIndex = sizes.findIndex((entry) => entry.size === size);

  if (sizeIndex === -1) {
    // No per-size stock tracking — adjust the flat stock column instead
    const delta = operation === 'decrease' ? -Number(quantity) : Number(quantity);
    await pool.execute('UPDATE products SET stock = GREATEST(stock + ?, 0) WHERE id = ?', [delta, productId]);
    return;
  }

  if (operation === 'decrease') {
    sizes[sizeIndex].quantity = Number(sizes[sizeIndex].quantity || 0) - Number(quantity);
  } else {
    sizes[sizeIndex].quantity = Number(sizes[sizeIndex].quantity || 0) + Number(quantity);
  }

  await pool.execute('UPDATE products SET sizes = ? WHERE id = ?', [JSON.stringify(sizes), productId]);
};

// Payment methods that require the customer to complete an external gateway step
// before we should treat the order as "committed" (stock decremented, cart cleared).
const METHODS_REQUIRING_PAYMENT_CONFIRMATION = ['esewa', 'khalti'];

// Called once a payment is actually confirmed (by the eSewa/Khalti verify handlers).
// Decrements stock for the items on the order and clears the customer's cart.
// Safe to call more than once — updateProductStock/DELETE are idempotent-ish per order,
// but callers should still guard on order.is_paid to avoid double-decrementing stock.
exports.finalizeOrderAfterPayment = async (order) => {
  const items = parseJson(order.items);

  for (const item of items) {
    await updateProductStock(item.productId, item.size, item.quantity, 'decrease');
  }

  const [cartRows] = await pool.execute('SELECT id FROM carts WHERE user_id = ? LIMIT 1', [order.user_id]);
  if (cartRows[0]) {
    await pool.execute('DELETE FROM cart_items WHERE cart_id = ?', [cartRows[0].id]);
  }
};

// @desc    Create new order
// @route   POST /api/orders
// @access  Private
exports.createOrder = async (req, res) => {
  try {
    const { shippingAddress, paymentMethod, notes } = req.body;
    const cartItems = await getCartItems(req.user.id);

    if (!cartItems || cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Cart is empty'
      });
    }

    for (const item of cartItems) {
      const product = await getProductById(item.product_id);
      if (!product) {
        return res.status(400).json({
          success: false,
          message: 'One or more products are no longer available'
        });
      }

      const sizes = parseJson(product.sizes);
      const sizeStock = sizes.find((entry) => entry.size === item.size);

      if (sizeStock) {
        if (Number(sizeStock.quantity || 0) < Number(item.quantity || 0)) {
          return res.status(400).json({
            success: false,
            message: `Not enough stock for ${product.name} size ${item.size}`
          });
        }
      } else {
        // No per-size tracking for this product — check the flat stock column instead
        if (Number(product.stock || 0) < Number(item.quantity || 0)) {
          return res.status(400).json({
            success: false,
            message: `Not enough stock for ${product.name}`
          });
        }
      }
    }

    const subtotal = cartItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
    const shippingCost = subtotal > 50 ? 0 : 10;
    const tax = subtotal * 0.08;
    const total = subtotal + shippingCost + tax;

    const orderItems = cartItems.map((item) => ({
      productId: item.product_id,
      quantity: item.quantity,
      size: item.size,
      color: item.color,
      price: item.price
    }));

    const [result] = await pool.execute(
      'INSERT INTO orders (user_id, items, shipping_address, payment_method, subtotal, shipping_cost, tax, discount, total, notes, status, is_paid, is_delivered, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())',
      [req.user.id, JSON.stringify(orderItems), JSON.stringify(shippingAddress), paymentMethod, subtotal, shippingCost, tax, 0, total, notes || null, 'pending', 0, 0]
    );

    // For Cash on Delivery there's no separate payment step, so commit right away:
    // decrement stock and clear the cart now. For eSewa/Khalti, the order exists
    // as "pending, unpaid" but stock and cart are left untouched until the payment
    // gateway confirms the transaction (see verifyKhaltiPayment/verifyEsewaPayment
    // in paymentController.js, which call finalizeOrderAfterPayment). This avoids
    // committing inventory/cart for a payment that's abandoned or fails.
    if (!METHODS_REQUIRING_PAYMENT_CONFIRMATION.includes(paymentMethod)) {
      for (const item of cartItems) {
        await updateProductStock(item.product_id, item.size, item.quantity, 'decrease');
      }

      const [cartRows] = await pool.execute('SELECT id FROM carts WHERE user_id = ? LIMIT 1', [req.user.id]);
      if (cartRows[0]) {
        await pool.execute('DELETE FROM cart_items WHERE cart_id = ?', [cartRows[0].id]);
      }
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [result.insertId]);

    res.status(201).json({
      success: true,
      data: formatOrder(rows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get all orders
// @route   GET /api/orders
// @access  Private
exports.getOrders = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC',
      [req.user.id]
    );

    res.status(200).json({
      success: true,
      data: rows.map(formatOrder)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get single order
// @route   GET /api/orders/:id
// @access  Private
exports.getOrder = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    if (Number(order.user_id) !== Number(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to view this order'
      });
    }

    res.status(200).json({
      success: true,
      data: formatOrder(order)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private/Admin
exports.updateOrderStatus = async (req, res) => {
  try {
    const { status, trackingNumber } = req.body;
    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    const updates = [];
    const values = [];

    updates.push('status = ?');
    values.push(status);

    if (trackingNumber) {
      updates.push('tracking_number = ?');
      values.push(trackingNumber);
    }

    if (status === 'delivered') {
      updates.push('is_delivered = ?');
      values.push(1);
      updates.push('delivered_at = NOW()');
    }

    if (status === 'cancelled') {
      updates.push('cancelled_at = NOW()');
      const items = parseJson(order.items);
      for (const item of items) {
        await updateProductStock(item.productId, item.size, item.quantity, 'increase');
      }
    }

    values.push(req.params.id);
    await pool.execute(`UPDATE orders SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updatedRows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);

    res.status(200).json({
      success: true,
      data: formatOrder(updatedRows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Cancel order
// @route   PUT /api/orders/:id/cancel
// @access  Private
exports.cancelOrder = async (req, res) => {
  try {
    const { cancellationReason } = req.body;
    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to cancel this order'
      });
    }

    if (order.status !== 'pending' && order.status !== 'processing') {
      return res.status(400).json({
        success: false,
        message: 'Order cannot be cancelled at this stage'
      });
    }

    const items = parseJson(order.items);
    for (const item of items) {
      await updateProductStock(item.productId, item.size, item.quantity, 'increase');
    }

    await pool.execute(
      'UPDATE orders SET status = ?, cancelled_at = NOW(), cancellation_reason = ? WHERE id = ?',
      ['cancelled', cancellationReason || 'Customer requested cancellation', req.params.id]
    );

    const [updatedRows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);

    res.status(200).json({
      success: true,
      data: formatOrder(updatedRows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Process payment
// @route   POST /api/orders/:id/pay
// @access  Private
exports.processPayment = async (req, res) => {
  try {
    const { paymentResult } = req.body;
    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to pay for this order'
      });
    }

    await pool.execute(
      'UPDATE orders SET is_paid = ?, paid_at = NOW(), payment_result = ? WHERE id = ?',
      [1, JSON.stringify(paymentResult), req.params.id]
    );

    const [updatedRows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [req.params.id]);

    res.status(200).json({
      success: true,
      data: formatOrder(updatedRows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};