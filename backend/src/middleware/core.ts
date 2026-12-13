import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodTypeAny } from "zod";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const validate =
  (schema: ZodTypeAny) => (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      req.body = parsed.body;
      req.query = parsed.query;
      next();
    } catch (error) {
      if (error instanceof ZodError)
        return res
          .status(400)
          .json({
            error: {
              code: "VALIDATION_ERROR",
              message: "Invalid request",
              fields: error.flatten().fieldErrors,
            },
          });
      next(error);
    }
  };
export const requireAuth = async (
  req: Request,
  _: Response,
  next: NextFunction,
) => {
  try {
    const id = req.signedCookies?.session;
    if (!id) throw new ApiError(401, "UNAUTHENTICATED", "Sign in is required");
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.isBlocked)
      throw new ApiError(401, "UNAUTHENTICATED", "Your session is invalid");
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
};
export const requireAdmin = (req: Request, _: Response, next: NextFunction) =>
  req.user?.isAdmin
    ? next()
    : next(new ApiError(403, "FORBIDDEN", "Administrator access is required"));
export const errors = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (error instanceof ApiError)
    return res
      .status(error.status)
      .json({ error: { code: error.code, message: error.message } });
  console.error(error);
  res
    .status(500)
    .json({
      error: {
        code: "INTERNAL_ERROR",
        message:
          env.NODE_ENV === "production"
            ? "Unexpected server error"
            : error instanceof Error
              ? error.message
              : "Unexpected server error",
      },
    });
};
export const page = (q: unknown) => {
  const obj = q as Record<string, string>;
  return {
    page: Math.max(1, Number(obj.page) || 1),
    pageSize: Math.min(100, Math.max(1, Number(obj.pageSize) || 20)),
  };
};
export const envelope = (
  data: unknown,
  total: number,
  { page, pageSize }: { page: number; pageSize: number },
) => ({ data, meta: { total, page, pageSize } });
