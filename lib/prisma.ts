import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

/**
 * No `import "dotenv/config"` here on purpose.
 *
 * Next.js loads .env itself, and every script in scripts/ loads dotenv as
 * its own first import before reaching this file. Importing it here instead
 * made runtime code — which every route handler pulls in — depend on a
 * devDependency. That is the kind of thing that works locally and on the
 * build machine, then 500s in production the moment devDependencies are
 * pruned from the deployed bundle.
 */
const globalForPrisma = globalThis as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}