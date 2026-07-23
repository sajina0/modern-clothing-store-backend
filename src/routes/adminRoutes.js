const express = require('express');
const router = express.Router();
const {
  getStats,
  getAnalytics,
  getUsers,
  getUser,
  updateUserRole,
  deleteUser,
  getAllOrders
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/authMiddleware');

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