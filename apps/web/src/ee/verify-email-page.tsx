import { useEffect } from "react";
import { useSearchParams } from "react-router";

import { Button } from "@/components/ui/button";
import { Link } from "@/components/ui/link";
import { SnipetLoader } from "@/components/snipet-loader";
import { ROUTES } from "@/routes";

import { useVerifyEmail } from "@snipet/client/ee";

import { AuthShell } from "./auth-shell";

/** Where the verification email's link lands: verifies, then offers to sign in. */
export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { mutate, isSuccess, isError } = useVerifyEmail();

  useEffect(() => mutate({ token }), [mutate, token]);

  if (isError) {
    return (
      <AuthShell
        title="This link doesn't work"
        description="It may have expired. Sign up again or ask for a new link from the signup page."
      />
    );
  }
  if (!isSuccess) return <SnipetLoader className="min-h-svh" />;
  return (
    <AuthShell title="Email verified" description="Your account is active.">
      <Button asChild className="h-10 w-full">
        <Link href={ROUTES.login}>Sign in</Link>
      </Button>
    </AuthShell>
  );
}
