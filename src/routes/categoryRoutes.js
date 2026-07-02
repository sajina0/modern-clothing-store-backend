const express = require('express');
const router = express.Router();
const {
  getCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
  getCategoryProducts
} = require('../controllers/categoryController');
const { protect, authorize } = require('../middleware/auth');
const { uploadSingle, handleUploadError } = require('../middleware/upload');

router.route('/')
  .get(getCategories)
  .post(
    protect,
    authorize('admin'),
    uploadSingle,
    handleUploadError,
    createCategory
  );

router.route('/:id')
  .get(getCategory)
  .put(
    protect,
    authorize('admin'),
    uploadSingle,
    handleUploadError,
    updateCategory
  )
  .delete(protect, authorize('admin'), deleteCategory);

router.get('/:id/products', getCategoryProducts);

module.exports = router;