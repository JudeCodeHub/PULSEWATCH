import type { RouteMetricsService } from "./route-metrics.service.js";

interface RouteMetricsRequest {
  method: string;
  path: string;
  route?: { path?: string };
}

interface RouteMetricsResponse {
  statusCode: number;
  on(event: "finish", listener: () => void): unknown;
}

export function createRouteMetricsMiddleware(metrics: RouteMetricsService) {
  return (
    request: RouteMetricsRequest,
    response: RouteMetricsResponse,
    next: () => void,
  ): void => {
    const start = performance.now();
    response.on("finish", () => {
      const durationMs = performance.now() - start;
      const route = request.route?.path ?? request.path ?? "unmatched";
      metrics.record(request.method, route, response.statusCode, durationMs);
    });
    next();
  };
}
