const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const {
  // Dashboard
  getStats,
  getAnalytics,
  getRevenueBreakdown,
  
  // User Management
  getUsers,
  getUser,
  updateUser,
  updateUserRole,
  deleteUser,
  toggleUserBlock,
  
  // Order Management
  getAllOrders,
  getOrderDetails,
  updateOrderStatus,
  bulkUpdateOrderStatus,
  generateInvoice,
  
  // Product Management
  getAdminProducts,
  getLowStockProducts,
  updateProductStock,
  
  // Category Management
  getAdminCategories,
  reorderCategories,
  
  // Coupon Management
  createCoupon,
  getCoupons,
  updateCoupon,
  deleteCoupon,
  
  // Reports
  generateSalesReport,
  exportProducts,
  
  // System
  getSystemHealth,
  clearCache,
  getActivityLogs
} = require('../controllers/adminController');

// Protect all admin routes with authentication and admin role
router.use(protect, authorize('admin'));

// ==================== DASHBOARD ====================
router.get('/stats', getStats);
router.get('/analytics', getAnalytics);
router.get('/revenue', getRevenueBreakdown);

// ==================== USER MANAGEMENT ====================
router.get('/users', getUsers);
router.route('/users/:id')
  .get(getUser)
  .put(updateUser)
  .delete(deleteUser);
router.put('/users/:id/role', updateUserRole);
router.put('/users/:id/block', toggleUserBlock);

// ==================== ORDER MANAGEMENT ====================
router.get('/orders', getAllOrders);
router.get('/orders/:id', getOrderDetails);
router.put('/orders/:id/status', updateOrderStatus);
router.put('/orders/bulk/status', bulkUpdateOrderStatus);
router.get('/orders/:id/invoice', generateInvoice);

// ==================== PRODUCT MANAGEMENT ====================
router.get('/products', getAdminProducts);
router.get('/products/low-stock', getLowStockProducts);
router.put('/products/:id/stock', updateProductStock);

// ==================== CATEGORY MANAGEMENT ====================
router.get('/categories', getAdminCategories);
router.put('/categories/reorder', reorderCategories);

// ==================== COUPON MANAGEMENT ====================
router.route('/coupons')
  .get(getCoupons)
  .post(createCoupon);
router.route('/coupons/:id')
  .put(updateCoupon)
  .delete(deleteCoupon);

// ==================== REPORTS ====================
router.get('/reports/sales', generateSalesReport);
router.get('/export/products', exportProducts);

// ==================== SYSTEM ====================
router.get('/system/health', getSystemHealth);
router.post('/system/clear-cache', clearCache);
router.get('/system/logs', getActivityLogs);

module.exports = router;