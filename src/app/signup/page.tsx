import { redirect } from 'next/navigation';

/** Sign-up lives on the login page (task 49 · 7.68). */
export default function SignUpPage() {
  redirect('/login?mode=sign-up');
}
