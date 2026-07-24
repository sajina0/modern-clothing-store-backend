const crypto = require('crypto');
const pool = require('../dbconfig');
const { finalizeOrderAfterPayment } = require('./orderController');

const KHALTI_BASE_URL = process.env.KHALTI_BASE_URL || 'https://dev.khalti.com/api/v2';
const KHALTI_SECRET_KEY = process.env.KHALTI_SECRET_KEY;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// eSewa v2 (ePay) config — defaults are the public UAT/test credentials
const ESEWA_SECRET_KEY = process.env.ESEWA_SECRET_KEY || '8gBm/:&EnhH.1/q';
const ESEWA_PRODUCT_CODE = process.env.ESEWA_PRODUCT_CODE || 'EPAYTEST';
const ESEWA_FORM_URL = process.env.ESEWA_FORM_URL || 'https://rc-epay.esewa.com.np/api/epay/main/v2/form';
const ESEWA_STATUS_URL = process.env.ESEWA_STATUS_URL || 'https://rc.esewa.com.np/api/epay/transaction/status';

// @desc    Initiate a Khalti payment for an existing order
// @route   POST /api/payment/khalti/initiate
// @access  Private
exports.initiateKhaltiPayment = async (req, res) => {
  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({ success: false, message: 'orderId is required' });
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [orderId]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this order' });
    }

    if (order.is_paid) {
      return res.status(400).json({ success: false, message: 'Order is already paid' });
    }

    // Khalti expects amount in paisa (1 NPR = 100 paisa)
    const amountInPaisa = Math.round(Number(order.total) * 100);

    const payload = {
      return_url: `${FRONTEND_URL}/payment/khalti/callback`,
      website_url: FRONTEND_URL,
      amount: amountInPaisa,
      purchase_order_id: `order_${order.id}`,
      purchase_order_name: `KCC Order #${order.id}`,
    };

    const khaltiRes = await fetch(`${KHALTI_BASE_URL}/epayment/initiate/`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${KHALTI_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const khaltiData = await khaltiRes.json();

    if (!khaltiRes.ok) {
      console.error('Khalti initiate error:', khaltiData);
      return res.status(400).json({
        success: false,
        message: khaltiData.detail || 'Failed to initiate Khalti payment',
      });
    }

    // Store the pidx temporarily so we can verify it later
    await pool.execute(
      'UPDATE orders SET payment_result = ? WHERE id = ?',
      [JSON.stringify({ pidx: khaltiData.pidx, status: 'initiated' }), order.id]
    );

    res.status(200).json({
      success: true,
      paymentUrl: khaltiData.payment_url,
      pidx: khaltiData.pidx,
    });
  } catch (error) {
    console.error('initiateKhaltiPayment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Verify a Khalti payment after user returns from the gateway
// @route   POST /api/payment/khalti/verify
// @access  Private
exports.verifyKhaltiPayment = async (req, res) => {
  try {
    const { pidx, orderId } = req.body;

    if (!pidx || !orderId) {
      return res.status(400).json({ success: false, message: 'pidx and orderId are required' });
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [orderId]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this order' });
    }

    // Ask Khalti directly whether this payment actually succeeded — never trust the frontend
    const lookupRes = await fetch(`${KHALTI_BASE_URL}/epayment/lookup/`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${KHALTI_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pidx }),
    });

    const lookupData = await lookupRes.json();

    if (!lookupRes.ok) {
      console.error('Khalti lookup error:', lookupData);
      return res.status(400).json({ success: false, message: 'Failed to verify payment' });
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

    // Payment confirmed by Khalti — mark order paid
    await pool.execute(
      'UPDATE orders SET is_paid = 1, paid_at = NOW(), status = ?, payment_result = ? WHERE id = ?',
      ['processing', JSON.stringify(lookupData), order.id]
    );

    // Only commit stock/cart the first time this order is confirmed paid —
    // guards against the callback or a page refresh triggering verify twice.
    if (!order.is_paid) {
      await finalizeOrderAfterPayment(order);
    }

    const [updatedRows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [order.id]);

    res.status(200).json({
      success: true,
      message: 'Payment verified successfully',
      data: updatedRows[0],
    });
  } catch (error) {
    console.error('verifyKhaltiPayment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Build the signed form fields needed to POST to eSewa's payment page
// @route   POST /api/payment/esewa/initiate
// @access  Private
exports.initiateEsewaPayment = async (req, res) => {
  try {
    const { orderId } = req.body;

    if (!orderId) {
      return res.status(400).json({ success: false, message: 'orderId is required' });
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [orderId]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this order' });
    }

    if (order.is_paid) {
      return res.status(400).json({ success: false, message: 'Order is already paid' });
    }

    const amount = Number(order.total).toFixed(2);
    // eSewa requires a unique transaction id per attempt — combine order id + timestamp
    const transactionUuid = `order-${order.id}-${Date.now()}`;

    const signedFieldNames = 'total_amount,transaction_uuid,product_code';
    const messageToSign = `total_amount=${amount},transaction_uuid=${transactionUuid},product_code=${ESEWA_PRODUCT_CODE}`;
    const signature = crypto
      .createHmac('sha256', ESEWA_SECRET_KEY)
      .update(messageToSign)
      .digest('base64');

    // Save the transaction id so we can verify it later, without trusting the frontend
    await pool.execute(
      'UPDATE orders SET payment_result = ? WHERE id = ?',
      [JSON.stringify({ transactionUuid, status: 'initiated' }), order.id]
    );

    res.status(200).json({
      success: true,
      formUrl: ESEWA_FORM_URL,
      fields: {
        amount,
        tax_amount: '0',
        total_amount: amount,
        transaction_uuid: transactionUuid,
        product_code: ESEWA_PRODUCT_CODE,
        product_service_charge: '0',
        product_delivery_charge: '0',
        success_url: `${FRONTEND_URL}/payment/esewa/callback`,
        failure_url: `${FRONTEND_URL}/payment/esewa/callback?status=failed`,
        signed_field_names: signedFieldNames,
        signature,
      },
    });
  } catch (error) {
    console.error('initiateEsewaPayment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Verify an eSewa payment after user returns from the gateway
// @route   POST /api/payment/esewa/verify
// @access  Private
exports.verifyEsewaPayment = async (req, res) => {
  try {
    const { orderId, transactionUuid } = req.body;

    if (!orderId || !transactionUuid) {
      return res.status(400).json({ success: false, message: 'orderId and transactionUuid are required' });
    }

    const [rows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [orderId]);
    const order = rows[0];

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not authorized for this order' });
    }

    const amount = Number(order.total).toFixed(2);

    // Ask eSewa directly whether this transaction actually succeeded
    const statusUrl = `${ESEWA_STATUS_URL}/?product_code=${ESEWA_PRODUCT_CODE}&total_amount=${amount}&transaction_uuid=${transactionUuid}`;
    const statusRes = await fetch(statusUrl);
    const statusData = await statusRes.json();

    if (!statusRes.ok) {
      console.error('eSewa status check error:', statusData);
      return res.status(400).json({ success: false, message: 'Failed to verify payment with eSewa' });
    }

    if (statusData.status !== 'COMPLETE') {
      await pool.execute(
        'UPDATE orders SET payment_result = ? WHERE id = ?',
        [JSON.stringify(statusData), order.id]
      );
      return res.status(400).json({
        success: false,
        message: `Payment not completed (status: ${statusData.status})`,
      });
    }

    // Payment confirmed by eSewa — mark order paid
    await pool.execute(
      'UPDATE orders SET is_paid = 1, paid_at = NOW(), status = ?, payment_result = ? WHERE id = ?',
      ['processing', JSON.stringify(statusData), order.id]
    );

    // Only commit stock/cart the first time this order is confirmed paid —
    // guards against the callback or a page refresh triggering verify twice.
    if (!order.is_paid) {
      await finalizeOrderAfterPayment(order);
    }

    const [updatedRows] = await pool.execute('SELECT * FROM orders WHERE id = ? LIMIT 1', [order.id]);

    res.status(200).json({
      success: true,
      message: 'Payment verified successfully',
      data: updatedRows[0],
    });
  } catch (error) {
    console.error('verifyEsewaPayment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};