'use client';

import { LoginExperience } from '@/components/auth/LoginExperience';

export default function EmployeeLoginPage() {
  return <LoginExperience initialMode="EMPLOYEE" lockedMode={true} />;
}
