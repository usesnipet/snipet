import { Link } from "@/components/ui/link";
import { LoginForm } from "@/features/auth/components/login-form";
import { LoginHub } from "@/features/auth/components/login-hub";
import { useIsAuthenticated, useLogin } from "@/features/auth/hooks";
import { ROUTES } from "@/routes";
import { useGetSystemInfo } from "@snipet/client";
import { Navigate } from "react-router";

export function LoginPage() {
  const isAuthenticated = useIsAuthenticated();
  const login = useLogin();
  const info = useGetSystemInfo();
  const multiTenant = info.data?.multiTenant ?? false;

  // Only for someone who lands here already signed in; a fresh sign-in navigates itself, with its fade.
  if (isAuthenticated && login.isIdle) return <Navigate to={ROUTES.chat} replace />;

  return (
    <main className="flex min-h-svh items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <LoginHub className="mb-10 size-14" />
        <h1 className="text-3xl font-semibold tracking-tight">Sign in to Snipet</h1>
        <p className="text-muted-foreground mt-2 text-[15px] text-pretty">
          {multiTenant ? "With your username or email." : "Use the account an admin created for you."}
        </p>
        <div className="mt-8">
          <LoginForm login={login} />
        </div>
        {multiTenant ? (
          <div className="text-muted-foreground mt-6 space-y-2 text-sm">
            <p>
              New to Snipet?{" "}
              <Link href={ROUTES.signup} className="text-foreground underline underline-offset-4">
                Create an account
              </Link>
            </p>
            <p>
              <Link href={ROUTES.forgotPassword} className="text-foreground underline underline-offset-4">
                Forgot your password?
              </Link>
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground mt-6 text-sm">Forgot your password? Ask an admin to reset it.</p>
        )}
      </div>
    </main>
  );
}
