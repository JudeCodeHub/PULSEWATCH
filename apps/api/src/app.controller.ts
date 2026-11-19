import { Controller, Get } from "@nestjs/common";

@Controller()
export class AppController {
  @Get()
  getApiInformation(): { name: string; version: string } {
    return { name: "PulseWatch API", version: "v1" };
  }
}
