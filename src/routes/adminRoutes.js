const express = require('express');
const router = express.Router();
const {
  getStats,
  getUsers,
  getUser,
  updateUserRole,
  deleteUser,
  getAllOrders,
  getAnalytics
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

// All admin routes are protected and require admin role
router.use(protect, authorize('admin'));

router.get('/stats', getStats);
router.get('/analytics', getAnalytics);

router.get('/users', getUsers);
router.route('/users/:id')
  .get(getUser)
  .delete(deleteUser);
router.put('/users/:id/role', updateUserRole);

router.get('/orders', getAllOrders);

module.exports = router;