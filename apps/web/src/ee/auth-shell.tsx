import { LoginHub } from "@/features/auth/components/login-hub";

/** The centered column the sign-in page uses, for the other account pages. */
export function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <main className="flex min-h-svh items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <LoginHub className="mb-10 size-14" />
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground mt-2 text-[15px] text-pretty">{description}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}
