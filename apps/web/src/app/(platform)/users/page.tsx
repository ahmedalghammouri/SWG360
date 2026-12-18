import { redirect } from 'next/navigation';

/** Users moved into Administration; old links and bookmarks still land on the right screen. */
export default function UsersPage() {
  redirect('/admin/users');
}
