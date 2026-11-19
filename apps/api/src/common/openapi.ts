import type { INestApplication } from "@nestjs/common";
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from "@nestjs/swagger";
import { API_VERSION, PRODUCT_NAME } from "@pulsewatch/config";

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(`${PRODUCT_NAME} API`)
    .setDescription("API monitoring and incident management endpoints.")
    .setVersion(API_VERSION)
    .addCookieAuth(
      "pulsewatch_session",
      {
        type: "apiKey",
        in: "cookie",
        name: "pulsewatch_session",
        description:
          "Opaque server-side session token. Browsers receive it as a Secure, HttpOnly, SameSite cookie.",
      },
      "pulsewatch_session",
    )
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function configureOpenApi(app: INestApplication): void {
  const document = createOpenApiDocument(app);
  SwaggerModule.setup("docs", app, document, {
    jsonDocumentUrl: "docs/openapi.json",
  });
}
