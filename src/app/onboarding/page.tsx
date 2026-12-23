import { redirect } from 'next/navigation';

/** Placement is the only onboarding step (task 49 · 7.65). */
export default function OnboardingPage() {
  redirect('/onboarding/placement');
}
