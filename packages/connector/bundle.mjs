// CASE-NERV-1309: Built-in optional feature package — Connector (connector 1.0.0)
// Follows #1288 lazy loading & #1289 activate(registry, feature, host) lifecycle contract.
const PACKAGE_ID = "connector";
const PACKAGE_VERSION = "1.0.0";

const MESSAGES = {
  ko: {
    menuTitle: "커넥터",
    shortTitle: "커넥터",
    subTitle: "GitHub · GitLab · 외부 연동",
    heading: "커넥터 패키지",
    summary: "워크스페이스에 연결된 Git/CI/이슈 커넥터와 인증 상태를 확인합니다.",
    refresh: "새로고침",
    loading: "커넥터 목록을 불러오는 중…",
    empty: "연결된 커넥터가 없습니다.",
    error: "커넥터 정보를 불러오지 못했습니다. 권한과 연결 상태를 확인해 주세요.",
    kind: "유형",
    scope: "범위",
    state: "상태",
    healthy: "정상",
    openSettings: "공통 설정 열기"
  },
  en: {
    menuTitle: "Connectors",
    shortTitle: "Connectors",
    subTitle: "GitHub · GitLab · External integrations",
    heading: "Connector package",
    summary: "Inspect external Git, CI, and issue connectors and credential health for this workspace.",
    refresh: "Refresh",
    loading: "Loading connectors…",
    empty: "No connectors configured for this workspace.",
    error: "Unable to load connector data. Check permissions and connectivity.",
    kind: "Kind",
    scope: "Scope",
    state: "State",
    healthy: "Healthy",
    openSettings: "Open settings"
  }
};

const STYLE_TEXT = `
.nerv-pkg-connector { display: grid; gap: 12px; padding: 14px; border: 1px solid var(--md-sys-color-outline-variant, #444); background: var(--md-sys-color-surface-container-low, #151515); }
.nerv-pkg-connector-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.nerv-pkg-connector-head h2 { margin: 0; font-size: 1.05rem; }
.nerv-pkg-connector-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.nerv-pkg-connector-list { display: grid; gap: 8px; }
.nerv-pkg-connector-card { padding: 10px 12px; border: 1px solid var(--md-sys-color-outline-variant, #333); overflow-wrap: anywhere; }
.nerv-pkg-connector-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.85rem; opacity: 0.85; }
`;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ensureStyle() {
  if (typeof document === "undefined" || !document.head) return null;
  let styleEl = document.head.querySelector(`style[data-nerv-pkg-style="${PACKAGE_ID}"]`);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.dataset.nervPkgStyle = PACKAGE_ID;
    styleEl.textContent = STYLE_TEXT;
    document.head.append(styleEl);
  }
  return styleEl;
}

function removeStyle() {
  if (typeof document === "undefined" || !document.head) return;
  document.head.querySelector(`style[data-nerv-pkg-style="${PACKAGE_ID}"]`)?.remove();
}

