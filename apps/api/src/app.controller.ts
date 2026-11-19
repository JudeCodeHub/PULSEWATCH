import { Controller, Get } from "@nestjs/common";
import { API_VERSION, PRODUCT_NAME } from "@pulsewatch/config";
import type { ApiInformation } from "@pulsewatch/contracts";

@Controller()
export class AppController {
  @Get()
  getApiInformation(): ApiInformation {
    return { name: `${PRODUCT_NAME} API`, version: API_VERSION };
  }
}
