/**
 * Errors of the projects module. The HTTP layer maps the `code` to a status
 * (`apps/api/src/http/error-mapping.ts`); the instance never reaches the
 * client, only the code and a message.
 */
export abstract class ProjectDomainError extends Error {
  abstract readonly code: string;
}

export class ProjectNotFound extends ProjectDomainError {
  readonly code = "PROJECT_NOT_FOUND";

  constructor(message = "Project not found") {
    super(message);
    this.name = "ProjectNotFound";
  }
}

export class InvalidProjectInput extends ProjectDomainError {
  readonly code = "INVALID_PROJECT_INPUT";

  constructor(message = "Invalid project input") {
    super(message);
    this.name = "InvalidProjectInput";
  }
}

/**
 * The key is already taken by another project of the same user.
 *
 * It is a conflict (409) and not an invalid input: the key itself is well
 * formed, there is just no room for it.
 */
export class ProjectKeyTaken extends ProjectDomainError {
  readonly code = "PROJECT_KEY_TAKEN";

  constructor(message = "Project key already taken") {
    super(message);
    this.name = "ProjectKeyTaken";
  }
}
