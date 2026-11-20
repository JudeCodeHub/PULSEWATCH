import { readWebEnvironment } from "@pulsewatch/config/server";

readWebEnvironment(process.env);

const internalApi = new URL(
  process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001",
);
if (
  !["http:", "https:"].includes(internalApi.protocol) ||
  internalApi.username ||
  internalApi.password ||
  internalApi.pathname !== "/" ||
  internalApi.search ||
  internalApi.hash
) {
  throw new Error("API_INTERNAL_ORIGIN must be a valid HTTP(S) origin.");
}

export default {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${internalApi.origin}/api/:path*`,
      },
    ];
  },
};
