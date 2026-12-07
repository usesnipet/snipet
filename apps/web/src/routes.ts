export const ROUTES = {
  login: "/login",
  signup: "/signup",
  verifyEmail: "/verify-email",
  invite: "/invite",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  welcome: "/welcome",
  chat: "/",
  chatSession: "/{sessionId}",
  agents: "/admin/agents",
  agentNew: "/admin/agents/new",
  agent: "/admin/agents/{agentId}",
  llmConnections: "/admin/llm/connections",
  plugins: "/admin/plugins",
  knowledgeBases: "/admin/knowledge",
  knowledgeBase: "/admin/knowledge/{knowledgeBaseId}",
  apps: "/admin/apps",
  users: "/admin/users",
  usage: "/admin/usage",
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];
