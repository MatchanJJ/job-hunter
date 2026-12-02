import Link from 'next/link';

export const metadata = { title: 'Privacy · Job Hunter' };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">Privacy</h1>
      <p className="bg-subtle border-line mt-4 rounded-[10px] border p-4 font-medium">
        The admin can see whether your setup is working. The admin can&apos;t
        see your profile, your matches or what you applied to.
      </p>

      <h2 className="mt-6 text-xl font-semibold">What we store</h2>
      <ul className="mt-2 list-disc pl-5">
        <li>Your AI key, encrypted.</li>
        <li>
          A Google token, encrypted, that only reaches the one spreadsheet Job
          Hunter creates for you.
        </li>
        <li>Your profile and keywords.</li>
        <li>Your job matches and what you decided on each.</li>
        <li>Your Telegram chat id.</li>
      </ul>

      <h2 className="mt-6 text-xl font-semibold">Who can see it</h2>
      <p className="mt-2">
        Only you. The admin sees setup status only: whether your key, Google
        connection and Telegram work. Never your profile, matches or
        applications.
      </p>

      <h2 className="mt-6 text-xl font-semibold">Deleting your account</h2>
      <p className="mt-2">
        Go to Settings, then Delete account. We erase everything above. Your
        Google Sheet stays in your Drive.
      </p>

      <p className="mt-8">
        <Link href="/" className="link">
          Back
        </Link>
      </p>
    </main>
  );
}