export function activate(registry, feature, host) {
  if (!feature || feature.id !== PACKAGE_ID || feature.version !== PACKAGE_VERSION ||
      !feature.package || !feature.package.api_path || !feature.package.route) {
    throw new Error("Incompatible connector package descriptor");
  }
  const extId = Array.isArray(feature.ui_extension_ids) ? feature.ui_extension_ids[0] : "";
  if (!extId) throw new Error("Missing ui_extension_ids for connector package");
  const routePath = feature.package.route;
  let active = true;
  let mountedRoot = null;
  const cleanups = [];

  ensureStyle();
  cleanups.push(removeStyle);

  async function render(view, ctx) {
    if (!active || !view || ctx.zone !== "secure" || ctx.workspaceID !== host.workspaceID) {
      if (view) view.replaceChildren();
      return;
    }
    const t = MESSAGES[ctx.lang] || MESSAGES.en;
    const root = mountedRoot = el("section", undefined, "nerv-pkg-connector");
    root.dataset.pkgView = PACKAGE_ID;
    root.dataset.pkgWorkspace = ctx.workspaceID;
    view.replaceChildren(root);

    const icons = typeof globalThis !== "undefined" ? globalThis.__nervIcons : null;
    const head = el("div", undefined, "nerv-pkg-connector-head");
    const titleWrap = el("div");
    const h2 = el("h2");
    const domIcon = icons?.forDomain?.("connector", { size: "md" });
    if (domIcon) h2.append(domIcon, document.createTextNode(" "));
    h2.append(document.createTextNode(t.heading));
    titleWrap.append(h2, el("p", t.summary));
    const actions = el("div", undefined, "nerv-pkg-connector-actions");
    const refreshBtn = el("button");
    refreshBtn.type = "button";
    const refIcon = icons?.svg?.("arrows-rotate", { size: "sm" });
    if (refIcon) refreshBtn.append(refIcon, document.createTextNode(" "));
    refreshBtn.append(document.createTextNode(t.refresh));
    const settingsBtn = el("button");
    settingsBtn.type = "button";
    const setIcon = icons?.svg?.("gears", { size: "sm" });
    if (setIcon) settingsBtn.append(setIcon, document.createTextNode(" "));
    settingsBtn.append(document.createTextNode(t.openSettings));
    settingsBtn.onclick = () => ctx.navigate && ctx.navigate("/settings");
    actions.append(refreshBtn, settingsBtn);
    head.append(titleWrap, actions);

    const status = el("p");
    status.setAttribute("role", "status");
    const list = el("div", undefined, "nerv-pkg-connector-list");
    root.append(head, status, list);

    let loading = false;
    async function load() {
      if (loading || !active || mountedRoot !== root || !root.isConnected) return;
      loading = true;
      status.textContent = t.loading;
      try {
        const data = await host.request(feature.package.api_path);
        if (!active || mountedRoot !== root || (data?.workspace_id && data.workspace_id !== ctx.workspaceID)) return;
        const rows = Array.isArray(data?.connectors) ? data.connectors : (Array.isArray(data?.items) ? data.items : []);
        status.textContent = "";
        list.replaceChildren();
        if (!rows.length) {
          list.append(el("p", t.empty));
          return;
        }
        for (const conn of rows) {
          const card = el("article", undefined, "nerv-pkg-connector-card");
          card.append(el("strong", String(conn.name || conn.id || "")));
          const meta = el("div", undefined, "nerv-pkg-connector-meta");
          if (conn.kind || conn.provider) meta.append(el("span", `${t.kind}: ${conn.kind || conn.provider}`));
          if (conn.scope) meta.append(el("span", `${t.scope}: ${conn.scope}`));
          meta.append(el("span", `${t.state}: ${conn.state || conn.status || t.healthy}`));
          card.append(meta);
          list.append(card);
        }
      } catch (_) {
        if (!active || mountedRoot !== root) return;
        status.textContent = t.error;
      } finally {
        loading = false;
      }
    }

    refreshBtn.onclick = () => load();
    await load();
  }

  const initMsg = MESSAGES[host.lang] || MESSAGES.en;
  registry.registerPlugin({
    id: extId,
    order: 82,
    extension_points: ["route", "menu"],
    route: { path: routePath, prefixes: [routePath], render },
    menu: {
      id: extId,
      path: routePath,
      title: initMsg.menuTitle,
      shortTitle: initMsg.shortTitle,
      subTitle: initMsg.subTitle,
      railGroup: "scope",
      injectIfMissing: true,
      order: 82
    }
  });

  return () => {
    active = false;
    if (mountedRoot && mountedRoot.isConnected) mountedRoot.remove();
    mountedRoot = null;
    for (const fn of cleanups.splice(0)) {
      try { fn(); } catch (_) { /* ignore */ }
    }
    registry.unregisterPlugin(extId);
  };
}
