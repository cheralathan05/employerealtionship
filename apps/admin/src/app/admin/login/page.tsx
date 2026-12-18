'use client';

import { LoginExperience } from '@/components/auth/LoginExperience';

export default function AdminLoginPage() {
  return <LoginExperience initialMode="ADMIN" lockedMode={true} />;
}
