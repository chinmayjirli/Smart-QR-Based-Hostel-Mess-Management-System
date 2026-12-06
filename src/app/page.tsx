import { WelcomeHero } from "@/components/home/welcome-hero";
import { resolveUserHomeRoute } from "@/lib/auth/route-guard";
import { getOptionalCurrentUser } from "@/lib/auth/server-guard";
import { isDemoMode } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getOptionalCurrentUser();
  const signedInHomeRoute = user ? resolveUserHomeRoute(user) : null;
  return <WelcomeHero signedInHomeRoute={signedInHomeRoute} demoMode={isDemoMode()} />;
}
