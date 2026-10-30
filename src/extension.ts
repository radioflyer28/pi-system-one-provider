import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { getAgentDir, type ExtensionAPI, type ProviderConfig } from "@earendil-works/pi-coding-agent";
import { readConfig } from "./config.ts";

/** Static registration only: no probing, credential reads, inference, tools or timers. */
export default function systemOneProvider(pi: ExtensionAPI): void {
  const config = readConfig(getAgentDir());
  if (!config.providers.length) return;
  // Pi 1.4's extension loader maps providers/all, but not arbitrary api/* imports.
  // Reuse only this built-in provider's protocol dispatcher, NOT its auth/catalog.
  const classify = builtinProviders().find(provider => provider.id === "typesafe")?.classify;
  if (!classify) throw new Error("system-one-provider: host_system_one_transport_unavailable");
  for (const endpoint of config.providers) {
    const provider: ProviderConfig = {
      name: endpoint.name,
      baseUrl: endpoint.baseUrl,
      api: "typesafe-system-one",
      ...(endpoint.apiKeyEnv ? { apiKey: `$${endpoint.apiKeyEnv}` } : {}),
      models: endpoint.models.map(model => ({ ...model, type: "classifier", api: "typesafe-system-one", input: ["text"] })),
      classifiers: { "typesafe-system-one": { classify } },
    };
    pi.registerProvider(endpoint.id, provider);
  }
}
