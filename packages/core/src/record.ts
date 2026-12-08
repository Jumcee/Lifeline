import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { loadLivePortfolio } from "./phoenix";

const authority =
  process.argv[2] ?? "DuyJffWSmNtaauW2UDiULLUeT1J57UQWphUoZCwvvDdm";
const output = resolve(
  process.cwd(),
  process.argv[3] ?? "../../apps/web/public/demo/recorded.json",
);

const payload = await loadLivePortfolio(authority);
const recorded = {
  ...payload,
  source: "recorded" as const,
  capturedAt: new Date().toISOString(),
};

await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(recorded, null, 2)}\n`, "utf8");
console.log(
  `Recorded real Phoenix snapshot for ${authority} at ${recorded.capturedAt} -> ${output}`,
);
