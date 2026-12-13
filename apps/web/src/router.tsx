import { Role } from "@snipet/shared";
import { lazy, Suspense } from "react";
import { createBrowserRouter, createRoutesFromElements, Outlet, Route } from "react-router";
import { RouterProvider } from "react-router/dom";

import { RouteError } from "./components/error-fallback";
import { RequireAuth } from "./components/require-auth";
import { RequireRole } from "./components/require-role";
import { SnipetLoader } from "./components/snipet-loader";
import { SettingsProvider } from "./context/settings-provider";
import { ROUTES } from "./routes";

import type { RoutePath } from "./routes";
const Layout = lazy(() => import("./routes/layout").then((m) => ({ default: m.Layout })));
const AuthLayout = lazy(() => import("./routes/auth-layout").then((m) => ({ default: m.AuthLayout })));
const LoginPage = lazy(() => import("./routes/login/page").then((m) => ({ default: m.LoginPage })));
// Enterprise pages: their routes only answer when the API runs with a license.
const SignupPage = lazy(() => import("./ee/account/signup-page").then((m) => ({ default: m.SignupPage })));
const VerifyEmailPage = lazy(() =>
  import("./ee/account/verify-email-page").then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import("./ee/account/forgot-password-page").then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import("./ee/account/reset-password-page").then((m) => ({ default: m.ResetPasswordPage })),
);
const InvitePage = lazy(() => import("./ee/tenant/invite-page").then((m) => ({ default: m.InvitePage })));
const WorkspacesPage = lazy(() => import("./ee/tenant/workspaces-page").then((m) => ({ default: m.WorkspacesPage })));
const WorkspacePage = lazy(() => import("./ee/tenant/workspaces-page").then((m) => ({ default: m.WorkspacePage })));
const WelcomePage = lazy(() => import("./ee/tenant/welcome-page").then((m) => ({ default: m.WelcomePage })));
const AgentsPage = lazy(() => import("./routes/agents/page").then((m) => ({ default: m.AgentsPage })));
const AgentEditorPage = lazy(() => import("./routes/agents/editor/page").then((m) => ({ default: m.AgentEditorPage })));
const ChatPage = lazy(() => import("./routes/chat/page").then((m) => ({ default: m.ChatPage })));
const LlmConnectionsPage = lazy(() =>
  import("./routes/llm-connections/page").then((m) => ({ default: m.LlmConnectionsPage })),
);
const PluginsPage = lazy(() => import("./routes/plugins/page").then((m) => ({ default: m.PluginsPage })));
const KnowledgeBasesPage = lazy(() =>
  import("./routes/knowledge/page").then((m) => ({ default: m.KnowledgeBasesPage })),
);
const KnowledgeBasePage = lazy(() =>
  import("./routes/knowledge/detail/page").then((m) => ({ default: m.KnowledgeBasePage })),
);
const AppsPage = lazy(() => import("./routes/apps/page").then((m) => ({ default: m.AppsPage })));
const UsersPage = lazy(() => import("./routes/users/page").then((m) => ({ default: m.UsersPage })));
const UsagePage = lazy(() => import("./routes/usage/page").then((m) => ({ default: m.UsagePage })));
const NotFoundPage = lazy(() => import("./routes/not-found/page").then((m) => ({ default: m.NotFoundPage })));

const toReactRouterPath = (path: RoutePath) => {
  return path.replaceAll(/{([^}]+)}/g, (_, p1) => `:${p1}`);
};

/** A data router, because blocking navigation (useBlocker) doesn't work under BrowserRouter. */
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      element={
        <Suspense fallback={<SnipetLoader className="min-h-svh" />}>
          <Outlet />
        </Suspense>
      }
      errorElement={<RouteError className="min-h-svh" />}
    >
      <Route element={<AuthLayout />}>
        <Route path={toReactRouterPath(ROUTES.login)} element={<LoginPage />} />
        <Route path={toReactRouterPath(ROUTES.signup)} element={<SignupPage />} />
        <Route path={toReactRouterPath(ROUTES.verifyEmail)} element={<VerifyEmailPage />} />
        <Route path={toReactRouterPath(ROUTES.invite)} element={<InvitePage />} />
        <Route path={toReactRouterPath(ROUTES.forgotPassword)} element={<ForgotPasswordPage />} />
        <Route path={toReactRouterPath(ROUTES.resetPassword)} element={<ResetPasswordPage />} />
        <Route element={<RequireAuth anyTenant />}>
          <Route path={toReactRouterPath(ROUTES.welcome)} element={<WelcomePage />} />
        </Route>
      </Route>
      <Route element={<RequireAuth />}>
        {/* The workspaces area stands outside the sidebar layout: it is about workspaces, not inside one. */}
        <Route path={toReactRouterPath(ROUTES.workspaces)} element={<WorkspacesPage />} />
        <Route path={toReactRouterPath(ROUTES.workspace)} element={<WorkspacePage />} />
        <Route element={<SettingsProvider />}>
          {/* One optional-param route, so starting a chat doesn't remount the page. */}
          <Route path={`${toReactRouterPath(ROUTES.chatSession)}?`} element={<ChatPage />} />
          <Route element={<Layout />}>
            {/* Catches errors below the layout, so the sidebar stays usable around the error. */}
            <Route errorElement={<RouteError />}>
              <Route element={<RequireRole role={Role.Maintainer} />}>
                <Route path={toReactRouterPath(ROUTES.llmConnections)} element={<LlmConnectionsPage />} />
                <Route path={toReactRouterPath(ROUTES.agents)} element={<AgentsPage />} />
                <Route path={toReactRouterPath(ROUTES.agentNew)} element={<AgentEditorPage />} />
                <Route path={toReactRouterPath(ROUTES.agent)} element={<AgentEditorPage />} />
                <Route path={toReactRouterPath(ROUTES.plugins)} element={<PluginsPage />} />
                <Route path={toReactRouterPath(ROUTES.knowledgeBases)} element={<KnowledgeBasesPage />} />
                <Route path={toReactRouterPath(ROUTES.knowledgeBase)} element={<KnowledgeBasePage />} />
                <Route path={toReactRouterPath(ROUTES.apps)} element={<AppsPage />} />
                <Route path={toReactRouterPath(ROUTES.usage)} element={<UsagePage />} />
              </Route>
              <Route element={<RequireRole role={Role.Admin} />}>
                <Route path={toReactRouterPath(ROUTES.users)} element={<UsersPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Route>
      </Route>
    </Route>,
  ),
);

export const Router = () => <RouterProvider router={router} />;
