export interface GraphQLErrorItem {
  message: string;
  status?: number;
  locations?: Array<{ line: number; column: number }>;
}

export class RateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds = 60, message?: string) {
    super(
      message ??
        `Rate limit reached. Please wait ${retryAfterSeconds}s before trying again.`,
    );
    this.name = 'RateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Your AniList session has expired. Please log in again.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class NetworkError extends Error {
  constructor(message = 'Unable to reach AniList. Check your internet connection.') {
    super(message);
    this.name = 'NetworkError';
  }
}

export class AniListApiError extends Error {
  readonly status: number;
  readonly errors: GraphQLErrorItem[];

  constructor(message: string, status = 400, errors: GraphQLErrorItem[] = []) {
    super(message);
    this.name = 'AniListApiError';
    this.status = status;
    this.errors = errors;
  }
}
