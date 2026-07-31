const express = require('express');
const router = express.Router();

const {
  initiateKhaltiPayment,
  verifyKhaltiPayment,
} = require('../controllers/paymentController');

const { protect } = require('../middleware/authMiddleware');

// Protect all payment routes
router.use(protect);

// ==========================
// Khalti Payment Routes
// ==========================

// Initiate Khalti Payment
router.post('/khalti/initiate', initiateKhaltiPayment);

// Verify Khalti Payment
router.post('/khalti/verify', verifyKhaltiPayment);

module.exports = router;