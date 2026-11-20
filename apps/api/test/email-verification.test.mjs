import assert from "node:assert/strict";
import test from "node:test";

import {
  AccountTokenPurpose,
  createDatabaseClient,
} from "@pulsewatch/database";

import { createApp } from "../dist/app.js";
import { prepareAccountToken } from "../dist/auth/account-token.service.js";

const integrationUrl = process.env.PW_EMAIL_VERIFICATION_DATABASE_URL;

test(
  "only a valid unexpired verification token verifies its account once",
  {
    skip: integrationUrl
      ? false
      : "PW_EMAIL_VERIFICATION_DATABASE_URL is not set",
  },
  async (context) => {
    process.env.DATABASE_URL = integrationUrl;
    const database = createDatabaseClient(integrationUrl);
    const app = await createApp();
    await app.listen(0, "127.0.0.1");
    context.after(async () => {
      await app.close();
      await database.$disconnect();
    });

    const user = await database.user.create({
      data: {
        normalizedEmail: "verify@example.com",
        passwordHash: "$argon2id$test-only-not-a-real-password-hash",
      },
    });
    const valid = prepareAccountToken(AccountTokenPurpose.VERIFY_EMAIL);
    const expired = prepareAccountToken(
      AccountTokenPurpose.VERIFY_EMAIL,
      new Date("2020-01-01T00:00:00.000Z"),
    );
    const reset = prepareAccountToken(AccountTokenPurpose.RESET_PASSWORD);
    await database.accountToken.createMany({
      data: [
        {
          userId: user.id,
          purpose: AccountTokenPurpose.VERIFY_EMAIL,
          tokenHash: valid.tokenHash,
          expiresAt: valid.expiresAt,
        },
        {
          userId: user.id,
          purpose: AccountTokenPurpose.VERIFY_EMAIL,
          tokenHash: expired.tokenHash,
          expiresAt: expired.expiresAt,
        },
        {
          userId: user.id,
          purpose: AccountTokenPurpose.RESET_PASSWORD,
          tokenHash: reset.tokenHash,
          expiresAt: reset.expiresAt,
        },
      ],
    });

    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object");
    const endpoint = `http://127.0.0.1:${address.port}/api/v1/auth/verify-email`;
    const verify = (token) =>
      fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });

    const invalidResponse = await verify("A".repeat(43));
    const expiredResponse = await verify(expired.token);
    const wrongPurposeResponse = await verify(reset.token);
    for (const response of [
      invalidResponse,
      expiredResponse,
      wrongPurposeResponse,
    ]) {
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "INVALID_VERIFICATION_TOKEN");
    }

    const validResponse = await verify(valid.token);
    assert.equal(validResponse.status, 200);
    assert.deepEqual(await validResponse.json(), { verified: true });

    const reusedResponse = await verify(valid.token);
    assert.equal(reusedResponse.status, 400);
    assert.equal(
      (await reusedResponse.json()).code,
      "INVALID_VERIFICATION_TOKEN",
    );

    const verifiedUser = await database.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    const consumedToken = await database.accountToken.findUniqueOrThrow({
      where: { tokenHash: valid.tokenHash },
    });
    assert.ok(verifiedUser.verifiedAt instanceof Date);
    assert.ok(consumedToken.usedAt instanceof Date);
    assert.equal(
      verifiedUser.verifiedAt.getTime(),
      consumedToken.usedAt.getTime(),
    );
  },
);
