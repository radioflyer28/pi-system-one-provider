import { createProvider, envApiKeyAuth } from "@earendil-works/pi-ai";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readConfig } from "./config.ts";

/** Static registration only: no probing, credential reads, inference, tools or timers. */
export default function systemOneProvider(pi: ExtensionAPI): void {
  const config = readConfig(getAgentDir());
  if (!config.providers.length) return;
  // Reuse the host's protocol dispatcher, not the TypeSafe endpoint/auth/catalog.
  const classify = builtinProviders().find(provider => provider.id === "typesafe")?.classify;
  if (!classify) throw new Error("system-one-provider: host_system_one_transport_unavailable");
  for (const endpoint of config.providers) {
    // Native mixed-operation composition preserves models.json chat definitions
    // and request overrides when the operator deliberately shares a provider ID.
    pi.registerProvider(createProvider({
      id: endpoint.id,
      name: endpoint.name,
      baseUrl: endpoint.baseUrl,
      auth: { apiKey: envApiKeyAuth(`${endpoint.name} API key`, endpoint.apiKeyEnv ? [endpoint.apiKeyEnv] : []) },
      models: endpoint.models.map(model => ({ ...model, type: "classifier", provider: endpoint.id,
        api: "typesafe-system-one", baseUrl: endpoint.baseUrl })),
      classifiers: { "typesafe-system-one": { classify } },
    }));
  }
}
