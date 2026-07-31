const pool = require('../dbconfig');
const { finalizeOrderAfterPayment } = require('./orderController');

const KHALTI_BASE_URL =
  process.env.KHALTI_BASE_URL || 'https://dev.khalti.com/api/v2';
const KHALTI_SECRET_KEY = process.env.KHALTI_SECRET_KEY;
const FRONTEND_URL =
  process.env.FRONTEND_URL || 'http://localhost:5173';

// @desc    Initiate a Khalti payment
// @route   POST /api/payment/khalti/initiate
// @access  Private
exports.initiateKhaltiPayment = async (req, res) => {
  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: 'orderId is required',
      });
    }

    const [rows] = await pool.execute(
      'SELECT * FROM orders WHERE id = ? LIMIT 1',
      [orderId]
    );

    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized for this order',
      });
    }

    if (order.is_paid) {
      return res.status(400).json({
        success: false,
        message: 'Order is already paid',
      });
    }

    const amountInPaisa = Math.round(Number(order.total) * 100);

    const payload = {
      return_url: `${FRONTEND_URL}/payment/khalti/callback`,
      website_url: FRONTEND_URL,
      amount: amountInPaisa,
      purchase_order_id: `order_${order.id}`,
      purchase_order_name: `KCC Order #${order.id}`,
    };

    const khaltiRes = await fetch(
      `${KHALTI_BASE_URL}/epayment/initiate/`,
      {
        method: 'POST',
        headers: {
          Authorization: `Key ${KHALTI_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    const khaltiData = await khaltiRes.json();

    if (!khaltiRes.ok) {
      console.error('Khalti initiate error:', khaltiData);

      return res.status(400).json({
        success: false,
        message:
          khaltiData.detail || 'Failed to initiate Khalti payment',
      });
    }

    await pool.execute(
      'UPDATE orders SET payment_result = ? WHERE id = ?',
      [
        JSON.stringify({
          pidx: khaltiData.pidx,
          status: 'initiated',
        }),
        order.id,
      ]
    );

    return res.status(200).json({
      success: true,
      paymentUrl: khaltiData.payment_url,
      pidx: khaltiData.pidx,
    });
  } catch (error) {
    console.error('initiateKhaltiPayment error:', error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// @desc    Verify Khalti payment
// @route   POST /api/payment/khalti/verify
// @access  Private
exports.verifyKhaltiPayment = async (req, res) => {
  try {
    const { pidx, orderId } = req.body;

    if (!pidx || !orderId) {
      return res.status(400).json({
        success: false,
        message: 'pidx and orderId are required',
      });
    }

    const [rows] = await pool.execute(
      'SELECT * FROM orders WHERE id = ? LIMIT 1',
      [orderId]
    );

    const order = rows[0];

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found',
      });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized for this order',
      });
    }

    const lookupRes = await fetch(
      `${KHALTI_BASE_URL}/epayment/lookup/`,
      {
        method: 'POST',
        headers: {
          Authorization: `Key ${KHALTI_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pidx }),
      }
    );

    const lookupData = await lookupRes.json();

    if (!lookupRes.ok) {
      console.error('Khalti lookup error:', lookupData);

      return res.status(400).json({
        success: false,
        message: 'Failed to verify payment',
      });
    }

    if (lookupData.status !== 'Completed') {
      await pool.execute(
        'UPDATE orders SET payment_result = ? WHERE id = ?',
        [JSON.stringify(lookupData), order.id]
      );

      return res.status(400).json({
        success: false,
        message: `Payment not completed (status: ${lookupData.status})`,
      });
    }

    await pool.execute(
      `UPDATE orders
       SET is_paid = 1,
           paid_at = NOW(),
           status = ?,
           payment_result = ?
       WHERE id = ?`,
      [
        'processing',
        JSON.stringify(lookupData),
        order.id,
      ]
    );

    if (!order.is_paid) {
      await finalizeOrderAfterPayment(order);
    }

    const [updatedRows] = await pool.execute(
      'SELECT * FROM orders WHERE id = ? LIMIT 1',
      [order.id]
    );

    return res.status(200).json({
      success: true,
      message: 'Payment verified successfully',
      data: updatedRows[0],
    });
  } catch (error) {
    console.error('verifyKhaltiPayment error:', error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};