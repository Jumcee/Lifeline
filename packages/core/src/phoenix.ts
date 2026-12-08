import { evaluatePortfolio, riskTierFromString } from "./health";
import { volatilityFromCandles } from "./probability";
import { planRescue } from "./rescue";
import type {
  AccountInput,
  Candle,
  CollateralKind,
  MarketParams,
  PortfolioHealth,
  PositionInput,
  RescuePlan,
} from "./types";

const DEFAULT_API = "https://perp-api.phoenix.trade";

export function phoenixApiUrl(): string {
  return process.env.PHOENIX_API_URL ?? DEFAULT_API;
}

interface ApiNumber {
  value: number;
  decimals: number;
  ui?: string;
}

interface ApiMarginPosition {
  positionValue: ApiNumber;
  initialMargin: ApiNumber;
  maintenanceMargin: ApiNumber;
  liquidationPrice: ApiNumber;
}

interface ApiSpotCollateral {
  symbol: string;
  balance: string;
  decimals: number;
}

interface ApiSubaccount {
  subaccountIndex: number;
  collateral: string;
  spotCollaterals: ApiSpotCollateral[];
  margin: {
    effectiveCollateral: ApiNumber;
    maintenanceMargin: ApiNumber;
    cancelMargin: ApiNumber;
    initialMargin: ApiNumber;
    unrealizedPnl: ApiNumber;
    riskTier?: string;
    riskState?: string;
    positions: Record<string, ApiMarginPosition>;
  };
}

export interface PhoenixTraderState {
  authority: string;
  traderPdaIndex: number;
  slot: number;
  slotIndex: number;
  snapshot: {
    version: number;
    subaccounts: ApiSubaccount[];
  };
}

export interface PhoenixOpenPosition {
  marketSymbol: string;
  side: string;
  entrySize: string;
  exitSize: string;
  avgEntryPrice: string | null;
  status: string;
}

export interface PhoenixFill {
  marketSymbol: string;
  baseQty: string;
  quoteQty: string;
  price: string;
  timestamp: string;
  transactionSignature: string;
  instructionType: string;
}

interface ApiMarket {
  symbol: string;
  riskFactors: {
    maintenanceBps?: number;
    backstopBps?: number;
    highRiskBps?: number;
    upnlBps?: number;
    cancelOrderBps?: number;
  };
  leverageTiers: Array<{ maxLeverage: number }>;
}

interface ApiCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  markOpen?: number;
  markHigh?: number;
  markLow?: number;
  markClose?: number;
  volume?: number;
}

const cache = new Map<string, { expiresAt: number; value: unknown }>();

async function fetchJson<T>(path: string, ttlMs = 0): Promise<T> {
  const now = Date.now();
  const cached = cache.get(path);
  if (cached && cached.expiresAt > now) return cached.value as T;

  const response = await fetch(`${phoenixApiUrl()}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Phoenix ${path} failed with HTTP ${response.status}`);
  }
  const value = (await response.json()) as T;
  if (ttlMs > 0) cache.set(path, { expiresAt: now + ttlMs, value });
  return value;
}

function assertTraderState(value: unknown): PhoenixTraderState {
  if (
    typeof value !== "object" ||
    value === null ||
    !("authority" in value) ||
    !("snapshot" in value)
  ) {
    throw new Error("Phoenix returned an unexpected trader-state payload");
  }
  const snapshot = (value as { snapshot?: unknown }).snapshot;
  if (
    typeof snapshot !== "object" ||
    snapshot === null ||
    !("subaccounts" in snapshot) ||
    !Array.isArray((snapshot as { subaccounts?: unknown }).subaccounts)
  ) {
    throw new Error("Phoenix trader state has no subaccounts array");
  }
  return value as PhoenixTraderState;
}

