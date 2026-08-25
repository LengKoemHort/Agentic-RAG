import { NextRequest, NextResponse } from "next/server";
import { appendFile, mkdir } from "fs/promises";
import path from "path";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const level = String(body?.level ?? "LOG").toUpperCase();
    const moduleName = String(body?.module ?? "app");
    const message = String(body?.message ?? "");
    const error = body?.error ? String(body.error) : "";
    const timestamp = new Date().toISOString();

    const line = `[${timestamp}] [${level}] [${moduleName}] ${message}${error ? ` | ${error}` : ""}\n`;
    const logDir = path.join(process.cwd(), "logs");
    await mkdir(logDir, { recursive: true });
    await appendFile(path.join(logDir, "frontend.log"), line, "utf8");

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
