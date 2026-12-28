import { Router } from 'express';
import { roleController } from './role.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/require-admin.middleware';

const router = Router();
router.use(authenticate, requireAdmin);

// ── Role routes ────────────────────────────────────────────

/**
 * @route   POST /api/v1/roles
 * @desc    Create a new role
 * @access  Private (admin)
 */
router.post('/', roleController.createRole);

/**
 * @route   GET /api/v1/roles
 * @desc    Get all roles
 * @access  Private (admin)
 */
router.get('/', roleController.getAllRoles);

/**
 * @route   GET /api/v1/roles/permissions
 * @desc    Get all available permissions (enum values)
 * @access  Private (admin)
 */
router.get('/permissions', roleController.getAvailablePermissions);

// ── PermissionSet routes (before /:id, which would match them) ───────────────────────────────────

/**
 * @route   POST /api/v1/roles/permission-sets
 * @desc    Create a new permission set
 * @access  Private (admin)
 */
router.post('/permission-sets', roleController.createPermissionSet);

/**
 * @route   GET /api/v1/roles/permission-sets
 * @desc    Get all permission sets
 * @access  Private (admin)
 */
router.get('/permission-sets', roleController.getAllPermissionSets);

/**
 * @route   GET /api/v1/roles/permission-sets/:id
 * @desc    Get permission set by ID
 * @access  Private (admin)
 */
router.get('/permission-sets/:id', roleController.getPermissionSetById);

/**
 * @route   PUT /api/v1/roles/permission-sets/:id
 * @desc    Update permission set
 * @access  Private (admin)
 */
router.put('/permission-sets/:id', roleController.updatePermissionSet);

/**
 * @route   DELETE /api/v1/roles/permission-sets/:id
 * @desc    Soft delete permission set
 * @access  Private (admin)
 */
router.delete('/permission-sets/:id', roleController.deletePermissionSet);

// ── Role by id ─────────────────────────────────────────────

/**
 * @route   GET /api/v1/roles/:id
 * @desc    Get role by ID
 * @access  Private (admin)
 */
router.get('/:id', roleController.getRoleById);

/**
 * @route   PUT /api/v1/roles/:id
 * @desc    Update role
 * @access  Private (admin)
 */
router.put('/:id', roleController.updateRole);

/**
 * @route   DELETE /api/v1/roles/:id
 * @desc    Soft delete role
 * @access  Private (admin)
 */
router.delete('/:id', roleController.deleteRole);

export default router;
