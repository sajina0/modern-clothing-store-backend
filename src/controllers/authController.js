// controllers/authController.js
const { validationResult } = require('express-validator');

// ✅ Register handler
exports.register = async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, email, password } = req.body;
    console.log('📝 Register request:', { name, email });

    // For now, return success (you'll add database later)
    res.status(201).json({
      success: true,
      token: 'test-token-123',
      user: {
        id: 1,
        name,
        email
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ✅ Login handler
exports.login = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;
    console.log('🔑 Login request:', { email });

    res.json({
      success: true,
      token: 'test-token-456',
      user: {
        id: 1,
        name: 'Test User',
        email
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ✅ Get Me handler
exports.getMe = async (req, res) => {
  try {
    res.json({
      success: true,
      user: {
        id: req.user.id || 1,
        name: 'Test User',
        email: 'test@example.com'
      }
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ✅ Update Profile handler
exports.updateProfile = async (req, res) => {
  try {
    const { name, email } = req.body;
    res.json({
      success: true,
      message: 'Profile updated successfully',
      user: { id: req.user.id, name, email }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ✅ Change Password handler
exports.changePassword = async (req, res) => {
  try {
    res.json({
      success: true,
      message: 'Password changed successfully'
    });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// ✅ Logout handler
exports.logout = async (req, res) => {
  res.json({
    success: true,
    message: 'Logged out successfully'
  });
};