export async function getTraderState(
  authority: string,
  traderPdaIndex = 0,
): Promise<PhoenixTraderState> {
  const value = await fetchJson<unknown>(
    `/v1/trader/state/${encodeURIComponent(authority)}?traderPdaIndex=${traderPdaIndex}`,
    2_000,
  );
  return assertTraderState(value);
}

export async function getOpenPositions(
  authority: string,
  traderPdaIndex = 0,
): Promise<PhoenixOpenPosition[]> {
  const positions: PhoenixOpenPosition[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 6; page += 1) {
    const query = new URLSearchParams({
      traderPdaIndex: String(traderPdaIndex),
      status: "open",
      limit: "50",
    });
    if (cursor) query.set("cursor", cursor);
    const value = await fetchJson<{
      data?: PhoenixOpenPosition[];
      hasMore?: boolean;
      nextCursor?: string | null;
    }>(
      `/v1/users/${encodeURIComponent(authority)}/positions?${query.toString()}`,
      page === 0 ? 2_000 : 0,
    );
    positions.push(
      ...(value.data ?? []).filter((position) => position.status === "open"),
    );
    if (!value.hasMore || !value.nextCursor) break;
    cursor = value.nextCursor;
  }
  return positions;
}

export async function getMarkets(): Promise<Record<string, MarketParams>> {
  const markets = await fetchJson<ApiMarket[]>(
    "/v1/view/exchange/markets",
    60_000,
  );
  const result: Record<string, MarketParams> = {};
  for (const market of markets) {
    const risk = market.riskFactors ?? {};
    result[market.symbol] = {
      symbol: market.symbol,
      maintenanceBps: risk.maintenanceBps ?? 5_000,
      backstopBps: risk.backstopBps ?? 2_000,
      highRiskBps: risk.highRiskBps ?? 1_000,
      upnlBps: risk.upnlBps ?? 10_000,
      cancelOrderBps: risk.cancelOrderBps ?? 7_500,
      maxLeverage: market.leverageTiers?.[0]?.maxLeverage ?? 1,
    };
  }
  return result;
}

export async function getMarkPrice(symbol: string): Promise<number | null> {
  const value = await fetchJson<{
    markPrice?: { price?: number } | null;
  }>(`/v1/market/${encodeURIComponent(symbol)}/mark-price`, 2_000);
  return value.markPrice?.price ?? null;
}

export async function getCandles(
  symbol: string,
  timeframe = "1m",
  limit = 61,
  startTime?: number,
  endTime?: number,
): Promise<Candle[]> {
  const query = new URLSearchParams({ timeframe, limit: String(limit) });
  if (startTime !== undefined) query.set("startTime", String(startTime));
  if (endTime !== undefined) query.set("endTime", String(endTime));
  const path = `/v1/candles/${encodeURIComponent(symbol)}?${query.toString()}`;
  const candles = await fetchJson<ApiCandle[]>(path, 30_000);
  return candles
    .filter(
      (candle) =>
        Number.isFinite(candle.time) &&
        Number.isFinite(candle.close) &&
        candle.close > 0,
    )
    .sort((left, right) => left.time - right.time)
    .map((candle) => ({
      time: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      markOpen: candle.markOpen,
      markHigh: candle.markHigh,
      markLow: candle.markLow,
      markClose: candle.markClose,
      volume: candle.volume,
    }));
}

export async function getFills(
  symbol: string,
  limit = 200,
): Promise<PhoenixFill[]> {
  const value = await fetchJson<{ data?: PhoenixFill[] }>(
    `/v1/trades/${encodeURIComponent(symbol)}/fills?limit=${limit}`,
    10_000,
  );
  return value.data ?? [];
}

export async function getExchangeStatus(): Promise<{
  active: boolean;
  runningState: string;
  gated: boolean;
}> {
  return fetchJson("/v1/view/exchange/status", 5_000);
}

function numberFromApi(value: ApiNumber | undefined): number {
  if (!value) return 0;
  if (typeof value.ui === "string" && value.ui.length > 0) {
    const parsed = Number(value.ui);
    if (Number.isFinite(parsed)) return parsed;
  }
  return value.value / 10 ** value.decimals;
}

