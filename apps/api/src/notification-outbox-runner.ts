import { createDatabaseClient } from "@pulsewatch/database";
import { readApiEnvironment } from "@pulsewatch/config/server";
import { materializeNextNotificationIntent } from "./alerts/notification-materializer.js";

const config = readApiEnvironment(process.env);
const database = createDatabaseClient(config.databaseUrl);

try {
  const materialized = await materializeNextNotificationIntent(database);
  process.exitCode = materialized ? 0 : 2;
} finally {
  await database.$disconnect();
}
