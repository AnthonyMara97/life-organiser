import { signInLocally, signInWithGoogle } from "@/actions/auth";
import { localLoginEnabled } from "@/lib/local-login";

type LoginPageProps = {
  searchParams: Promise<{ error?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { error } = await searchParams;
  const denied = error === "AccessDenied";
  const local = localLoginEnabled();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-12">
      <div className="w-full max-w-sm space-y-2 text-center">
        <h1 className="text-2xl font-semibold">Life Organiser</h1>
        <p className="text-sm text-ink-muted">
          {local ? "Sign in to your local test household." : "Sign in with a Google account on the household allowlist."}
        </p>
      </div>

      {denied || error === "CredentialsSignin" ? (
        <p
          role="alert"
          className="w-full max-w-sm rounded-md border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {local ? "Incorrect username or password." : "That account is not on the household allowlist. Try an allowlisted address."}
        </p>
      ) : null}

      <form action={local ? signInLocally : signInWithGoogle} className="w-full max-w-sm space-y-4">
        {local && (
          <>
            <label className="block text-sm">Username
              <input name="username" autoComplete="username" required className="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2" />
            </label>
            <label className="block text-sm">Password
              <input type="password" name="password" autoComplete="current-password" required className="mt-1 block w-full rounded-md border border-line bg-surface px-3 py-2" />
            </label>
          </>
        )}
        <button
          type="submit"
          className="w-full rounded-md bg-accent px-4 py-3 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {local ? "Sign in" : "Continue with Google"}
        </button>
      </form>
    </main>
  );
}
