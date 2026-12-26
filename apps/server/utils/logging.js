function serializeError(error) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      code: error.code,
    };
  }

  return {
    message: typeof error === "string" ? error : "Non-Error value thrown",
    details: error,
  };
}

function getRequestContext(req) {
  return {
    method: req.method,
    path: req.originalUrl?.replace(/\/(sign-contract|contract-signing)\/[^/?]+/g, "/$1/[redacted]")
      .replace(/([?&](?:token|code|state|access_token)=)[^&]*/gi, "$1[redacted]"),
    ip: req.ip,
    userId: req.session?.user?.id ?? null,
  };
}

export function logRequestError(req, error, context = "Request failed") {
  console.error(`[${new Date().toISOString()}] ${context}`, {
    request: getRequestContext(req),
    error: serializeError(error),
  });
}

export function requestLoggingMiddleware(req, res, next) {
  const startedAt = Date.now();

  res.on("finish", () => {
    if (res.statusCode < 500) return;

    console.error(`[${new Date().toISOString()}] Request completed with 5xx`, {
      request: getRequestContext(req),
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });

  next();
}

export function logProcessError(context, error) {
  console.error(`[${new Date().toISOString()}] ${context}`, {
    error: serializeError(error),
  });
}
