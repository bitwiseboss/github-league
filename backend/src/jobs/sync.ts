import cron from "node-cron";
import { prisma } from "../db/prisma.js";
import { syncUser } from "../modules/contributions/sync.js";
export const startSyncJob = () =>
  cron.schedule("0 */6 * * *", async () => {
    const users = await prisma.user.findMany({
      where: { isBlocked: false },
      select: { id: true },
    });
    for (const user of users) {
      try {
        await syncUser(user.id);
      } catch (error) {
        console.error("Scheduled sync failed", user.id, error);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  });
