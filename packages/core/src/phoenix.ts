import {z} from "zod";
const api=process.env.PHOENIX_API_URL??"https://perp-api.phoenix.trade";
export const traderStateSchema=z.object({}).passthrough();
export async function getTraderState(authority:string){const r=await fetch(`${api}/v1/trader/state/${authority}`);if(!r.ok)throw new Error(`Phoenix state request failed: ${r.status}`);return traderStateSchema.parse(await r.json());}
export async function getCandles(symbol:string){const r=await fetch(`${api}/v1/candles/${encodeURIComponent(symbol)}`);if(!r.ok)throw new Error(`Phoenix candles request failed: ${r.status}`);return r.json() as Promise<unknown>;}
