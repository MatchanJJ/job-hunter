export const metadata = { title: 'Get a free AI key — Job Hunter' };

export default function LlmKeysHelp() {
  return (
    <main className="mx-auto max-w-[480px] px-4 py-8">
      <h1 className="text-2xl font-semibold">Get a free AI key</h1>
      <p className="text-muted mt-2">
        An AI key lets Job Hunter score jobs for you. Both options below are
        free. Groq is the easiest.
      </p>
      <h2 className="mt-6 text-xl font-semibold">Groq (easiest)</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Open{' '}
          <a
            className="link"
            href="https://console.groq.com/keys"
            target="_blank"
            rel="noopener noreferrer"
          >
            console.groq.com/keys
          </a>{' '}
          and sign in.
        </li>
        <li>Tap Create API Key and give it any name.</li>
        <li>Copy the key and paste it into Job Hunter.</li>
      </ol>
      <h2 className="mt-6 text-xl font-semibold">Gemini</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Open{' '}
          <a
            className="link"
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
          >
            aistudio.google.com/apikey
          </a>{' '}
          and sign in with Google.
        </li>
        <li>Tap Create API key.</li>
        <li>Copy the key and paste it into Job Hunter.</li>
      </ol>
      <p className="text-muted mt-6">
        Your key is encrypted and only used to score jobs for you. Nobody can
        see it — not even the admin.
      </p>
      <a href="/onboarding/key" className="link mt-6 inline-block">
        Back to adding your key
      </a>
    </main>
  );
}