function collateralKindOf(subaccount: ApiSubaccount): CollateralKind {
  return subaccount.spotCollaterals.some(
    (collateral) => Number(collateral.balance) > 0,
  )
    ? "spot"
    : "usdc";
}

export function buildAccountInput(options: {
  trader: PhoenixTraderState;
  openPositions: PhoenixOpenPosition[];
  markets: Record<string, MarketParams>;
  marks?: Record<string, number>;
  subaccountIndex?: number;
  now?: number;
}): AccountInput {
  const {
    trader,
    openPositions,
    markets,
    marks = {},
    subaccountIndex = 0,
    now = Date.now(),
  } = options;
  const subaccount =
    trader.snapshot.subaccounts.find(
      (candidate) => candidate.subaccountIndex === subaccountIndex,
    ) ?? trader.snapshot.subaccounts[0];
  if (!subaccount) {
    throw new Error("Phoenix trader state has no subaccounts");
  }

  const openBySymbol = new Map(
    openPositions.map((position) => [position.marketSymbol, position]),
  );
  const positions: PositionInput[] = [];

  for (const [symbol, marginPosition] of Object.entries(
    subaccount.margin.positions,
  )) {
    const positionValue = numberFromApi(marginPosition.positionValue);
    if (positionValue === 0) continue;
    const open = openBySymbol.get(symbol);
    const side: "long" | "short" =
      open?.side === "short" || positionValue < 0 ? "short" : "long";
    let sizeBase = 0;
    let entryPrice = 0;
    if (open) {
      sizeBase = Math.max(
        0,
        Number(open.entrySize) - Number(open.exitSize ?? 0),
      );
      entryPrice = Number(open.avgEntryPrice ?? 0);
    }
    const markFromOverride = marks[symbol];
    const fallbackMark =
      markFromOverride && markFromOverride > 0
        ? markFromOverride
        : sizeBase > 0
          ? Math.abs(positionValue) / sizeBase
          : 0;
    if (!(sizeBase > 0) && fallbackMark > 0) {
      sizeBase = Math.abs(positionValue) / fallbackMark;
      entryPrice = fallbackMark;
    }
    if (!(sizeBase > 0)) continue;
    const mark =
      fallbackMark > 0 ? fallbackMark : Math.abs(positionValue) / sizeBase;
    const liquidation = numberFromApi(marginPosition.liquidationPrice);
    positions.push({
      symbol,
      side,
      sizeBase,
      entryPrice: entryPrice > 0 ? entryPrice : mark,
      markPrice: mark,
      maintenanceMarginUsd: numberFromApi(marginPosition.maintenanceMargin),
      initialMarginUsd: numberFromApi(marginPosition.initialMargin),
      liqPrice: liquidation > 0 ? liquidation : null,
    });
  }

  positions.sort(
    (left, right) =>
      Math.abs(right.sizeBase * right.markPrice) -
      Math.abs(left.sizeBase * left.markPrice),
  );

  return {
    authority: trader.authority,
    subaccountIndex: subaccount.subaccountIndex,
    slot: trader.slot,
    updatedAtMs: now,
    collateralUsd: Number(subaccount.collateral) / 1_000_000,
    effectiveCollateralUsd: numberFromApi(
      subaccount.margin.effectiveCollateral,
    ),
    maintenanceMarginUsd: numberFromApi(subaccount.margin.maintenanceMargin),
    cancelMarginUsd: numberFromApi(subaccount.margin.cancelMargin),
    initialMarginUsd: numberFromApi(subaccount.margin.initialMargin),
    unrealizedPnlUsd: numberFromApi(subaccount.margin.unrealizedPnl),
    riskTier: riskTierFromString(subaccount.margin.riskTier),
    collateralKind: collateralKindOf(subaccount),
    positions,
    markets,
  };
}

