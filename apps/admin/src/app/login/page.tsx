'use client';

import { LoginExperience } from '@/components/auth/LoginExperience';

export default function LoginPage() {
  return <LoginExperience initialMode="ADMIN" lockedMode={false} />;
}
