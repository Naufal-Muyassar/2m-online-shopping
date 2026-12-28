import bcrypt from "bcryptjs";
import { env } from "../src/config/env";
import { dbTarget } from "../src/shared/db";
import { DEMO_PASSWORD, DEMO_URLS, USERS } from "../../../db/seeds/demo/constants";
import { migrate, reset, seedDemo } from "./db-tasks";

const cmd = process.argv[2];
// `pnpm db:reset:demo -- --with-orders` seeds 3 PAID orders as a fallback when the customer flow breaks.
const withOrders = process.argv.includes("--with-orders");

function refuseProduction(): void {
  if (env.NODE_ENV === "production") throw new Error("Refusing to reset or seed a production database");
}

async function seed(orders: boolean): Promise<void> {
  await seedDemo(dbTarget, bcrypt.hashSync(DEMO_PASSWORD, 10), orders);
  console.log("Demo data ready%s.", orders ? " (with 3 PAID orders)" : " (no orders)");
  console.log("Credentials (password for all: %s)", DEMO_PASSWORD);
  console.log("  super_admin  %s", USERS.superAdmin.phone);
  console.log("  branch_admin %s", USERS.branchAdmin.phone);
  for (const c of USERS.couriers) console.log("  courier      %s (%s)", c.phone, c.name);
  for (const c of USERS.customers) console.log("  customer     %s (%s)", c.phone, c.name);
  console.log("URLs");
  console.log("  customer     %s", DEMO_URLS.customer);
  console.log("  courier PWA  %s", DEMO_URLS.courier);
  console.log("  admin web    %s", DEMO_URLS.admin);
  console.log("  api          %s", DEMO_URLS.api);
  console.log("  minio        %s (minioadmin / minioadmin)", DEMO_URLS.minio);
}

if (cmd === "migrate") await migrate(dbTarget);
else if (cmd === "reset" || cmd === "reset:demo") {
  refuseProduction();
  await reset(dbTarget);
  await seed(cmd === "reset:demo" && withOrders);
} else if (cmd === "seed:demo") {
  refuseProduction();
  await seed(withOrders);
} else throw new Error(`Unknown command: ${cmd}`);
