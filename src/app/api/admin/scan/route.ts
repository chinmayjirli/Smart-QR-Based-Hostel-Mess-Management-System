import { NextRequest } from "next/server";
import { handleAdminScanRequest } from "@/lib/scanner/handle-scan-request";

export async function POST(req: NextRequest) {
  return handleAdminScanRequest(req);
}
