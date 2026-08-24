import { NextRequest, NextResponse } from "next/server";
import { getArticleNumber } from "@/lib/serialNumber";
import { getCachedModelName, cacheModelName } from "@/lib/heatPumpModels";
import { scrapeModelName } from "@/lib/nibeModelScraper";

export async function GET(request: NextRequest) {
  const serial = request.nextUrl.searchParams.get("serial");
  const articleNumber = getArticleNumber(serial);
  if (!articleNumber) {
    return NextResponse.json({ error: "Invalid serial number" }, { status: 400 });
  }

  try {
    const cached = await getCachedModelName(articleNumber);
    if (cached) {
      return NextResponse.json({ modelName: cached, source: "cache" });
    }

    const scraped = await scrapeModelName(articleNumber);
    if (!scraped) {
      return NextResponse.json({ modelName: null }, { status: 404 });
    }

    await cacheModelName(articleNumber, scraped);
    return NextResponse.json({ modelName: scraped, source: "nibe" });
  } catch (err) {
    console.error("Failed to resolve heat pump model name:", err);
    return NextResponse.json({ modelName: null }, { status: 502 });
  }
}
