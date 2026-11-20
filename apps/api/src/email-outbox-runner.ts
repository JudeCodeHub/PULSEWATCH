import { createDatabaseClient } from "@pulsewatch/database";
import { readApiEnvironment } from "@pulsewatch/config/server";
import {
  createLocalSmtpSender,
  dispatchNextAccountEmail,
} from "./auth/account-email-outbox.js";

const config = readApiEnvironment(process.env);
const database = createDatabaseClient(config.databaseUrl);
const sender = createLocalSmtpSender({
  host: process.env.SMTP_HOST ?? "127.0.0.1",
  port: Number(process.env.SMTP_PORT ?? "1025"),
  from: process.env.EMAIL_FROM ?? "no-reply@pulsewatch.local",
});
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:3000";

try {
  const dispatched = await dispatchNextAccountEmail(
    database,
    sender,
    webOrigin,
    process.env.ACCOUNT_EMAIL_KEY ?? "",
  );
  process.exitCode = dispatched ? 0 : 2;
} finally {
  await database.$disconnect();
}
