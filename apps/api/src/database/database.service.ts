import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import {
  createDatabaseClient,
  type DatabaseClient,
} from "@pulsewatch/database";
import { readApiEnvironment } from "@pulsewatch/config/server";

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private client?: DatabaseClient;

  get db(): DatabaseClient {
    this.client ??= createDatabaseClient(
      readApiEnvironment(process.env).databaseUrl,
    );
    return this.client;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client?.$disconnect();
  }
}
