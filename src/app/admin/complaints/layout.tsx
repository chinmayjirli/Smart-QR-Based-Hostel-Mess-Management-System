import { makeGuardedLayout } from "@/lib/auth/server-guard";

export const dynamic = "force-dynamic";

export default makeGuardedLayout("/admin/complaints");
