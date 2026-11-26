import { expect, test, type Page, type Route } from "@playwright/test";

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function mockAccountJourney(page: Page) {
  let workspaceCreated = false;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/auth/register") {
      return json(route, 201, {
        id: "019abf24-1732-7b8f-a7be-5c0b46d732aa",
        email: "owner@example.com",
        verified: false,
        createdAt: new Date().toISOString(),
      });
    }
    if (path === "/api/v1/auth/verify-email") {
      return json(route, 200, { verified: true });
    }
    if (path === "/api/v1/auth/session") {
      return json(route, 401, {
        code: "AUTHENTICATION_REQUIRED",
        message: "Authentication is required.",
        requestId: "e2e-session",
      });
    }
    if (path === "/api/v1/auth/login") {
      return json(route, 200, {
        authenticated: true,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
    }
    if (path === "/api/v1/workspaces" && request.method() === "GET") {
      return json(route, 200, workspaceCreated ? [] : []);
    }
    if (path === "/api/v1/workspaces" && request.method() === "POST") {
      workspaceCreated = true;
      return json(route, 201, {
        id: "019abf24-5dc6-785b-a493-d749c1290fa3",
        name: "Operations",
        timezone: "UTC",
        role: "OWNER",
        createdAt: new Date().toISOString(),
      });
    }
    return json(route, 404, {
      code: "NOT_FOUND",
      message: "Resource not found.",
    });
  });
}

test("verified user completes registration and workspace onboarding", async ({
  page,
}) => {
  await mockAccountJourney(page);
  await page.goto("/register");
  await page.getByLabel("Email address").fill("owner@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(/Account created for/)).toBeVisible();

  await page.goto(`/verify-email?token=${"A".repeat(43)}`);
  await expect(page.getByText(/email address is verified/)).toBeVisible();
  await page.getByRole("link", { name: "Continue to sign in" }).click();
  await page.getByLabel("Email address").fill("owner@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery staple");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspaces$/);

  await page.getByLabel("Workspace name").fill("Operations");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(
    /\/workspaces\/019abf24-5dc6-785b-a493-d749c1290fa3$/,
  );
});

test("viewer controls are absent and nonmembers receive generic errors", async ({
  page,
}) => {
  const workspaceId = "019abf24-5dc6-785b-a493-d749c1290fa3";
  let member = true;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === `/api/v1/workspaces/${workspaceId}`) {
      return member
        ? json(route, 200, {
            id: workspaceId,
            name: "Operations",
            role: "VIEWER",
          })
        : json(route, 404, {
            code: "RESOURCE_NOT_FOUND",
            message: "Resource not found.",
            requestId: "e2e-nonmember",
          });
    }
    if (path === `/api/v1/workspaces/${workspaceId}/members`) {
      return json(route, 200, [
        {
          userId: "viewer-id",
          role: "VIEWER",
          createdAt: new Date().toISOString(),
          user: { normalizedEmail: "viewer@example.com" },
        },
      ]);
    }
    return json(route, 404, {
      code: "NOT_FOUND",
      message: "Resource not found.",
    });
  });

  await page.goto(`/workspaces/${workspaceId}/members`);
  await expect(page.getByText("viewer@example.com")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Invite member" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);

  member = false;
  await page.reload();
  await expect(page.getByText("Resource not found.")).toBeVisible();
  await expect(page.getByText(workspaceId)).toHaveCount(0);
});
