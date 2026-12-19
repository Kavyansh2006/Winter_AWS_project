import {
  DemoTrainDataProvider,
  type DemoProviderOptions,
} from "./demoProvider.ts";
import { ProviderError, type TrainDataProvider } from "./types.ts";

export {
  DEFAULT_STALE_AFTER_MS,
  DemoTrainDataProvider,
  type DemoProviderOptions,
} from "./demoProvider.ts";
export {
  ProviderError,
  makeJourneyId,
  parseJourneyId,
  validateTrainStatusPayload,
  type AlternativesLookup,
  type AlternativesQuery,
  type JourneyLookup,
  type JourneyQuery,
  type ProviderErrorCode,
  type ProviderFault,
  type StatusQuery,
  type TrainCatalogue,
  type TrainDataProvider,
  type TrainOperationalStatus,
  type TrainStatusSnapshot,
} from "./types.ts";

/**
 * Selects the configured provider. Refuses to fabricate live data when an
 * unimplemented live provider is requested.
 */
export function resolveProvider(
  providerName = "demo",
  demoOptions: DemoProviderOptions = {},
): TrainDataProvider {
  const normalized = providerName.trim().toLowerCase() || "demo";
  if (normalized === "demo") {
    return new DemoTrainDataProvider(demoOptions);
  }
  throw new ProviderError({
    code: "MISCONFIGURED",
    message: `Provider '${providerName}' is not integrated yet. Configure DATA_PROVIDER=demo or add a verified adapter.`,
    statusCode: 503,
    provider: normalized,
    retryable: false,
  });
}