/** Fetch 1m volatility for the largest positions (max 4 symbols by default). */
export async function getVolatilities(
  symbols: string[],
  maxSymbols = 4,
): Promise<Record<string, number | null>> {
  const selected = [...new Set(symbols)].slice(0, maxSymbols);
  const entries = await Promise.all(
    selected.map(async (symbol) => {
      try {
        const candles = await getCandles(symbol, "1m", 61);
        return [symbol, volatilityFromCandles(candles)] as const;
      } catch {
        return [symbol, null] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}

export interface LivePortfolioPayload {
  source: "live";
  fetchedAt: number;
  exchangeStatus: { active: boolean; runningState: string; gated: boolean };
  trader: PhoenixTraderState;
  openPositions: PhoenixOpenPosition[];
  markets: Record<string, MarketParams>;
  volatilities: Record<string, number | null>;
  account: AccountInput;
  portfolio: PortfolioHealth;
  rescue: RescuePlan;
  markPrices: Record<string, number>;
}

/**
 * One real-data load used by the web API, the probe and the keeper. It performs
 * no margin math of its own: Phoenix supplies effective collateral, maintenance
 * margin, position value and liquidation prices; core layers the risk model on
 * top of those values.
 */
export async function loadLivePortfolio(
  authority: string,
  options: { walletUsdc?: number; traderPdaIndex?: number; now?: number } = {},
): Promise<LivePortfolioPayload> {
  const { walletUsdc = 0, traderPdaIndex = 0, now = Date.now() } = options;
  const [trader, openPositions, markets, exchangeStatus] = await Promise.all([
    getTraderState(authority, traderPdaIndex),
    getOpenPositions(authority, traderPdaIndex),
    getMarkets(),
    getExchangeStatus(),
  ]);

  const subaccount = trader.snapshot.subaccounts[0];
  const marginSymbols = subaccount
    ? Object.entries(subaccount.margin.positions)
        .filter(([, position]) => numberFromApi(position.positionValue) !== 0)
        .map(([symbol]) => symbol)
    : [];
  const openSymbols = new Set(
    openPositions.map((position) => position.marketSymbol),
  );
  const missing = marginSymbols.filter((symbol) => !openSymbols.has(symbol));
  const markOverrides: Record<string, number> = {};
  if (missing.length > 0) {
    const prices = await Promise.all(
      missing.slice(0, 12).map(async (symbol) => {
        try {
          return [symbol, await getMarkPrice(symbol)] as const;
        } catch {
          return [symbol, null] as const;
        }
      }),
    );
    for (const [symbol, price] of prices) {
      if (price && price > 0) markOverrides[symbol] = price;
    }
  }

  const account = buildAccountInput({
    trader,
    openPositions,
    markets,
    marks: markOverrides,
    now,
  });
  const topSymbols = account.positions
    .slice(0, 4)
    .map((position) => position.symbol);
  const volatilities = await getVolatilities(topSymbols);
  const portfolio = evaluatePortfolio(account, volatilities, now);
  const rescue = planRescue(account, volatilities, walletUsdc);
  const markPrices: Record<string, number> = {};
  for (const position of account.positions) {
    markPrices[position.symbol] = position.markPrice;
  }

  return {
    source: "live",
    fetchedAt: Date.now(),
    exchangeStatus,
    trader,
    openPositions,
    markets,
    volatilities,
    account,
    portfolio,
    rescue,
    markPrices,
  };
}

export function toSnapshotJson(options: {
  trader: PhoenixTraderState;
  openPositions: PhoenixOpenPosition[];
  markets: Record<string, MarketParams>;
  volatilities: Record<string, number | null>;
  fetchedAt: number;
}): unknown {
  return {
    source: "recorded",
    fetchedAt: options.fetchedAt,
    trader: options.trader,
    openPositions: options.openPositions,
    markets: options.markets,
    volatilities: options.volatilities,
  };
}
