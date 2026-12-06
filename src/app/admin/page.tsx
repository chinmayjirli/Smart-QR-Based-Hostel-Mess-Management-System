import { enforceRouteAccess } from "@/lib/auth/server-guard";
import AdminApprovalQueuePage from "./admin-dashboard-client";

export const dynamic = "force-dynamic";

export default async function AdminRootPage() {
  await enforceRouteAccess("/admin");
  return <AdminApprovalQueuePage />;
}
