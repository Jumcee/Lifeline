import type {
  PortfolioHealth,
  PositionHealth,
  RescuePlan,
  Severity,
} from "@lifeline/core";

function usd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function percent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  return `${(value * 100).toFixed(digits)}%`;
}

function signedPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  const shown = (value * 100).toFixed(digits);
  return `${value >= 0 ? "+" : ""}${shown}%`;
}

function primaryPosition(
  portfolio: PortfolioHealth,
): PositionHealth | undefined {
  return [...portfolio.positions].sort(
    (left, right) =>
      Math.abs(right.sizeBase * right.markPrice) -
      Math.abs(left.sizeBase * left.markPrice),
  )[0];
}

function baseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

export function rescueDeepLink(
  authority: string,
  webBaseUrl: string,
  rescue?: RescuePlan,
): string {
  const query = new URLSearchParams({ wallet: authority });
  const recommended = rescue?.recommended;
  if (recommended === "add_collateral") {
    query.set("plan", "add");
    const option = rescue?.options.find(
      (candidate) => candidate.kind === "add_collateral",
    );
    if (option?.amountUsdc && Number.isFinite(option.amountUsdc)) {
      query.set("amt", option.amountUsdc.toFixed(2));
    }
  } else if (recommended === "reduce") {
    query.set("plan", "reduce");
    const option = rescue?.options.find(
      (candidate) => candidate.kind === "reduce",
    );
    if (option?.closeFraction && Number.isFinite(option.closeFraction)) {
      query.set("pct", (option.closeFraction * 100).toFixed(1));
    }
  }
  return `${baseUrl(webBaseUrl)}/rescue?${query.toString()}`;
}

export function planSummary(rescue: RescuePlan | undefined): string {
  if (!rescue) return "No action required";
  if (rescue.recommended === "none") {
    const feasible = rescue.options.some(
      (option) =>
        option.feasible &&
        ((option.amountUsdc ?? 0) > 0 || (option.closeFraction ?? 0) > 0),
    );
    return feasible
      ? "No action required"
      : "No feasible rescue at the supplied wallet balance";
  }
  const parts: string[] = [];
  const add = rescue.options.find(
    (option) => option.kind === "add_collateral" && option.feasible,
  );
  const reduce = rescue.options.find(
    (option) => option.kind === "reduce" && option.feasible,
  );
  if (add?.amountUsdc !== undefined) {
    parts.push(`add ${usd(add.amountUsdc, 0)} USDC`);
  }
  if (reduce?.closeFraction !== undefined) {
    parts.push(`reduce ${percent(reduce.closeFraction, 0)}`);
  }
  return parts.length ? parts.join("  or  ") : "No action required";
}

export interface AlertMessageInput {
  portfolio: PortfolioHealth;
  rescue?: RescuePlan;
  authority: string;
  webBaseUrl: string;
  severity?: Severity;
  simulated?: boolean;
  shockPct?: number;
  test?: boolean;
}

export function formatAlertMessage(input: AlertMessageInput): {
  text: string;
  deepLink: string;
} {
  const { portfolio, rescue, authority, webBaseUrl } = input;
  const severity = input.severity ?? portfolio.severity;
  const position = primaryPosition(portfolio);
  const deepLink = rescueDeepLink(authority, webBaseUrl, rescue);
  const tag = input.simulated
    ? "[SIMULATED PRICE] "
    : input.test
      ? "[TEST ALERT] "
      : "";
  const lines = [`${tag}🛡️ Lifeline — ${severity}`];

  if (position) {
    const notional = Math.abs(position.sizeBase * position.markPrice);
    const leverage =
      notional > 0 && portfolio.effectiveCollateralUsd > 0
        ? notional / portfolio.effectiveCollateralUsd
        : null;
    lines.push(
      `${position.symbol}-PERP ${position.side} · ${
        leverage ? `${leverage.toFixed(1)}x` : "size n/a"
      }`,
    );
    lines.push(
      `Mark ${usd(position.markPrice)} · Liq ${usd(position.liqPrice)} (${signedPercent(
        position.distanceToLiqPct === null ? null : -position.distanceToLiqPct,
      )})`,
    );
  } else {
    lines.push("No open positions");
  }

  lines.push(
    `Chance of liquidation in the next 15 min: ${percent(
      portfolio.liqProb15m,
    )}`,
  );
  lines.push(`Health ${percent(portfolio.healthPct)} · ${planSummary(rescue)}`);
  if (input.simulated) {
    lines.push(
      `Synthetic shock: ${signedPercent(
        (input.shockPct ?? 0) / 100,
      )} applied to live marks`,
    );
  }
  lines.push(`Open rescue: ${deepLink}`);
  return { text: lines.join("\n"), deepLink };
}

export function formatRecoveryMessage(input: {
  portfolio: PortfolioHealth;
  authority: string;
  webBaseUrl: string;
}): { text: string; deepLink: string } {
  const { portfolio, authority, webBaseUrl } = input;
  const position = primaryPosition(portfolio);
  const deepLink = `${baseUrl(webBaseUrl)}/dashboard?watch=${encodeURIComponent(
    authority,
  )}`;
  const distance = position?.distanceToLiqPct ?? portfolio.distanceToLiqPct;
  const lines = [
    "✅ Lifeline — back to safe",
    position
      ? `${position.symbol}-PERP ${position.side} · health ${percent(
          portfolio.healthPct,
        )} · liq distance ${percent(distance)}`
      : `Health ${percent(portfolio.healthPct)}`,
    `Open dashboard: ${deepLink}`,
  ];
  return { text: lines.join("\n"), deepLink };
}
