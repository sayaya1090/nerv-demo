// CASE-NERV-1288: Lazy-loaded feature bundle (onboarding)
(function(__nervBridge) {
  "use strict";
  const request = __nervBridge && __nervBridge.request;
  const t = (__nervBridge && __nervBridge.t) || ((_k, fb) => fb || _k);
  const showToast = __nervBridge && __nervBridge.showToast;
  const zone = __nervBridge && typeof __nervBridge.getZone === "function" ? __nervBridge.getZone() : "";
  const workspaceID = __nervBridge && typeof __nervBridge.getWorkspaceId === "function" ? __nervBridge.getWorkspaceId() : "";
  // CASE-NERV-1262: Pure Onboarding Capability Catalog, Dependency Guidance & Provider Selection Model (zero DOM).
  // Consumes #1258/#1259/#1260/#1261 server capability contract without duplicating server dependency policy.
  // Preserves #1202/#1221 v1 non-transmission rules on legacy servers.
  const NervOnboardingCapabilities = (() => {
    const CAPABILITY_CONTRACT_VERSION = 1;
    const VALID_EFFECTIVE_STATES = new Set(["unknown", "enabled", "disabled", "blocked"]);
    const CONDITION_GROUPS = Object.freeze(["pr_usage", "pr_automation", "backmerge", "ci"]);

    function capabilityEndpoints(mode = "workspace", { zone = "secure", workspaceId = "", startMode = "standalone" } = {}) {
      const effectiveMode = mode === "initial"
        ? (startMode === "join_cluster" ? "join_cluster" : "initial")
        : (startMode === "join_cluster" ? "join_cluster" : "workspace");
      if (effectiveMode === "initial") {
        return {
          mode: "initial",
          get: "/api/setup/capabilities?mode=initial",
          preview: "/api/setup/capabilities/preview"
        };
      }
      const q = new URLSearchParams();
      if (zone) q.set("zone", String(zone));
      if (workspaceId) q.set("workspace_id", String(workspaceId));
      q.set("mode", effectiveMode);
      const pq = new URLSearchParams();
      if (zone) pq.set("zone", String(zone));
      if (workspaceId) pq.set("workspace_id", String(workspaceId));
      const pSuffix = pq.toString() ? `?${pq.toString()}` : "";
      return {
        mode: effectiveMode,
        get: `/api/capabilities?${q.toString()}`,
        preview: `/api/capabilities/preview${pSuffix}`
      };
    }

    function normalizeCapRefList(raw) {
      if (!Array.isArray(raw)) return [];
      return raw
        .filter(item => item && typeof item === "object" && String(item.capability || "").trim())
        .map(item => ({
          capability: String(item.capability).trim(),
          version: String(item.version || "").trim()
        }));
    }

    function normalizeReason(raw) {
      if (typeof raw === "string") {
        const msg = raw.trim();
        return msg ? { code: "", severity: "info", target_id: "", capability: "", message_key: "", message: msg, action_path: "" } : null;
      }
      if (!raw || typeof raw !== "object") return null;
      const code = String(raw.code || "").trim();
      const message = String(raw.message || raw.reason || "").trim();
      const message_key = String(raw.message_key || "").trim();
      if (!code && !message && !message_key) return null;
      return {
        code,
        severity: String(raw.severity || "warn").trim().toLowerCase(),
        target_id: String(raw.target_id || raw.feature_id || "").trim(),
        capability: String(raw.capability || "").trim(),
        message_key,
        message,
        action_path: String(raw.action_path || raw.later_path || "").trim()
      };
    }

    function normalizeFeatureEvaluation(raw) {
      if (!raw || typeof raw !== "object") return null;
      const id = String(raw.id || "").trim();
      if (!id) return null;
      const effRaw = String(raw.effective_state || "unknown").trim().toLowerCase();
      const effective_state = VALID_EFFECTIVE_STATES.has(effRaw) ? effRaw : "unknown";
      const providers = Array.isArray(raw.providers)
        ? raw.providers
          .filter(p => p && typeof p === "object" && String(p.id || "").trim())
          .flatMap(p => {
            const caps = Array.isArray(p.capabilities) && p.capabilities.length > 0
              ? p.capabilities.map(c => String(c || "").trim()).filter(Boolean)
              : [String(p.capability || "").trim()];
            return caps.map(cap => ({
              id: String(p.id).trim(),
              label: String(p.label || p.name || p.id).trim(),
              capability: cap,
              version: String(p.version || "").trim(),
              featureId: id
            }));
          })
        : [];
      return {
        ...raw,
        id,
        version: String(raw.version || "").trim(),
        effective_state,
        desired_state: raw.desired_state ? String(raw.desired_state).trim().toLowerCase() : "",
        configurable: raw.configurable !== false,
        provides: normalizeCapRefList(raw.provides),
        requires: normalizeCapRefList(raw.requires),
        optional: normalizeCapRefList(raw.optional),
        conflicts: normalizeCapRefList(raw.conflicts),
        conditional_requires: Array.isArray(raw.conditional_requires) ? raw.conditional_requires : [],
        ui_extension_ids: Array.isArray(raw.ui_extension_ids)
          ? raw.ui_extension_ids.map(s => String(s || "").trim()).filter(Boolean)
          : [],
        reasons: (Array.isArray(raw.reasons) ? raw.reasons : []).map(normalizeReason).filter(Boolean),
        providers
      };
    }

    function parseCapabilitiesEnvelope(raw) {
      if (!raw || typeof raw !== "object" || Number(raw.contract_version) !== CAPABILITY_CONTRACT_VERSION || !Array.isArray(raw.features)) {
        return {
          supported: false,
          contract_version: 0,
          revision: "",
          mode: "",
          zone: "",
          workspace_id: "",
          features: [],
          featureById: new Map(),
          valid: true,
          applied: false,
          diagnostics: []
        };
      }
      const features = raw.features.map(normalizeFeatureEvaluation).filter(Boolean);
      const featureById = new Map(features.map(f => [f.id, f]));
      const diagnostics = (Array.isArray(raw.diagnostics) ? raw.diagnostics : []).map(normalizeReason).filter(Boolean);
      return {
        supported: true,
        contract_version: CAPABILITY_CONTRACT_VERSION,
        revision: String(raw.revision || "").trim(),
        mode: String(raw.mode || "").trim(),
        zone: String(raw.zone || "").trim(),
        workspace_id: String(raw.workspace_id || "").trim(),
        features,
        featureById,
        valid: raw.valid !== undefined ? Boolean(raw.valid) : diagnostics.every(d => d.severity !== "error"),
        applied: Boolean(raw.applied),
        diagnostics
      };
    }

    // Discovers capabilities supplied by multiple providers so UI prompts explicit user choice (never auto-select).
    function resolveMultiProviderCapabilities(envelope, selectedModules = {}) {
      if (!envelope || !envelope.supported) return [];
      const byCapability = new Map();
      const addProvider = (cap, provider) => {
        if (!cap || !provider || !provider.id) return;
        if (!byCapability.has(cap)) byCapability.set(cap, new Map());
        const map = byCapability.get(cap);
        if (!map.has(provider.id)) map.set(provider.id, provider);
      };

      for (const feat of envelope.features) {
        if (feat.effective_state === "blocked") continue;
        for (const p of feat.providers) {
          addProvider(p.capability || feat.id, p);
        }
        for (const prov of feat.provides) {
          addProvider(prov.capability, {
            id: feat.id,
            label: String(feat.label || feat.title || feat.id),
            capability: prov.capability,
            version: prov.version || feat.version,
            featureId: feat.id
          });
        }
      }

      // Only require explicit choice for capabilities that are actually required/optional by an active selected feature
      // OR explicitly exposed with multiple providers on a selected feature.
      const neededCaps = new Set();
      for (const feat of envelope.features) {
        if (!selectedModules || !selectedModules[feat.id]) continue;
        for (const r of feat.requires) neededCaps.add(r.capability);
        for (const o of feat.optional) neededCaps.add(o.capability);
        for (const p of feat.providers) neededCaps.add(p.capability || feat.id);
      }

      const result = [];
      for (const [capability, map] of byCapability.entries()) {
        const providers = [...map.values()];
        if (providers.length < 2) continue;
        if (!neededCaps.has(capability)) continue;
        result.push({
          capability,
          providers,
          requiresExplicitChoice: true
        });
      }
      return result.sort((a, b) => a.capability.localeCompare(b.capability));
    }

    function missingExplicitProviders(multiProviders = [], providerChoices = {}) {
      const missing = [];
      for (const group of multiProviders) {
        const chosen = String(providerChoices?.[group.capability] || "").trim();
        if (!chosen || !group.providers.some(p => p.id === chosen)) {
          missing.push(group.capability);
        }
      }
      return missing;
    }

    // AC2: Generic stages are allowed without Git repo; software stages require existing or new repo (otherwise block save).
    function evaluateStageRepositoryRequirement({
      stagesSelected = false,
      stageKind = "software",
      repoSelected = false,
      newRepos = [],
      existingRepoIds = [],
      selectedRepoId = ""
    } = {}) {
      if (!stagesSelected) {
        return { allowed: true, blocked: false, kind: "none", reasonCode: "" };
      }
      const kind = String(stageKind || "software").trim().toLowerCase() === "generic" ? "generic" : "software";
      if (kind === "generic") {
        return { allowed: true, blocked: false, kind: "generic", reasonCode: "" };
      }
      const hasNewRepo = Boolean(repoSelected && Array.isArray(newRepos) && newRepos.some(r => r && String(r.id || r.repo_id || r.path || "").trim()));
      const cleanExisting = Array.isArray(existingRepoIds) ? existingRepoIds.map(s => String(s || "").trim()).filter(Boolean) : [];
      const chosenExisting = String(selectedRepoId || "").trim();
      const hasChosenExisting = Boolean(chosenExisting && (cleanExisting.length === 0 || cleanExisting.includes(chosenExisting)));
      if (hasNewRepo || hasChosenExisting || cleanExisting.length > 0) {
        return {
          allowed: true,
          blocked: false,
          kind: "software",
          reasonCode: "",
          repoSource: hasChosenExisting ? "existing" : (hasNewRepo ? "new" : "existing_default")
        };
      }
      return {
        allowed: false,
        blocked: true,
        kind: "software",
        reasonCode: "connect_new_repo_required"
      };
    }

    // AC3: Distinguish PR usage, PR automation, back-merge, and CI conditions (using server conditional_requires when present).
    function summarizeStageConditions(stage = {}, serverStagesFeature = null) {
      const prUsage = String(stage?.pr_usage || "").trim().toLowerCase();
      const bmMode = String(stage?.back_merge_mode || "").trim().toLowerCase();
      const hasCi = Boolean(String(stage?.ci_connector || "").trim() || String(stage?.back_merge_ci || "").trim());
      const conds = Array.isArray(serverStagesFeature?.conditional_requires) ? serverStagesFeature.conditional_requires : [];
      const findServerCond = (key) => conds.filter(c => {
        const raw = JSON.stringify(c || "").toLowerCase();
        return raw.includes(key);
      });

      return {
        pr_usage: {
          active: prUsage === "allowed",
          configured: Boolean(prUsage),
          value: prUsage || "unset",
          serverConditions: findServerCond("pr_usage")
        },
        pr_automation: {
          active: prUsage === "allowed" && Boolean(stage?.auto_pr || stage?.release_policy),
          requiresPrUsage: true,
          blockedByPrForbidden: prUsage === "forbidden",
          serverConditions: findServerCond("pr_automation")
        },
        backmerge: {
          active: prUsage === "allowed" && (bmMode === "case" || bmMode === "actions"),
          mode: bmMode || "unset",
          blockedByPrForbidden: prUsage === "forbidden",
          requiresWorkflow: bmMode === "actions",
          serverConditions: findServerCond("backmerge").concat(findServerCond("back_merge"))
        },
        ci: {
          active: hasCi,
          requiredForActionsBackmerge: bmMode === "actions",
          serverConditions: findServerCond("ci")
        }
      };
    }

    function buildCapabilityPreviewPayload({
      mode = "workspace",
      startMode = "standalone",
      selectedModules = {},
      providerChoices = {},
      stageKind = "software",
      existingRepoId = "",
      stages = []
    } = {}) {
      const effectiveMode = mode === "initial"
        ? (startMode === "join_cluster" ? "join_cluster" : "initial")
        : (startMode === "join_cluster" ? "join_cluster" : "workspace");
      const selectedFeatures = Object.entries(selectedModules || {})
        .filter(([, on]) => Boolean(on))
        .map(([id]) => id)
        .sort();
      const cleanProviders = {};
      for (const [cap, prov] of Object.entries(providerChoices || {})) {
        const c = String(cap || "").trim();
        const p = String(prov || "").trim();
        if (c && p) cleanProviders[c] = p;
      }
      return {
        contract_version: CAPABILITY_CONTRACT_VERSION,
        mode: effectiveMode,
        selected_features: selectedFeatures,
        provider_choices: cleanProviders,
        stage_kind: selectedModules?.stages ? (stageKind === "generic" ? "generic" : "software") : "",
        existing_repo_id: String(existingRepoId || "").trim(),
        stages_count: Array.isArray(stages) ? stages.length : 0
      };
    }

    // AC4: Legacy servers NEVER receive unsupported capability/provider fields; v1 payload remains untouched.
    function attachCapabilitiesToApplyPayload(baseV1Payload, {
      serverSupported = false,
      selectedModules = {},
      providerChoices = {},
      stageKind = "software"
    } = {}) {
      if (!serverSupported) {
        return baseV1Payload;
      }
      const next = { ...baseV1Payload };
      const cleanProviders = {};
      for (const [cap, prov] of Object.entries(providerChoices || {})) {
        const c = String(cap || "").trim();
        const p = String(prov || "").trim();
        if (c && p) cleanProviders[c] = p;
      }
      if (Object.keys(cleanProviders).length > 0) {
        next.provider_choices = cleanProviders;
      }
      if (selectedModules?.stages && Array.isArray(next.stages) && next.stages.length > 0) {
        next.stages = next.stages.map(st => ({
          ...st,
          stage_kind: stageKind === "generic" ? "generic" : "software"
        }));
      }
      return next;
    }

    return Object.freeze({
      CAPABILITY_CONTRACT_VERSION,
      CONDITION_GROUPS,
      capabilityEndpoints,
      parseCapabilitiesEnvelope,
      resolveMultiProviderCapabilities,
      missingExplicitProviders,
      evaluateStageRepositoryRequirement,
      summarizeStageConditions,
      buildCapabilityPreviewPayload,
      attachCapabilitiesToApplyPayload
    });
  })();
  if (typeof globalThis !== "undefined") globalThis.NervOnboardingCapabilities = NervOnboardingCapabilities;

})(typeof window !== "undefined" ? (window.__nervPackageBridge || {}) : {});
