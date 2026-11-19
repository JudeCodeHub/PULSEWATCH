import { UnprocessableEntityException, ValidationPipe } from "@nestjs/common";
import type { ValidationError } from "class-validator";

export type FieldErrors = Record<string, string[]>;

const SAFE_CONSTRAINT_MESSAGES: Readonly<Record<string, string>> = {
  isDefined: "is required",
  isEmail: "must be a valid email address",
  isNotEmpty: "must not be empty",
  isString: "must be a string",
  whitelistValidation: "is not allowed",
};

function collectFieldErrors(
  errors: ValidationError[],
  parentPath = "",
  result: FieldErrors = {},
): FieldErrors {
  for (const error of errors) {
    const path = parentPath
      ? `${parentPath}.${error.property}`
      : error.property;
    const constraintNames = Object.keys(error.constraints ?? {});

    if (constraintNames.length > 0) {
      result[path] = constraintNames.map(
        (name) => SAFE_CONSTRAINT_MESSAGES[name] ?? "is invalid",
      );
    }

    collectFieldErrors(error.children ?? [], path, result);
  }

  return result;
}

export function createApiValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    exceptionFactory: (errors: ValidationError[]) =>
      new UnprocessableEntityException({
        code: "VALIDATION_FAILED",
        message: "Request validation failed.",
        fieldErrors: collectFieldErrors(errors),
      }),
  });
}
