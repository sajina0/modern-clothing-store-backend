const pool = require('../dbconfig');

const parseSizes = (sizes) => {
  if (!sizes) return [];
  if (Array.isArray(sizes)) return sizes;
  if (typeof sizes === 'string') {
    try {
      const parsed = JSON.parse(sizes);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }
  return [];
};

const getOrCreateCart = async (userId) => {
  const [cartRows] = await pool.execute(
    'SELECT id FROM carts WHERE user_id = ? LIMIT 1',
    [userId]
  );

  if (cartRows[0]) {
    return cartRows[0].id;
  }

  const [result] = await pool.execute('INSERT INTO carts (user_id) VALUES (?)', [userId]);
  return result.insertId;
};

const getCartPayload = async (userId) => {
  const [cartRows] = await pool.execute(
    'SELECT id, user_id, coupon_code, coupon_discount FROM carts WHERE user_id = ? LIMIT 1',
    [userId]
  );

  let cart = cartRows[0];
  if (!cart) {
    const cartId = await getOrCreateCart(userId);
    cart = { id: cartId, user_id: userId, coupon_code: null, coupon_discount: 0 };
  }

  const [itemRows] = await pool.execute(
    `SELECT ci.id, ci.product_id, ci.size, ci.color, ci.quantity, ci.price,
            p.name AS product_name, p.price AS product_price, p.images
     FROM cart_items ci
     LEFT JOIN products p ON p.id = ci.product_id
     WHERE ci.cart_id = ?`,
    [cart.id]
  );

  const items = itemRows.map((item) => ({
    id: item.id,
    product: {
      id: item.product_id,
      name: item.product_name,
      price: item.product_price,
      images: item.images
    },
    size: item.size,
    color: item.color,
    quantity: item.quantity,
    price: item.price
  }));

  const subtotal = items.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
    0
  );

  return {
    id: cart.id,
    user_id: cart.user_id,
    items,
    subtotal,
    couponCode: cart.coupon_code || null,
    couponDiscount: Number(cart.coupon_discount || 0)
  };
};

// @desc    Get user cart
// @route   GET /api/cart
// @access  Private
exports.getCart = async (req, res) => {
  try {
    const data = await getCartPayload(req.user.id);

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

// @desc    Add item to cart
// @route   POST /api/cart
// @access  Private
exports.addToCart = async (req, res) => {
  try {
    const { productId, size, color, quantity = 1 } = req.body;

    const [productRows] = await pool.execute(
      'SELECT id, name, price, is_on_sale, sale_percentage, stock, sizes, is_active, is_deleted FROM products WHERE id = ?',
      [productId]
    );
    const product = productRows[0];

    if (!product || product.is_deleted || !product.is_active) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    const sizes = parseSizes(product.sizes);
    const sizeStock = sizes.find((item) => item.size === size);
    const availableStock = sizeStock
      ? Number(sizeStock.quantity || 0)
      : Number(product.stock || 0);

    if ((sizeStock && sizeStock.quantity < quantity) || (!sizeStock && product.stock != null && availableStock < quantity)) {
      return res.status(400).json({
        success: false,
        message: `Not enough stock for size ${size}`
      });
    }

    const cartId = await getOrCreateCart(req.user.id);

    const price = Number(product.price || 0);
    const salePercentage = Number(product.sale_percentage || 0);
    const effectivePrice = product.is_on_sale && salePercentage > 0
      ? Number((price * (1 - salePercentage / 100)).toFixed(2))
      : price;

    const [existingRows] = await pool.execute(
      'SELECT id, quantity FROM cart_items WHERE cart_id = ? AND product_id = ? AND size = ? AND color = ? LIMIT 1',
      [cartId, productId, size, color]
    );

    if (existingRows[0]) {
      const newQuantity = Number(existingRows[0].quantity) + Number(quantity);
      if (newQuantity > 10) {
        return res.status(400).json({
          success: false,
          message: 'Maximum quantity per product is 10'
        });
      }

      await pool.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [newQuantity, existingRows[0].id]);
    } else {
      await pool.execute(
        'INSERT INTO cart_items (cart_id, product_id, size, color, quantity, price) VALUES (?, ?, ?, ?, ?, ?)',
        [cartId, productId, size, color, quantity, effectivePrice]
      );
    }

    const data = await getCartPayload(req.user.id);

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

// @desc    Update cart item
// @route   PUT /api/cart/:itemId
// @access  Private
exports.updateCartItem = async (req, res) => {
  try {
    const { quantity } = req.body;
    const cartId = await getOrCreateCart(req.user.id);

    const [itemRows] = await pool.execute(
      'SELECT id, product_id, size, color, quantity FROM cart_items WHERE id = ? AND cart_id = ? LIMIT 1',
      [req.params.itemId, cartId]
    );

    if (!itemRows[0]) {
      return res.status(404).json({
        success: false,
        message: 'Item not found in cart'
      });
    }

    if (quantity < 1) {
      return res.status(400).json({
        success: false,
        message: 'Quantity must be at least 1'
      });
    }

    if (quantity > 10) {
      return res.status(400).json({
        success: false,
        message: 'Maximum quantity per product is 10'
      });
    }

    const [productRows] = await pool.execute(
      'SELECT id, stock, sizes FROM products WHERE id = ?',
      [itemRows[0].product_id]
    );
    const product = productRows[0];

    const sizes = parseSizes(product?.sizes);
    const sizeStock = sizes.find((item) => item.size === itemRows[0].size);
    const availableStock = sizeStock
      ? Number(sizeStock.quantity || 0)
      : Number(product?.stock || 0);

    if ((sizeStock && sizeStock.quantity < quantity) || (!sizeStock && product?.stock != null && availableStock < quantity)) {
      return res.status(400).json({
        success: false,
        message: `Not enough stock for size ${itemRows[0].size}`
      });
    }

    await pool.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [quantity, req.params.itemId]);

    const data = await getCartPayload(req.user.id);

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

// @desc    Remove item from cart
// @route   DELETE /api/cart/:itemId
// @access  Private
exports.removeFromCart = async (req, res) => {
  try {
    const cartId = await getOrCreateCart(req.user.id);
    const [result] = await pool.execute('DELETE FROM cart_items WHERE id = ? AND cart_id = ?', [req.params.itemId, cartId]);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: 'Item not found in cart'
      });
    }

    const data = await getCartPayload(req.user.id);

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

// @desc    Clear cart
// @route   DELETE /api/cart
// @access  Private
exports.clearCart = async (req, res) => {
  try {
    const cartId = await getOrCreateCart(req.user.id);
    await pool.execute('DELETE FROM cart_items WHERE cart_id = ?', [cartId]);

    res.status(200).json({
      success: true,
      message: 'Cart cleared successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// @desc    Apply coupon
// @route   POST /api/cart/applycoupon
// @access  Private
exports.applyCoupon = async (req, res) => {
  try {
    const { couponCode } = req.body;
    const cartId = await getOrCreateCart(req.user.id);
    const data = await getCartPayload(req.user.id);

    let discount = 0;
    if (couponCode === 'SAVE10') {
      discount = data.subtotal * 0.1;
    } else if (couponCode === 'SAVE20') {
      discount = data.subtotal * 0.2;
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid coupon code'
      });
    }

    await pool.execute(
      'UPDATE carts SET coupon_code = ?, coupon_discount = ? WHERE id = ?',
      [couponCode, discount, cartId]
    );

    const updatedCart = await getCartPayload(req.user.id);

    res.status(200).json({
      success: true,
      data: updatedCart
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};