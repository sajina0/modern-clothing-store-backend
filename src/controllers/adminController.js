const pool = require('../dbconfig');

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

const formatUser = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  phone: row.phone,
  role: row.role,
  address: row.address,
  isActive: Boolean(row.is_active),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const formatOrder = (row) => ({
  id: row.id,
  userId: row.user_id,
  customerName: row.customer_name || null,
  customerEmail: row.customer_email || null,
  items: parseJson(row.items, []),
  shippingAddress: parseJson(row.shipping_address, {}),
  paymentMethod: row.payment_method,
  subtotal: Number(row.subtotal || 0),
  shippingCost: Number(row.shipping_cost || 0),
  tax: Number(row.tax || 0),
  discount: Number(row.discount || 0),
  total: Number(row.total || 0),
  status: row.status,
  isPaid: Boolean(row.is_paid),
  isDelivered: Boolean(row.is_delivered),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

exports.getStats = async (req, res) => {
  try {
    const [userRows] = await pool.execute('SELECT COUNT(*) AS total FROM users');
    const [productRows] = await pool.execute('SELECT COUNT(*) AS total FROM products WHERE is_deleted = 0');
    const [orderRows] = await pool.execute('SELECT COUNT(*) AS total FROM orders');
    const [revenueRows] = await pool.execute('SELECT COALESCE(SUM(total), 0) AS total FROM orders');

    res.status(200).json({
      success: true,
      data: {
        users: Number(userRows[0]?.total || 0),
        products: Number(productRows[0]?.total || 0),
        orders: Number(orderRows[0]?.total || 0),
        revenue: Number(revenueRows[0]?.total || 0)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getAnalytics = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT status, COUNT(*) AS total FROM orders GROUP BY status');
    res.status(200).json({ success: true, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getUsers = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, name, email, phone, role, address, is_active, created_at, updated_at FROM users ORDER BY created_at DESC');
    res.status(200).json({ success: true, data: rows.map(formatUser) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getUser = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, name, email, phone, role, address, is_active, created_at, updated_at FROM users WHERE id = ? LIMIT 1', [req.params.id]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.status(200).json({ success: true, data: formatUser(user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    const allowedRoles = ['user', 'admin'];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ success: false, message: `Role must be one of: ${allowedRoles.join(', ')}` });
    }

    const [rows] = await pool.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [req.params.id]);
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Don't let an admin accidentally lock themselves out by demoting their own account.
    if (Number(req.params.id) === Number(req.user.id) && role !== 'admin') {
      return res.status(400).json({ success: false, message: "You can't remove your own admin role" });
    }

    await pool.execute('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    res.status(200).json({ success: true, message: 'User role updated' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id FROM users WHERE id = ? LIMIT 1', [req.params.id]);
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    await pool.execute('DELETE FROM users WHERE id = ?', [req.params.id]);
    res.status(200).json({ success: true, message: 'User deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getAllOrders = async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT o.*, u.name AS customer_name, u.email AS customer_email
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC`
    );
    res.status(200).json({ success: true, data: rows.map(formatOrder) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};