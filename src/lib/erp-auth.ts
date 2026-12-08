// Shared by the endpoints the ERP calls. Server to server only: `Authorization: Bearer <ERP_SYNC_SECRET>`.
import { NextResponse } from "next/server";
import crypto from "node:crypto";

const digest = (value: string) => crypto.createHash("sha256").update(value).digest();

export function allowed(request: Request): boolean {
  const secret = process.env.ERP_SYNC_SECRET?.trim() ?? "";
  if (secret.length < 32) return false; // not configured, or too weak to accept
  return crypto.timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

export const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
