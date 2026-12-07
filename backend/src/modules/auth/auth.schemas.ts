import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const validateInviteSchema = z.object({
  token: z.string().min(1, 'Invitation token is required'),
});

export const registerFromInviteSchema = z
  .object({
    token: z.string().min(1, 'Invitation token is required'),
    centreName: z.string().min(2, 'Centre Name must be at least 2 characters'),
    name: z.string().optional(),
    mobile: z.string().min(10, 'Mobile number must be at least 10 digits').optional(),
    mobileNumber: z.string().min(10, 'Mobile number must be at least 10 digits').optional(),
    phone: z.string().min(10, 'Mobile number must be at least 10 digits').optional(),
    email: z.string().email('Valid email is required'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter (A-Z)')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter (a-z)')
      .regex(/[0-9]/, 'Password must contain at least one number (0-9)')
      .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character (!@#$%^&*)'),
    confirmPassword: z.string().min(8, 'Confirm password is required'),
    termsAccepted: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the terms and conditions' }),
    }),
  })
  .refine((data) => !!(data.mobile || data.mobileNumber || data.phone), {
    message: 'Valid 10-digit mobile number is required',
    path: ['mobileNumber'],
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Password and Confirm Password must match exactly',
    path: ['confirmPassword'],
  })
  .transform((data) => {
    const resolvedMobile = (data.mobile || data.mobileNumber || data.phone || '').trim();
    return {
      ...data,
      mobile: resolvedMobile,
      mobileNumber: resolvedMobile,
      phone: resolvedMobile,
    };
  });

export const verifyOtpSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  otpType: z.enum(['EMAIL', 'MOBILE']),
  otpCode: z.string().min(4, 'OTP code is required'),
});

export const resendInviteOtpSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  otpType: z.enum(['EMAIL', 'MOBILE']),
});

export const updateMyProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters long').max(120),
  phoneNumber: z.string().trim().max(20, 'Phone number is too long').optional().nullable(),
});

export const changeMyPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters long'),
    confirmPassword: z.string().min(8, 'Confirm password is required'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New password and confirm password must match',
    path: ['confirmPassword'],
  });

export const submitSupportQuerySchema = z.object({
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(160),
  category: z.string().trim().min(2, 'Category is required').max(60),
  priority: z.enum(['Low', 'Medium', 'High', 'Critical']).default('Medium'),
  message: z.string().trim().min(10, 'Please describe your query in at least 10 characters').max(2000),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type ValidateInviteInput = z.infer<typeof validateInviteSchema>;
export type RegisterFromInviteInput = z.infer<typeof registerFromInviteSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type ResendInviteOtpInput = z.infer<typeof resendInviteOtpSchema>;
