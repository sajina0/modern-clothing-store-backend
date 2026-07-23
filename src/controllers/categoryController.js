const pool = require('../dbconfig');
const slugify = require('slugify');

const normalizeImage = (value) => {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (error) {
      return { url: value };
    }
  }
  return value;
};

const formatCategory = (row) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description,
  image: normalizeImage(row.image),
  parentCategory: row.parent_id,
  isActive: Boolean(row.is_active),
  order: row.sort_order || 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  subcategories: []
});

const formatProduct = (row) => ({
  id: row.id,
  name: row.product_name,
  slug: row.product_slug,
  description: row.description,
  price: row.price,
  category: {
    id: row.category_id,
    name: row.category_name,
    slug: row.category_slug
  },
  isActive: Boolean(row.is_active),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

// @desc    Get all categories
// @route   GET /api/categories
// @access  Public
exports.getCategories = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
    );

    const categories = rows.map(formatCategory);
    const subcategories = categories.filter((category) => category.parentCategory);
    const parents = categories.filter((category) => !category.parentCategory);

    subcategories.forEach((subcategory) => {
      const parent = parents.find((item) => item.id === subcategory.parentCategory);
      if (parent) {
        parent.subcategories.push(subcategory);
      }
    });

    res.status(200).json({
      success: true,
      data: parents
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get single category
// @route   GET /api/categories/:id
// @access  Public
exports.getCategory = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [req.params.id]);
    const category = rows[0];

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    const [subRows] = await pool.execute(
      'SELECT * FROM categories WHERE parent_id = ? ORDER BY sort_order ASC, created_at ASC',
      [category.id]
    );

    const data = formatCategory(category);
    data.subcategories = subRows.map(formatCategory);

    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Create category
// @route   POST /api/categories
// @access  Private/Admin
exports.createCategory = async (req, res) => {
  try {
    const { name, description, parentCategory } = req.body;

    const [existingRows] = await pool.execute('SELECT id FROM categories WHERE name = ? LIMIT 1', [name]);
    if (existingRows[0]) {
      return res.status(400).json({
        success: false,
        message: 'Category already exists'
      });
    }

    const image = req.file
      ? JSON.stringify({ url: req.file.path, publicId: req.file.filename })
      : null;

    const [result] = await pool.execute(
      'INSERT INTO categories (name, slug, description, image, parent_id, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        name,
        slugify(name, { lower: true }),
        description || null,
        image,
        parentCategory || null,
        1,
        0
      ]
    );

    const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [result.insertId]);

    res.status(201).json({
      success: true,
      data: formatCategory(rows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Update category
// @route   PUT /api/categories/:id
// @access  Private/Admin
exports.updateCategory = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [req.params.id]);
    const category = rows[0];

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    const updates = [];
    const values = [];

    if (req.body.name && req.body.name !== category.name) {
      updates.push('name = ?');
      values.push(req.body.name);
      updates.push('slug = ?');
      values.push(slugify(req.body.name, { lower: true }));
    }

    if (req.body.description !== undefined) {
      updates.push('description = ?');
      values.push(req.body.description);
    }

    if (req.body.parentCategory !== undefined) {
      updates.push('parent_id = ?');
      values.push(req.body.parentCategory || null);
    }

    if (req.body.isActive !== undefined) {
      updates.push('is_active = ?');
      values.push(req.body.isActive ? 1 : 0);
    }

    if (req.body.order !== undefined) {
      updates.push('sort_order = ?');
      values.push(req.body.order);
    }

    if (req.file) {
      updates.push('image = ?');
      values.push(JSON.stringify({ url: req.file.path, publicId: req.file.filename }));
    }

    if (updates.length === 0) {
      return res.status(200).json({
        success: true,
        data: formatCategory(category)
      });
    }

    values.push(req.params.id);
    await pool.execute(`UPDATE categories SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updatedRows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [req.params.id]);

    res.status(200).json({
      success: true,
      data: formatCategory(updatedRows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Delete category
// @route   DELETE /api/categories/:id
// @access  Private/Admin
exports.deleteCategory = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [req.params.id]);
    const category = rows[0];

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    const [productRows] = await pool.execute('SELECT COUNT(*) AS count FROM products WHERE category_id = ?', [category.id]);
    if (productRows[0].count > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category. It has ${productRows[0].count} products.`
      });
    }

    const [subcategoryRows] = await pool.execute('SELECT id FROM categories WHERE parent_id = ?', [category.id]);
    if (subcategoryRows.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete category. It has subcategories.'
      });
    }

    await pool.execute('DELETE FROM categories WHERE id = ?', [category.id]);

    res.status(200).json({
      success: true,
      message: 'Category deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get category products
// @route   GET /api/categories/:id/products
// @access  Public
exports.getCategoryProducts = async (req, res) => {
  try {
    const [categoryRows] = await pool.execute('SELECT * FROM categories WHERE id = ? LIMIT 1', [req.params.id]);
    const category = categoryRows[0];

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    const [rows] = await pool.execute(
      `SELECT p.id, p.name AS product_name, p.slug AS product_slug, p.description, p.price,
              c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
              p.is_active, p.created_at, p.updated_at
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.category_id = ? AND p.is_active = 1
       ORDER BY p.created_at DESC`,
      [category.id]
    );

    res.status(200).json({
      success: true,
      data: rows.map(formatProduct)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};