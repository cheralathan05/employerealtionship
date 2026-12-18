import { describe, expect, it } from 'vitest';
import {
  acceptInvitationSchema,
  evaluatePasswordPolicy,
  ownerRegisterSchema,
  passwordPolicySchema,
} from './schemas.js';

describe('Shared Auth & Password Policy Schemas', () => {
  it('enforces minimum 12 characters, complexity, and common password rejection while supporting passphrases', () => {
    expect(passwordPolicySchema.safeParse('Short1!').success).toBe(false);
    expect(passwordPolicySchema.safeParse('password1234').success).toBe(false);
    expect(passwordPolicySchema.safeParse('Tekzow123456').success).toBe(false);
    expect(passwordPolicySchema.safeParse('TekzowAdmin!2026').success).toBe(true);
    expect(passwordPolicySchema.safeParse('correct horse battery staple 9').success).toBe(true);
    expect(evaluatePasswordPolicy('TekzowAdmin!2026').valid).toBe(true);
  });

  it('validates owner registration matching passwords and terms acceptance', () => {
    const mismatch = ownerRegisterSchema.safeParse({
      fullName: 'Arjun Nair',
      organizationName: 'Tekzow Labs',
      email: 'arjun@tekzow.com',
      password: 'ValidOwner!2026',
      confirmPassword: 'OtherOwner!2026',
      setupToken: 'token-12345678',
      acceptTerms: true,
    });
    expect(mismatch.success).toBe(false);

    const ok = ownerRegisterSchema.safeParse({
      fullName: 'Arjun Nair',
      organizationName: 'Tekzow Labs',
      email: 'ARJUN@TEKZOW.COM',
      password: 'ValidOwner!2026',
      confirmPassword: 'ValidOwner!2026',
      setupToken: 'token-12345678',
      acceptTerms: true,
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe('arjun@tekzow.com');
    }
  });

  it('validates invitation acceptance matching passwords', () => {
    const res = acceptInvitationSchema.safeParse({
      token: 'a'.repeat(32),
      password: 'StrongEmployee!2026',
      confirmPassword: 'StrongEmployee!2026',
    });
    expect(res.success).toBe(true);
  });
});
