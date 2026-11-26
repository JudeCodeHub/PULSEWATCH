import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";

export function IsMonitorUrl(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: "isMonitorUrl",
      target: target.constructor,
      propertyName,
      ...(options ? { options } : {}),
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== "string") return false;
          try {
            const url = new URL(value);
            return (
              ["http:", "https:"].includes(url.protocol) &&
              !url.username &&
              !url.password &&
              !url.hash &&
              (!url.port || url.port === "80" || url.port === "443")
            );
          } catch {
            return false;
          }
        },
        defaultMessage(): string {
          return "url must be HTTP(S), use port 80 or 443, and contain no credentials or fragment";
        },
      },
    });
  };
}

export function IsOrderedStatusRange(options?: ValidationOptions) {
  return (target: object, propertyName: string): void => {
    registerDecorator({
      name: "isOrderedStatusRange",
      target: target.constructor,
      propertyName,
      ...(options ? { options } : {}),
      validator: {
        validate(value: unknown, arguments_: ValidationArguments): boolean {
          const from = (arguments_.object as { from?: unknown }).from;
          return (
            typeof from === "number" &&
            typeof value === "number" &&
            from <= value
          );
        },
        defaultMessage(): string {
          return "status range start must not exceed its end";
        },
      },
    });
  };
}
