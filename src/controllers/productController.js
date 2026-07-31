const pool = require('../dbconfig');
const slugify = require('slugify');

const parseJson = (value, fallback = []) => {
  if (!value) return fallback;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed || fallback;
    } catch (error) {
      return fallback;
    }
  }
  return value;
};

const serializeJson = (value) => {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
};

const formatProduct = (row) => {
  const images = parseJson(row.images, []);
  const sizes = parseJson(row.sizes, []);
  const colors = parseJson(row.colors, []);
  const dimensions = parseJson(row.dimensions, {});
  const reviews = parseJson(row.reviews, []);
  const tags = parseJson(row.tags, []);
  const features = parseJson(row.features, []);

  const price = Number(row.price || 0);
  const salePercentage = Number(row.sale_percentage || 0);
  const discountedPrice = row.is_on_sale && salePercentage > 0 ? price * (1 - salePercentage / 100) : price;

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    price,
    comparePrice: row.compare_price ? Number(row.compare_price) : null,
    costPerItem: row.cost_per_item ? Number(row.cost_per_item) : null,
    category: row.category_id
      ? {
          id: row.category_id,
          name: row.category_name,
          slug: row.category_slug
        }
      : null,
    brand: row.brand,
    images,
    sizes,
    colors,
    material: row.material,
    careInstructions: row.care_instructions || row.careInstructions,
    weight: row.weight,
    dimensions,
    rating: Number(row.rating || 0),
    numReviews: Number(row.num_reviews || 0),
    reviews,
    tags,
    features,
    isActive: Boolean(row.is_active),
    isDeleted: Boolean(row.is_deleted),
    deletedAt: row.deleted_at || null,
    isFeatured: Boolean(row.is_featured),
    isOnSale: Boolean(row.is_on_sale),
    salePercentage,
    views: Number(row.views || 0),
    purchaseCount: Number(row.purchase_count || 0),
    stock: Number(row.stock || 0),
    discountedPrice,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

const buildProductQuery = (reqQuery) => {
  const {
    keyword,
    category,
    brand,
    minPrice,
    maxPrice,
    size,
    color,
    sort,
    featured,
    onSale,
    rating
  } = reqQuery;

  const whereClauses = ['p.is_active = 1', 'p.is_deleted = 0'];
  const params = [];

  if (keyword) {
    whereClauses.push('(p.name LIKE ? OR p.description LIKE ?)');
    params.push(`%${keyword}%`, `%${keyword}%`);
  }

  if (category) {
    whereClauses.push('p.category_id = ?');
    params.push(category);
  }

  if (brand) {
    const brands = brand.split(',').map((item) => item.trim()).filter(Boolean);
    if (brands.length > 0) {
      whereClauses.push(`p.brand IN (${brands.map(() => '?').join(', ')})`);
      params.push(...brands);
    }
  }

  if (minPrice || maxPrice) {
    if (minPrice) {
      whereClauses.push('p.price >= ?');
      params.push(parseFloat(minPrice));
    }
    if (maxPrice) {
      whereClauses.push('p.price <= ?');
      params.push(parseFloat(maxPrice));
    }
  }

  if (size) {
    const sizes = size.split(',').map((item) => item.trim()).filter(Boolean);
    if (sizes.length > 0) {
      const placeholders = sizes.map(() => '?').join(', ');
      whereClauses.push(`JSON_CONTAINS(p.sizes, JSON_ARRAY(${placeholders}))`);
      params.push(...sizes.map((item) => item));
    }
  }

  if (color) {
    const colors = color.split(',').map((item) => item.trim()).filter(Boolean);
    if (colors.length > 0) {
      const placeholders = colors.map(() => '?').join(', ');
      whereClauses.push(`JSON_CONTAINS(p.colors, JSON_ARRAY(${placeholders}))`);
      params.push(...colors.map((item) => item));
    }
  }

  if (featured === 'true') {
    whereClauses.push('p.is_featured = 1');
  }

  if (onSale === 'true') {
    whereClauses.push('p.is_on_sale = 1');
  }

  if (rating) {
    whereClauses.push('p.rating >= ?');
    params.push(parseFloat(rating));
  }

  let orderBy = 'p.created_at DESC';
  switch (sort) {
    case 'price-asc':
      orderBy = 'p.price ASC';
      break;
    case 'price-desc':
      orderBy = 'p.price DESC';
      break;
    case 'rating':
      orderBy = 'p.rating DESC';
      break;
    case 'popular':
      orderBy = 'p.purchase_count DESC';
      break;
    case 'newest':
    default:
      orderBy = 'p.created_at DESC';
  }

  return { whereClauses, params, orderBy };
};

// @desc    Get all products
// @route   GET /api/products
// @access  Public
exports.getProducts = async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const pageNumber = parseInt(page, 10) || 1;
    const limitNumber = parseInt(limit, 10) || 10;
    const offset = (pageNumber - 1) * limitNumber;
    const { whereClauses, params, orderBy } = buildProductQuery(req.query);

    const [rows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY ${orderBy}
       LIMIT ?, ?`,
      [...params, offset, limitNumber]
    );

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${whereClauses.join(' AND ')}`,
      params
    );

    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.ceil(total / limitNumber);

    res.status(200).json({
      success: true,
      data: rows.map(formatProduct),
      pagination: {
        total,
        totalPages,
        currentPage: pageNumber,
        limit: limitNumber,
        hasNext: pageNumber < totalPages,
        hasPrev: pageNumber > 1
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get single product
// @route   GET /api/products/:id
// @access  Public
exports.getProduct = async (req, res) => {
  try {
    await pool.execute('UPDATE products SET views = views + 1 WHERE id = ?', [req.params.id]);

    const [rows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? LIMIT 1`,
      [req.params.id]
    );

    const product = rows[0];
    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    res.status(200).json({
      success: true,
      data: formatProduct(product)
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Create product
// @route   POST /api/products
// @access  Private/Admin
exports.createProduct = async (req, res) => {
  try {
    const productData = { ...req.body };
    const categoryId = productData.category || productData.category_id;

    const [categoryRows] = await pool.execute('SELECT id FROM categories WHERE id = ? LIMIT 1', [categoryId]);
    if (!categoryRows[0]) {
      return res.status(400).json({
        success: false,
        message: 'Category not found'
      });
    }

    const images = req.files && req.files.length > 0
      ? req.files.map((file, index) => ({
          url: `/uploads/${file.filename}`,
          publicId: file.filename,
          isMain: index === 0
        }))
      : parseJson(productData.images, []);

    const sizes = productData.sizes ? productData.sizes : [];
    const colors = productData.colors ? productData.colors : [];
    const tags = productData.tags ? productData.tags : [];
    const features = productData.features ? productData.features : [];

    const [result] = await pool.execute(
      `INSERT INTO products (
        name, slug, description, price, compare_price, cost_per_item, category_id, brand,
        images, sizes, colors, material, care_instructions, weight, dimensions, rating,
        num_reviews, reviews, tags, features, is_active, is_featured, is_on_sale,
        sale_percentage, views, purchase_count, stock, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [
        productData.name,
        slugify(productData.name, { lower: true }),
        productData.description || '',
        productData.price || 0,
        productData.comparePrice || null,
        productData.costPerItem || null,
        categoryId,
        productData.brand || '',
        serializeJson(images),
        serializeJson(sizes),
        serializeJson(colors),
        productData.material || '',
        productData.careInstructions || null,
        productData.weight || null,
        serializeJson(productData.dimensions || {}),
        productData.rating || 0,
        0,
        serializeJson([]),
        serializeJson(tags),
        serializeJson(features),
        productData.isActive !== undefined ? (productData.isActive ? 1 : 0) : 1,
        productData.isFeatured ? 1 : 0,
        productData.isOnSale ? 1 : 0,
        productData.salePercentage || 0,
        0,
        0,
        productData.stock || 0
      ]
    );

    const [rows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? LIMIT 1`,
      [result.insertId]
    );

    res.status(201).json({
      success: true,
      data: formatProduct(rows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Update product
// @route   PUT /api/products/:id
// @access  Private/Admin
exports.updateProduct = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT * FROM products WHERE id = ? LIMIT 1', [req.params.id]);
    const product = rows[0];

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    if (product.is_deleted) {
      return res.status(400).json({
        success: false,
        message: 'This product has been deleted and can no longer be edited'
      });
    }

    const updates = [];
    const values = [];

    if (req.body.name && req.body.name !== product.name) {
      updates.push('name = ?');
      values.push(req.body.name);
      updates.push('slug = ?');
      values.push(slugify(req.body.name, { lower: true }));
    }

    const fieldMap = {
      description: 'description',
      price: 'price',
      comparePrice: 'compare_price',
      costPerItem: 'cost_per_item',
      category: 'category_id',
      category_id: 'category_id',
      brand: 'brand',
      material: 'material',
      careInstructions: 'care_instructions',
      weight: 'weight',
      dimensions: 'dimensions',
      rating: 'rating',
      isActive: 'is_active',
      isFeatured: 'is_featured',
      isOnSale: 'is_on_sale',
      salePercentage: 'sale_percentage',
      purchaseCount: 'purchase_count',
      stock: 'stock'
    };

    Object.entries(fieldMap).forEach(([inputKey, dbKey]) => {
      if (req.body[inputKey] !== undefined) {
        updates.push(`${dbKey} = ?`);
        values.push(
          inputKey === 'isActive' || inputKey === 'isFeatured' || inputKey === 'isOnSale'
            ? req.body[inputKey] ? 1 : 0
            : inputKey === 'dimensions' || inputKey === 'images' || inputKey === 'sizes' || inputKey === 'colors' || inputKey === 'tags' || inputKey === 'features'
              ? serializeJson(req.body[inputKey])
              : req.body[inputKey]
        );
      }
    });

    if (req.files && req.files.length > 0) {
      const images = req.files.map((file, index) => ({
        url: `/uploads/${file.filename}`,
        publicId: file.filename,
        isMain: index === 0
      }));
      updates.push('images = ?');
      values.push(serializeJson(images));
    }

    if (updates.length === 0) {
      return res.status(200).json({
        success: true,
        data: formatProduct(product)
      });
    }

    values.push(req.params.id);
    await pool.execute(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, values);

    const [updatedRows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? LIMIT 1`,
      [req.params.id]
    );

    res.status(200).json({
      success: true,
      data: formatProduct(updatedRows[0])
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Delete product
// @route   DELETE /api/products/:id
// @access  Private/Admin
exports.deleteProduct = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id FROM products WHERE id = ? LIMIT 1', [req.params.id]);
    if (!rows[0]) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    // A product that appears in at least one order (i.e. it has been purchased)
    // can't be hard-deleted, otherwise that order's history would lose the
    // product it points to. Instead we soft-delete it: hide it from the
    // storefront/admin list but keep the row so past orders still resolve it.
    const [purchaseRows] = await pool.execute(
      `SELECT COUNT(*) AS count FROM orders
       WHERE JSON_CONTAINS(JSON_EXTRACT(items, '$[*].productId'), CAST(? AS JSON))`,
      [String(req.params.id)]
    );
    const hasBeenPurchased = Number(purchaseRows[0]?.count || 0) > 0;

    if (hasBeenPurchased) {
      await pool.execute(
        'UPDATE products SET is_deleted = 1, is_active = 0, deleted_at = NOW() WHERE id = ?',
        [req.params.id]
      );

      return res.status(200).json({
        success: true,
        softDeleted: true,
        message: 'This product has been purchased by customers, so it was hidden from the store instead of being permanently deleted (it will still show up in existing orders).'
      });
    }

    await pool.execute('DELETE FROM products WHERE id = ?', [req.params.id]);

    res.status(200).json({
      success: true,
      softDeleted: false,
      message: 'Product deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Add product review
// @route   POST /api/products/:id/reviews
// @access  Private
exports.addReview = async (req, res) => {
  try {
    const { rating, comment } = req.body;
    const [rows] = await pool.execute('SELECT * FROM products WHERE id = ? LIMIT 1', [req.params.id]);
    const product = rows[0];

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    const reviews = parseJson(product.reviews, []);
    const alreadyReviewed = reviews.some((review) => String(review.user) === String(req.user.id));

    if (alreadyReviewed) {
      return res.status(400).json({
        success: false,
        message: 'Product already reviewed'
      });
    }

    const review = {
      user: req.user.id,
      name: req.user.name,
      rating: Number(rating),
      comment
    };

    reviews.push(review);
    const averageRating = reviews.reduce((acc, item) => acc + Number(item.rating || 0), 0) / reviews.length;

    await pool.execute(
      'UPDATE products SET reviews = ?, num_reviews = ?, rating = ? WHERE id = ?',
      [serializeJson(reviews), reviews.length, averageRating, req.params.id]
    );

    res.status(201).json({
      success: true,
      data: review
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Get featured products
// @route   GET /api/products/featured
// @access  Public
exports.getFeaturedProducts = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_featured = 1 AND p.is_active = 1 AND p.is_deleted = 0
       ORDER BY p.created_at DESC
       LIMIT 8`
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

// @desc    Get related products
// @route   GET /api/products/:id/related
// @access  Public
exports.getRelatedProducts = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT p.*, c.id AS category_id, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.category_id = (SELECT category_id FROM products WHERE id = ?) AND p.id <> ? AND p.is_active = 1 AND p.is_deleted = 0
       ORDER BY p.rating DESC, p.created_at DESC
       LIMIT 4`,
      [req.params.id, req.params.id]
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