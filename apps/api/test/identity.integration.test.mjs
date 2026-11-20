import assert from "node:assert/strict";
import test from "node:test";

import {
  AccountTokenPurpose,
  createDatabaseClient,
} from "@pulsewatch/database";
import { createApp } from "../dist/app.js";
import { prepareAccountToken } from "../dist/auth/account-token.service.js";

const databaseUrl = process.env.PW_IDENTITY_DATABASE_URL;

test(
  "complete identity lifecycle works against PostgreSQL",
  { skip: databaseUrl ? false : "PW_IDENTITY_DATABASE_URL is not set" },
  async (context) => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.ACCOUNT_EMAIL_KEY =
      "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    const database = createDatabaseClient(databaseUrl);
    const app = await createApp();
    await app.listen(0, "127.0.0.1");
    context.after(async () => {
      await app.close();
      await database.$disconnect();
    });
    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/api/v1/auth`;
    const post = (path, body, cookie) =>
      fetch(`${base}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      });
    const oldPassword = "correct horse battery staple";
    const newPassword = "another secure password value";

    const registration = await post("/register", {
      email: "identity@example.com",
      password: oldPassword,
    });
    assert.equal(registration.status, 201);
    const registered = await registration.json();
    assert.equal(registered.verified, false);

    const verification = prepareAccountToken(AccountTokenPurpose.VERIFY_EMAIL);
    const expired = prepareAccountToken(
      AccountTokenPurpose.VERIFY_EMAIL,
      new Date("2020-01-01T00:00:00.000Z"),
    );
    await database.accountToken.createMany({
      data: [
        {
          userId: registered.id,
          purpose: AccountTokenPurpose.VERIFY_EMAIL,
          tokenHash: verification.tokenHash,
          expiresAt: verification.expiresAt,
        },
        {
          userId: registered.id,
          purpose: AccountTokenPurpose.VERIFY_EMAIL,
          tokenHash: expired.tokenHash,
          expiresAt: expired.expiresAt,
        },
      ],
    });
    assert.equal(
      (await post("/verify-email", { token: expired.token })).status,
      400,
    );
    assert.equal(
      (await post("/verify-email", { token: verification.token })).status,
      200,
    );
    assert.equal(
      (await post("/verify-email", { token: verification.token })).status,
      400,
    );

    const login = await post("/login", {
      email: "identity@example.com",
      password: oldPassword,
    });
    assert.equal(login.status, 200);
    const firstCookie = login.headers.get("set-cookie").split(";", 1)[0];
    assert.equal(
      (await fetch(`${base}/session`, { headers: { cookie: firstCookie } }))
        .status,
      200,
    );
    assert.equal((await post("/logout", {}, firstCookie)).status, 204);
    assert.equal(
      (await fetch(`${base}/session`, { headers: { cookie: firstCookie } }))
        .status,
      401,
    );

    const secondLogin = await post("/login", {
      email: "identity@example.com",
      password: oldPassword,
    });
    const secondCookie = secondLogin.headers.get("set-cookie").split(";", 1)[0];
    const knownReset = await post("/password-reset/request", {
      email: "identity@example.com",
    });
    const unknownReset = await post("/password-reset/request", {
      email: "missing@example.com",
    });
    assert.equal(knownReset.status, 202);
    assert.equal(unknownReset.status, 202);
    assert.deepEqual(await knownReset.json(), await unknownReset.json());

    const reset = prepareAccountToken(AccountTokenPurpose.RESET_PASSWORD);
    await database.accountToken.create({
      data: {
        userId: registered.id,
        purpose: AccountTokenPurpose.RESET_PASSWORD,
        tokenHash: reset.tokenHash,
        expiresAt: reset.expiresAt,
      },
    });
    assert.equal(
      (
        await post("/password-reset/complete", {
          token: reset.token,
          password: newPassword,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await post("/password-reset/complete", {
          token: reset.token,
          password: newPassword,
        })
      ).status,
      400,
    );
    assert.equal(
      (await fetch(`${base}/session`, { headers: { cookie: secondCookie } }))
        .status,
      401,
    );
    assert.equal(
      (
        await post("/login", {
          email: "identity@example.com",
          password: oldPassword,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await post("/login", {
          email: "identity@example.com",
          password: newPassword,
        })
      ).status,
      200,
    );
  },
);
