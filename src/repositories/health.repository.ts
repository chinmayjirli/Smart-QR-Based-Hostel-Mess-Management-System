import { prisma } from "@/lib/db/prisma";

export const healthRepository = {
  async pingDatabase(): Promise<boolean> {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  },
};
