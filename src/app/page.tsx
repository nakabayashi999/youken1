import { cookies } from "next/headers";
import Dashboard from "./dashboard";
import LoginForm from "./login-form";
import { authCookieName, isAuthConfigured, verifySessionToken } from "@/lib/auth";

export const instant = false;

export default async function Home() {
  const cookieStore = await cookies();
  const authenticated = verifySessionToken(cookieStore.get(authCookieName)?.value);

  if (!authenticated) {
    return <LoginForm configured={isAuthConfigured()} />;
  }

  return <Dashboard />;
}
