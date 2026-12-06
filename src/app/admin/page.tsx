import { enforceRouteAccess } from "@/lib/auth/server-guard";
import { isDemoOtpHelperEnabled } from "@/lib/env";
import AdminApprovalQueuePage from "./admin-dashboard-client";

export const dynamic = "force-dynamic";

export default async function AdminRootPage() {
  await enforceRouteAccess("/admin");
  const showDemoOtpHelper = process.env.NODE_ENV !== "production" && isDemoOtpHelperEnabled();
  return <AdminApprovalQueuePage showDemoOtpHelper={showDemoOtpHelper} />;
}
