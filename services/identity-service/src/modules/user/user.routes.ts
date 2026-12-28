import { Router } from 'express';
import { userController } from './user.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireSelfOrAdmin } from '../../middleware/require-self-or-admin.middleware';

const router = Router();

/**
 * @route   GET /api/v1/users
 * @desc    List users (admin only; supports search/status/pagination)
 * @access  Private (admin)
 */
router.get('/', authenticate, userController.getAllUsers);

/**
 * @route   GET /api/v1/users/:id
 * @desc    Get user by ID
 * @access  Private
 */
router.get('/:id', authenticate, userController.getUserById);

/**
 * @route   GET /api/v1/users/email/:email
 * @desc    Get user by email
 * @access  Private
 */
router.get('/email/:email', authenticate, userController.getUserByEmail);

/**
 * @route   PUT /api/v1/users/:id/ban
 * @desc    Ban a user (admin only)
 * @access  Private (admin)
 */
router.put('/:id/ban', authenticate, userController.adminBanUser);

/**
 * @route   PUT /api/v1/users/:id
 * @desc    Update user; only an admin can change `roleId`
 * @access  Private (the user or an admin)
 */
router.put('/:id', authenticate, requireSelfOrAdmin, userController.updateUser);

/**
 * @route   DELETE /api/v1/users/:id
 * @desc    Soft delete user
 * @access  Private (the user or an admin)
 */
router.delete('/:id', authenticate, requireSelfOrAdmin, userController.deleteUser);

export default router;
