import { Router } from 'express';
import { AuthController } from './auth.controller.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  loginSchema,
  validateInviteSchema,
  registerFromInviteSchema,
  verifyOtpSchema,
  resendInviteOtpSchema,
  updateMyProfileSchema,
  changeMyPasswordSchema,
  submitSupportQuerySchema,
} from './auth.schemas.js';
import { resetPasswordSchema, activateAccountSchema } from '../admin/admin.schemas.js';
import { authRateLimiter } from '../../middleware/rateLimiter.middleware.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';

const router = Router();

router.post('/login', authRateLimiter, validateRequest({ body: loginSchema }), AuthController.login);
router.post('/refresh', authRateLimiter, AuthController.refreshToken);
router.post('/logout', authMiddleware, AuthController.logout);
router.get('/me', authMiddleware, AuthController.me);
router.patch('/me', authMiddleware, validateRequest({ body: updateMyProfileSchema }), AuthController.updateMe);
router.post('/change-password', authMiddleware, validateRequest({ body: changeMyPasswordSchema }), AuthController.changePassword);
router.post('/support-ticket', authMiddleware, validateRequest({ body: submitSupportQuerySchema }), AuthController.submitSupportTicket);

// Password Reset & Account Activation Public Routes
router.get('/verify-reset-token/:token', authRateLimiter, AuthController.verifyResetToken);
router.post('/reset-password', authRateLimiter, validateRequest({ body: resetPasswordSchema }), AuthController.resetPassword);
router.get('/verify-invitation/:token', authRateLimiter, AuthController.verifyInvitation);
router.post('/activate-account', authRateLimiter, validateRequest({ body: activateAccountSchema }), AuthController.activateAccount);

// ── FRD Sec. 4: 72-Hour Sign-Up Invite Link, Registration & OTP Verification ──
router.get('/invite/validate/:token', authRateLimiter, AuthController.validateInvite);
router.post('/invite/validate', authRateLimiter, validateRequest({ body: validateInviteSchema }), AuthController.validateInvite);
router.post('/invite/register', authRateLimiter, validateRequest({ body: registerFromInviteSchema }), AuthController.registerFromInvite);
router.post('/invite/verify-otp', authRateLimiter, validateRequest({ body: verifyOtpSchema }), AuthController.verifyInviteOtp);
router.post('/invite/resend-otp', authRateLimiter, validateRequest({ body: resendInviteOtpSchema }), AuthController.resendInviteOtp);
router.post('/invite/request-new', authRateLimiter, AuthController.requestNewSignUpLink);

export default router;
