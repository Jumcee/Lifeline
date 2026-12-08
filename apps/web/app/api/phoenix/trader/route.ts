import { NextRequest, NextResponse } from "next/server";

const PHOENIX_API_URL =
  process.env.PHOENIX_API_URL ?? "https://perp-api.phoenix.trade";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const authority = request.nextUrl.searchParams.get("authority");
  if (!authority || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(authority)) {
    return NextResponse.json(
      { error: "A valid Phoenix authority is required." },
      { status: 400 },
    );
  }

  const upstream = await fetch(
    `${PHOENIX_API_URL}/v1/trader/state/${authority}`,
    {
      cache: "no-store",
      headers: { accept: "application/json" },
    },
  );
  const body: unknown = await upstream.json();
  return NextResponse.json(
    { source: "rest", fetchedAt: Date.now(), state: body },
    { status: upstream.status },
  );
}
