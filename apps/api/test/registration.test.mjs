import assert from "node:assert/strict";
import test from "node:test";

import { createDatabaseClient } from "@pulsewatch/database";

import { createApp } from "../dist/app.js";
import { normalizeEmail } from "../dist/auth/email.js";

test("email normalization is deterministic", () => {
  assert.equal(normalizeEmail("  Owner@Example.COM  "), "owner@example.com");
  assert.equal(normalizeEmail("ＡLICE@EXAMPLE.COM"), "alice@example.com");
});

const integrationUrl = process.env.PW_REGISTRATION_DATABASE_URL;

test(
  "registration creates one unverified account and safely rejects normalized duplicates",
  { skip: integrationUrl ? false : "PW_REGISTRATION_DATABASE_URL is not set" },
  async (context) => {
    process.env.DATABASE_URL = integrationUrl;
    process.env.ACCOUNT_EMAIL_KEY =
      "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    const database = createDatabaseClient(integrationUrl);
    const app = await createApp();
    await app.listen(0, "127.0.0.1");
    context.after(async () => {
      await app.close();
      await database.$disconnect();
    });

    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object");
    const endpoint = `http://127.0.0.1:${address.port}/api/v1/auth/register`;
    const password = "correct horse battery staple";
    const firstResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "  Owner@Example.COM  ", password }),
    });
    const first = await firstResponse.json();

    assert.equal(firstResponse.status, 201);
    assert.equal(first.email, "owner@example.com");
    assert.equal(first.verified, false);
    assert.equal("password" in first, false);
    assert.equal("passwordHash" in first, false);

    const duplicateResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", password }),
    });
    const duplicate = await duplicateResponse.json();
    assert.equal(duplicateResponse.status, 409);
    assert.equal(duplicate.code, "EMAIL_UNAVAILABLE");
    assert.equal(duplicate.message, "Unable to register this email.");

    const users = await database.user.findMany();
    assert.equal(users.length, 1);
    assert.equal(users[0].normalizedEmail, "owner@example.com");
    assert.equal(users[0].verifiedAt, null);
    assert.match(users[0].passwordHash, /^\$argon2id\$/);
    assert.equal(users[0].passwordHash.includes(password), false);

    const accountTokens = await database.accountToken.findMany();
    const outboxEvents = await database.outboxEvent.findMany();
    assert.equal(accountTokens.length, 1);
    assert.equal(accountTokens[0].purpose, "VERIFY_EMAIL");
    assert.equal(outboxEvents.length, 1);
    assert.equal(outboxEvents[0].kind, "account.verify-email");
    assert.equal(outboxEvents[0].aggregateId, accountTokens[0].id);
    assert.equal(outboxEvents[0].payload.to, "owner@example.com");
    assert.equal("token" in outboxEvents[0].payload, false);
    assert.equal(typeof outboxEvents[0].payload.tokenCiphertext, "string");
  },
);
