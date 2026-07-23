const express = require('express');
const router = express.Router();
const {
  getProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  addReview,
  getFeaturedProducts,
  getRelatedProducts
} = require('../controllers/productController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { uploadMultiple, handleUploadError } = require('../middleware/uploadMiddleware');

router.route('/')
  .get(getProducts)
  .post(
    protect,
    authorize('admin'),
    uploadMultiple,
    handleUploadError,
    createProduct
  );

router.get('/featured', getFeaturedProducts);
router.get('/:id/related', getRelatedProducts);

router.route('/:id')
  .get(getProduct)
  .put(
    protect,
    authorize('admin'),
    uploadMultiple,
    handleUploadError,
    updateProduct
  )
  .delete(protect, authorize('admin'), deleteProduct);

router.post('/:id/reviews', protect, addReview);

module.exports = router;