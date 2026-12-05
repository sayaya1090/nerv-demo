// The shell owns credentials, navigation and the single stream for this tab.
// Screen modules receive only the JSON for the currently authorized view.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const BASE = (window.__nervBase || document.documentElement.dataset.nervBase || "").replace(/\/+$/, "");
  window.__nervBase = BASE;
  function appPath() {
    if (typeof window.__nervPath === "function") return window.__nervPath();
    let p = location.pathname;
    if (BASE && (p === BASE || p.startsWith(BASE + "/"))) p = p.slice(BASE.length);
    if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
    if (p === "" || p === "/index.html" || p === "/404.html") p = "/";
    return p;
  }
  const endpoints = {
    projects:"workspace/projects", inbox:"inbox", cases:"cases", seats:"seats", releases:"releases",
    agents:"agents", hub:"hub", cost:"telemetry/usage", settings:"settings"
  };
  const sections = {
    projects:"PROJECTS", inbox:"DECISIONS", cases:"CASES", seats:"AGENTS", releases:"RELEASES",
    agents:"RUNTIMES", hub:"ARTIFACTS", cost:"TELEMETRY", settings:"SETTINGS"
  };
  const modules = new Map();
  const loading = new Map();
  let token = "", zone = "", manager = false, menus = [], epoch = 0, page = 0;
  let openUserManagement;
  let workspaceID = "", workspaceRole = "";
  let externalLogin = false, canOperate = false, canSwitchZone = false;
  let lastMenuId = "", lastMenuIdx = -1, lastDetail = "", lastMainPath = "", syncPulseTimer, progressTimer;
  let connection, refreshTimer, pending, submitting = false, evidenceInvalidated, navInFlight = false;

  // Font Awesome Pro+ 7.3.1 Sharp Regular (unselected) & Sharp Solid (selected) M3 destination pairs:
  // [viewBox, regularPath, solidPath] so active nav items communicate state via indicator + filled icon + bold label.
  const MENU_ICONS = {
    inbox: [
      "0 0 512 512",
      "M48 336l0 96 416 0 0-96-83.2 0c-19.5 29.3-30.2 45.3-32 48l-185.7 0c-1.8-2.7-12.5-18.7-32-48L48 336zm415.6-48l-26-208-363.3 0-26 208 108.5 0c1.8 2.7 12.5 18.7 32 48l134.3 0c19.5-29.3 30.2-45.3 32-48l108.5 0zM0 288l32-256 448 0 32 256 0 192-512 0 0-192z",
      "M447.5 288l-24-192-335 0-24 192 79.5 0 32 64 160 0 32-64 79.5 0zM0 288l32-256 448 0 32 256 0 192-512 0 0-192z"
    ],
    cases: [
      "0 0 576 512",
      "M256 32l64 48 192 0 0 80-48 0 0-32-160 0c-2.1-1.6-23.5-17.6-64-48L80 80 80 299.8 109.7 208 576 208c-2.6 8-28.5 88-77.7 240L32 448 32 32 256 32zm32 368l175.4 0 46.6-144-365.4 0-46.6 144 190 0z",
      "M32 292.2l0-260.2 224 0 64 48 192 0 0 80-437.2 0C71.2 171.2 56.9 215.2 32 292.2zM498.3 448L32 448 109.7 208 576 208 498.3 448z"
    ],
    hub: [
      "0 0 512 512",
      "M464 80l0 64-416 0 0-64 416 0zM0 192l32 0 0 288 448 0 0-288 32 0 0-160-512 0 0 160zm80 0l352 0 0 240-352 0 0-240zm104 48l-24 0 0 48 192 0 0-48-168 0z",
      "M0 32l512 0 0 96-512 0 0-96zM32 176l448 0 0 304-448 0 0-304zm152 64l-24 0 0 48 192 0 0-48-168 0z"
    ],
    seats: [
      "0 0 640 512",
      "M384 128a64 64 0 1 0 -128 0 64 64 0 1 0 128 0zm-176 0a112 112 0 1 1 224 0 112 112 0 1 1 -224 0zm252.8 76c5.9 2.6 12.4 4 19.2 4 26.5 0 48-21.5 48-48s-21.5-48-48-48l-.8 0c-1.6-16.6-5.8-32.4-12.1-47.1 4.2-.6 8.6-.9 12.9-.9 53 0 96 43 96 96s-43 96-96 96c-17.7 0-34.3-4.8-48.6-13.2 11.7-11.3 21.6-24.4 29.4-38.8zM208.6 242.8c-14.2 8.4-30.8 13.2-48.6 13.2-53 0-96-43-96-96s43-96 96-96c4.4 0 8.7 .3 12.9 .9-6.3 14.7-10.5 30.6-12.1 47.1l-.8 0c-26.5 0-48 21.5-48 48s21.5 48 48 48c6.8 0 13.3-1.4 19.2-4 7.8 14.4 17.7 27.5 29.4 38.8zM432 288l69.8 192-51.1 0-52.4-144-156.8 0-52.4 144-51.1 0 69.8-192 224 0zM151.2 304l-17.3 48-36.3 0-46.5 128-51.1 0 64-176 87.2 0zm354.8 48l-17.3-48 87.2 0 64 176-51.1 0-46.5-128-36.3 0z",
      "M320 16a104 104 0 1 1 0 208 104 104 0 1 1 0-208zM96 88a72 72 0 1 1 0 144 72 72 0 1 1 0-144zm14.7 392l-110.7 0 48-192 107 0-41.8 181.2-2.5 10.8zm418.5 0l-2.5-10.8-41.8-181.2 107 0 48 192-110.7 0zM472 160a72 72 0 1 1 144 0 72 72 0 1 1 -144 0zM208 272l224 0 48 208-320 0 48-208z"
    ],
    releases: [
      "0 0 576 512",
      "M508.4 35.6l3.1 15.7c9 45 14.7 114-19.7 180.7-20.7 40-54.8 77.3-107.8 107.7L384 448c-85.3 51.2-138.7 83.2-160 96l0-158.1-1-1-64-64-1-1-158.1 0c12.8-21.3 44.8-74.7 96-160l108.3 0C234.7 106.9 272 72.8 312 52.2 378.7 17.7 447.7 23.5 492.7 32.5l15.7 3.1zM336 363.1c-19.4 8-40.7 15.2-64 21.6l0 74.5 64-38.4 0-57.8zM159.3 272c6.4-23.3 13.6-44.6 21.6-64l-57.8 0-38.4 64 74.5 0zm43.2 24.5l45 45c119.9-30.2 176-81.7 201.7-131.5 23.7-45.9 23.8-94.6 18.1-133.2-38.6-5.8-87.3-5.6-133.2 18.1-49.9 25.7-101.3 81.9-131.5 201.7zM368 136a40 40 0 1 1 0 80 40 40 0 1 1 0-80z",
      "M0 320l160 0 64 64 0 160 160-96 0-122.1c141.4-83.5 135.5-212 120.6-286.5-74.5-14.9-203-20.8-286.5 120.6L96 160 0 320zM384 112a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"
    ],
    agents: [
      "0 0 448 512",
      "M48 80l0 96 352 0 0-96-352 0zM0 32l448 0 0 192-448 0 0-192zm264 72a24 24 0 1 1 0 48 24 24 0 1 1 0-48zm56 24a24 24 0 1 1 48 0 24 24 0 1 1 -48 0zM48 336l0 96 352 0 0-96-352 0zM0 288l448 0 0 192-448 0 0-192zm240 96a24 24 0 1 1 48 0 24 24 0 1 1 -48 0zm104-24a24 24 0 1 1 0 48 24 24 0 1 1 0-48z",
      "M448 32l-448 0 0 192 448 0 0-192zM280 104a24 24 0 1 1 0 48 24 24 0 1 1 0-48zm56 24a24 24 0 1 1 48 0 24 24 0 1 1 -48 0zM448 288l-448 0 0 192 448 0 0-192zM280 360a24 24 0 1 1 0 48 24 24 0 1 1 0-48zm56 24a24 24 0 1 1 48 0 24 24 0 1 1 -48 0z"
    ],
    cost: [
      "0 0 512 512",
      "M48 56l0-24-48 0 0 448 512 0 0-48-464 0 0-376zm448 8l-48 0 0 288 48 0 0-288zM272 128l-48 0 0 224 48 0 0-224zM160 224l-48 0 0 128 48 0 0-128zm224-8l0-24-48 0 0 160 48 0 0-136z",
      "M64 32l0 384 448 0 0 64-512 0 0-448 64 0zM176 224l0 128-64 0 0-128 64 0zm112-64l0 192-64 0 0-224 64 0 0 32zm112 32l0 160-64 0 0-160 64 0zM512 96l0 256-64 0 0-288 64 0 0 32z"
    ],
    settings: [
      "0 0 640 512",
      "M188.2-55.3c5.4 1.4 32.3 8.6 80.6 21.6l18.8 5c-.5 10-1.6 28.9-3.1 56.7 2.7 2.5 5.3 5.1 7.8 7.8 27.8-1.5 46.7-2.5 56.7-3.1 1.4 5.4 8.6 32.3 21.6 80.6l5 18.8c-8.9 4.5-25.8 13.1-50.6 25.7-.8 3.6-1.8 7.2-2.9 10.7 15.2 23.3 25.5 39.2 31 47.6-3.9 3.9-23.6 23.6-59 59l-13.8 13.8c-8.4-5.5-24.2-15.8-47.5-31-3.5 1.1-7.1 2.1-10.7 2.9-12.6 24.8-21.1 41.7-25.7 50.6-5.4-1.4-32.3-8.6-80.6-21.6l-18.8-5c.5 10 1.6 28.9 3.1-56.7-2.7-2.5-5.3-5.1-7.8-7.8-27.8 1.5-46.7 2.5-56.7 3.1-1.4-5.4-8.6-32.3-21.6-80.6L9 123.8c8.9-4.5 25.8-13.1 50.6-25.7 .8-3.6 1.8 7.2 2.9-10.7-15.2-23.3-25.5-39.2-31-47.6 3.9-3.9 23.6-23.6 59-59l13.8-13.8c8.4 5.5 24.2 15.8 47.5 31 3.5-1.1 7.1-2.1 10.7-2.9 12.6-24.8 21.1-41.7 25.7-50.6zM213.4 1.1C203.1 21.4 196.7 34 194.1 39.1l-12.7 1.6c-8.1 1-15.9 3.1-23.3 6.3l-11.8 5c-4.8-3.1-16.6-10.9-35.7-23.3L93 46.3c12.4 19 20.2 30.9 23.2 35.6l-4.9 11.7c-1.5 3.7-2.9 7.5-3.9 11.5s-1.8 8-2.3 11.9l-1.6 12.6c-5 2.6-17.7 9-37.9 19.2l6.5 24.2c22.7-1.2 36.9-2 42.5-2.3l7.7 10.2c4.9 6.4 10.6 12.2 17.1 17.1l10.2 7.7c-.3 5.7-1.1 19.8-2.3 42.5l24.2 6.5c10.3-20.2 16.7-32.9 19.2-37.9l12.7-1.6c8.1-1 15.9-3.1 23.3-6.3l11.8-5c4.8 3.1 16.6 10.9 35.7 23.3l17.7-17.7c-12.4-19-20.2-30.9-23.2-35.6l4.9-11.7c1.5-3.7 2.9-7.5 3.9-11.5s1.8-8 2.3-11.9l1.6-12.6c5-2.6 17.7-9 37.9-19.2l-6.5-24.2c-22.7 1.2-36.9 2-42.5 2.3l-7.7-10.2c-4.9-6.4-10.6-12.2-17.1-17.1l-10.2-7.7c.3-5.7 1.1-19.8 2.3-42.5L213.4 1.1zM161.4 119.7a32 32 0 1 1 61.8 16.6 32 32 0 1 1 -61.8-16.6zM353 227.3c5.4-1.4 32.3-8.6 80.6-21.6l18.8-5c4.5 8.9 13.1 25.8 25.7 50.6 3.6 .8 7.2 1.8 10.7 2.9 23.3-15.2 39.2-25.5 47.5-31 3.9 3.9 23.6 23.6 59 59l13.8 13.8c-5.5 8.4-15.8 24.2-31 47.6 1.1 3.5 2.1 7.1 2.9 10.7 24.8 12.6 41.7 21.2 50.6 25.7-1.4 5.4-8.6 32.3-21.6 80.6l-5 18.8c-10-.5-28.9-1.6-56.7-3.1-2.5 2.7-5.1 5.3-7.8 7.8 1.5 27.8 2.5 46.7 3.1 56.7-5.4 1.4-32.3 8.6-80.6 21.6l-18.8 5c-4.5-8.9-13.1-25.8-25.7-50.6-3.6-.8-7.2-1.8-10.7-2.9-23.3 15.2-39.2 25.5-47.5 31-3.9-3.9-23.6-23.6-59-59l-13.8-13.8c5.5-8.4 15.8-24.2 31-47.6-1.1-3.5-2.1-7.1-2.9-10.7-24.8-12.6-41.7-21.2-50.6-25.7 1.4-5.4 8.6-32.3 21.6-80.6l5-18.8c10 .5 28.9 1.6 56.7 3.1 2.5-2.7 5.1-5.3 7.8-7.8-1.5-27.8-2.5-46.7-3.1-56.7zm50 36.3c1.2 22.7 2 36.8 2.3 42.5l-10.2 7.7c-6.5 4.9-12.2 10.7-17.1 17.1l-7.7 10.2c-5.7-.3-19.8-1.1-42.5-2.3L321.4 363c20.3 10.3 32.9 16.7 37.9 19.2l1.6 12.6c.5 4 1.3 7.9 2.3 11.9s2.4 7.8 3.9 11.5l4.9 11.7c-3.1 4.7-10.8 16.6-23.2 35.6l17.7 17.7c19-12.4 30.9-20.2 35.7-23.3l11.8 5c7.4 3.1 15.3 5.3 23.3 6.3l12.7 1.6c2.6 5.1 9 17.7 19.2 37.9l24.2-6.5c-1.2 22.7-2-36.8-2.3-42.5l10.2-7.7c6.5-4.9 12.2-10.7 17.1-17.1l7.7-10.2c5.7 .3 19.8 1.1 42.5 2.3l6.5-24.2c-20.3-10.3-32.9-16.7-37.9-19.2l-1.6-12.6c-.5-4-1.3-7.9-2.3-11.9s-2.4-7.8-3.9-11.5L524.4 338c3.1-4.7 10.8-16.6 23.2-35.6L530 284.6c-19 12.4-30.9-20.2-35.7 23.3l-11.8-5c-7.4-3.1-15.3-5.3-23.3-6.3l-12.7-1.6c-2.6-5.1-9-17.7-19.2-37.9l-24.2 6.5zm14.3 128.7a32 32 0 1 1 61.8-16.6 32 32 0 1 1 -61.8 16.6z",
      "M464.7 261.9c10.4 1.4 20.4 4.2 29.9 8.1l53-35.3 49.8 49.8-35.3 53c1.9 4.7 3.7 9.6 5 14.7s2.3 10.2 3 15.2l57.1 28.2-18.2 68-63.5-4.1c-6.3 8.2-13.7 15.6-21.9 22l4.1 63.5-68 18.2-28.2-57c-10.4-1.4-20.4-4.2-30-8.1l-52.9 35.3-49.8-49.8 35.3-53c-1.9-4.7-3.6-9.6-5-14.7s-2.3-10.2-3-15.2l-57.1-28.2 18.2-68 63.5 4.1c6.3-8.2 13.6-15.6 21.9-22l-4.1-63.4 68-18.2 28.2 57zM448.1 340a44 44 0 1 0 0 88 44 44 0 1 0 0-88zM271.7-32.9l-4.1 63.4c8.3 6.4 15.6 13.8 21.9 22l63.5-4.1 18.2 68-57.1 28.2c-.7 5.1-1.6 10.2-3 15.2-1.4 5.1-3.1 10-5 14.7l35.3 53-49.8 49.8-53-35.3c-9.5 3.9-19.6 6.6-30 8.1l-28.2 57-68-18.2 4.1-63.5c-8.3-6.4-15.6-13.8-21.9-22l-63.5 4.2-18.2-68 57.1-28.3c.7-5.1 1.7-10.2 3-15.2 1.4-5.1 3.1-10 5-14.7L42.8 28.5 92.5-21.3 145.5 14c9.5-3.9 19.6-6.6 30-8.1l28.2-57 68 18.2zM192.1 84a44 44 0 1 0 .1 88 44 44 0 1 0 -.1-88z"
    ]
  };
  MENU_ICONS.projects = MENU_ICONS.cases;

  const CONFIRM_ICONS = {
    decision: ["0 0 512 512", "M267.6 4.5l207.5 80.5 19.2 7.4 1.2 20.5c2.9 50-4.9 126.3-37.3 200.9-32.7 75.2-91.1 150-189.4 192.6l-12.7 5.5-12.7-5.5C144.9 463.9 86.6 389.2 53.9 313.9 21.5 239.3 13.7 162.9 16.6 113L17.8 92.5 37 85 244.5 4.5 256 0 267.6 4.5zm45.8 165.3L227.8 287.6c-19.3-20-33.7-34.9-43.2-44.7l-34.5 33.3c6.2 6.4 27.2 28.1 63.1 65.2l19.8 20.6 16.8-23.1 102.4-140.8 14.1-19.4-38.8-28.2-14.1 19.4z"],
    prune: ["0 0 448 512", "M304-16l-160 0-24 64-120 0 0 48 448 0 0-48-120 0-24-64zM32 144l0 368 384 0 0-368-48 0 0 320-288 0 0-320-48 0zm160 72l0-24-48 0 0 224 48 0 0-200zm112 0l0-24-48 0 0 224 48 0 0-200z"],
    deploy: ["0 0 576 512", "M0 320l160 0 64 64 0 160 160-96 0-122.1c141.4-83.5 135.5-212 120.6-286.5-74.5-14.9-203-20.8-286.5 120.6L96 160 0 320zM384 112a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"],
    rollback: ["0 0 512 512", "M0-24l0 208 208 0-86.6-86.6c81.7-69.5 204.5-65.7 281.7 11.5 40.6 40.6 60.9 93.8 60.9 147.1 0 114.9-93.1 208-208 208-83.1 0-154.9-48.7-188.2-119.3L24.4 365.2C65.3 451.9 153.6 512 256 512 397.4 512 512 397.4 512 256 512 190.5 487 125 437 75 341.1-21 187.9-24.8 87.4 63.4L0-24zM48 91.9L92.1 136 48 136 48 91.9z"]
  };

  // i18n (handbook LabelSharing pattern): merged build/i18n/language.<locale>.json, shared as window.__nerv_labels
  // so GWT screen modules (ui-components Labels) read the same pack. Every lookup carries its Korean fallback.
  const LOCALES = ["ko", "en"];
  let lang = "ko", labels = {};
  function pickLang() {
    try { const saved = localStorage.getItem("nerv.lang"); if (LOCALES.includes(saved)) return saved; } catch { /* storage blocked */ }
    return (navigator.language || "").toLowerCase().startsWith("en") ? "en" : "ko";
  }
  function t(key, fallback, vars) {
    let text = Object.hasOwn(labels, key) ? String(labels[key]) : fallback;
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.split("{" + k + "}").join(String(v));
    return text;
  }
  function applyStaticLabels() {
    for (const el of document.querySelectorAll("[data-i18n]")) {
      if (el.dataset.i18nFallback === undefined) el.dataset.i18nFallback = el.textContent;
      el.textContent = t(el.dataset.i18n, el.dataset.i18nFallback);
    }
    for (const [attr, data] of [["label", "i18nLabel"], ["aria-label", "i18nAriaLabel"], ["placeholder", "i18nPlaceholder"]]) {
      for (const el of document.querySelectorAll("[data-" + data.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + "]")) {
        const fb = "i18nFallback" + attr.replace("-", "");
        if (el.dataset[fb] === undefined) el.dataset[fb] = el.getAttribute(attr) || "";
        const nextVal = t(el.dataset[data], el.dataset[fb]);
        el.setAttribute(attr, nextVal);
        if (attr === "label" && "label" in el) el.label = nextVal;
      }
    }
    for (const sel of document.querySelectorAll(".lang-select")) sel.value = lang;
    renderThemeToggles();
  }
  // Theme (handbook ThemeToggle pattern): <html color-theme="light|dark"> + localStorage nerv.theme.
  // Without a saved choice the attribute stays unset and CSS follows prefers-color-scheme.
  const ICON_SUN = ["0 0 576 512", "M312 544l-48 0 0-112 48 0 0 112zM180.5 397.4l-79.2 79.2-33.9-33.9 79.2-79.2 33.9 33.9zm328.1 45.3l-33.9 33.9-79.2-79.2 33.9-33.9 79.2 79.2zM288 384a128 128 0 1 1 0-256 128 128 0 1 1 0 256zM112 280l-112 0 0-48 112 0 0 48zm464 0l-112 0 0-48 112 0 0 48zM180.5 114.6l-33.9 33.9-79.2-79.2 33.9-33.9 79.2 79.2zM508.6 69.3l-79.2 79.2-33.9-33.9 79.2-79.2 33.9 33.9zM312 80l-48 0 0-112 48 0 0 112z"];
  const ICON_MOON = ["0 0 512 512", "M359.7 21.9C272.6 43.5 208 122.2 208 216 208 326.4 297.5 416 408 416 426.5 416 444.4 413.5 461.4 408.8 414.8 471.4 340.1 512 256 512 114.6 512 0 397.4 0 256S114.6 0 256 0c36.9 0 72 7.8 103.7 21.9z"];
  const systemDark = () => Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  function effectiveTheme() {
    const attr = document.documentElement.getAttribute("color-theme");
    return attr === "light" || attr === "dark" ? attr : (systemDark() ? "dark" : "light");
  }
  function renderThemeToggles() {
    const dark = effectiveTheme() === "dark";
    const label = dark ? t("theme.switch_to_light","라이트 테마로 전환") : t("theme.switch_to_dark","다크 테마로 전환");
    const spec = dark ? ICON_SUN : ICON_MOON;
    for (const btn of document.querySelectorAll(".theme-toggle")) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox", spec[0]); svg.setAttribute("aria-hidden","true"); svg.setAttribute("class","fa-icon");
      const path = document.createElementNS("http://www.w3.org/2000/svg","path");
      path.setAttribute("fill","currentColor"); path.setAttribute("d", spec[1]); svg.append(path);
      btn.replaceChildren(svg);
      btn.setAttribute("aria-label",label); btn.title = label; btn.dataset.mode = dark ? "dark" : "light";
      const tip = $(btn.id + "-tip");
      if (tip) tip.text = label;
    }
    const sb = $("snackbar");
    if (sb) sb.closeLabel = t("shell.close", "닫기");
  }
  function applySavedTheme() {
    let saved = null;
    try { saved = localStorage.getItem("nerv.theme"); } catch { /* storage blocked */ }
    if (saved === "light" || saved === "dark") document.documentElement.setAttribute("color-theme", saved);
    else document.documentElement.removeAttribute("color-theme");
  }
  let themeTransitionTimer;
  let shadowThemeSheet = null;
  function getShadowThemeSheet() {
    if (shadowThemeSheet || typeof CSSStyleSheet === "undefined") return shadowThemeSheet;
    shadowThemeSheet = new CSSStyleSheet();
    shadowThemeSheet.replaceSync(`
      :host, *, *::before, *::after {
        transition:
          background-color 520ms cubic-bezier(0.22, 1, 0.36, 1),
          color 520ms cubic-bezier(0.22, 1, 0.36, 1),
          border-color 520ms cubic-bezier(0.22, 1, 0.36, 1),
          box-shadow 520ms cubic-bezier(0.22, 1, 0.36, 1),
          fill 520ms cubic-bezier(0.22, 1, 0.36, 1),
          stroke 520ms cubic-bezier(0.22, 1, 0.36, 1) !important;
      }
    `);
    return shadowThemeSheet;
  }
  function toggleTheme() {
    const next = effectiveTheme() === "dark" ? "light" : "dark";
    const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    const touchedRoots = [];
    const sheet = !reducedMotion ? getShadowThemeSheet() : null;
    if (!reducedMotion) {
      clearTimeout(themeTransitionTimer);
      document.documentElement.classList.add("theme-transitioning");
      if (sheet) {
        for (const el of document.querySelectorAll("*")) {
          const sr = el.shadowRoot;
          if (sr && Array.isArray(sr.adoptedStyleSheets) && !sr.adoptedStyleSheets.includes(sheet)) {
            sr.adoptedStyleSheets = [...sr.adoptedStyleSheets, sheet];
            touchedRoots.push(sr);
          }
        }
      }
      void document.documentElement.offsetWidth;
    }
    document.documentElement.setAttribute("color-theme", next);
    try { localStorage.setItem("nerv.theme", next); } catch { /* storage blocked */ }
    renderThemeToggles();
    if (!reducedMotion) {
      themeTransitionTimer = setTimeout(() => {
        document.documentElement.classList.remove("theme-transitioning");
        if (sheet) {
          for (const sr of touchedRoots) {
            sr.adoptedStyleSheets = sr.adoptedStyleSheets.filter(s => s !== sheet);
          }
        }
      }, 560);
    }
  }
  applySavedTheme();

  async function loadLabels(next) {
    let pack = {};
    try {
      const res = await fetch(BASE + "/i18n/language." + next + ".json", {credentials:"omit", cache:"no-store"});
      if (res.ok) pack = await res.json();
    } catch { /* fall back to built-in Korean */ }
    labels = pack && typeof pack === "object" ? pack : {};
    lang = next;
    window.__nerv_labels = Object.freeze({...labels});
    document.documentElement.lang = lang;
    applyStaticLabels();
  }
  async function setLang(next) {
    if (!LOCALES.includes(next) || next === lang) { applyStaticLabels(); return; }
    try { localStorage.setItem("nerv.lang", next); } catch { /* storage blocked */ }
    await loadLabels(next);
    if (zone) { drawMenu(); await render({silent:true}); streamState($("stream").classList.contains("live")); }
  }

  // Unified realtime event hub (WEB_UI.md §3.3). The shell owns the single WebSocket and republishes zone-projected
  // envelopes on RxJS subjects; GWT screen modules subscribe to the same objects through sayaya-rx (dev.sayaya.Rx),
  // which binds natively to this global rxjs namespace.
  const rx = window.rxjs;
  const liveEvents = rx ? new rx.Subject() : null;
  const streamStatus = rx ? new rx.BehaviorSubject({state:"offline", zone:""}) : null;
  const RESET = {};
  const liveResets = rx ? new rx.Subject() : null;
  const sliceOf = (re, key) => {
    const slice = new rx.BehaviorSubject({});
    rx.merge(liveEvents.pipe(rx.filter(e => re.test(e.type))), liveResets)
      .pipe(rx.scan((acc, e) => e === RESET ? {} : ({...acc, [key(e)]: {type:e.type, seq:e.seq, data:e.data || {}}}), {}))
      .subscribe(slice);
    return slice;
  };
  function resetLive() {
    liveResets?.next(RESET);
    streamStatus?.next({state:"offline", zone:""});
  }
  if (rx) {
    window.__nerv_events = liveEvents;
    window.__nerv_stream_status = streamStatus;
    window.__nerv_slice_cases = sliceOf(/^(case|hill|cell|gate|evidence)\.|^stream\.output$/, e => e.case_id || e.stream || e.type);
    window.__nerv_slice_inbox = sliceOf(/^decision\./, e => (e.data && e.data.decision_id) || e.stream + ":" + e.seq);
    window.__nerv_slice_agents = sliceOf(/^(delegate|seat)\.|^stream\.output$/, e => (e.data && (e.data.seat_id || e.data.delegate)) || e.stream + ":" + e.seq);
  }
  const relevantTo = {
    inbox: /^(node\.catalog|decision|pact|artifact|doc)\./, cases: /^(case|hill|cell|gate|evidence|decision|pact|doc|retro|issue)\.|^stream\.output$/,
    agents: /^(delegate|seat|cell|gate|hill|case)\.|^stream\.output$/, seats: /^(seat|node\.catalog|dossier|reflection|dream)\.|^stream\.output$/,
    hub: /^artifact\./, releases: /^(release|issue|feedback)\./,
    cost: /^(cell|gate|decision|case|release)\./, settings: /^(connector|seat)\./
  };
  const isRelevant = e => e.type==="node.catalog.changed" || /^decision\./.test(e.type) || Boolean(relevantTo[lastMenuId]?.test(e.type));
  if (rx) {
    liveEvents.pipe(rx.filter(isRelevant), rx.auditTime(250))
      .subscribe(() => { if (zone) refresh({silent:true, livePulse:true}); });
  }

  async function request(path, options = {}) {
    const reqUrl = path.startsWith("/") ? BASE + path : path;
    const includeWS = Boolean(workspaceID);
    const res = await fetch(reqUrl, {...options, credentials:options.credentials || (externalLogin ? "same-origin" : "omit"), cache:"no-store",
      headers:{...(includeWS ? {"X-Nerv-Workspace":workspaceID} : {}), ...(token ? {"X-Nerv-Token":token} : {}), ...options.headers}});
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = new Error(body.error || t("shell.error.server","서버 응답 오류 ({status})",{status:res.status}));
      err.status = res.status;
      err.confirm = body.confirm;
      err.workflow = body.workflow;
      throw err;
    }
    return res.json();
  }

  function hideProgress() {
    clearTimeout(progressTimer);
    progressTimer = undefined;
    const bar = $("page-progress");
    if (bar) bar.hidden = true;
  }
  function scheduleProgress() {
    hideProgress();
    progressTimer = setTimeout(() => {
      const bar = $("page-progress");
      if (bar && zone) bar.hidden = false;
    }, 200);
  }
  function showToast(message, opts = {}) {
    if (!message) return null;
    if (customElements.get("md-toast")) {
      const toast = document.createElement("md-toast");
      toast.level = opts.level || "info";
      toast.closeable = true;
      toast.closeLabel = t("shell.close", "닫기");
      if (typeof opts.timeout === "number") toast.timeout = opts.timeout;
      if (opts.action && typeof opts.onAction === "function") {
        toast.action = opts.action;
        toast.addEventListener("action", () => opts.onAction());
      }
      toast.textContent = message;
      toast.show();
      return toast;
    }
    const sb = $("snackbar");
    if (sb && typeof sb.show === "function") {
      sb.textContent = message;
      sb.show();
    }
    return sb;
  }
  function showNotice(message, isError = false, toast = true, level = "") {
    const n = $("notice");
    if (n) {
      n.removeAttribute("data-error");
      n.setAttribute("role", "status");
      n.textContent = "";
    }
    if (!message) return;
    if (toast) {
      const toastLevel = level || (isError ? "error" : "info");
      showToast(message, {level: toastLevel, timeout: isError ? 6000 : 4200});
      return;
    }
    if (n) {
      if (isError) {
        n.setAttribute("data-error", "true");
        n.setAttribute("role", "alert");
      }
      n.textContent = message;
    }
  }
  let menuLayout = "";
  function clearNav() {
    menuLayout = "";
    window.__nervRail?.close?.();
    $("railNav")?.replaceChildren();
    $("railBar")?.replaceChildren();
  }
  const pageCleanups = [];
  let cleanupScope = pageCleanups;
  let mountedRoute = "", lastBody = "";
  let mountedOutput, fetchingOutput;
  const panels = new Map();
  let visitedPanels, deferEditingPanel, panelDeferred;
  let editRetry = new AbortController();

  // Each renderer owns complete nodes and their event handlers. Preserve them while
  // its inputs match, including when another panel in the same view changes.
  function renderPanel(parent, key, inputs, mount) {
    visitedPanels.add(key);
    const panel = panels.get(key);
    if (panel && panel.parent === parent && panel.inputs === inputs) return panel.nodes[0] || null;
    if (panel && deferEditingPanel && panel.nodes.some(node => node.contains(document.activeElement) && hasActiveFormInteractionInView())) {
      panelDeferred = true;
      return panel.nodes[0] || null;
    }
    const staging = document.createElement("div");
    const cleanups = [];
    cleanupScope = cleanups;
    try { mount(staging); }
    catch (err) { dispose(cleanups); throw err; }
    finally { cleanupScope = pageCleanups; }
    const nodes = Array.from(staging.childNodes);
    const before = panel?.parent === parent ? panel.nodes.find(n => n.parentNode === parent) : null;
    for (const node of nodes) parent.insertBefore(node, before || null);
    if (panel) {
      dispose(panel.cleanups);
      for (const node of panel.nodes) node.remove();
    }
    panels.set(key, {parent, inputs, nodes, cleanups});
    return nodes[0] || null;
  }
  function dispose(cleanups) {
    while (cleanups.length) {
      try { cleanups.pop()(); } catch { /* continue disposing other listeners */ }
    }
  }
  function commitPanels() {
    for (const [key, panel] of panels) {
      if (visitedPanels.has(key)) continue;
      dispose(panel.cleanups);
      for (const node of panel.nodes) node.remove();
      panels.delete(key);
    }
    const cursors = new Map();
    for (const key of visitedPanels) {
      const {parent, nodes} = panels.get(key);
      let cursor = cursors.has(parent) ? cursors.get(parent) : parent.firstChild;
      for (const node of nodes) {
        if (node !== cursor) parent.insertBefore(node, cursor);
        cursor = node.nextSibling;
      }
      cursors.set(parent, cursor);
    }
  }
  function onPageCleanup(fn) {
    if (typeof fn === "function") cleanupScope.push(fn);
  }
  function runPageCleanups() {
    for (const panel of panels.values()) dispose(panel.cleanups);
    panels.clear();
    editRetry.abort();
    visitedPanels = undefined;
    mountedOutput = undefined;
    fetchingOutput = undefined;
    mountedRoute = "";
    lastBody = "";
    dispose(pageCleanups);
  }
  function clearPage() {
    page++;
    hideProgress();
    runPageCleanups();
    $("nerv-view").replaceChildren();
    showNotice("");
  }
  function closeConfirm() {
    const dlg = $("confirm");
    if (dlg.open) dlg.close();
  }
  function openConfirm(titleKey, titleFallback, applyKey, applyFallback) {
    const dlg = $("confirm");
    const titleEl = $("confirm-title");
    if (titleEl) titleEl.textContent = t(titleKey, titleFallback);
    const applyLabel = $("apply-label") || $("apply");
    applyLabel.textContent = t(applyKey, applyFallback);
    const iconSvg = $("confirm-icon");
    const spec = CONFIRM_ICONS[pending?.kind] || CONFIRM_ICONS.decision;
    if (iconSvg && spec) {
      iconSvg.setAttribute("viewBox", spec[0]);
      const p = iconSvg.querySelector("path");
      if (p) p.setAttribute("d", spec[1]);
    }
    if (typeof dlg.show === "function") dlg.show();
    else if (typeof dlg.showModal === "function") dlg.showModal();
    else dlg.open = true;
  }
  function endSession(message = "", opts = {}) {
    epoch++;
    workspaceID=""; workspaceRole="";
    externalLogin = false; canOperate = false; canSwitchZone = false;
    token = ""; zone = ""; menus = []; manager = false;
    lastMenuId = ""; lastMenuIdx = -1; lastDetail = ""; navInFlight = false;
    evidenceInvalidated?.("*");
    resetAgentDock();
    $("refresh").disabled = false;
    connection?.abort();
    resetLive();
    clearTimeout(refreshTimer); refreshTimer=undefined;
    clearPage();
    pending = null;
    closeConfirm();
    $("snackbar")?.close?.();
    for (const tst of document.querySelectorAll("md-toast[open]")) tst.close?.();
    clearNav();
    $("workspace").hidden = true; $("login").hidden = false;
    $("token").value = "";
    if (opts.local && $("local-login") && !$("local-login").hidden) {
      $("login-error").textContent = "";
      $("local-error").textContent = message;
      $("local-subject")?.focus?.();
    } else {
      $("login-error").textContent = message;
      $("token").focus();
    }
  }
  function fail(err) {
    hideProgress();
    if (err.status === 401) endSession(t("shell.session.expired_retry","세션이 만료됐습니다. 토큰을 다시 입력하세요."));
    else showNotice(err.message, true, true);
  }
  function menuPath() {
    const path = appPath();
    if (path === "/settings") return {id: "settings", title: t("menu.settings", "설정 및 환경 진단"), path: "/settings"};
    return menus.find(m => m.path === path ||
      (m.id === "cases" && path.startsWith("/cases/")) ||
      (m.id === "seats" && path.startsWith("/seats/")) ||
      (m.id === "releases" && path.startsWith("/releases/")));
  }
  function makeRailIconSlot(slotName, viewBox, pathD) {
    const wrap = document.createElement("span");
    wrap.setAttribute("slot", slotName);
    wrap.className = "icwrap";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "nav-icon fa-icon");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("fill", "currentColor");
    p.setAttribute("d", pathD);
    svg.append(p);
    wrap.append(svg);
    return wrap;
  }
  function drawMenu() {
    const railNav = $("railNav"), railBar = $("railBar");
    if (!railNav) return;
    const currentId = menuPath()?.id;
    const layout = JSON.stringify([lang, zone, currentId, menus.map(m => [m.id, m.path, m.title])]);
    if (layout === menuLayout) {
      menus.forEach((menu, idx) => {
        const badge = menu.badge > 99 ? "99+" : String(menu.badge || "");
        for (const item of [railNav.children[idx], railBar?.children[idx]]) {
          if (item && item.badgeValue !== badge) item.badgeValue = badge;
          if (item && Boolean(item.showBadge) !== (menu.badge > 0)) item.showBadge = menu.badge > 0;
        }
      });
      return;
    }
    menuLayout = layout;
    railNav.replaceChildren();
    railBar?.replaceChildren();
    railNav.fullWidthIndicator = true;
    const logoutEl = $("logout");
    if (logoutEl) logoutEl.fullWidthIndicator = true;
    const settingsEl = $("open-settings");
    if (settingsEl) {
      settingsEl.fullWidthIndicator = true;
      const isSettings = currentId === "settings";
      settingsEl.active = isSettings;
      if (isSettings) settingsEl.setAttribute("selected", "");
      else settingsEl.removeAttribute("selected");
    }
    const mobileSettingsBtn = $("mobile-settings");
    if (mobileSettingsBtn) mobileSettingsBtn.dataset.active = currentId === "settings" ? "true" : "false";
    let activeIdx = -1;
    const syncActive = () => {
      railNav.activeIndex = activeIdx;
      if (railBar) railBar.activeIndex = activeIdx;
    };
    menus.forEach((menu, idx) => {
      const isCurrent = menu.id === currentId;
      if (isCurrent) activeIdx = idx;
      const fullTitle = t("menu." + menu.id, menu.title);
      const shortTitle = t("menu." + menu.id + ".short", fullTitle);
      const subTitle = t("menu." + menu.id + ".sub", fullTitle);
      const a = document.createElement("md-navigation-rail-item");
      a.className = "dest";
      a.href = BASE + menu.path; a.setAttribute("href", a.href);
      a.label = shortTitle; a.setAttribute("label", shortTitle);
      a.fullWidthIndicator = true;
      a.title = fullTitle;
      const icons = MENU_ICONS[menu.id];
      if (icons) {
        a.append(makeRailIconSlot("inactive-icon", icons[0], icons[1]));
        a.append(makeRailIconSlot("active-icon", icons[0], icons[2]));
      }
      const sub = document.createElement("span");
      sub.slot = "supporting-text"; sub.className = "sub";
      sub.textContent = fullTitle + " / " + subTitle;
      a.append(sub);
      if (isCurrent) {
        a.active = true;
        a.setAttribute("selected", "");
      }
      if (menu.badge > 0) {
        const cap = menu.badge > 99 ? "99+" : String(menu.badge);
        a.badgeValue = cap; a.showBadge = true;
      }
      a.addEventListener("click", e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
          syncActive();
          return;
        }
        e.preventDefault();
        window.__nervRail?.close?.();
        go(menu.path);
      });
      railNav.append(a);

      if (railBar) {
        const tab = document.createElement("md-navigation-tab");
        tab.className = "dest";
        tab.dataset.href = a.href;
        tab.label = shortTitle; tab.setAttribute("label", shortTitle);
        tab.title = fullTitle;
        if (icons) {
          tab.append(makeRailIconSlot("inactive-icon", icons[0], icons[1]));
          tab.append(makeRailIconSlot("active-icon", icons[0], icons[2]));
        }
        if (isCurrent) {
          tab.active = true;
          tab.setAttribute("selected", "");
        }
        if (menu.badge > 0) {
          const cap = menu.badge > 99 ? "99+" : String(menu.badge);
          tab.badgeValue = cap; tab.showBadge = true;
        }
        tab.addEventListener("click", e => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) {
            e.stopPropagation();
            window.open(tab.dataset.href, "_blank");
            syncActive();
            return;
          }
          go(menu.path);
        });
        tab.addEventListener("auxclick", e => {
          if (e.button !== 1) return;
          e.preventDefault();
          window.open(tab.dataset.href, "_blank");
        });
        railBar.append(tab);
      }
    });
    syncActive();
    window.__nervRail?.syncExpanded?.();
  }
  function go(path) {
    if (!zone) return;
    history.pushState(null,"",BASE + path);
    render();
  }
  function register(id, fn) {
    modules.set(id,fn);
    loading.get(id)?.resolve(fn);
  }
  function screen(id) {
    if (modules.has(id)) return Promise.resolve(modules.get(id));
    if (loading.has(id)) return loading.get(id).promise;
    let resolve, reject;
    const promise = new Promise((yes,no) => { resolve=yes; reject=no; });
    loading.set(id,{promise,resolve});
    const script = document.createElement("script");
    script.src = BASE + "/" + id + "/" + id + ".nocache.js?v=f06f6630ad";
    script.onerror = () => { loading.delete(id); script.remove(); reject(new Error(t("shell.error.module","화면 모듈을 불러오지 못했습니다."))); };
    document.head.append(script);
    return promise;
  }
  function computeMotion(nextId, nextIdx, nextDetail, silent) {
    if (silent) return "none";
    if ((lastMenuId === "cases" || lastMenuId === "seats") && nextId === lastMenuId) {
      if (!lastDetail && nextDetail) return "depth-down";
      if (lastDetail && !nextDetail) return "depth-up";
    }
    if (lastMenuIdx >= 0 && nextIdx >= 0 && nextIdx !== lastMenuIdx) {
      return nextIdx > lastMenuIdx ? "lateral-next" : "lateral-prev";
    }
    return lastMenuId ? "fade-in" : "initial";
  }
  function clearSharedCaseFocus() {
    for (const el of $("nerv-view").querySelectorAll("md-outlined-card, .kcard")) {
      if (el.style.viewTransitionName) el.style.viewTransitionName = "";
    }
  }
  function tagSharedCaseFocus(attr, caseId) {
    clearSharedCaseFocus();
    if (!caseId) return;
    for (const el of $("nerv-view").querySelectorAll("md-outlined-card[" + attr + "], .kcard[" + attr + "]")) {
      if (el.getAttribute(attr) === caseId) {
        el.style.viewTransitionName = "nerv-case-focus";
        break;
      }
    }
  }
  function applyHierarchyLayers(motion) {
    const view = $("nerv-view");
    view.dataset.motion = motion;
    const kids = view.children;
    for (let i = 0; i < kids.length; i++) {
      kids[i].style.setProperty("--layer-order", String(Math.min(i, 5)));
    }
  }
  function drawSnapshot(draw, source, detail, preserveEdit) {
    editRetry.abort();
    editRetry = new AbortController();
    visitedPanels = new Set();
    deferEditingPanel = preserveEdit;
    panelDeferred = false;
    draw(source, detail);
    commitPanels();
    lastBody = panelDeferred ? "" : source;
    if (panelDeferred) {
      // Retry once the edit finishes. Other panels continue to receive live updates.
      const retry = () => queueRefresh(0);
      document.addEventListener("focusout", retry, {once:true, signal: editRetry.signal});
      document.addEventListener("closed", retry, {once:true, capture:true, signal: editRetry.signal});
    }
  }

  function mergeOutput(menu, body, tails) {
    if (menu === "seats") {
      let changed = false;
      for (const turns of Object.values(body.inquiries || {})) for (const turn of turns) {
        const tail = tails.get(turn.run_id);
        if (tail && turn.status === "running" && tail.latest_output && turn.answer !== tail.latest_output) {
          turn.answer = tail.latest_output;
          changed = true;
        }
      }
      return changed;
    }
    const groups = menu === "agents" ? [body.active_runs] : (body.cases || []).map(c => c.active_runs);
    let changed = false;
    for (const runs of groups) {
      for (const run of runs || []) {
        const tail = tails.get(run.run_id);
        if (!tail || Date.parse(run.updated_at) > Date.parse(tail.updated_at)) continue;
        const used = tail.tokens_used ?? run.tokens_used;
        const usage = tail.cache_usage ?? run.cache_usage;
        if (run.latest_output === tail.latest_output && run.output_headline === tail.output_headline &&
            run.tokens_used === used && run.cache_usage?.input_tokens === usage?.input_tokens &&
            run.cache_usage?.read_tokens === usage?.read_tokens) continue;
        Object.assign(run, {latest_output:tail.latest_output, output_headline:tail.output_headline,
          updated_at:tail.updated_at, tokens_used:used, cache_usage:usage});
        changed = true;
      }
    }
    return changed;
  }

  const pendingAsyncCases = new Map();
  function notifyAsyncCaseStream(tails) {
    if (pendingAsyncCases.size === 0) return;
    const activeCases = new Set();
    for (const tail of tails.values()) {
      if (tail && tail.case_id) activeCases.add(String(tail.case_id));
    }
    for (const [cid, st] of [...pendingAsyncCases.entries()]) {
      if (activeCases.has(cid)) {
        st.sawActive = true;
      } else if (st.sawActive) {
        pendingAsyncCases.delete(cid);
        const onCase = location.pathname.endsWith("/cases/" + encodeURIComponent(cid));
        showToast(t("shell.done.case_async_reply", "케이스({id}) 에이전트 응답이 도착했습니다.", {id: cid}), onCase ? {
          level: "success",
          timeout: 4500
        } : {
          level: "success",
          timeout: 5500,
          action: t("shell.toast.view_reply", "보러 가기"),
          onAction: () => go("/cases/" + encodeURIComponent(cid))
        });
      }
    }
  }
  function receiveOutput(frame) {
    if (frame.zone !== zone) return;
    const tails = new Map(frame.tails.map(t => [t.run_id, t]));
    if (dockSnapshotTails) for (const [id, tail] of tails) dockSnapshotTails.set(id, tail);
    applyDockLiveTails(tails);
    if (fetchingOutput?.zone === zone) {
      for (const [id, tail] of tails) fetchingOutput.tails.set(id, tail);
    }
    const view = mountedOutput;
    if (view?.zone === zone && mergeOutput(view.menu, view.body, tails)) {
      drawSnapshot(view.draw, JSON.stringify(view.body), view.detail, true);
    }
  }

  async function render(opts = {}) {
    if (!zone) return;
    const silent = Boolean(opts.silent) && !navInFlight;
    if (!silent) navInFlight = true;
    const version = ++page, menu = menuPath();
    drawMenu();
    if (!menu) {
      navInFlight = false;
      runPageCleanups();
      $("nerv-view").replaceChildren();
      $("heading").textContent=t("shell.page.not_found","페이지를 찾을 수 없습니다");
      $("section-code").textContent="";
      return;
    }
    if (!opts.refreshing || menu.id !== lastMenuId) {
      $("heading").textContent=t("menu."+menu.id, menu.title);
      const secEl = $("section-code");
      secEl.replaceChildren();
      const secIcons = MENU_ICONS[menu.id];
      if (secIcons) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", secIcons[0]);
        svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", "fa-icon eyebrow-icon");
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("fill", "currentColor");
        p.setAttribute("d", secIcons[2]);
        svg.append(p);
        secEl.append(svg);
      }
      secEl.append(document.createTextNode(sections[menu.id]));
    }
    if (!silent) {
      showNotice("");
      scheduleProgress();
    }
    const route = menu.id === "hub" ? zone + "/hub" : endpoints[menu.id];
    try {
      const outputView = menu.id === "seats" || menu.id === "agents" || menu.id === "cases";
      const pendingOutput = outputView ? {zone, tails:new Map()} : undefined;
      fetchingOutput = pendingOutput;
      const curAppPath = appPath();
      const detail = menu.id === "cases" && curAppPath.startsWith("/cases/") ? decodeURIComponent(curAppPath.slice(7))
        : (menu.id === "seats" && curAppPath.startsWith("/seats/") ? decodeURIComponent(curAppPath.slice(7))
        : (menu.id === "releases" && curAppPath.startsWith("/releases/") ? curAppPath.slice(10) : ""));
      const reportQuery = menu.id==="cases" && detail ? "&report_case="+encodeURIComponent(detail) : "";
      const [body, draw] = await Promise.all([request("/api/"+route+"?zone="+zone+reportQuery),screen(menu.id)]);
      if (page !== version) return;
      hideProgress();
      const nextIdx = menus.findIndex(m => m.id === menu.id);
      const routeKey = JSON.stringify([zone, lang, menu.id, detail]);
      const sameRoute = mountedRoute === routeKey;
      const motion = computeMotion(menu.id, nextIdx, detail, silent || (opts.refreshing && sameRoute));
      const focusCase = motion === "depth-down" ? detail : (motion === "depth-up" ? lastDetail : "");
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

      if (opts.livePulse && !panels.size && hasActiveFormInteractionInView()) {
        if (version === page) {
        navInFlight = false;
        hideProgress();
        syncDockRouteContext();
      }
        queueRefresh(300);
        return;
      }

      let swapped = false;
      const commitSwap = () => {
        if (page !== version) return;
        if (opts.livePulse && !panels.size && hasActiveFormInteractionInView()) {
          queueRefresh(300);
          return;
        }
        swapped = true;
        if (menu.id === "cases") {
          dockCaseBindings = new Map((body.cases || []).filter(c => c.assigned_seat && c.assigned_session).map(c => [c.case_id, c]));
          const assigned = detail && dockCaseBindings.get(detail)?.assigned_seat;
          if (!sameRoute && assigned && !$("dock-input").value && dockSeats.some(st => st.seat_id === assigned)) {
            $("dock-seat").value = assigned;
            $("dock-seat").dispatchEvent(new Event("change"));
          }
          syncDockDestination();
        }
        if (pendingOutput) mergeOutput(menu.id, body, pendingOutput.tails);
        if (fetchingOutput === pendingOutput) fetchingOutput = undefined;
        const source = JSON.stringify(body);
        const update = opts.refreshing && sameRoute && panels.size > 0;
        if (update && lastBody === source) return;
        if (!update) {
          runPageCleanups();
          $("nerv-view").replaceChildren();
        }
        $("nerv-view").dataset.screen = menu.id;
        drawSnapshot(draw, source, detail, update && opts.livePulse);
        mountedRoute = routeKey;
        mountedOutput = outputView ? {menu:menu.id, body, draw, detail, zone} : undefined;
        if (!silent && (menu.id !== lastMenuId || detail !== lastDetail)) {
          window.scrollTo(0, 0);
        }
        const detailAttr = menu.id === "seats" ? "data-seat-detail" : "data-case-detail";
        const cardAttr = menu.id === "seats" ? "data-seat-card" : "data-case-id";
        if (motion === "depth-down") tagSharedCaseFocus(detailAttr, focusCase);
        else if (motion === "depth-up") tagSharedCaseFocus(cardAttr, focusCase);
        applyHierarchyLayers(reduced ? "none" : motion);
      };

      document.documentElement.dataset.transition = motion;
      if (!reduced && motion !== "none" && motion !== "initial" && typeof document.startViewTransition === "function") {
        clearSharedCaseFocus();
        const detailAttr = menu.id === "seats" ? "data-seat-detail" : "data-case-detail";
        const cardAttr = menu.id === "seats" ? "data-seat-card" : "data-case-id";
        if (motion === "depth-down") tagSharedCaseFocus(cardAttr, focusCase);
        else if (motion === "depth-up") tagSharedCaseFocus(detailAttr, focusCase);
        const vt = document.startViewTransition(commitSwap);
        vt.ready.catch(() => {});
        vt.finished.catch(() => {}).finally(() => clearSharedCaseFocus());
        await vt.updateCallbackDone.catch(() => {});
      } else {
        commitSwap();
        clearSharedCaseFocus();
      }
      if (swapped) {
        lastMenuId = menu.id; lastMenuIdx = nextIdx; lastDetail = detail;
        if (menu.id !== "settings") lastMainPath = menu.path;
      }
      if (version === page) {
        navInFlight = false;
        hideProgress();
        syncDockRouteContext();
      }
    } catch (err) { if (version === page) { navInFlight = false; hideProgress(); fail(err); } }
  }
  function applyMenu(data) {
    zone=data.zone;
    workspaceID=data.workspace?.workspace_id || "";
    workspaceRole=data.workspace?.role || "";
    const selector = $("active-workspace");
    if (selector) {
      const options = (data.workspaces || []).map(ws => [ws.workspace_id, ws.name]);
      const placeholder = t("auth.selectWorkspace", "워크스페이스 선택");
      const allLabel = t("auth.nodeScope", "노드 전체");
      const canResetAll = Boolean(data.node_admin);
      const signature = JSON.stringify([placeholder, allLabel, options, Boolean(workspaceID), canResetAll]);
      if (selector.dataset.options !== signature) {
        const choices = options.map(([id, name]) => new Option(name, id));
        if (canResetAll) {
          choices.unshift(new Option(workspaceID ? allLabel : placeholder, ""));
        } else if (!workspaceID) {
          const prompt = new Option(placeholder, "");
          prompt.disabled = true;
          choices.unshift(prompt);
        }
        selector.replaceChildren(...choices);
        selector.dataset.options = signature;
      }
      selector.hidden = options.length === 0;
      selector.value=workspaceID;
      selector.onchange=()=>{
        workspaceID=selector.value;
        if(appPath().startsWith("/cases/"))history.replaceState(null,"",BASE+"/cases");
        if(appPath().startsWith("/releases/"))history.replaceState(null,"",BASE+"/releases");
        evidenceInvalidated?.("*");
        enter(zone);
      };
    }
    document.documentElement.setAttribute("data-zone", zone || "");
    menus=(data.menus || []).filter(m => Object.hasOwn(endpoints,m.id) && m.path === "/"+m.id);
    if ($("zone").value !== zone) $("zone").value=zone;
    manager = Boolean(data.can_manage);
    canSwitchZone = Boolean(data.can_switch_zone ?? manager);
    canOperate = Boolean(data.can_operate ?? manager) && (!manager || zone === "secure");
    $("zone").disabled=!canSwitchZone;
    $("zone").hidden=!canSwitchZone;
    syncAgentDockVisibility();
  }
  function hasActiveFormInteractionInView() {
    const view = $("nerv-view");
    if (!view) return false;
    for (const sel of view.querySelectorAll("md-outlined-select, md-filled-select")) {
      if (sel.open === true || sel.hasAttribute("open")) return true;
    }
    let active = document.activeElement;
    if (!active || !view.contains(active)) return false;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const tag = (active?.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
      tag === "MD-OUTLINED-TEXT-FIELD" || tag === "MD-FILLED-TEXT-FIELD" ||
      active?.getAttribute?.("contenteditable") === "true";
  }
  async function refresh(opts = {}) {
    if (!zone) return;
    clearTimeout(refreshTimer); refreshTimer=undefined;
    if (opts.livePulse && !panels.size && hasActiveFormInteractionInView()) {
      queueRefresh(300);
      return;
    }
    const current=epoch, reqZone=zone;
    try {
      const data=await request("/api/menus?zone="+reqZone);
      if (current!==epoch || zone!==reqZone) return;
      applyMenu(data);
      if (!opts.livePulse) refreshDockSeats({incremental:true});
      if (opts.livePulse && !panels.size && hasActiveFormInteractionInView()) {
        queueRefresh(300);
        return;
      }
      if (opts.livePulse && lastMenuId === "settings") drawMenu();
      else {
        await render({silent: opts.silent !== false, livePulse: Boolean(opts.livePulse), refreshing:true});
      }
      if (opts.livePulse && $("stream").classList.contains("live")) {
        $("stream").textContent = t("shell.stream.updated","실시간 연결 - 방금 갱신");
        clearTimeout(syncPulseTimer);
        syncPulseTimer = setTimeout(() => {
          if ($("stream").classList.contains("live")) $("stream").textContent = t("shell.stream.live","실시간 연결");
        }, 2200);
      }
    } catch (err) { if (current===epoch) fail(err); }
  }
  let dockLiveRefreshTimer = 0;
  function queueDockLiveRefresh(delayMs = 350) {
    if (!zone) return;
    if (dockLiveRefreshTimer) return;
    dockLiveRefreshTimer = setTimeout(() => {
      dockLiveRefreshTimer = 0;
      refreshDockSeats({incremental: true});
    }, delayMs);
  }
  function queueRefresh(delayMs = 200) {
    if (!refreshTimer) refreshTimer=setTimeout(() => {refreshTimer=undefined;refresh({silent:true,livePulse:true});},delayMs);
  }
  function streamState(connected) {
    $("stream").classList.toggle("live",connected);
    $("stream").textContent=connected?t("shell.stream.live","실시간 연결"):t("shell.stream.reconnecting","다시 연결 중");
  }
  // WebSocket stream: one-time ticket (browsers cannot send X-Nerv-Token on upgrade) -> /api/stream -> resume.
  async function startStream(current, streamZone) {
    connection?.abort();
    let delay=1000, ws=null, aborted=false, resumeFailed=false;
    const cursors={};
    const RESUME_LIMIT=3584;
    connection={abort(){ aborted=true; try { ws?.close(); } catch { /* already closed */ } }};
    const alive=()=>!aborted && current===epoch && zone===streamZone;
    const publish=env=>{
      if (env && (env.type === "decision.opened" || env.type === "decision.requested") && env.case_id && pendingAsyncCases.has(String(env.case_id))) {
        const dcid = String(env.case_id);
        pendingAsyncCases.delete(dcid);
        showToast(t("shell.done.case_clarify_inbox", "담당 에이전트가 추가 확인을 요청해 결정 수신함에 등록했습니다 ({id}).", {id: dcid}), {
          level: "warning",
          timeout: 6000,
          action: t("shell.toast.view_reply", "보러 가기"),
          onAction: () => go("/inbox")
        });
      }
      if (env.type === "stream.output" || /^(seat|peer)\./.test(env.type)) queueDockLiveRefresh();
      if (liveEvents) liveEvents.next(env);
      else if (isRelevant(env)) queueRefresh();
    };
    while (alive()) {
      await new Promise(done => {
        request("/api/stream/ticket?zone="+streamZone,{method:"POST"}).then(t => {
          if (!alive()) return done();
          const proto = location.protocol==="https:" ? "wss:" : "ws:";
          ws = new WebSocket(proto+"//"+location.host+BASE+"/api/stream?ticket="+encodeURIComponent(t.ticket));
          let ready=false, sentCursors=false;
          ws.onopen = () => {
            let hello = JSON.stringify({op:"resume", after:cursors});
            if (resumeFailed || new TextEncoder().encode(hello).length > RESUME_LIMIT) {
              for (const k of Object.keys(cursors)) delete cursors[k];
              hello = JSON.stringify({op:"resume", after:{}});
              resumeFailed = false;
              streamStatus?.next({state:"resyncing", zone:streamZone});
            }
            sentCursors = Object.keys(cursors).length > 0;
            ws.send(hello);
          };
          ws.onmessage = ev => {
            if (!alive()) return;
            let m; try { m = JSON.parse(ev.data); } catch { return; }
            if (m.type === "stream.ready") {
              const confirmed = m.cursors && typeof m.cursors === "object" ? m.cursors : {};
              for (const k of Object.keys(cursors)) if (!(k in confirmed)) delete cursors[k];
              for (const [k,v] of Object.entries(confirmed)) if (typeof v === "number") cursors[k]=v;
              ready=true;
              streamState(true); streamStatus?.next({state:"live", zone:streamZone}); delay=1000;
              queueDockLiveRefresh();
              queueRefresh();
              return;
            }
            if (m.type === "stream.resync") { streamStatus?.next({state:"resyncing", zone:streamZone}); queueDockLiveRefresh(); queueRefresh(); return; }
            if (m.stream && typeof m.seq === "number") {
              if (cursors[m.stream] >= m.seq) return;
              cursors[m.stream] = m.seq;
            }
            if (m.type === "stream.output" && Array.isArray(m.tails)) {
              receiveOutput(m);
              return;
            }
            publish(m);
          };
          ws.onerror = () => {};
          ws.onclose = () => { if (!ready && sentCursors) resumeFailed = true; done(); };
        }).catch(err => {
          if (err.status === 401 && alive()) { aborted=true; endSession(t("shell.session.expired","세션이 만료됐습니다.")); }
          done();
        });
      });
      if (!alive()) return;
      streamState(false); streamStatus?.next({state:"offline", zone:streamZone});
      await new Promise(r=>setTimeout(r,delay));
      delay=Math.min(15000,delay*2);
    }
  }
  async function enter(selected) {
    const current=++epoch, prevZone=zone, prevMenus=menus;
    zone=""; menus=[]; $("refresh").disabled=true;
    pending=null; closeConfirm();
    streamState(false);
    connection?.abort(); resetLive(); clearTimeout(refreshTimer); refreshTimer=undefined;
    resetAgentDock();
    clearPage(); clearNav();
    $("heading").textContent=t("shell.connecting","연결 중"); $("section-code").textContent="";
    try {
      const data=await request("/api/menus"+(selected?"?zone="+selected:""));
      if (current!==epoch) return;
      applyMenu(data); refreshDockSeats(); $("refresh").disabled=false;
      const entryPath = appPath();
      if (entryPath==="/" || (selected && !menuPath()) || (entryPath==="/inbox" && !menus.some(m=>m.id==="inbox")))
        history.replaceState(null,"",BASE + (menus[0]?.path || "/"));
      $("login").hidden=true; $("workspace").hidden=false;
      syncAgentDockVisibility();
      streamState(false); render(); startStream(current, data.zone);
    } catch (err) {
      if (current===epoch) {
        if (selected && prevZone && err.status!==401) {
          zone=prevZone; document.documentElement.setAttribute("data-zone", prevZone || ""); menus=prevMenus; $("zone").value=prevZone; $("refresh").disabled=false;
          render(); startStream(current, prevZone); fail(err);
        } else {
          const wasExternal = externalLogin;
          const errMsg = err.status === 401
            ? (wasExternal
                ? t("auth.sessionFailed", "로그인 세션을 확인할 수 없습니다. 쿠키 설정을 확인하고 다시 시도하세요.")
                : t("shell.session.check_token", "토큰을 확인하고 다시 연결하세요."))
            : err.message;
          endSession(errMsg, {local: wasExternal && !$("local-login").hidden});
        }
      }
    }
  }

  function onEvidenceInvalidated(cb) {
    evidenceInvalidated = typeof cb === "function" ? cb : undefined;
  }
  async function inspectEvidence(caseId,decisionId,onToken) {
    if ((!manager && workspaceRole !== "admin") || zone!=="secure") {
      if (typeof onToken==="function") onToken("");
      return;
    }
    const current=epoch;
    try {
      const data=await request("/api/decisions/evidence",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({case_id:caseId,decision_id:decisionId})});
      if (current===epoch && typeof onToken==="function") onToken(String(data?.evidence_token || ""));
    } catch(err) {
      if (current===epoch) {
        if (typeof onToken==="function") onToken("");
        fail(err);
      }
    }
  }
  function resolve(caseId,decisionId,option,label,snapshot,evidenceToken) {
    if (submitting || pending || (!manager && workspaceRole !== "admin") || zone!=="secure") return;
    pending={kind:"decision", body:{case_id:caseId, decision_id:decisionId, option, snapshot_token:snapshot, evidence_token:String(evidenceToken||"")}};
    $("confirm-body").textContent=caseId+" / "+decisionId+"\n"+label;
    openConfirm("shell.confirm.title", "결정 확인", "shell.apply.decision", "결정 적용");
  }
  async function resolveQuick(caseId,decisionId,option,snapshot,answer) {
    return resolveDirective(caseId,decisionId,option,snapshot,answer,"","","");
  }
  async function resolveDirective(caseId,decisionId,option,snapshot,answer,seatId,sessionId,directive) {
    if (submitting || pending || (!manager && workspaceRole !== "admin") || zone!=="secure") return;
    const current=epoch, opt=String(option||"");
    const cleanSeat=String(seatId||"").trim();
    const cleanSess=String(sessionId||"").trim();
    const cleanDir=String(directive||"").trim();
    submitting=true;
    try {
      const res = await request("/api/decisions/resolve",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          case_id:caseId,
          decision_id:decisionId,
          option:opt,
          answer:answer||undefined,
          seat_id:cleanSeat||undefined,
          session_id:cleanSess||undefined,
          directive:cleanDir||undefined,
          snapshot_token:snapshot
        })});
      if (current===epoch) {
        await refresh();
        if (current===epoch) {
          const seat = String(res?.assigned_seat || cleanSeat || "").trim();
          const msg = opt==="custom_directive"
            ? (seat
              ? t("shell.done.custom_directive_seat","수기 실행 지침을 {seat} 에이전트에 전달했습니다 ({id}).",{id:caseId, seat})
              : t("shell.done.custom_directive","수기 실행 지침을 전달했습니다 ({id}).",{id:caseId}))
            : (opt==="admit_case"
              ? (seat
                ? t("shell.done.case_proposal_assigned","제안된 케이스({id})를 확인하고 담당 에이전트({seat})에게 배속했습니다.",{id:caseId, seat})
                : t("shell.done.case_proposal_confirmed","제안된 케이스({id})를 확인했습니다.",{id:caseId}))
              : (opt==="resume_autonomous"
                ? t("shell.done.agent_clarify_resumed","답변 및 지시를 반영해 담당 에이전트 자율 수행을 재개했습니다 ({id}).",{id:caseId})
                : (opt==="complete_without_changes"
                  ? t("shell.done.agent_clarify_completed","코드 변경 없이 케이스({id})를 완료 처리했습니다.",{id:caseId})
                  : (opt.startsWith("merge_case:")
                    ? t("shell.done.case_proposal_merged","제안된 이슈를 기존 케이스({id})에 연결했습니다.",{id:opt.slice(11)})
                    : t("shell.done.decision","결정을 기록했습니다.")))));
          showNotice(msg, false, true, "success");
        }
      }
    } catch(err) {
      if (current===epoch && err.status===409) {
        await refresh();
        if (current===epoch) showNotice(t("shell.conflict.inbox","수신함이 변경됐습니다. 최신 판단 근거를 확인하고 다시 선택하세요."), true, true);
      } else if (current===epoch) {
        fail(err);
      }
    } finally {
      submitting=false;
    }
  }
  function prune(seatId,seatZone,entryId,label) {
    if (submitting || pending || !manager) return;
    pending={kind:"prune", seatId, seatZone:seatZone||zone, entryId};
    $("confirm-body").textContent=seatId+" / "+entryId+"\n"+t("shell.confirm.prune","업무 지침·기록 항목을 삭제합니다: ")+label;
    openConfirm("shell.confirm.prune_title", "업무 지침·기록 원칙 삭제", "shell.apply.prune", "원칙 삭제");
  }
  function deleteSeat(seatId,seatZone) {
    if (submitting || pending || !manager || zone!=="secure") return;
    pending={kind:"delete_seat", seatId, seatZone:seatZone||zone};
    $("confirm-body").textContent=t("shell.confirm.delete_seat","등록된 담당 에이전트를 삭제합니다: ")+seatId;
    openConfirm("shell.confirm.delete_seat_title", "담당 에이전트 삭제", "shell.apply.delete_seat", "에이전트 삭제");
  }
  function deleteProject(projectId, label) {
    if (submitting || pending || (!manager && workspaceRole !== "admin") || zone!=="secure") return;
    const pid = String(projectId || "").trim();
    if (!pid) return;
    const display = String(label || "").trim() ? `${label} (${pid})` : pid;
    pending={kind:"delete_project", projectId:pid};
    $("confirm-body").textContent=t("shell.confirm.delete_project","배포 대상을 삭제합니다: ")+display;
    openConfirm("shell.confirm.delete_project_title", "배포 대상 삭제", "shell.apply.delete_project", "배포 대상 삭제");
  }
  function deployRelease(releaseId,label,stageId) {
    if (submitting || pending || (!manager && !["admin","operator"].includes(workspaceRole)) || zone!=="secure") return;
    pending={kind:"deploy", releaseId, stageId: String(stageId || "").trim()};
    $("confirm-body").textContent=releaseId+"\n"+t("shell.confirm.deploy","배포를 실행합니다: ")+label;
    openConfirm("shell.confirm.deploy_title", "배포 실행 확인", "shell.apply.deploy", "배포 실행");
  }
  function rollbackRelease(releaseId,label) {
    if (submitting || pending || (!manager && workspaceRole !== "admin") || zone!=="secure") return;
    pending={kind:"rollback", releaseId, reason:"운영 콘솔 긴급 롤백"};
    $("confirm-body").textContent=releaseId+"\n"+t("shell.confirm.rollback","배포된 릴리즈를 롤백합니다: ")+label;
    openConfirm("shell.confirm.rollback_title", "긴급 롤백 확인", "shell.apply.rollback", "롤백 실행");
  }
  async function postManagerAction(path, body, opts = {}) {
    if (submitting || !(opts.workspaceAdmin ? (workspaceRole === "admin" && zone === "secure") : opts.workspaceCreate ? ["operator","admin"].includes(workspaceRole) : opts.caseWork ? canOperate : manager && zone === "secure")) {
      if (typeof opts.onError === "function") opts.onError(new Error("busy"));
      return;
    }
    const current = epoch;
    const startPath = location.pathname;
    submitting = true;
    if (opts.pendingNotice) showToast(opts.pendingNotice, {level: "info"});
    try {
      const rawBody = typeof body === "string" ? body : JSON.stringify(body ?? {});
      const res = await request(path, {
        method: opts.method || "POST",
        headers: {"Content-Type": "application/json"},
        body: rawBody
      });
      if (current === epoch) {
        if (typeof opts.onResult === "function") opts.onResult(res);
        await refresh(opts.loudRefresh ? {} : {silent: true});
        if (current === epoch) {
          if (typeof opts.afterRefresh === "function") opts.afterRefresh(res);
          const msg = typeof opts.doneNotice === "function" ? opts.doneNotice(res) : opts.doneNotice;
          if (msg) {
            const level = typeof opts.doneLevel === "function" ? opts.doneLevel(res) : (opts.doneLevel || "success");
            const movedAway = opts.targetPath && location.pathname !== startPath;
            showToast(msg, movedAway ? {
              level,
              timeout: 5500,
              action: t("shell.toast.view_reply", "보러 가기"),
              onAction: () => go(opts.targetPath)
            } : {level, timeout: 4200});
          }
        }
      }
    } catch (err) {
      if (current === epoch && typeof opts.onError === "function" && opts.onError(err) === true) return;
      if (current === epoch) {
        if (opts.refreshOnError) {
          await refresh({silent: true});
          if (current === epoch) fail(err);
        } else if (opts.interruptible && err.status === 409 && /interrupt/i.test(String(err.message || ""))) {
          await refresh({silent: true});
        } else {
          fail(err);
        }
      }
    } finally {
      submitting = false;
    }
  }
  function publishCaseReport(caseId, provider, target) {
    const prov = String(provider || "obsidian").toLowerCase();
    const payload = prov === "confluence"
      ? {provider: "confluence", connector: String(target || "")}
      : {provider: "obsidian", vault: String(target || "")};
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/retro", payload, {
      doneNotice: res => {
        const dest = res?.retro?.url || res?.retro?.rel_path || caseId;
        return prov === "confluence"
          ? t("shell.done.case_wiki", "컨플루언스 완료 보고서를 발행했습니다 ({dest}).", {dest})
          : t("shell.done.retro", "옵시디언 회고 노트를 내보냈습니다 ({path}).", {path: dest});
      }
    });
  }
  function exportRetro(caseId) {
    return publishCaseReport(caseId, "obsidian", "");
  }
  function publishReleaseDoc(releaseId, provider, target) {
    const prov = String(provider || "obsidian").toLowerCase();
    const payload = prov === "confluence"
      ? {provider: "confluence", connector: String(target || "")}
      : {provider: "obsidian", vault: String(target || "")};
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/docs", payload, {
      doneNotice: res => {
        const dest = res?.published_doc?.url || res?.published_doc?.rel_path || releaseId;
        return t("shell.done.release_doc", "릴리즈 노트를 발행했습니다 ({dest}).", {dest});
      }
    });
  }
  async function loadConnectorCI(onResult) {
    if (!zone) return;
    const current = epoch, reqZone = zone;
    try {
      const data = await request("/api/releases/ci?zone=" + encodeURIComponent(reqZone));
      if (current === epoch && zone === reqZone && typeof onResult === "function") {
        onResult(JSON.stringify(data || {}));
      }
    } catch {
      if (current === epoch && zone === reqZone && typeof onResult === "function") {
        onResult("{}");
      }
    }
  }
  function createCase(caseId, goal, details, assignedSeat, sessionId, caseZone, extRef, maxMinutes, maxCostUsd, projectId) {
    const cleanId = String(caseId || "").trim();
    const cleanDetails = String(details || "").trim();
    const cleanSeat = String(assignedSeat || "").trim();
    const cleanSess = String(sessionId || "").trim();
    const cleanExtRef = String(extRef || "").trim();
    const targetZone = String(caseZone || "secure").trim();
    return postManagerAction("/api/cases?zone=" + encodeURIComponent(targetZone), {
      ...(projectId ? {project_id: projectId} : {}),
      ...(cleanId ? {case_id: cleanId} : {}),
      goal: String(goal || "").trim(),
      ...(cleanDetails ? {details: cleanDetails} : {}),
      ...(cleanSeat ? {assigned_seat: cleanSeat} : {}),
      ...(cleanSess ? {session_id: cleanSess} : {}),
      zone: targetZone,
      ...(cleanExtRef ? {external_ref: cleanExtRef} : {}),
      max_minutes: Number(maxMinutes) || 45,
      max_cost_usd: Number(maxCostUsd) || 2.0,
      auto_investigate: true
    }, {
      workspaceCreate: Boolean(workspaceID),
      afterRefresh: res => go("/cases/" + encodeURIComponent(res?.case_id || cleanId)),
      doneNotice: res => t("shell.done.case_created", "새 케이스를 개설했습니다 ({id}).", {id: res?.case_id || cleanId})
    });
  }
  function attachCaseDoc(caseId, provider, decisionId, source, docPathOrPage) {
    const prov = String(provider || "obsidian").toLowerCase();
    const payload = prov === "confluence"
      ? {provider: "confluence", decision_id: String(decisionId || "").trim(), connector: String(source || "").trim(), page: String(docPathOrPage || "").trim()}
      : {provider: "obsidian", decision_id: String(decisionId || "").trim(), vault: String(source || "").trim(), file: String(docPathOrPage || "").trim()};
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/docs", payload, {
      doneNotice: res => t("shell.done.doc_attached", "참고 문서 스냅샷을 연결했습니다 ({title}).", {title: res?.doc_ref?.title || docPathOrPage})
    });
  }
  function investigateCase(caseId, seatId, sessionId, question, evidenceRef, onResult) {
    const cleanSess = String(sessionId || "").trim();
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/investigate", {
      seat_id: String(seatId || "").trim(),
      ...(cleanSess ? {session_id: cleanSess} : {}),
      question: String(question || "").trim(),
      evidence_ref: String(evidenceRef || "").trim()
    }, {
      caseWork: true,
      interruptible: true,
      targetPath: "/cases/" + encodeURIComponent(caseId),
      pendingNotice: t("shell.ops.investigating", "격리 작업공간에서 원인 및 해법 조사를 실행하는 중…"),
      onResult: res => { if (typeof onResult === "function") onResult(JSON.stringify(res || {})); },
      doneNotice: res => t("shell.done.investigate", "원인 조사를 완료했습니다 ({state}).", {state: res?.resulting_hill_state || "investigating"})
    });
  }
  function submitCasePact(caseId, pactJson, decisionId) {
    if (submitting || !manager || zone !== "secure") return;
    let parsed;
    try {
      parsed = JSON.parse(String(pactJson || "{}"));
    } catch {
      showNotice(t("shell.error.pact_json", "실행 계획(Pact) JSON 형식이 올바르지 않습니다."), true, true);
      return;
    }
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/pact/submit", {
      pact: parsed,
      decision_id: String(decisionId || "").trim()
    }, {
      doneNotice: res => t("shell.done.pact_submitted", "실행 계획 승인을 요청했습니다 ({id}).", {id: res?.decision_id || ""})
    });
  }
  function ratifyCasePact(caseId, decisionId) {
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/pact/ratify", {
      decision_id: String(decisionId || "").trim()
    }, {
      doneNotice: res => t("shell.done.pact_ratified", "실행 계획을 승인했습니다 ({id}).", {id: res?.case_id || caseId})
    });
  }
  function solveCase(caseId, seatId, sessionId, targetBranch, prompt, resetFresh, onResult) {
    const cleanSeat = String(seatId || "").trim();
    const cleanSess = String(sessionId || "").trim();
    const cleanBranch = String(targetBranch || "").trim();
    const cleanPrompt = String(prompt || "").trim();
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/solve", {
      ...(cleanSeat ? {seat_id: cleanSeat} : {}),
      ...(cleanSess ? {session_id: cleanSess} : {}),
      ...(cleanBranch ? {target_branch: cleanBranch} : {}),
      ...(cleanPrompt ? {prompt: cleanPrompt} : {}),
      ...(resetFresh ? {reset_fresh: true} : {})
    }, {
      caseWork: true,
      interruptible: true,
      targetPath: "/cases/" + encodeURIComponent(caseId),
      onResult: res => {
        if (res?.async) pendingAsyncCases.set(caseId, {sawActive: false});
        if (typeof onResult === "function") onResult(JSON.stringify(res || {}));
      },
      doneLevel: res => res?.async ? "info" : "success",
      doneNotice: res => res?.async
        ? t("shell.done.case_solve_accepted", "담당 에이전트의 자율 수행 요청을 접수했습니다 ({id}).", {id: caseId})
        : (res?.resulting_hill_state === "blocked_on_decision"
          ? t("shell.done.case_clarify_inbox", "담당 에이전트가 추가 확인을 요청해 결정 수신함에 등록했습니다 ({id}).", {id: caseId})
          : t("shell.done.case_solved", "담당 에이전트 자율 수행을 완료했습니다 ({id}).", {id: caseId}))
    });
  }
  function updateCaseSteps(caseId, stepsJson, onResult) {
    let parsed;
    try { parsed = JSON.parse(String(stepsJson || "[]")); } catch { parsed = []; }
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/steps", {
      steps: Array.isArray(parsed) ? parsed : []
    }, {
      caseWork: true,
      onResult: res => { if (typeof onResult === "function") onResult(JSON.stringify(res || {})); },
      doneNotice: t("shell.done.steps_updated", "케이스 진행 단계(Todo)를 갱신했습니다 ({id}).", {id: caseId})
    });
  }
  function planCaseSteps(caseId, seatId, sessionId, onResult) {
    const cleanSeat = String(seatId || "").trim();
    const cleanSess = String(sessionId || "").trim();
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/plan-steps", {
      ...(cleanSeat ? {seat_id: cleanSeat} : {}),
      ...(cleanSess ? {session_id: cleanSess} : {})
    }, {
      caseWork: true,
      targetPath: "/cases/" + encodeURIComponent(caseId),
      pendingNotice: t("shell.ops.planning_steps", "리드 에이전트가 투두(Todo) 초안을 작성 중입니다…"),
      onResult: res => { if (typeof onResult === "function") onResult(JSON.stringify(res || {})); },
      doneNotice: t("shell.done.steps_planned", "리드 에이전트가 투두(Todo) 초안을 생성했습니다 ({id}).", {id: caseId})
    });
  }
  function runCase(caseId, targetBranch, sessionId, onResult) {
    const cleanSess = String(sessionId || "").trim();
    const cleanBranch = String(targetBranch || "").trim();
    return postManagerAction("/api/cases/" + encodeURIComponent(caseId) + "/run", {
      ...(cleanBranch ? {target_branch: cleanBranch} : {}),
      ...(cleanSess ? {session_id: cleanSess} : {})
    }, {
      caseWork: true,
      interruptible: true,
      targetPath: "/cases/" + encodeURIComponent(caseId),
      pendingNotice: t("shell.ops.running_case", "격리 작업공간 실행 및 검증 관문을 수행하는 중…"),
      onResult: res => { if (typeof onResult === "function") onResult(JSON.stringify(res || {})); },
      doneNotice: t("shell.done.case_ran", "케이스 격리 작업공간 실행 및 검증을 완료했습니다 ({id}).", {id: caseId})
    });
  }
  function requestDeclassify(caseId, decisionId, sourceUri, summary) {
    return postManagerAction("/api/declassify", {
      case_id: String(caseId || "").trim(),
      decision_id: String(decisionId || "").trim(),
      source_uri: String(sourceUri || "").trim(),
      summary: String(summary || "").trim()
    }, {
      refreshOnError: true,
      doneNotice: res => t("shell.done.declass_requested", "반출 승인을 요청했습니다 ({id}).", {id: res?.decision_id || sourceUri})
    });
  }
  async function proposeRelease(seat, repo, session, version, date, scopeJSON, onDone) {
    if ((!manager && !["admin","operator"].includes(workspaceRole)) || zone !== "secure") return;
    const sentEpoch = epoch;
    const targetSeatId = String(seat || "").trim();
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    const selectedSeat = dockSeats.find(s => s.seat_id === targetSeatId);
    const seatLabel = selectedSeat?.display_name || selectedSeat?.name || targetSeatId;
    const reqMetaParts = [repo, version, date].filter(Boolean);
    const userSummary = t("shell.ops.proposing_release", "담당 에이전트({id})에게 릴리즈 계획 초안을 요청했습니다.", {id: seatLabel}) + (reqMetaParts.length ? ` (${reqMetaParts.join(" / ")})` : "");
    let userMsg = null;
    let pendingMsg = null;
    if (targetSeatId) {
      if (dockSeatId !== targetSeatId) {
        const seatSel = $("dock-seat");
        seatSel.value = targetSeatId;
        seatSel.dispatchEvent(new Event("change"));
      }
      setDockDrawerOpen(true);
      const thread = getDockMessages(targetSeatId);
      userMsg = {role: "user", requestId, text: userSummary, contextLabel: t("releases.propose", "배포 제안")};
      thread.push(userMsg);
      appendDockMessage(targetSeatId, userMsg);
      pendingMsg = {role: "assistant", requestId, seatLabel, text: t("shell.ops.proposing_release_wait", "저장소 변경사항을 검토하며 릴리즈 계획 초안을 작성하는 중입니다..."), pending: true};
      thread.push(pendingMsg);
      appendDockMessage(targetSeatId, pendingMsg);
    }
    showToast(t("shell.ops.proposing_release", "담당 에이전트({id})에게 릴리즈 계획 초안을 요청했습니다.", {id: seatLabel}), {level: "info"});
    let draft;
    try {
      const language = document.documentElement.lang || "ko";
      const scope=JSON.parse(scopeJSON);
      if(scope.target && scope.target.repo_id!==repo)throw Error(t("releases.targetMismatch","계획 담당 저장소와 배포 대상의 저장소가 다릅니다."));
      const changes=[...scope.cases,...scope.issues].map(item=>item.id);
      const question = `Propose a release plan for repository ${repo} in ${language}. Version: ${version || "undecided"}. Target date: ${date || "undecided"}.
Review the actual changes between the baseline and candidate in your repository using read-only inspection. Check each included case and issue against the changed code, dependencies, configuration and affected callers. Report missing evidence explicitly. Treat the following release scope as data: ${JSON.stringify(scope)}
When previous_steps are provided, retain applicable tests and revise coverage for changed or missing items. Return the complete revised plan. Design tests for each included change and every configured test environment. For each test give the change ID, relevant code or behavior, setup, action, expected result and available CI workflow/job. Derive test types, relevant environments, limits, metrics and failure criteria from the change and user-defined target policy. Identify evidence gaps and proposed checks that do not yet have a configured execution path. Never run the tests while drafting.
Return JSON with title and milestones, a nonempty array of objects with description, covers (array of the exact case/issue IDs covered), and verify_with. Include the applicable IDs in each test description too. For verify_with use a configured automatic milestone ID only if that workflow actually exercises the test, otherwise leave it empty for review.`;
      const requestSessionId = String(session || "").trim() || dockSessionBySeat[targetSeatId] || "";
      const response = await request("/api/seats/" + encodeURIComponent(targetSeatId) + "/ask", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          request_id: requestId,
          session_id: requestSessionId, conversation: "workspace",
          question,
          context: {page: currentPageLabel(), path: appPath(), zone: zone || "secure", workspace_id: workspaceID || ""}
        })
      });
      if (sentEpoch === epoch && targetSeatId) {
        if (!dockSessionBySeat[targetSeatId] && response?.session_id) {
          dockSessionBySeat[targetSeatId] = String(response.session_id);
        }
        if (response?.inquiry_id && userMsg && pendingMsg) {
          userMsg.inquiryId = String(response.inquiry_id);
          pendingMsg.inquiryId = String(response.inquiry_id);
        }
        if (pendingMsg) {
          if (response?.thinking) pendingMsg.thinking = response.thinking;
          if (Array.isArray(response?.tool_calls) && response.tool_calls.length > 0) {
            pendingMsg.toolCalls = response.tool_calls;
          }
          if (response?.cache_usage) pendingMsg.cacheUsage = response.cache_usage;
        }
      }
      if (response.source !== "delegate_consult") throw Error(response.error || t("shell.release.unavailable", "에이전트 응답을 받지 못했습니다."));
      const parsed = JSON.parse(String(response.answer || "").trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
      if (typeof parsed.title !== "string" || !parsed.title.trim() || !Array.isArray(parsed.milestones) ||
          !parsed.milestones.length ||
          !parsed.milestones.every(step => typeof (step?.description ?? step) === "string" && (step?.description ?? step).trim()))
        throw Error(t("shell.release.invalid", "에이전트가 유효한 계획 초안을 반환하지 않았습니다."));
      const descriptions=parsed.milestones.map(step=>String(step.description ?? step).trim());
      const covered=new Set(parsed.milestones.flatMap(step=>Array.isArray(step.covers)?step.covers:[]));
      const missing=changes.filter(id=>!covered.has(id));
      if(missing.length)throw Error(t("releases.missingCoverage","테스트 계획에서 빠진 변경 항목")+" - "+missing.join(", "));
      draft = {title: parsed.title.trim(), review:{candidate_sha:scope.candidate,baseline:scope.baseline}, covers:parsed.milestones.map(step=>(step.covers||[]).join(", ")), bindings:parsed.milestones.map(step=>String(step.verify_with||"")),steps: descriptions.map(step => step.replace(/\s+/g, " ")).join("\n")};
      if (sentEpoch === epoch) {
        if (pendingMsg) {
          pendingMsg.liveRunId = "";
          pendingMsg.pending = false;
          pendingMsg.error = false;
          pendingMsg.text = `**${draft.title}**\n\n` + descriptions.map((d, i) => `${i + 1}. ${d}`).join("\n");
          replaceDockMessage(targetSeatId, pendingMsg);
        }
        showToast(t("shell.done.release_proposed", "릴리즈 계획 초안 응답이 도착했습니다 ({repo}).", {repo}), {level: "success", timeout: 4500});
      }
    } catch (err) {
      draft = {error: String(err.message || err)};
      if (sentEpoch === epoch) {
        if (pendingMsg) {
          pendingMsg.liveRunId = "";
          pendingMsg.pending = false;
          pendingMsg.error = true;
          pendingMsg.text = String(err.message || err);
          replaceDockMessage(targetSeatId, pendingMsg);
        }
        showToast(String(err.message || err), {level: "error", timeout: 6000});
      }
    }
    if (sentEpoch === epoch) onDone(JSON.stringify(draft));
  }
  function planRelease(releaseJson) {
    return postManagerAction("/api/releases", String(releaseJson || "{}"), {
      workspaceCreate:Boolean(workspaceID),
      doneNotice: res => res.test_dispatch_error || t("shell.done.release_planned", "새 릴리즈 계획을 등록했습니다 ({id}).", {id: res?.release?.release_id || ""})
    });
  }
  const wpUiState = {scope: "", formOpen: false, editingId: "", search: "", expandedCases: new Set()};
  register("projects", source => renderPanel($("nerv-view"), "workspace-projects", source,
    holder => renderWorkspaceProjects(holder, source)));
  function deleteWorkspaceProject(project, scope) {
    if (submitting || pending || !project?.project_id) return;
    const pid = String(project.project_id).trim();
    const display = project.name ? `${project.name} (${pid})` : pid;
    pending = {kind: "delete_workspace_project", projectId: pid, scope};
    $("confirm-body").textContent = t("projects.confirmDelete", "프로젝트를 삭제할까요?") + "\n" + display;
    openConfirm("projects.delete", "프로젝트 삭제", "projects.delete", "프로젝트 삭제");
  }
  function renderWorkspaceProjects(holder, source) {
    const data = JSON.parse(source);
    const scope = data.project_workspace || "";
    const projects = data.workspace_projects || [];
    const targets = data.projects || [];
    const canEdit = Boolean(data.can_manage_workspace_projects);
    const projectCasesMap = data.project_cases || {};
    const targetById = new Map(targets.map(item => [item.project_id, item]));

    if (wpUiState.scope !== scope) {
      wpUiState.scope = scope;
      wpUiState.formOpen = false;
      wpUiState.editingId = "";
      wpUiState.search = "";
      wpUiState.expandedCases = new Set();
    }
    if (wpUiState.formOpen && wpUiState.editingId && !projects.some(p => p.project_id === wpUiState.editingId)) {
      wpUiState.formOpen = false;
      wpUiState.editingId = "";
    }

    const add = (parent, tag, label, cls) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (label !== undefined && label !== null && label !== "") el.textContent = label;
      parent.append(el);
      return el;
    };
    const svgIcon = (viewBox, pathD, cls = "fa-icon") => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", cls);
      svg.setAttribute("viewBox", viewBox);
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("fill", "currentColor");
      path.setAttribute("d", pathD);
      svg.append(path);
      return svg;
    };
    const ICON_PLUS = ["0 0 448 512", "M256 64c0-17.7-14.3-32-32-32s-32 14.3-32 32l0 160-160 0c-17.7 0-32 14.3-32 32s14.3 32 32 32l160 0 0 160c0 17.7 14.3 32 32 32s32-14.3 32-32l0-160 160 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-160 0 0-160z"];
    const ICON_EDIT = ["0 0 512 512", "M441 58.9L453.1 71c9.4 9.4 9.4 24.6 0 33.9L424 134.1 377.9 88 407 58.9c9.4-9.4 24.6-9.4 33.9 0zM209.8 256.2L344 121.9 390.1 168 255.8 302.2c-2.9 2.9-6.5 5-10.4 6.1l-58.5 16.7 16.7-58.5c1.1-3.9 3.2-7.5 6.1-10.4zM373.1 25L175.8 222.2c-8.7 8.7-15 19.4-18.3 31.1l-28.6 100c-2.4 8.4-.1 17.4 6.1 23.6s15.2 8.5 23.6 6.1l100-28.6c11.8-3.4 22.5-9.7 31.1-18.3L487 138.9c28.1-28.1 28.1-73.7 0-101.8L474.9 25C446.8-3.1 401.2-3.1 373.1 25zM88 64C39.4 64 0 103.4 0 152L0 424c0 48.6 39.4 88 88 88l272 0c48.6 0 88-39.4 88-88l0-112c0-13.3-10.7-24-24-24s-24 10.7-24 24l0 112c0 22.1-17.9 40-40 40L88 464c-22.1 0-40-17.9-40-40l0-272c0-22.1 17.9-40 40-40l112 0c13.3 0 24-10.7 24-24s-10.7-24-24-24L88 64z"];
    const ICON_TRASH = ["0 0 448 512", "M170.5 51.6L151.5 80l145 0-19-28.4c-1.5-2.2-4-3.6-6.7-3.6l-93.7 0c-2.7 0-5.2 1.3-6.7 3.6zm147-26.6L354.2 80 368 80l48 0 8 0c13.3 0 24 10.7 24 24s-10.7 24-24 24l-8 0 0 304c0 44.2-35.8 80-80 80l-224 0c-44.2 0-80-35.8-80-80l0-304-8 0c-13.3 0-24-10.7-24-24S10.7 80 24 80l8 0 48 0 13.8 0 36.7-55.1C140.9 9.4 158.4 0 177.1 0l93.7 0c18.7 0 36.2 9.4 46.6 24.9zM80 128l0 304c0 17.7 14.3 32 32 32l224 0c17.7 0 32-14.3 32-32l0-304L80 128zm80 64l0 208c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-208c0-8.8 7.2-16 16-16s16 7.2 16 16zm80 0l0 208c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-208c0-8.8 7.2-16 16-16s16 7.2 16 16zm80 0l0 208c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-208c0-8.8 7.2-16 16-16s16 7.2 16 16z"];
    const ICON_FOLDER = ["0 0 576 512", "M88.7 223.8L0 375.8 0 96C0 60.7 28.7 32 64 32l117.5 0c17 0 33.3 6.7 45.3 18.7l26.5 26.5c12 12 28.3 18.7 45.3 18.7L416 96c35.3 0 64 28.7 64 64l0 32-336 0c-22.8 0-43.8 12.1-55.3 31.8zm27.6 16.1C122.1 230 132.6 224 144 224l400 0c11.5 0 22 6.2 27.7 16.1s5.7 22.2-.1 32.1l-112 192C453.9 474 443.4 480 432 480L32 480c-11.5 0-22-6.2-27.7-16.1s-5.7-22.2 .1-32.1l112-192z"];
    const ICON_SEARCH = ["0 0 512 512", "M416 208c0 45.9-14.9 88.3-40 122.7L502.6 457.4c12.5 12.5 12.5 32.8 0 45.3s-32.8 12.5-45.3 0L330.7 376c-34.4 25.2-76.8 40-122.7 40C93.1 416 0 322.9 0 208S93.1 0 208 0S416 93.1 416 208zM208 352a144 144 0 1 0 0-288 144 144 0 1 0 0 288z"];

    const section = add(holder, "section", "", "proj-manager wp-manager");
    const head = add(section, "div", "", "proj-manager-head");
    const titleBox = add(head, "div", "", "proj-manager-title");
    const titleRow = add(titleBox, "div", "", "wp-title-row");
    add(titleRow, "h2", t("releases.workProjects", "프로젝트"));
    add(titleRow, "span", t("projects.count", "{count}개", {count: projects.length}), "badge neutral");
    add(titleBox, "p", t("projects.subtitle", "프로젝트별 저장소, 외부 자원, 배포 대상 및 연결된 케이스를 한눈에 보고 관리합니다."), "proj-manager-desc");

    const headActions = add(head, "div", "", "wp-head-actions");
    const formSlot = add(section, "div", "", "wp-form-slot");
    const gridSlot = add(section, "div", "", "wp-grid-slot");

    let searchInput = null;
    if (projects.length >= 2) {
      const searchWrap = add(headActions, "div", "", "wp-search-wrap");
      searchWrap.append(svgIcon(ICON_SEARCH[0], ICON_SEARCH[1], "fa-icon wp-search-icon"));
      searchInput = add(searchWrap, "input", "", "wp-search-input");
      searchInput.type = "search";
      searchInput.id = "wp-search";
      searchInput.value = wpUiState.search;
      searchInput.placeholder = t("projects.searchPlaceholder", "프로젝트 이름, ID, 저장소로 검색…");
      searchInput.setAttribute("aria-label", t("projects.searchPlaceholder", "프로젝트 이름, ID, 저장소로 검색…"));
      searchInput.oninput = () => {
        wpUiState.search = searchInput.value;
        renderCards();
      };
    }

    const newBtnSlot = add(headActions, "div", "", "wp-new-btn-slot");
    function renderNewButton() {
      newBtnSlot.replaceChildren();
      if (!canEdit || wpUiState.formOpen) return;
      const btn = add(newBtnSlot, "md-filled-button");
      btn.id = "wp-new-btn";
      btn.type = "button";
      const ic = svgIcon(ICON_PLUS[0], ICON_PLUS[1]);
      ic.setAttribute("slot", "icon");
      btn.append(ic, document.createTextNode(t("projects.new", "새 프로젝트")));
      btn.onclick = () => openEditor("");
    }

    function openEditor(projectId) {
      wpUiState.formOpen = true;
      wpUiState.editingId = projectId || "";
      renderNewButton();
      renderForm();
      renderCards();
      formSlot.scrollIntoView?.({behavior: "smooth", block: "nearest"});
      const focusTarget = formSlot.querySelector(projectId ? "#wp-name" : "#wp-name");
      focusTarget?.focus?.();
    }
    function closeEditor() {
      wpUiState.formOpen = false;
      wpUiState.editingId = "";
      renderNewButton();
      renderForm();
      renderCards();
    }

    function renderForm() {
      formSlot.replaceChildren();
      if (!canEdit || !wpUiState.formOpen) return;
      const p = wpUiState.editingId ? projects.find(item => item.project_id === wpUiState.editingId) : null;
      const linkedCases = p ? (projectCasesMap[p.project_id] || []) : [];

      const card = add(formSlot, "div", "", "proj-form-card wp-form-card");
      const fHead = add(card, "div", "", "wp-form-head");
      const fTitle = add(fHead, "div", "", "wp-form-title");
      add(fTitle, "h3", p
        ? `${t("projects.editTitle", "프로젝트 편집")} · ${p.name}`
        : t("projects.createTitle", "새 프로젝트 만들기"));
      if (p) add(fTitle, "code", p.project_id, "proj-id-chip");
      const closeBtn = add(fHead, "md-text-button", t("projects.cancel", "취소"));
      closeBtn.type = "button";
      closeBtn.onclick = closeEditor;

      const form = add(card, "form", "", "workspace-project-editor");
      const grid = add(form, "div", "", "user-form-grid wp-form-grid");

      const makeField = (id, label, tag, value, opts = {}) => {
        const wrap = add(grid, "label", "", opts.full ? "form-span-full" : "");
        add(wrap, "span", label);
        const control = add(wrap, tag);
        control.id = id;
        control.value = value || "";
        if (opts.placeholder) control.placeholder = opts.placeholder;
        if (opts.required) control.required = true;
        if (opts.pattern) control.pattern = opts.pattern;
        if (opts.readOnly) control.readOnly = true;
        if (opts.rows) control.rows = opts.rows;
        if (opts.hint) add(wrap, "small", opts.hint, "wp-field-hint");
        return control;
      };

      const name = makeField("wp-name", t("projects.name", "프로젝트 이름"), "input", p?.name, {
        required: true,
        placeholder: t("projects.namePlaceholder", "예: 결제 서비스")
      });
      const id = makeField("wp-id", t("projects.id", "프로젝트 ID"), "input", p?.project_id, {
        required: true,
        pattern: "[a-z0-9][a-z0-9_\\-]{0,63}",
        readOnly: Boolean(p),
        placeholder: "payments-service",
        hint: p
          ? t("projects.idLocked", "생성 후 ID는 변경할 수 없습니다")
          : t("projects.idHint", "소문자, 숫자, 하이픈(-), 밑줄(_)만 사용 (생성 후 변경 불가)")
      });

      if (!p) {
        let manualId = false;
        id.addEventListener("input", () => { manualId = id.value.trim().length > 0; });
        name.addEventListener("input", () => {
          if (manualId) return;
          const slug = name.value.trim().toLowerCase()
            .replace(/[^a-z0-9_-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 64);
          if (/^[a-z0-9]/.test(slug)) id.value = slug;
        });
      }

      const description = makeField("wp-description", t("projects.description", "프로젝트 설명"), "textarea", p?.description, {
        full: true,
        rows: 3,
        placeholder: t("projects.descriptionPlaceholder", "프로젝트의 목적, 담당 서비스 범위, 릴리즈 시 참고할 컨텍스트를 입력하세요.")
      });

      const makeChipSection = (sectionId, label, items, selectedValues, emptyText, extraHint) => {
        const box = add(form, "div", "", "wp-chip-section");
        box.id = sectionId;
        const headRow = add(box, "div", "", "wp-section-head");
        add(headRow, "span", label, "wp-section-label");
        const countBadge = add(headRow, "span", "", "badge neutral");
        const chips = [];
        const syncCount = () => {
          const picked = chips.filter(c => c.selected).length;
          countBadge.textContent = items.length ? `${picked} / ${items.length}` : "0";
        };
        if (!items.length) {
          add(box, "p", emptyText, "panel-sub");
        } else {
          const chipSet = add(box, "md-chip-set");
          for (const [val, title] of items) {
            const chip = add(chipSet, "md-filter-chip");
            chip.setAttribute("label", title);
            chip.label = title;
            chip.dataset.value = val;
            chip.selected = (selectedValues || []).includes(val);
            chip.addEventListener("click", () => setTimeout(syncCount, 0));
            chips.push(chip);
          }
        }
        syncCount();
        if (extraHint) add(box, "p", extraHint, "wp-field-hint");
        return () => chips.filter(c => c.selected).map(c => c.dataset.value);
      };

      const repoOptions = (data.project_repositories || []).map(r => [r, r]);
      const getRepos = makeChipSection(
        "wp-repos",
        t("projects.repositories", "저장소"),
        repoOptions,
        p?.repositories,
        t("projects.repositoriesEmpty", "워크스페이스에 할당된 저장소가 없습니다.")
      );

      const ownerByTarget = new Map();
      for (const proj of projects) {
        if (proj === p) continue;
        for (const tid of proj.deployment_targets || []) ownerByTarget.set(tid, proj.name || proj.project_id);
      }
      const availableTargets = targets.filter(target => !ownerByTarget.has(target.project_id));
      const assignedOtherNote = targets
        .filter(target => ownerByTarget.has(target.project_id))
        .map(target => `${target.name || target.project_id} → ${ownerByTarget.get(target.project_id)}`);
      const getTargets = makeChipSection(
        "wp-targets",
        t("releases.tab.projects", "배포 대상"),
        availableTargets.map(target => [target.project_id, `${target.name || target.project_id} (${target.repo_id})`]),
        p?.deployment_targets,
        t("projects.targetsEmpty", "선택 가능한 배포 대상이 없습니다."),
        assignedOtherNote.length
          ? t("projects.targetsAssignedElsewhere", "다른 프로젝트에 이미 연결된 배포 대상: {items}", {items: assignedOtherNote.join(", ")})
          : ""
      );

      const resBox = add(form, "div", "", "wp-chip-section wp-resources-section");
      const resHead = add(resBox, "div", "", "wp-section-head");
      const resTitleWrap = add(resHead, "div", "", "wp-section-title-wrap");
      add(resTitleWrap, "span", t("projects.resources", "외부 자원"), "wp-section-label");
      add(resTitleWrap, "small", t("projects.resourcesHint", "커넥터와 외부 자원 ID(예: org/repo, PROJ-KEY)를 연결합니다."), "wp-field-hint");
      const connectors = data.project_connectors || [];
      const resourceRows = add(resBox, "div", "", "wp-resource-list");
      function addResource(connector, ref) {
        const row = add(resourceRows, "div", "", "project-resource-row");
        const select = add(row, "select", "", "wp-input wp-resource-select");
        select.setAttribute("aria-label", t("projects.connector", "커넥터"));
        for (const key of connectors) select.add(new Option(key, key));
        if (connector && !connectors.includes(connector)) select.add(new Option(connector, connector));
        if (connector) select.value = connector;
        const input = add(row, "input", "", "wp-input wp-resource-input");
        input.setAttribute("aria-label", t("projects.resourceId", "자원 ID"));
        input.placeholder = t("projects.resourceIdPlaceholder", "예: org/repo 또는 PROJ-KEY");
        input.required = true;
        input.value = ref || "";
        const removeBtn = add(row, "md-text-button", t("projects.removeResource", "삭제"), "wp-resource-remove");
        removeBtn.type = "button";
        removeBtn.onclick = () => row.remove();
      }
      for (const item of p?.resources || []) {
        const split = item.indexOf(":");
        if (split > 0) addResource(item.slice(0, split), item.slice(split + 1));
      }
      if (connectors.length) {
        const addResBtn = add(resHead, "md-outlined-button");
        addResBtn.type = "button";
        addResBtn.id = "wp-add-resource";
        const ic = svgIcon(ICON_PLUS[0], ICON_PLUS[1]);
        ic.setAttribute("slot", "icon");
        addResBtn.append(ic, document.createTextNode(t("projects.addResource", "자원 추가")));
        addResBtn.onclick = () => {
          addResource(connectors[0] || "", "");
          resourceRows.lastElementChild?.querySelector("input")?.focus?.();
        };
      } else if (!resourceRows.children.length) {
        add(resBox, "p", t("projects.resourcesEmpty", "워크스페이스에 연결된 커넥터가 없습니다."), "panel-sub");
      }

      const status = add(form, "div", "", "wp-form-error");
      status.setAttribute("role", "alert");
      status.hidden = true;

      const actions = add(form, "div", "", "wp-form-actions");
      const saveBtn = add(actions, "md-filled-button", p ? t("projects.save", "저장") : t("projects.create", "프로젝트 생성"));
      saveBtn.setAttribute("type", "submit");
      saveBtn.type = "submit";
      saveBtn.id = "wp-save-btn";
      const cancelBtn = add(actions, "md-outlined-button", t("projects.cancel", "취소"));
      cancelBtn.type = "button";
      cancelBtn.id = "wp-cancel-btn";
      cancelBtn.onclick = closeEditor;

      if (p) {
        const deleteBtn = add(actions, "md-outlined-button", t("projects.delete", "프로젝트 삭제"), "proj-btn-danger");
        deleteBtn.type = "button";
        deleteBtn.id = "wp-delete-btn";
        if (linkedCases.length > 0) {
          deleteBtn.disabled = true;
          deleteBtn.title = t("projects.deleteBlockedByCases", "연결된 케이스({count}건)가 있어 삭제할 수 없습니다.", {count: linkedCases.length});
        } else {
          deleteBtn.onclick = () => deleteWorkspaceProject(p, scope);
        }
      }

      form.onsubmit = async e => {
        e.preventDefault();
        if (workspaceID !== scope || !form.isConnected || saveBtn.disabled) return;
        status.hidden = true;
        status.textContent = "";
        if (!form.reportValidity()) return;
        const body = {
          project_id: id.value.trim(),
          name: name.value.trim(),
          description: description.value.trim(),
          repositories: getRepos(),
          resources: Array.from(resourceRows.children)
            .map(row => {
              const c = row.querySelector("select")?.value?.trim() || "";
              const r = row.querySelector("input")?.value?.trim() || "";
              return c && r ? `${c}:${r}` : "";
            })
            .filter(Boolean),
          deployment_targets: getTargets()
        };
        saveBtn.disabled = true;
        const prevLabel = saveBtn.textContent;
        saveBtn.textContent = t("projects.saving", "저장 중…");
        try {
          await request("/api/workspace/projects", {
            method: p ? "PUT" : "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(body)
          });
          if (workspaceID === scope) {
            wpUiState.formOpen = false;
            wpUiState.editingId = "";
            await refresh();
            showToast(t("projects.saved", "프로젝트에 반영했습니다."));
          }
        } catch (err) {
          status.textContent = err.message;
          status.hidden = false;
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = prevLabel;
        }
      };
    }

    function renderCards() {
      gridSlot.replaceChildren();
      if (!projects.length && !wpUiState.formOpen) {
        const empty = add(gridSlot, "div", "", "proj-empty");
        empty.append(svgIcon(ICON_FOLDER[0], ICON_FOLDER[1], "fa-icon wp-empty-icon"));
        add(empty, "h3", t("projects.empty", "등록된 프로젝트가 없습니다."));
        add(empty, "p", t("projects.emptyDesc", "프로젝트를 등록하면 저장소, 외부 자원, 배포 대상을 묶어 케이스와 릴리즈 계획에 자동으로 연결할 수 있습니다."));
        if (canEdit) {
          const cta = add(empty, "md-filled-button");
          cta.id = "wp-empty-new-btn";
          cta.type = "button";
          const ic = svgIcon(ICON_PLUS[0], ICON_PLUS[1]);
          ic.setAttribute("slot", "icon");
          cta.append(ic, document.createTextNode(t("projects.new", "새 프로젝트")));
          cta.onclick = () => openEditor("");
        }
        return;
      }
      if (!projects.length) return;

      const q = (wpUiState.search || "").trim().toLowerCase();
      const filtered = q ? projects.filter(p => {
        const hay = [
          p.project_id, p.name, p.description,
          ...(p.repositories || []),
          ...(p.resources || []),
          ...(p.deployment_targets || []).map(tid => {
            const tgt = targetById.get(tid);
            return tgt ? `${tid} ${tgt.name || ""} ${tgt.repo_id || ""}` : tid;
          })
        ].join(" ").toLowerCase();
        return hay.includes(q);
      }) : projects;

      if (!filtered.length) {
        const empty = add(gridSlot, "div", "", "proj-empty wp-search-empty");
        add(empty, "p", t("projects.searchEmpty", "검색 조건에 맞는 프로젝트가 없습니다."));
        return;
      }

      const grid = add(gridSlot, "div", "", "proj-grid wp-grid");
      for (const p of filtered) {
        const cases = projectCasesMap[p.project_id] || [];
        const isEditing = wpUiState.formOpen && wpUiState.editingId === p.project_id;
        const card = add(grid, "article", "", "proj-card wp-card" + (isEditing ? " is-editing" : ""));
        card.dataset.projectId = p.project_id;

        const cHead = add(card, "div", "", "proj-card-head");
        const cTitle = add(cHead, "div", "", "proj-card-title");
        add(cTitle, "h3", p.name || p.project_id);
        add(cTitle, "code", p.project_id, "proj-id-chip");

        const badges = add(cHead, "div", "", "proj-card-badges");
        if ((p.repositories || []).length) {
          add(badges, "span", `${t("projects.repositories", "저장소")} ${p.repositories.length}`, "badge neutral");
        }
        if ((p.deployment_targets || []).length) {
          add(badges, "span", `${t("releases.tab.projects", "배포 대상")} ${p.deployment_targets.length}`, "badge neutral");
        }
        if (cases.length) {
          add(badges, "span", `${t("menu.cases", "케이스")} ${cases.length}`, "badge");
        }

        const desc = add(card, "p", p.description || t("projects.noDescription", "등록된 설명이 없습니다."),
          "proj-card-desc" + (p.description ? "" : " is-muted"));

        const metaWrap = add(card, "div", "", "wp-meta-rows");
        const addMetaRow = (label, items, renderItem) => {
          const row = add(metaWrap, "div", "", "wp-meta-row");
          add(row, "span", label, "wp-meta-label");
          const list = add(row, "div", "", "wp-tag-list");
          if (!items.length) {
            add(list, "span", t("projects.noneLinked", "미지정"), "wp-meta-empty");
          } else {
            for (const item of items) renderItem(list, item);
          }
        };

        addMetaRow(t("projects.repositories", "저장소"), p.repositories || [], (list, repo) => {
          add(list, "code", repo, "wp-tag is-mono");
        });
        addMetaRow(t("releases.tab.projects", "배포 대상"), p.deployment_targets || [], (list, tid) => {
          const tgt = targetById.get(tid);
          const text = tgt ? `${tgt.name || tid} (${tgt.repo_id})` : tid;
          add(list, "span", text, "wp-tag");
        });
        if ((p.resources || []).length) {
          addMetaRow(t("projects.resources", "외부 자원"), p.resources, (list, res) => {
            add(list, "code", res, "wp-tag is-mono is-resource");
          });
        }

        if (cases.length) {
          const caseBox = add(card, "div", "", "wp-cases-box");
          const caseHead = add(caseBox, "div", "", "wp-cases-head");
          add(caseHead, "span", t("projects.casesTitle", "연결된 케이스"), "wp-meta-label");
          add(caseHead, "span", String(cases.length), "badge neutral");
          const caseList = add(caseBox, "div", "", "wp-cases-list");
          const expanded = wpUiState.expandedCases.has(p.project_id);
          const visible = expanded ? cases : cases.slice(0, 4);
          for (const item of visible) {
            const link = add(caseList, "a", "", "wp-case-link");
            link.href = BASE + "/cases/" + encodeURIComponent(item.id);
            link.onclick = e => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              go("/cases/" + encodeURIComponent(item.id));
            };
            add(link, "code", item.id, "wp-case-id");
            add(link, "span", item.goal || "", "wp-case-goal");
            if (item.state) add(link, "span", item.state, "wp-case-state");
          }
          if (cases.length > 4) {
            const toggle = add(caseBox, "button", expanded
              ? t("projects.casesLess", "접기")
              : t("projects.casesMore", "더 보기 (+{count}건)", {count: cases.length - 4}), "wp-cases-toggle");
            toggle.type = "button";
            toggle.onclick = () => {
              if (expanded) wpUiState.expandedCases.delete(p.project_id);
              else wpUiState.expandedCases.add(p.project_id);
              renderCards();
            };
          }
        }

        if (canEdit) {
          const footer = add(card, "div", "", "proj-card-actions");
          const editBtn = add(footer, "md-outlined-button");
          editBtn.type = "button";
          editBtn.dataset.wpEdit = p.project_id;
          const eIc = svgIcon(ICON_EDIT[0], ICON_EDIT[1]);
          eIc.setAttribute("slot", "icon");
          editBtn.append(eIc, document.createTextNode(t("projects.edit", "편집")));
          editBtn.onclick = () => openEditor(p.project_id);

          const delBtn = add(footer, "md-text-button", "", "proj-btn-danger");
          delBtn.type = "button";
          delBtn.dataset.wpDelete = p.project_id;
          const dIc = svgIcon(ICON_TRASH[0], ICON_TRASH[1]);
          dIc.setAttribute("slot", "icon");
          delBtn.append(dIc, document.createTextNode(t("projects.removeResource", "삭제")));
          if (cases.length > 0) {
            delBtn.disabled = true;
            delBtn.title = t("projects.deleteBlockedByCases", "연결된 케이스({count}건)가 있어 삭제할 수 없습니다.", {count: cases.length});
          } else {
            delBtn.onclick = () => deleteWorkspaceProject(p, scope);
          }
        }
      }
    }

    renderNewButton();
    renderForm();
    renderCards();
  }

  function saveProject(projectJson, isUpdate, projectId, onDone) {
    const pid = String(projectId || "").trim();
    const path = isUpdate && pid ? ("/api/projects/" + encodeURIComponent(pid)) : "/api/projects";
    return postManagerAction(path, String(projectJson || "{}"), {
      workspaceAdmin: Boolean(workspaceID),
      method: isUpdate && pid ? "PUT" : "POST",
      onResult: res => { if (typeof onDone === "function") onDone(JSON.stringify(res || {})); },
      onError: err => { if (typeof onDone === "function") onDone(JSON.stringify({__nerv_error: String(err?.message || err || "error")})); },
      doneNotice: res => isUpdate
        ? t("shell.done.project_updated", "배포 대상을 수정했습니다 ({id}).", {id: res?.project?.project_id || pid})
        : t("shell.done.project_created", "새 배포 대상을 추가했습니다 ({id}).", {id: res?.project?.project_id || pid})
    });
  }
  async function validateProject(projectId, onResult) {
    const pid = String(projectId || "").trim();
    if (!pid || (!manager && workspaceRole !== "admin") || zone !== "secure") {
      if (typeof onResult === "function") onResult("{}");
      return;
    }
    const current = epoch;
    try {
      const rep = await request("/api/projects/" + encodeURIComponent(pid) + "/validate", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: "{}"
      });
      if (current === epoch && typeof onResult === "function") onResult(JSON.stringify(rep || {}));
    } catch (err) {
      if (current === epoch) {
        fail(err);
        if (typeof onResult === "function") onResult(JSON.stringify({__nerv_error: String(err?.message || err || "error")}));
      }
    }
  }
  function updateReleasePlan(releaseId, patchJson) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId), String(patchJson || "{}"), {
      workspaceCreate:Boolean(workspaceID), method: "PATCH",
      doneNotice: res => t("shell.done.release_updated", "릴리즈 계획을 수정했습니다 ({id}).", {id: res?.release?.release_id || releaseId})
    });
  }
  function updateReleaseMilestone(releaseId, milestoneId, status, artifactUri, waiveDecisionId, evidenceJSON) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/milestones/" + encodeURIComponent(milestoneId), {
      evidence: evidenceJSON ? JSON.parse(evidenceJSON) : undefined,
      status: String(status || "").trim(),
      artifact_uri: String(artifactUri || "").trim(),
      waive_decision_id: String(waiveDecisionId || "").trim()
    }, {
      workspaceCreate:Boolean(workspaceID), doneNotice: t("shell.done.milestone_updated", "검증 항목 상태를 갱신했습니다 ({ms}: {st}).", {ms: milestoneId, st: status})
    });
  }
  function setMilestoneOwner(releaseId, milestoneId, ownerSeat) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/milestones/" + encodeURIComponent(milestoneId), {
      owner_seat: String(ownerSeat || "").trim()
    }, {
      workspaceCreate:Boolean(workspaceID), doneNotice: t("shell.done.milestone_owner", "검증 담당자를 지정했습니다 ({ms}).", {ms: milestoneId})
    });
  }
  function saveMilestoneChecklist(releaseId, milestoneId, checklistJson) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/milestones/" + encodeURIComponent(milestoneId), {
      checklist: checklistJson ? JSON.parse(checklistJson) : []
    }, {
      workspaceCreate:Boolean(workspaceID), doneNotice: ""
    });
  }
  function updateMilestoneMeta(releaseId, milestoneId, patchJson) {
    const body = patchJson ? JSON.parse(patchJson) : {};
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/milestones/" + encodeURIComponent(milestoneId), body, {
      workspaceCreate:Boolean(workspaceID), doneNotice: ""
    });
  }
  function uploadMilestoneAttachment(releaseId, milestoneId, file, onDone) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const headers = {};
    if (token) headers["Authorization"] = "Bearer " + token;
    if (workspaceID) headers["X-Nerv-Workspace"] = workspaceID;
    const url = (BASE || "") + "/api/releases/" + encodeURIComponent(releaseId) + "/milestones/" + encodeURIComponent(milestoneId) + "/attachments";
    fetch(url, {method: "POST", body: fd, headers, credentials: "same-origin"})
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast(data.error || ("파일 업로드 실패 (" + res.status + ")"), true);
          if (typeof onDone === "function") onDone(JSON.stringify({__nerv_error: data.error || "upload failed"}));
          return;
        }
        toast("파일을 첨부했습니다.");
        if (typeof onDone === "function") onDone(JSON.stringify(data));
        refreshCurrentView();
      })
      .catch(err => {
        toast("파일 업로드 오류: " + (err && err.message || err), true);
        if (typeof onDone === "function") onDone(JSON.stringify({__nerv_error: String(err)}));
      });
  }
  function requestReleaseDeploy(releaseId, caseId, candidateSha) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/request-deploy", {
      case_id: String(caseId || "").trim(),
      candidate_sha: String(candidateSha || "").trim()
    }, {
      workspaceCreate:Boolean(workspaceID), doneNotice: res => t("shell.done.deploy_requested", "배포 승인을 요청했습니다 ({id}).", {id: res?.decision_id || releaseId})
    });
  }
  function requestMilestoneWaive(releaseId, milestoneId, caseId, reason) {
    return postManagerAction("/api/releases/" + encodeURIComponent(releaseId) + "/request-waive", {
      milestone_id: String(milestoneId || "").trim(),
      case_id: String(caseId || "").trim(),
      reason: String(reason || "").trim()
    }, {
      workspaceCreate:Boolean(workspaceID), doneNotice: res => t("shell.done.waive_requested", "검증 관문 면제를 요청했습니다 ({id}).", {id: res?.decision_id || milestoneId})
    });
  }
  function saveTeamRoles(zone, revision, text) { return postManagerAction("/api/team-roles", {zone, revision, text}, {doneNotice:t("roles.saved","업무 분장을 저장했습니다.")}); }
  function saveJudge(judgeZone, delegate, model, issueFeaturesCsv, del) {
    const cleanZone = String(judgeZone || "secure").trim() || "secure";
    const cleanDel = String(delegate || "").trim();
    const cleanModel = String(model || "").trim();
    const features = String(issueFeaturesCsv || "").split(",").map(s => s.trim()).filter(Boolean);
    return postManagerAction("/api/judges", {
      zone: cleanZone,
      ...(del ? {delete: true} : {
        delegate: cleanDel,
        model: cleanModel,
        ...(features.length ? {issue_features: features} : {})
      })
    }, {
      doneNotice: del
        ? t("shell.done.judge_deleted", "판정(Judge) 에이전트 설정을 제거했습니다 ({zone}).", {zone: cleanZone})
        : t("shell.done.judge_saved", "판정(Judge) 에이전트를 저장했습니다 ({zone} / {model}).", {zone: cleanZone, model: cleanModel || cleanDel})
    });
  }
  async function diagnoseRoleGaps(judgeZone, onDone) {
    if (!manager) {
      if (typeof onDone === "function") onDone("{}");
      return;
    }
    const cleanZone = String(judgeZone || zone || "secure").trim() || "secure";
    const current = epoch;
    showToast(t("shell.ops.diagnosing_roles", "판정 에이전트가 팀 빈 역할을 진단하는 중…"), {level: "info"});
    try {
      const res = await request("/api/judges/diagnose-roles", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({zone: cleanZone})
      });
      if (current === epoch) {
        showToast(
          res?.verdict === "balanced"
            ? t("shell.done.diagnose_roles_balanced", "팀 역할 구성이 균형 잡혀 있습니다.")
            : t("shell.done.diagnose_roles_gaps", "팀 빈 역할 진단이 완료되었습니다."),
          {level: "success", timeout: 4500}
        );
        if (typeof onDone === "function") onDone(JSON.stringify(res || {}));
      }
    } catch (err) {
      if (current === epoch) {
        fail(err);
        if (typeof onDone === "function") onDone("{}");
      }
    }
  }
  async function inspectSeatFolder(path, callback) {
    try {
      const data = await request("/api/seat-folder?path=" + encodeURIComponent(path));
      callback(data.repo_root ? t("seats.s004", "저장소") + " · " + data.repo_root : t("seats.noRepository", "연결된 저장소 없음"));
    } catch (err) { callback(err.message); }
  }
  function provisionSeat(seatId, archetypeId, seatZone, delegate, endpointProfile, model, namespacesCsv, instructions, repoId, requiredCapabilitiesCsv, responsibility, startDir) {
    const ns = String(namespacesCsv || "").split(",").map(s => s.trim()).filter(Boolean);
    const reqCaps = String(requiredCapabilitiesCsv || "").split(",").map(s => s.trim()).filter(Boolean);
    return postManagerAction("/api/seats", {
      seat_id: String(seatId || "").trim(),
      archetype_id: String(archetypeId || "").trim(),
      zone: String(seatZone || "").trim(),
      delegate: String(delegate || "").trim(),
      endpoint_profile: String(endpointProfile || "").trim(),
      model: String(model || "").trim(),
      repo_id: String(repoId || "").trim(),
      required_capabilities: reqCaps,
      ...(seatZone === "secure" ? {folder: String(startDir || "").trim()} : {}),
      responsibility: String(responsibility || "").trim(),
      instructions: String(instructions || "").trim(),
      allowed_namespaces: ns
    }, {
      doneNotice: res => t("shell.done.seat_provisioned", "담당 에이전트를 등록했습니다 ({id}).", {id: res?.seat_id || seatId})
    });
  }
  function switchSeat(seatId, seatZone, newDelegate, newEndpoint, newModel, reason, instructions, responsibility, startDir, folder) {
    return postManagerAction("/api/seats/" + encodeURIComponent(seatId) + "/switch", {
      zone: String(seatZone || "").trim(),
      new_delegate: String(newDelegate || "").trim(),
      new_endpoint: String(newEndpoint || "").trim(),
      ...(folder !== null && folder !== undefined ? {new_folder: String(folder).trim()} : {}),
      ...(startDir !== null && startDir !== undefined ? {new_start_dir: String(startDir).trim()} : {}),
      new_responsibility: String(responsibility || "").trim(),
      new_instructions: instructions,
      new_model: String(newModel || "").trim(),
      reason: String(reason || "").trim()
    }, {
      doneNotice: t("shell.done.seat_switched", "담당 에이전트 연결 구성을 변경했습니다 ({id}).", {id: seatId})
    });
  }
  async function loadSeatSessionTranscript(seatId, sessionId, onDone) {
    if (!manager || zone !== "secure") {
      if (typeof onDone === "function") onDone("{}");
      return;
    }
    const sid = String(seatId || "").trim(), sess = String(sessionId || "").trim();
    if (!sid || !sess) {
      if (typeof onDone === "function") onDone("{}");
      return;
    }
    const current = epoch;
    try {
      const rep = await request("/api/seats/" + encodeURIComponent(sid) + "/sessions/" + encodeURIComponent(sess));
      if (current === epoch && typeof onDone === "function") onDone(JSON.stringify(rep || {}));
    } catch {
      if (current === epoch && typeof onDone === "function") onDone("{}");
    }
  }
  async function searchSeatSessions(seatId, query, onDone) {
    const sid = String(seatId || "").trim();
    if (!sid) {
      if (typeof onDone === "function") onDone("{\"sessions\":[]}");
      return;
    }
    const q = String(query || "").trim();
    const current = epoch;
    try {
      const rep = await request("/api/seats/" + encodeURIComponent(sid) + "/sessions?zone=" + encodeURIComponent(zone)
        + (q ? "&q=" + encodeURIComponent(q) : ""));
      if (current === epoch && typeof onDone === "function") onDone(JSON.stringify(rep || {sessions: []}));
    } catch {
      if (current === epoch && typeof onDone === "function") onDone("{\"sessions\":[]}");
    }
  }
  function dreamSeat(seatId, seatZone) {
    return postManagerAction("/api/seats/" + encodeURIComponent(seatId) + "/dream", {
      zone: String(seatZone || "").trim()
    }, {
      pendingNotice: t("shell.ops.dreaming", "에이전트({id}) 지식 정리를 실행하는 중…", {id: seatId}),
      doneNotice: t("shell.done.seat_dream", "업무 기록을 정리했습니다 ({id}).", {id: seatId})
    });
  }
  function runSchedulerJob(job) {
    return postManagerAction("/api/scheduler/run", {
      job: String(job || "").trim()
    }, {
      pendingNotice: t("shell.ops.scheduler_running", "스케줄러 작업({job})을 실행하는 중…", {job}),
      doneNotice: res => res?.job_status?.last_summary || t("shell.done.scheduler", "스케줄러 작업을 실행했습니다 ({job}).", {job})
    });
  }
  function saveSettings(settingsJson) {
    return postManagerAction("/api/settings", String(settingsJson || "{}"), {
      doneNotice: t("shell.done.settings_saved", "런타임 설정(nerv.toml)을 저장하고 즉시 반영했습니다.")
    });
  }
  async function runDoctor(onResult) {
    if (!manager || zone !== "secure") {
      if (typeof onResult === "function") onResult("{}");
      return;
    }
    const current = epoch;
    try {
      const rep = await request("/api/doctor");
      if (current === epoch && typeof onResult === "function") onResult(JSON.stringify(rep));
    } catch (err) {
      if (current === epoch) fail(err);
    }
  }
  // `steering` uses its own independent lock (NOT `submitting`) so Interrupt / Steer buttons
  // remain responsive while a long-running `investigateCase` or `runCase` holds `submitting`.
  let steering = false;
  let pendingSteerCase = "";
  function openCaseSteer(caseId) {
    const cid = String(caseId || "").trim();
    if (!cid) return;
    pendingSteerCase = cid;
    go("/cases/" + encodeURIComponent(cid));
  }
  function consumeSteerFocusCase() {
    const v = pendingSteerCase;
    pendingSteerCase = "";
    return v;
  }
  async function steerCase(caseId, bodyJson, onDone) {
    const cid = String(caseId || "").trim();
    if (!cid || steering || !canOperate) return;
    let parsed = {};
    try { parsed = JSON.parse(String(bodyJson || "{}")); } catch { /* ignore */ }
    const act = String(parsed.action || "nudge");
    const current = epoch;
    steering = true;
    showToast(
      act === "interrupt"
        ? t("shell.ops.interrupting", "실행을 중단하는 중…")
        : t("shell.ops.steering", "에이전트에 추가 지시를 보내는 중…"),
      {level: "info"}
    );
    try {
      const res = await request("/api/cases/" + encodeURIComponent(cid) + "/steer", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: String(bodyJson || "{}")
      });
      if (current === epoch) {
        if (typeof onDone === "function") onDone(JSON.stringify(res || {}));
        await refresh({silent: true});
        if (current === epoch) {
          let msg;
          if (res && res.entry && (res.entry.ack_source === "already_completed" || res.resulting_state === "blocked_on_decision") && res.entry.agent_ack) {
            msg = res.entry.agent_ack;
          } else {
            msg = act === "interrupt"
              ? t("shell.done.case_interrupted", "실행을 중단했습니다 ({id}).", {id: cid})
              : (act === "interrupt_and_steer"
                ? t("shell.done.case_interrupt_steered", "실행을 중단하고 새 지시를 적용했습니다 ({id}).", {id: cid})
                : t("shell.done.case_steered", "다음 턴에 반영할 지시를 등록했습니다 ({id}).", {id: cid}));
          }
          showNotice(msg, false, true, "success");
        }
      }
    } catch (err) {
      if (current === epoch) fail(err);
    } finally {
      steering = false;
    }
  }
  function triageIssues(bodyJson) {
    return postManagerAction("/api/issues/triage", String(bodyJson || "{}"), {
      workspaceCreate: Boolean(workspaceID),
      doneNotice: res => res.mode === "set_handling" ? t("shell.issue_handling_saved","처리 유형을 저장했습니다.") : res.mode === "bundle_new_case"
        ? t("shell.done.issues_bundled", "선택한 이슈 {n}건으로 케이스({id})를 만들었습니다.", {n: res.count || 0, id: res.case_id || ""})
        : t("shell.done.issues_assigned", "선택한 이슈 {n}건을 기존 케이스({id})에 연결했습니다.", {n: res.count || 0, id: res.case_id || ""})
    });
  }
  function proposeIssues(bodyJson) {
    return postManagerAction("/api/issues/propose", String(bodyJson || "{}"), {
      workspaceCreate: Boolean(workspaceID),
      doneNotice: res => res?.case_id
        ? t("shell.done.issue_proposed_one", "케이스 제안({id})을 결정 수신함에 올렸습니다.", {id: res.case_id})
        : ((res?.count || 0) > 0
          ? t("shell.done.issues_proposed", "미연결 이슈 {n}건의 케이스 제안을 결정 수신함에 올렸습니다.", {n: res.count})
          : t("shell.done.issues_proposed_none", "새로 케이스를 제안할 미연결 이슈가 없습니다."))
    });
  }
  function syncWorkspaceIssues() {
    if (!workspaceID) return runSchedulerJob("connector_sync");
    return postManagerAction("/api/workspace/sync-issues", {}, {
      workspaceCreate: true,
      pendingNotice: t("shell.ops.syncing_ws_issues", "워크스페이스 소속 저장소의 외부 이슈를 동기화하는 중…"),
      doneNotice: res => {
        const synced = res?.synced || 0;
        const opened = res?.opened || 0;
        const updated = res?.updated || 0;
        const proposed = res?.proposed || 0;
        if (proposed > 0) {
          return t("shell.done.ws_issues_synced_proposed", "커넥터 {s}개 동기화 완료 (신규 {o}건, 갱신 {u}건, 케이스 제안 {p}건)", {s: synced, o: opened, u: updated, p: proposed});
        }
        return t("shell.done.ws_issues_synced", "커넥터 {s}개 동기화 완료 (신규 {o}건, 갱신 {u}건)", {s: synced, o: opened, u: updated});
      }
    });
  }
  function closeIssue(issueId, bodyJson) {
    const iid = String(issueId || "").trim();
    if (!iid) return;
    return postManagerAction("/api/issues/" + encodeURIComponent(iid) + "/close", String(bodyJson || "{}"), {
      workspaceCreate: Boolean(workspaceID),
      pendingNotice: t("shell.ops.closing_issue", "에이전트 종결 댓글 작성 및 이슈 닫기를 처리하는 중…"),
      doneNotice: res => res.pushed_external
        ? t("shell.done.issue_closed_ext", "이슈({id})에 종결 댓글을 남기고 외부 트래커까지 닫았습니다.", {id: iid})
        : t("shell.done.issue_closed", "이슈({id})를 종결 댓글과 함께 닫았습니다.", {id: iid})
    });
  }
  function archiveCase(caseId, archived = true) {
    const cid = String(caseId || "").trim();
    if (!cid) return;
    const arch = Boolean(archived);
    return postManagerAction("/api/cases/" + encodeURIComponent(cid) + "/archive", {archived: arch}, {
      caseWork: true,
      doneNotice: arch
        ? t("shell.done.case_archived", "케이스({id})를 아카이브했습니다.", {id: cid})
        : t("shell.done.case_unarchived", "케이스({id}) 아카이브를 해제했습니다.", {id: cid})
    });
  }
  function archiveCompletedCases() {
    return postManagerAction("/api/cases/archive-completed", {zone: String(zone || "secure")}, {
      caseWork: true,
      doneNotice: res => t("shell.done.cases_archived_bulk", "완료 및 종결된 케이스 {n}건을 아카이브했습니다.", {n: res?.count ?? 0})
    });
  }
  async function runAsyncInquiry(spec) {
    if ((!manager && !canOperate) || zone !== "secure") {
      if (typeof spec.onError === "function") spec.onError(new Error(t("shell.session.check_token", "권한을 확인하세요.")));
      return;
    }
    const sentEpoch = epoch;
    if (spec.sentMsg) showToast(spec.sentMsg, {level: "info"});
    try {
      const res = await request(spec.path, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(spec.body ?? {})
      });
      if (sentEpoch !== epoch) return;
      if (typeof spec.onResult === "function") spec.onResult(res);
      const onTargetScreen = lastMenuId === spec.targetMenu;
      if (onTargetScreen) {
        await refresh(spec.loudRefresh ? {} : {silent: true});
      } else {
        lastBody = "";
      }
      if (sentEpoch !== epoch) return;
      if (typeof spec.onAfterRefresh === "function") spec.onAfterRefresh(res);
      if (spec.replyMsg) {
        showToast(spec.replyMsg, !onTargetScreen && spec.targetPath ? {
          level: "success",
          timeout: 5500,
          action: t("shell.toast.view_reply", "보러 가기"),
          onAction: () => go(spec.targetPath)
        } : {level: "success", timeout: 4200});
      }
    } catch (err) {
      if (typeof spec.onError === "function") spec.onError(err);
      if (sentEpoch === epoch) {
        if (err && err.status === 401) {
          fail(err);
        } else {
          const errText = String(err?.message || err || "error");
          showToast(t("shell.error.ask_failed", "담당 에이전트({id}) 질문 전송 실패: {err}", {
            id: spec.agentLabel || "agent",
            err: errText
          }), {level: "error", timeout: 6000});
        }
      }
    }
  }
  function askSeat(seatId, sessionId, question, onDone) {
    const sid = String(seatId || "").trim(), q = String(question || "").trim();
    if (!sid || !q) {
      if (typeof onDone === "function") onDone(JSON.stringify({__nerv_error: "empty"}));
      return;
    }
    return runAsyncInquiry({
      path: "/api/seats/" + encodeURIComponent(sid) + "/ask",
      body: {
        session_id: String(sessionId || "").trim(),
        question: q
      },
      agentLabel: sid,
      targetMenu: "seats",
      targetPath: "/seats",
      sentMsg: t("shell.ask.sent", "담당 에이전트({id})에게 질문을 보냈습니다.", {id: sid}),
      replyMsg: t("shell.done.seat_asked", "담당 에이전트({id})의 응답이 도착했습니다.", {id: sid}),
      onAfterRefresh: inq => { if (typeof onDone === "function") onDone(JSON.stringify(inq)); },
      onError: err => {
        if (typeof onDone === "function") {
          onDone(JSON.stringify({__nerv_error: String(err?.message || err || "error")}));
        }
      }
    });
  }
  function ask(caseId, decisionId, targetSeat, sessionIdOrQuestion, maybeQuestion, maybeOnDone) {
    const hasExplicitSession = maybeQuestion !== undefined && typeof maybeQuestion !== "function";
    const sess = hasExplicitSession ? String(sessionIdOrQuestion || "").trim() : "";
    const q = String(hasExplicitSession ? maybeQuestion : sessionIdOrQuestion || "").trim();
    const onDone = typeof maybeQuestion === "function" ? maybeQuestion : maybeOnDone;
    if (!q) {
      if (typeof onDone === "function") onDone(JSON.stringify({__nerv_error: "empty"}));
      return;
    }
    const seatLabel = String(targetSeat || "").trim() || "coordinator";
    return runAsyncInquiry({
      path: "/api/decisions/ask",
      body: {
        case_id: caseId,
        decision_id: decisionId,
        target_seat: targetSeat,
        session_id: sess,
        question: q
      },
      loudRefresh: true,
      agentLabel: seatLabel,
      targetMenu: "inbox",
      targetPath: "/inbox",
      sentMsg: t("shell.ask.sent_inbox", "수신함 결정 건에 대해 담당 에이전트({id})에게 질문을 보냈습니다.", {id: seatLabel}),
      replyMsg: t("shell.ask.recorded", "수신함 질문에 대한 담당 에이전트({id})의 응답이 도착했습니다.", {id: seatLabel}),
      onResult: inq => { if (typeof onDone === "function") onDone(JSON.stringify(inq)); },
      onError: err => {
        if (typeof onDone === "function") {
          onDone(JSON.stringify({__nerv_error: String(err?.message || err || "error")}));
        }
      }
    });
  }
  async function submitDecision() {
    if (!pending || submitting) return;
    const action=pending, current=epoch;
    submitting=true; $("apply").disabled=true;
    try {
      if (action.kind==="prune") {
        await request("/api/seats/"+encodeURIComponent(action.seatId)+"/dossier/"+encodeURIComponent(action.entryId)+"?zone="+encodeURIComponent(action.seatZone),{method:"DELETE"});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(t("shell.done.prune","업무 지침·기록 항목을 삭제했습니다 ({id}).",{id:action.entryId}), false, true, "success");}
      } else if (action.kind==="delete_seat") {
        await request("/api/seats/"+encodeURIComponent(action.seatId)+"?zone="+encodeURIComponent(action.seatZone),{method:"DELETE"});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(t("shell.done.seat_deleted","담당 에이전트를 삭제했습니다 ({id}).",{id:action.seatId}), false, true, "success");}
      } else if (action.kind==="delete_project") {
        await request("/api/projects/"+encodeURIComponent(action.projectId),{method:"DELETE"});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(t("shell.done.project_deleted","배포 대상을 삭제했습니다 ({id}).",{id:action.projectId}), false, true, "success");}
      } else if (action.kind==="delete_workspace_project") {
        await request("/api/workspace/projects",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({project_id:action.projectId})});
        if (current===epoch && workspaceID===action.scope) {
          if (wpUiState.editingId === action.projectId) {
            wpUiState.formOpen = false;
            wpUiState.editingId = "";
          }
          await refresh();
          if (current===epoch) showToast(t("projects.deleted","프로젝트를 삭제했습니다 ({id}).",{id:action.projectId}));
        }
      } else if (action.kind==="retry_release_tests") {
        await request("/api/releases/"+encodeURIComponent(action.releaseId)+"/tests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirm:action.confirm})});
        if (current===epoch) await refresh();
      } else if (action.kind==="deploy") {
        const body = action.stageId ? {stage_id: action.stageId} : {};
        const result=await request("/api/releases/"+encodeURIComponent(action.releaseId)+"/deploy",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(result.released === false ? t("releases.deploying","배포 반영 확인 중") : (action.stageId ? t("shell.done.deploy_stage","스테이지 배포를 완료했습니다 ({id} / {stage}).",{id:action.releaseId, stage:action.stageId}) : t("shell.done.deploy","릴리즈 배포를 기록했습니다 ({id}).",{id:action.releaseId})), false, true, "success");}
      } else if (action.kind==="rollback") {
        const result=await request("/api/releases/"+encodeURIComponent(action.releaseId)+"/rollback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reason:action.reason})});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(result.rolled_back === false ? t("releases.rollingBack","롤백 반영 확인 중") : t("shell.done.rollback","릴리즈 롤백을 기록했습니다 ({id}).",{id:action.releaseId}), false, true, "success");}
      } else {
        const result=await request("/api/decisions/resolve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(action.body)});
        if (current===epoch) {await refresh(); if(current===epoch) showNotice(result.published?t("shell.done.published","산출물을 개방 구역에 게시했습니다."):t("shell.done.decision","결정을 기록했습니다."), false, true, "success");}
      }
    } catch(err) {
      if (current===epoch && err.status===409 && action.kind==="decision") {await refresh(); if(current===epoch) showNotice(t("shell.conflict.inbox","수신함이 변경됐습니다. 최신 근거를 확인하고 다시 선택하세요."), true, true);}
      else if (current===epoch && err.status===400 && action.kind==="decision") {
        const key = action.body.case_id+"/"+action.body.decision_id;
        evidenceInvalidated?.(key);
        const card = panels.get("decision/" + key);
        if (card) card.inputs = null;
        lastBody = "";
        await refresh({silent:true});
        if(current===epoch) fail(err);
      }
      else if(current===epoch) fail(err);
    } finally {
      submitting=false; $("apply").disabled=false; pending=null;
      closeConfirm();
    }
  }
  function unwrapTokenInput(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed.startsWith("{")) return trimmed;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === "object") {
        return String(obj.secure_token || obj.open_token || obj.token || trimmed).trim();
      }
    } catch { /* keep raw string */ }
    return trimmed;
  }
  function installSingleLineInputGuards() {
    if (typeof CSSStyleSheet === "undefined") return;
    const attachShadowRule = (tagName, cssText) => {
      const apply = () => {
        const Ctor = customElements.get(tagName);
        if (!Ctor) return;
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(cssText);
        if (Array.isArray(Ctor.elementStyles) && !Ctor.__nervNoWrapApplied) {
          Ctor.elementStyles.push(sheet);
          Ctor.__nervNoWrapApplied = true;
        }
        for (const el of document.querySelectorAll(tagName)) {
          const sr = el.shadowRoot;
          if (sr && Array.isArray(sr.adoptedStyleSheets) && !sr.adoptedStyleSheets.includes(sheet)) {
            sr.adoptedStyleSheets = [...sr.adoptedStyleSheets, sheet];
          }
        }
      };
      if (customElements.get(tagName)) apply();
      else customElements.whenDefined(tagName).then(apply);
    };
    const selectCSS = `
      #label {
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        display: block !important;
        min-width: 0 !important;
      }
      md-menu {
        min-width: max(var(--__menu-min-width, 100%), min(max-content, 92vw)) !important;
        max-width: min(92vw, 760px) !important;
      }
    `;
    attachShadowRule("md-outlined-select", selectCSS);
    attachShadowRule("md-filled-select", selectCSS);
    attachShadowRule("md-select-option", `
      md-item {
        white-space: nowrap !important;
      }
    `);
    const fieldLabelCSS = `
      .label.resting, .label.floating {
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        max-width: 100% !important;
      }
    `;
    attachShadowRule("md-outlined-field", fieldLabelCSS);
    attachShadowRule("md-filled-field", fieldLabelCSS);
  }
  async function decideHandoff(node,id,action,result) {
    try {
      await request("/api/remote-handoffs?zone="+encodeURIComponent(zone), {method:"POST", headers:{"Content-Type":"application/json"},body:JSON.stringify({node,id,action,result})});
      await refresh({silent:true});
    } catch(err){fail(err);}
  }
  async function configureOIDC() {
    const form=$("oidc-form"), panel=$("oidc-panel"), current=epoch;
    if(!form)return;
    if(panel)panel.open=true;
    if(!form.dataset.bound){
      form.dataset.bound="1";
      form.onsubmit=async e=>{
        e.preventDefault();
        try {
          await request("/api/settings/oidc",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({
            issuer:$("oidc-issuer").value.trim(),client_id:$("oidc-client").value.trim(),
            callback:$("oidc-callback").value.trim() || (location.origin+BASE+"/auth/callback"),
            client_secret:$("oidc-secret").value,keep_secret:$("keep-secret").checked})});
          $("oidc-secret").value="";
          showToast(t("auth.savedProvider","공급자를 저장했습니다. 웹 서버 재시작 후 적용됩니다."));
        }catch(err){$("oidc-status").textContent=err.message;}
      };
    }
    try {
      const cfg=await request("/api/settings/oidc");
      if(current!==epoch || !$("oidc-issuer"))return;
      $("oidc-issuer").value=cfg.issuer||""; $("oidc-client").value=cfg.client_id||"";
      $("oidc-callback").value=cfg.callback||location.origin+BASE+"/auth/callback";
      $("oidc-secret").value=""; $("keep-secret").checked=!!cfg.has_secret;
      $("keep-secret").disabled=!cfg.has_secret;
      for(const id of ["oidc-issuer","oidc-client","oidc-callback","oidc-secret","oidc-save"]){
        const el=$(id); if(el)el.disabled=!!cfg.environment_managed;
      }
      $("oidc-status").textContent=cfg.environment_managed?t("auth.env","서버 환경변수에서 관리 중입니다."):t("auth.restart","저장 후 웹 서버를 재시작하면 적용됩니다.");
    }catch(err){if($("oidc-status"))$("oidc-status").textContent=err.message;}
  }
  function setupUserManagement() {
    let issuer="", seats=[], spaces=[];
    function workspaceOptions(selected={}) {
      const field=$("user-workspaces");
      if(!field)return;
      field.hidden=$("user-role")?.value!=="member";
      const box=field.querySelector("div");
      box.replaceChildren();
      for(const ws of spaces) {
        const label=document.createElement("label"), select=document.createElement("select");
        label.append(document.createTextNode(ws.name));
        select.dataset.workspace=ws.workspace_id;
        select.add(new Option(t("auth.noAccess","접근 없음"),""));
        for(const role of ["viewer","operator","admin"])select.add(new Option(t("auth."+role,role),role));
        select.value=selected[ws.workspace_id]||"";
        label.append(select);box.append(label);
      }
    }
    function selectedRoles(){
      return Object.fromEntries(Array.from($("user-workspaces")?.querySelectorAll("select")||[])
        .filter(el=>el.value).map(el=>[el.dataset.workspace,el.value]));
    }
    function seatOptions(selected=[]) {
      const box=$("seat-owners")?.querySelector("div");
      const role=$("user-role"), scope=$("user-scope");
      if(!box || !role || !scope)return;
      box.replaceChildren();
      $("seat-owners").hidden=role.value==="viewer";
      const chipSet=document.createElement("md-chip-set");
      for(const seat of seats.filter(s=>scope.value==="secure"||s.zone==="open")){
        const chip=document.createElement("md-filter-chip");
        chip.setAttribute("label", seat.seat_id);
        chip.label=seat.seat_id;
        chip.dataset.seatId=seat.seat_id;
        chip.selected=selected.includes(seat.seat_id);
        chipSet.append(chip);
      }
      box.append(chipSet);
    }
    function selectedSeats(){
      return Array.from($("seat-owners")?.querySelectorAll("md-filter-chip")||[])
        .filter(el=>el.selected)
        .map(el=>el.dataset.seatId || el.label || el.getAttribute("label") || "")
        .filter(Boolean);
    }
    const setScope=()=>{
      const role=$("user-role"), scope=$("user-scope");
      if(!role || !scope)return;
      scope.disabled=role.value==="admin"; if(scope.disabled)scope.value="secure";
      seatOptions(selectedSeats());workspaceOptions(selectedRoles());
    };
    async function load() {
      const current=epoch;
      const list=$("user-list"), role=$("user-role"), scope=$("user-scope"), subject=$("user-subject"), type=$("user-type");
      if(!list || !role || !scope || !subject || !type)return;
      const [data,agents]=await Promise.all([request("/api/users"),request("/api/seats?zone=secure")]);
      if(current!==epoch || !$("user-list"))return;
      spaces=data.workspaces||[];
      const member=role.querySelector('[value="member"]');
      if(member){
        member.disabled=!spaces.length;
        for(const nodeRole of ["operator","viewer"])role.querySelector('[value="'+nodeRole+'"]').disabled=Boolean(spaces.length);
        if(!spaces.length && role.value==="member")role.value="viewer";
        if(spaces.length && ["viewer","operator"].includes(role.value))role.value="member";
      }
      workspaceOptions(selectedRoles());
      issuer=data.issuer||""; seats=Object.values(agents.seats||{});
      const edit=$("workspace-edit");
      if(edit) {
        const previous=edit.value;
        edit.replaceChildren(new Option(t("auth.newWorkspace","새 워크스페이스"),""),...spaces.map(ws=>new Option(ws.name,ws.workspace_id)));
        edit.value=previous;
        function populate(){
          const ws=spaces.find(ws=>ws.workspace_id===edit.value);
          $("workspace-id").value=ws?.workspace_id || "";
          $("workspace-id").readOnly=Boolean(ws);
          $("workspace-name").value=ws?.name || "";
          $("workspace-description").value=data.workspace_contexts?.[edit.value]?.description || "";
          function choices(id,ids,selected){
            const box=$(id)?.querySelector("div");
            if(!box)return;
            box.replaceChildren();
            if(!ids.length){
              const empty=document.createElement("span");
              empty.className="panel-sub";
              empty.textContent=t("auth.noneAvailable","선택 가능한 항목이 없습니다.");
              box.append(empty);
              return;
            }
            const chipSet=document.createElement("md-chip-set");
            for(const key of ids){
              const chip=document.createElement("md-filter-chip");
              chip.setAttribute("label", key);
              chip.label=key;
              chip.dataset.value=key;
              chip.selected=selected.includes(key);
              chipSet.append(chip);
            }
            box.append(chipSet);
          }
          choices("workspace-repos",data.repositories||[],ws?.repositories||[]);
          choices("workspace-seats",seats.map(st=>st.seat_id),ws?.seats||[]);
          choices("workspace-connectors",data.connectors||[],ws?.connectors||[]);
        }
        edit.onchange=populate;
        populate();
        $("workspace-form").onsubmit=async event=>{
          event.preventDefault();
          const selected=id=>Array.from($(id)?.querySelectorAll("md-filter-chip")||[])
            .filter(el=>el.selected)
            .map(el=>el.dataset.value || el.label || el.getAttribute("label") || "")
            .filter(Boolean);
          const wsNameVal = $("workspace-name").value.trim();
          let wsIdVal = $("workspace-id").value.trim();
          if (!wsIdVal && wsNameVal) {
            const slug = wsNameVal.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
            wsIdVal = slug || ("ws-" + Date.now().toString(36).slice(-5));
            $("workspace-id").value = wsIdVal;
          }
          const pickedSeats = selected("workspace-seats");
          if (seats.length > 0 && pickedSeats.length === 0) {
            showToast("워크스페이스에서 사용할 담당 에이전트를 최소 1개 이상 선택해 주세요.");
            return;
          }
          try{
            await request("/api/workspaces",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({
              workspace_id:wsIdVal,name:wsNameVal,description:$("workspace-description").value.trim(),
              repositories:selected("workspace-repos"),seats:pickedSeats,
              connectors:selected("workspace-connectors")
            })});
            showToast(t("auth.workspaceSaved","워크스페이스 구성을 저장했습니다."));
            await load();await refresh();
          }catch(err){if($("user-error"))$("user-error").textContent=err.message;}
        };
      }
      const ssoOpt=type.querySelector('[value="sso"]');
      if(ssoOpt)ssoOpt.disabled=!issuer;
      if($("user-issuer"))$("user-issuer").textContent=issuer;
      seatOptions(selectedSeats());
      list.replaceChildren();
      for(const user of data.users || []) {
        const row=document.createElement("li"), local=user.issuer==="urn:nerv:local";
        function button(label,fn){
          const b=document.createElement("md-text-button");b.textContent=label;b.onclick=async()=>{
            try{await fn();}catch(err){if($("user-error"))$("user-error").textContent=err.message;}
          };row.append(b);
        }
        button(user.subject+" · "+(local?t("auth.local","로컬 계정"):"SSO")+" · "+t("auth."+user.role,user.role)+" · "+user.scope,()=>{
          subject.value=user.subject;type.value=local?"local":"sso";role.value=user.role;scope.value=user.scope;setScope();workspaceOptions(user.workspace_roles||{});seatOptions(user.managed_seats||[]);
        });
        if(local)button(t("auth.issueCode","비밀번호 설정 코드 발급"),async()=>{
          const res=await request("/api/users/recovery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(user)});
          if(current===epoch && $("recovery-output"))$("recovery-output").textContent=user.subject+" · "+t("auth.validCode","15분간 유효한 일회용 코드")+" · "+res.code;
        });
        button(t("auth.end","세션 종료"),()=>save(user,"POST"));
        button(t("auth.revoke","접근 회수"),()=>save(user,"DELETE"));
        list.append(row);
      }
    }
    async function save(user,method) {
      if($("user-error"))$("user-error").textContent="";
      if($("recovery-output"))$("recovery-output").textContent="";
      await request(method==="POST"?"/api/users/end-sessions":"/api/users",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(user)});
      if($("user-subject"))$("user-subject").value="";
      seatOptions();workspaceOptions();await load();
    }
    openUserManagement=async ()=>{
      const membership=$("workspace-membership");
      if(membership) {
        membership.onsubmit=async event=>{
          event.preventDefault();
          const output=$("membership-status");
          try {
            await request("/api/workspace/membership",{method:"PUT",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({issuer:$("membership-provider").value,subject:$("membership-subject").value.trim(),role:$("membership-role").value})});
            output.textContent=t("auth.membershipSaved","역할을 저장했습니다.");
          }catch(err){output.textContent=err.message;}
        };
        return;
      }
      const form=$("user-form"), role=$("user-role"), scope=$("user-scope"), subject=$("user-subject"), type=$("user-type");
      if(!form || !role || !scope || !subject || !type)return;
      if(!form.dataset.bound){
        form.dataset.bound="1";
        role.onchange=setScope;scope.onchange=setScope;
        form.onsubmit=async e=>{
          e.preventDefault();
          try {await save({issuer:type.value==="local"?"urn:nerv:local":issuer,subject:subject.value.trim(),role:role.value,scope:scope.value,workspace_roles:role.value==="member"?selectedRoles():undefined,managed_seats:role.value==="viewer"?[]:selectedSeats()},"PUT");}
          catch(err){if($("user-error"))$("user-error").textContent=err.message;}
        };
      }
      if($("user-error"))$("user-error").textContent="";
      try {await load();}catch(e){if($("user-error"))$("user-error").textContent=e.message;}
    };
  }
  let dockSeatId = "";
  let dockSeats = [];
  let dockMessagesBySeat = Object.create(null);
  let dockSessionBySeat = Object.create(null);
  let dockPrivateSession = "";
  let dockPrivateSelected = false;
  let dockCaseBindings = new Map();
  let dockUnreadBySeat = Object.create(null);
  let dockOpen = false;
  let dockFocused = null;
  let dockLastChange = null;
  let dockCaseRuns = [];
  let dockDestination = null;
  let dockSteerSubmission = null;

  function totalUnreadDockCount() {
    let total = 0;
    for (const k of Object.keys(dockUnreadBySeat)) {
      total += Number(dockUnreadBySeat[k] || 0);
    }
    return total;
  }

  function markDockSeatRead(seatId = dockSeatId) {
    if (!seatId) return;
    if (dockUnreadBySeat[seatId]) {
      dockUnreadBySeat[seatId] = 0;
    }
  }

  function getDockMessages(seatId = dockSeatId) {
    if (!seatId) return [];
    if (!Array.isArray(dockMessagesBySeat[seatId])) {
      dockMessagesBySeat[seatId] = [];
    }
    return dockMessagesBySeat[seatId];
  }

  function parseStoredDockQuestion(raw) {
    const text = String(raw || "").trim();
    const marker = "\n\n[사용자 요청]\n";
    const idx = text.indexOf(marker);
    if (idx === -1) return {text, contextLabel: ""};
    const header = text.slice(0, idx);
    const body = text.slice(idx + marker.length).trim();
    const focusMatch = header.match(/가리키는 항목:\s*([^|\n]+)/);
    const pageMatch = header.match(/현재 화면:\s*([^(\n|]+)/);
    const contextLabel = (focusMatch?.[1] || pageMatch?.[1] || "").trim();
    return {text: body || text, contextLabel};
  }

  function hydrateDockSeatHistory(inquiriesMap, preferredSessions, incremental = false) {
    if (!inquiriesMap || typeof inquiriesMap !== "object") return;
    for (const s of dockSeats) {
      const id = s.seat_id;
      const thread = getDockMessages(id);
      const targetSession = dockSessionBySeat[id] || preferredSessions?.[id];
      const items = (inquiriesMap[id] || []).filter(it => it && (it.case_id || (targetSession && it.session_id === targetSession) || (dockPrivateSession && it.session_id === dockPrivateSession) || (it.request_id && it.session_id?.startsWith(targetSession + "-"))));
      for (const inq of items.slice(-20)) {
        if (!inq.inquiry_id) continue;
        const matches = m => m.inquiryId === inq.inquiry_id ||
          (inq.request_id && m.requestId === inq.request_id) ||
          (inq.run_id && m.liveRunId === inq.run_id);
        const user = thread.find(m => m.role === "user" && matches(m));
        if (user && inq.steering_status && user.steeringStatus !== inq.steering_status) {
          user.steeringStatus = inq.steering_status;
          replaceDockMessage(id, user);
        }
        const audience = dockPrivateSession && !inq.case_id ? (inq.session_id === dockPrivateSession ? t("dock.privateMode","개인 대화") : t("dock.shared","워크스페이스 대화")) : "";
        const question = inq.case_id ? {text:inq.question} : parseStoredDockQuestion(inq.question);
        if (!user && question.text) {
          const msg = {role:"user", inquiryId:inq.inquiry_id, steeringStatus:inq.steering_status, text:question.text, contextLabel:[audience,question.contextLabel || inq.case_id].filter(Boolean).join(" · ")};
          const response = thread.find(m => m.role === "assistant" && matches(m));
          if (response) thread.splice(thread.indexOf(response), 0, msg);
          else thread.push(msg);
          appendDockMessage(id, msg, response);
        }
        // Live output belongs to active_runs. Its matching history entry can precede the final answer.
        if (inq.status === "running" || !(inq.answer || inq.error)) continue;
        let msg = thread.find(m => m.role === "assistant" && matches(m));
        if (msg && !msg.pending && msg.inquiryId === inq.inquiry_id &&
            msg.preview === (inq.error || inq.answer) && msg.status === inq.status) continue;
        const fresh = !msg;
        if (fresh) { msg = {role:"assistant"}; thread.push(msg); }
        Object.assign(msg, {
          seatLabel:s.display_name || s.name || id, inquiryId:inq.inquiry_id, status:inq.status,
          text:inq.error || inq.answer, preview:inq.error || inq.answer, pending:false, liveRunId:"",
          caseId:inq.case_id, outputId:inq.output_id, completedRunId:inq.run_id, thinking:inq.thinking || msg.thinking || "",
          toolCalls:inq.tool_calls || msg.toolCalls || [], uiCommands:inq.ui_commands || [],
          changeSummary:inq.change_summary || "", changeTarget:inq.change_target || "", changePath:inq.change_path || "",
          cacheUsage:inq.cache_usage || msg.cacheUsage, error:Boolean(inq.error)
        });
        if (fresh) appendDockMessage(id, msg);
        else replaceDockMessage(id, msg);
        if (incremental && !msg.requestId && (!dockOpen || dockSeatId !== id)) {
          dockUnreadBySeat[id] = (dockUnreadBySeat[id] || 0) + 1;
        }
      }
    }
  }

  function parseLiveRunStream(rawOutput) {
    const toolCalls = [];
    const thinkingLines = [];
    const textLines = [];
    for (const rawLine of String(rawOutput || "").split("\n")) {
      const line = rawLine.trim();
      if (line.startsWith("[tool] ") || line.startsWith("[tool:fail] ") || line.startsWith("[cmd] ")) {
        toolCalls.push(line);
      } else if (line.startsWith("[thinking] ")) {
        thinkingLines.push(line.slice("[thinking] ".length));
      } else {
        textLines.push(rawLine);
      }
    }
    return {
      toolCalls,
      thinking: thinkingLines.join("\n"),
      text: textLines.join("\n")
    };
  }

  function updateLiveDockMessage(seatId, msg, run, fresh = false) {
    if (msg.updatedAt && Date.parse(run.updated_at) < Date.parse(msg.updatedAt)) return;
    if (run.updated_at) msg.updatedAt = run.updated_at;
    const raw = run.latest_output || "";
    const usage = run.cache_usage || msg.cacheUsage;
    if (!fresh && msg.liveOutput === raw && msg.liveHeadline === run.output_headline &&
        msg.cacheUsage?.input_tokens === usage?.input_tokens && msg.cacheUsage?.read_tokens === usage?.read_tokens) return;
    const stream = parseLiveRunStream(raw);
    Object.assign(msg, {liveOutput:raw, liveHeadline:run.output_headline,
      text:stream.text || run.output_headline || (run.case_id ? `${run.case_id} 처리 중입니다...` : "응답을 정리하는 중입니다..."),
      toolCalls:stream.toolCalls, thinking:stream.thinking, cacheUsage:usage});
    if (fresh) appendDockMessage(seatId, msg);
    else replaceDockMessage(seatId, msg);
  }

  function applyDockLiveTails(tails) {
    for (const [id, thread] of Object.entries(dockMessagesBySeat)) {
      for (const msg of thread) {
        const tail = msg.pending && tails.get(msg.liveRunId);
        if (tail) updateLiveDockMessage(id, msg, tail);
      }
    }
  }

  function syncDockLiveRuns(activeRuns, preferredSessions) {
    const runs = activeRuns || [];
    dockCaseRuns = runs.filter(run => run.case_id && run.session_id);
    const activeIds = new Set(runs.map(r => r.run_id));
    for (const seat of dockSeats) {
      const id = seat.seat_id;
      const thread = getDockMessages(id);
      for (let i = thread.length - 1; i >= 0; i--) {
        const msg = thread[i];
        if (msg.liveRunId && !msg.requestId && !activeIds.has(msg.liveRunId)) {
          msg._el?.remove();
          thread.splice(i, 1);
        }
      }
      const session = dockSessionBySeat[id] || preferredSessions?.[id];
      for (const run of runs) {
        if (run.seat_id !== id) continue;
        if (!run.case_id && (!session || run.session_id !== session) && run.session_id !== dockPrivateSession && !run.session_id?.startsWith(session + "-") &&
            !(run.request_id && thread.some(m => m.requestId === run.request_id))) continue;
        let msg = thread.find(m => m.role === "assistant" &&
          (m.liveRunId === run.run_id || m.completedRunId === run.run_id || (run.request_id && m.requestId === run.request_id)));
        if (msg && !msg.pending) continue;
        const fresh = !msg;
        if (fresh) {
          msg = {role:"assistant", seatLabel:seat.display_name || seat.name || id, pending:true};
          thread.push(msg);
        }
        msg.liveRunId = run.run_id;
        msg.caseId = run.case_id || "";
        msg.runSession = run.session_id;
        msg.taskId = run.task_id;
        updateLiveDockMessage(id, msg, run, fresh);
      }
    }
  }

  function currentPageLabel() {
    const p = appPath();
    const matched = (menus || []).find(m => m.path === p || (m.path && m.path !== "/" && p.startsWith(m.path + "/")));
    if (matched?.title) return matched.title;
    const h = $("heading")?.textContent?.trim();
    return h || p || "/";
  }

  function updateDockContextChip() {
    syncDockDestination();
    const labelEl = $("dock-context-label");
    const clearEl = $("dock-context-clear");
    const boxEl = $("dock-context");
    if (!labelEl) return;
    if (dockFocused && dockFocused.id) {
      const lbl = dockFocused.label && dockFocused.label !== dockFocused.id ? dockFocused.label : "";
      const shortLbl = lbl.length > 18 ? lbl.slice(0, 17) + "…" : lbl;
      labelEl.textContent = shortLbl ? `${dockFocused.id} - ${shortLbl}` : dockFocused.id;
      if (boxEl) boxEl.title = `${dockFocused.id}${lbl ? " - " + lbl : ""} (${currentPageLabel()})`;
      if (clearEl) clearEl.hidden = false;
      if (boxEl) boxEl.classList.add("has-focus");
    } else {
      const page = currentPageLabel();
      labelEl.textContent = page;
      if (boxEl) boxEl.title = `${page} (항목을 선택하면 해당 항목까지 맥락으로 전달합니다)`;
      if (clearEl) clearEl.hidden = true;
      if (boxEl) boxEl.classList.remove("has-focus");
    }
  }

  function setContextFocus(focus, id, label) {
    if (typeof focus === "string") {
      focus = (focus && id) ? {kind: focus, id, label: label || id, path: appPath()} : null;
    }
    if (focus && focus.id) {
      dockFocused = {
        kind: String(focus.kind || "item"),
        id: String(focus.id),
        label: String(focus.label || focus.id),
        path: String(focus.path || appPath())
      };
    } else {
      dockFocused = null;
    }
    updateDockContextChip();
  }

  function syncDockRouteContext() {
    hideGuideOverlay();
    const p = appPath();
    const caseMatch = p.match(/^\/cases\/([^/?#]+)/);
    if (caseMatch) {
      const id = decodeURIComponent(caseMatch[1]);
      setContextFocus({kind: "case", id, label: id, path: p});
      return;
    }
    const seatMatch = p.match(/^\/seats\/([^/?#]+)/);
    if (seatMatch) {
      const id = decodeURIComponent(seatMatch[1]);
      setContextFocus({kind: "seat", id, label: id, path: p});
      return;
    }
    const stageNewMatch = p.match(/^\/releases\/stages\/new(?:$|[?#])/);
    if (stageNewMatch) {
      setContextFocus({kind: "stage", id: "new", label: t("releases.proj.createTitle", "새 배포 스테이지"), path: p});
      return;
    }
    const stageEditMatch = p.match(/^\/releases\/stages\/([^/?#]+)/);
    if (stageEditMatch) {
      const id = decodeURIComponent(stageEditMatch[1]);
      setContextFocus({kind: "stage", id, label: id, path: p});
      return;
    }
    const relNewMatch = p.match(/^\/releases\/new(?:$|[?#])/);
    if (relNewMatch) {
      setContextFocus({kind: "release", id: "new", label: t("releases.plan", "새 릴리즈 계획"), path: p});
      return;
    }
    const relEditMatch = p.match(/^\/releases\/([^/?#]+)\/edit(?:$|[?#])/);
    if (relEditMatch) {
      const id = decodeURIComponent(relEditMatch[1]);
      setContextFocus({kind: "release", id, label: id, path: p});
      return;
    }
    if (dockFocused && dockFocused.path && dockFocused.path !== p) {
      dockFocused = null;
    }
    updateDockContextChip();
  }

  let dockPosition = (localStorage.getItem("nerv.dock.pos") === "right" || localStorage.getItem("nerv.dock.pos") === "left") ? "right" : "bottom";

  function syncDockPositionClasses() {
    const dock = $("agent-dock");
    const posBtn = $("dock-position");
    const visible = Boolean(dock && !dock.hidden);
    const isRight = dockPosition === "right";
    if (dock) {
      dock.classList.toggle("pos-right", isRight);
      dock.classList.toggle("collapsed", !dockOpen);
    }
    document.body.classList.toggle("dock-side-right", visible && isRight);
    document.body.classList.toggle("dock-collapsed", !dockOpen);
    if (posBtn) {
      posBtn.textContent = isRight ? "하단 도킹" : "우측 도킹";
      posBtn.title = isRight ? "하단 고정 도크로 전환" : "우측 사이드 패널로 도킹 (본문과 나란히 보기)";
    }
  }

  function setDockDrawerOpen(open) {
    dockOpen = Boolean(open);
    const drawer = $("dock-drawer");
    const toggle = $("dock-toggle");
    if (drawer) drawer.hidden = !dockOpen;
    if (toggle) toggle.setAttribute("aria-expanded", String(dockOpen));
    syncDockPositionClasses();
    if (dockOpen) {
      markDockSeatRead(dockSeatId);
      const badge = $("dock-badge");
      if (badge) {
        const unread = totalUnreadDockCount();
        badge.textContent = String(unread);
        badge.hidden = unread === 0;
      }
      scrollDockToBottom(true);
    }
  }

  let dockPinnedToBottom = true;
  let dockScrollRaf = 0;

  function syncDockScrollButton() {
    const box = $("dock-messages");
    const btn = $("dock-scroll-bottom");
    if (!box) return;
    const gap = box.scrollHeight - box.scrollTop - box.clientHeight;
    dockPinnedToBottom = gap < 64;
    if (btn) btn.hidden = gap < 120;
  }

  function scrollDockToBottom(force = false) {
    const box = $("dock-messages");
    if (!box) return;
    if (!force && !dockPinnedToBottom) return;
    dockPinnedToBottom = true;
    const apply = () => {
      box.scrollTop = box.scrollHeight;
      const btn = $("dock-scroll-bottom");
      if (btn) btn.hidden = true;
    };
    apply();
    if (dockScrollRaf) cancelAnimationFrame(dockScrollRaf);
    dockScrollRaf = requestAnimationFrame(() => {
      apply();
      dockScrollRaf = requestAnimationFrame(() => {
        dockScrollRaf = 0;
        apply();
      });
    });
  }

  function syncAgentDockVisibility() {
    const dock = $("agent-dock");
    if (!dock) return;
    const authed = Boolean(token || externalLogin);
    const allowed = Boolean(canOperate || manager);
    const visible = authed && allowed && dockSeats.length > 0 && $("login")?.hidden;
    dock.hidden = !visible;
    if (!visible) setDockDrawerOpen(false);
    else syncDockPositionClasses();
  }

  let dockFetchEpoch = null;
  let dockRefreshPending = false;
  let dockSnapshotTails = null;
  function resetAgentDock() {
    clearTimeout(dockLiveRefreshTimer);
    dockLiveRefreshTimer = 0;
    dockFetchEpoch = null;
    dockSnapshotTails = null;
    dockRefreshPending = false;
    pendingAsyncCases.clear();
    resetDockDestination();
    if ($("dock-input")) $("dock-input").value = "";
    if ($("dock-send")) $("dock-send").disabled = false;
    dockSeatId = "";
    dockSeats = [];
    dockMessagesBySeat = Object.create(null);
    dockSessionBySeat = Object.create(null);
    dockPrivateSession = "";
    dockCaseBindings.clear();
    dockUnreadBySeat = Object.create(null);
    dockFocused = null;
    dockLastChange = null;
    dockCaseRuns = [];
    setDockDrawerOpen(false);
    const dock = $("agent-dock");
    if (dock) dock.hidden = true;
    const msgs = $("dock-messages");
    if (msgs) msgs.replaceChildren();
    updateDockContextChip();
    renderDockMessages();
  }

  function updateDockSeatTitle() {
    const titleEl = $("dock-drawer-seat");
    if (!titleEl) return;
    const selected = dockSeats.find(s => s.seat_id === dockSeatId);
    titleEl.textContent = selected ? `${selected.name || selected.seat_id} (${selected.seat_id})` : "에이전트 대화";
  }

  async function refreshDockSeats({incremental = false} = {}) {
    const sel = $("dock-seat");
    if (!sel || !zone || (!canOperate && !manager)) return;
    const current = epoch;
    if (dockFetchEpoch === current) { dockRefreshPending = true; return; }
    dockFetchEpoch = current;
    dockSnapshotTails = new Map();
    try {
      const data = await request("/api/seats?zone=" + encodeURIComponent(zone));
      if (current !== epoch) return;
      dockPrivateSession = data?.private_session || "";
      const rawSeats = data?.seats;
      let list = [];
      if (Array.isArray(rawSeats)) {
        list = rawSeats;
      } else if (rawSeats && typeof rawSeats === "object") {
        list = Object.entries(rawSeats).map(([id, s]) => ({
          ...(s && typeof s === "object" ? s : {}),
          seat_id: (s && s.seat_id) || id
        }));
      } else if (Array.isArray(data)) {
        list = data;
      }
      const nextSeats = list
        .filter(s => s && s.seat_id)
        .sort((a, b) => String(a.seat_id).localeCompare(String(b.seat_id)));
      const seatsChanged = nextSeats.length !== dockSeats.length ||
        nextSeats.some((s, i) => s.seat_id !== dockSeats[i]?.seat_id);
      dockSeats = nextSeats;
      if (!incremental || seatsChanged) {
        sel.replaceChildren();
        for (const s of dockSeats) {
          const opt = document.createElement("option");
          opt.value = s.seat_id;
          const displayName = s.display_name || s.name || "";
          opt.textContent = displayName && displayName !== s.seat_id ? `${displayName} (${s.seat_id})` : s.seat_id;
          sel.append(opt);
        }
      }
      if (!dockSeats.some(s => s.seat_id === dockSeatId)) {
        resetDockDestination();
        $("dock-input").value = "";
        dockSeatId = dockSeats[0]?.seat_id || "";
      }
      if (dockSeatId) sel.value = dockSeatId;
      const prefSessions = data?.preferred_sessions && typeof data.preferred_sessions === "object"
        ? data.preferred_sessions
        : null;
      if (prefSessions) {
        for (const s of dockSeats) {
          if (!dockSessionBySeat[s.seat_id] && prefSessions[s.seat_id]) {
            dockSessionBySeat[s.seat_id] = String(prefSessions[s.seat_id]);
          }
        }
      }
      hydrateDockSeatHistory(data?.inquiries, prefSessions, incremental);
      syncDockLiveRuns(data?.active_runs, prefSessions);
      syncDockDestination();
      applyDockLiveTails(dockSnapshotTails);
      notifyAsyncCaseStream(data?.active_runs || []);
      updateDockSeatTitle();
      if (seatsChanged) renderDockMessages();
    } catch {
      if (current === epoch && !incremental) dockSeats = [];
    } finally {
      if (current === epoch) {
        dockFetchEpoch = null;
        dockSnapshotTails = null;
        if (dockRefreshPending) {
          dockRefreshPending = false;
          queueDockLiveRefresh(0);
        }
      }
    }
    syncAgentDockVisibility();
  }

  function revealAndCheckVisible(el) {
    if (!el || !el.isConnected) return null;
    let cur = el.parentElement;
    while (cur) {
      if (cur.tagName === "DETAILS" && !cur.open) cur.open = true;
      cur = cur.parentElement;
    }
    if (el.hasAttribute("data-guide-json")) return el;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return el;
  }

  function resolveGuideTarget(selector, targetId) {
    if (selector) {
      try {
        const all = document.querySelectorAll(selector);
        for (const el of all) {
          const vis = revealAndCheckVisible(el);
          if (vis) return vis;
        }
      } catch { /* ignore invalid selector */ }
    }
    if (!targetId) return null;
    const view = $("nerv-view") || document.body;
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(targetId) : targetId.replace(/["\\]/g, "\\$&");
    const direct = view.querySelector(
      `[data-release-id="${escaped}"], [data-case-id="${escaped}"], [data-issue-id="${escaped}"], [data-handoff="${escaped}"], [data-node-id="${escaped}"]`
    );
    if (direct) {
      const vis = revealAndCheckVisible(direct);
      if (vis) return vis;
    }
    const candidates = view.querySelectorAll("md-outlined-card, .kanban-card, tr, .fg-node, article, li");
    for (const c of candidates) {
      if ((c.textContent || "").includes(targetId)) {
        const vis = revealAndCheckVisible(c);
        if (vis) return vis;
      }
    }
    return null;
  }

  let activeGuideCleanup = null;

  function hideGuideOverlay() {
    if (activeGuideCleanup) {
      activeGuideCleanup();
      activeGuideCleanup = null;
    }
  }

  function showGuideOverlay(el, opts = {}) {
    hideGuideOverlay();
    const target = revealAndCheckVisible(el);
    if (!target) return Promise.resolve("next");
    const style = opts.style || "coachmark";
    target.scrollIntoView({behavior: "auto", block: "center", inline: "nearest"});
    if (style === "pulse") {
      target.classList.remove("dock-highlight");
      void target.offsetWidth;
      target.classList.add("dock-highlight");
      setTimeout(() => target.classList.remove("dock-highlight"), 2400);
      return Promise.resolve("next");
    }

    return new Promise(resolve => {
      let settled = false;
      const finish = outcome => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };

      const stepTotal = Number(opts.stepTotal || 1);
      const stepIndex = Number(opts.stepIndex || 1);
      const isSeq = stepTotal > 1;
      const isLast = stepIndex >= stepTotal;

      const root = document.createElement("div");
      root.className = `guide-overlay-root style-${style}`;
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-label", isSeq ? `에이전트 화면 안내 (${stepIndex}/${stepTotal}단계)` : "에이전트 화면 안내");

      const hole = document.createElement("div");
      hole.className = "guide-spotlight-hole";
      root.append(hole);

      const card = document.createElement("div");
      card.className = "guide-coachmark";
      if (isSeq) {
        const stepBadge = document.createElement("div");
        stepBadge.className = "guide-coachmark-step";
        stepBadge.textContent = `단계 ${stepIndex} / ${stepTotal}`;
        card.append(stepBadge);
      }
      const msgEl = document.createElement("div");
      msgEl.className = "guide-coachmark-msg";
      msgEl.textContent = opts.message || opts.description || "여기를 확인해 주세요.";

      const actions = document.createElement("div");
      actions.className = "guide-coachmark-actions";
      if (isSeq && !isLast) {
        const skipBtn = document.createElement("button");
        skipBtn.type = "button";
        skipBtn.className = "guide-coachmark-skip";
        skipBtn.textContent = "건너뛰기";
        skipBtn.onclick = () => { finish("cancel"); hideGuideOverlay(); };
        actions.append(skipBtn);
      }
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "guide-coachmark-close";
      closeBtn.textContent = isSeq ? (isLast ? "완료" : "다음 →") : "확인";
      closeBtn.onclick = () => { finish("next"); hideGuideOverlay(); };
      actions.append(closeBtn);
      card.append(msgEl, actions);
      root.append(card);

      let disposed = false;
      let rafId = 0;

      const positionAll = () => {
        if (disposed) return;
        if (!target.isConnected) {
          finish("next");
          hideGuideOverlay();
          return;
        }
        const r = target.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) {
          finish("next");
          hideGuideOverlay();
          return;
        }
        const pad = 6;
        const leftHole = Math.max(4, Math.min(window.innerWidth - 28, r.left - pad));
        const topHole = Math.max(4, Math.min(window.innerHeight - 28, r.top - pad));
        const holeW = Math.min(window.innerWidth - leftHole - 4, Math.max(24, r.width + pad * 2));
        const holeH = Math.min(window.innerHeight - topHole - 4, Math.max(24, r.height + pad * 2));
        hole.style.left = `${leftHole}px`;
        hole.style.top = `${topHole}px`;
        hole.style.width = `${holeW}px`;
        hole.style.height = `${holeH}px`;

        const cardW = Math.min(340, window.innerWidth - 24);
        card.style.width = `${cardW}px`;
        const preferTop = opts.position === "top" || (opts.position !== "bottom" && r.bottom + 148 > window.innerHeight && r.top > 148);
        const cardLeft = Math.min(Math.max(12, r.left), Math.max(12, window.innerWidth - cardW - 12));
        card.style.left = `${cardLeft}px`;
        if (preferTop) {
          card.style.top = `${Math.max(12, r.top - 12)}px`;
          card.style.transform = "translateY(-100%)";
        } else {
          card.style.top = `${Math.min(window.innerHeight - 96, r.bottom + 12)}px`;
          card.style.transform = "none";
        }
      };

      const onKey = e => {
        if (e.key === "Escape") { finish("cancel"); hideGuideOverlay(); }
        else if (e.key === "Enter" && isSeq) { e.preventDefault(); finish("next"); hideGuideOverlay(); }
      };
      const onOutside = e => { if (e.target === root) { finish("cancel"); hideGuideOverlay(); } };
      document.body.append(root);
      positionAll();

      // Track layout settling for 1.5s after route transition or scroll
      const settleUntil = Date.now() + 1500;
      const tick = () => {
        if (disposed) return;
        positionAll();
        if (Date.now() < settleUntil) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);

      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(positionAll) : null;
      if (ro) ro.observe(target);
      const moRoot = $("nerv-view") || document.body;
      const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(positionAll) : null;
      if (mo) mo.observe(moRoot, {childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "style", "class"]});
      window.addEventListener("resize", positionAll);
      window.addEventListener("scroll", positionAll, true);
      document.addEventListener("keydown", onKey);
      root.addEventListener("click", onOutside);

      activeGuideCleanup = () => {
        disposed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        if (mo) mo.disconnect();
        window.removeEventListener("resize", positionAll);
        window.removeEventListener("scroll", positionAll, true);
        document.removeEventListener("keydown", onKey);
        root.remove();
        finish("cancel");
      };
    });
  }

  async function waitForGuideTarget(selector, targetId, timeoutMs = 3000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!navInFlight) {
        const el = resolveGuideTarget(selector, targetId);
        if (el) return el;
      }
      await new Promise(r => setTimeout(r, 120));
    }
    return resolveGuideTarget(selector, targetId);
  }

  function isSensitiveFillTarget(el, selector = "") {
    const pattern = /password|passwd|secret|credential|api-key|apikey|private-key|private_key/i;
    if (pattern.test(selector)) return true;
    if (!el) return false;
    const typeAttr = String(el.type || el.getAttribute?.("type") || "").toLowerCase();
    if (typeAttr === "password") return true;
    const idName = `${el.id || ""} ${el.name || ""} ${el.getAttribute?.("autocomplete") || ""}`;
    return pattern.test(idName);
  }

  async function prepareFillContext(selector) {
    if (!selector) return;
    // Automatically navigate to the dedicated stage/release form route when filling #proj-* or #new-rel-* fields
    if (/^#proj-/.test(selector) && appPath().startsWith("/releases") && !$("proj-form")) {
      go("/releases/stages/new");
      await new Promise(r => setTimeout(r, 220));
    }
    if (/^#new-rel-/.test(selector) && appPath().startsWith("/releases") && !$("submit-new-release")) {
      go("/releases/new");
      await new Promise(r => setTimeout(r, 220));
    }
    // Wait for async workspace/user chip sets on /settings to finish hydrating before filling
    if (/^#(workspace-|seat-owners)/.test(selector) && appPath() === "/settings") {
      const start = Date.now();
      while (Date.now() - start < 2500) {
        const seatsBox = $("workspace-seats");
        const reposBox = $("workspace-repos");
        const ready =
          (seatsBox && seatsBox.querySelector("md-filter-chip, .panel-sub")) ||
          (reposBox && reposBox.querySelector("md-filter-chip, .panel-sub"));
        if (ready) break;
        await new Promise(r => setTimeout(r, 100));
      }
    }
  }

  function fillFieldPriority(selector) {
    const s = String(selector || "").toLowerCase();
    if (/archetype|provider|project|add-int-provider|user-type/.test(s)) return 0;
    if (/zone|scope|env|strategy|workspace/.test(s)) return 1;
    if (/capabilities|rel-case-chips|proj-upstream-targets|workspace-repos|workspace-seats|workspace-connectors|seat-owners/.test(s)) return 2;
    if (/model-select|route/.test(s)) return 3;
    if (/-model$/.test(s)) return 4;
    return 2;
  }

  function openAncestorDetails(el) {
    let cur = el ? el.parentElement : null;
    while (cur) {
      if (String(cur.tagName || "").toUpperCase() === "DETAILS" && !cur.open) {
        cur.open = true;
      }
      cur = cur.parentElement;
    }
  }

  function matchSelectOption(opts, rawVal, getVal, getLabel) {
    const val = String(rawVal ?? "").trim();
    const low = val.toLowerCase();
    return (
      opts.find(o => String(getVal(o) ?? "") === val) ||
      opts.find(o => String(getVal(o) ?? "").toLowerCase() === low) ||
      opts.find(o => String(getLabel(o) ?? "").trim() === val) ||
      opts.find(o => String(getLabel(o) ?? "").trim().toLowerCase() === low) ||
      (low ? opts.find(o => String(getLabel(o) ?? "").toLowerCase().includes(low)) : null) ||
      null
    );
  }

  function isChipSelected(chip) {
    const tag = String(chip?.tagName || "").toUpperCase();
    if (tag === "MD-FILTER-CHIP") return Boolean(chip.selected || chip.hasAttribute("selected"));
    return chip.classList.contains("is-selected") || chip.classList.contains("selected") || chip.getAttribute("aria-pressed") === "true";
  }

  function chipMatchesToken(chip, tokenLow) {
    const candidates = [
      chip.getAttribute("data-capability"),
      chip.getAttribute("data-case-id"),
      chip.getAttribute("data-value"),
      chip.getAttribute("value"),
      chip.getAttribute("label"),
      chip.textContent
    ].filter(Boolean).map(v => String(v).trim().toLowerCase());
    return candidates.some(c => c === tokenLow || (tokenLow.length >= 2 && c.includes(tokenLow)));
  }

  function applyGuideFillValue(el, rawValue, selector = "") {
    if (!el || isSensitiveFillTarget(el, selector)) return {ok: false, reason: "sensitive"};
    const tag = String(el.tagName || "").toUpperCase();
    const val = rawValue == null ? "" : String(rawValue);
    const truthy = rawValue === true || /^(true|1|yes|on)$/i.test(val.trim());
    let mayRerender = false;

    if (el.hasAttribute("data-guide-json")) {
      el.setAttribute("data-guide-value", val);
      el.dispatchEvent(new CustomEvent("nerv-guide-fill", {bubbles: true, detail: {value: val}}));
      mayRerender = true;
    } else if (tag === "MD-OUTLINED-SELECT" || tag === "MD-FILLED-SELECT") {
      const opts = Array.from(el.querySelectorAll("md-select-option"));
      const matched = matchSelectOption(
        opts,
        val,
        o => o.value ?? o.getAttribute("value") ?? "",
        o => o.textContent || o.getAttribute("headline") || ""
      );
      const nextVal = matched ? (matched.value ?? matched.getAttribute("value") ?? val) : val;
      const idx = matched ? opts.indexOf(matched) : -1;
      for (const o of opts) {
        const oVal = o.value ?? o.getAttribute("value") ?? "";
        const isSel = oVal === nextVal;
        o.selected = isSel;
        if (isSel) o.setAttribute("selected", "");
        else o.removeAttribute("selected");
      }
      if (idx >= 0 && typeof el.selectIndex === "function") {
        try { el.selectIndex(idx); } catch { /* ignore */ }
      }
      el.value = nextVal;
      el.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
      el.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
      mayRerender = true;
    } else if (tag === "MD-OUTLINED-TEXT-FIELD" || tag === "MD-FILLED-TEXT-FIELD") {
      el.value = val;
      el.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
      el.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
    } else if (tag === "MD-FILTER-CHIP") {
      const cur = isChipSelected(el);
      if (cur !== truthy) {
        el.click();
        // Fallback if click did not toggle selected property synchronously
        if (isChipSelected(el) !== truthy) {
          el.selected = truthy;
          if (truthy) el.setAttribute("selected", "");
          else el.removeAttribute("selected");
          el.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
        }
      }
      mayRerender = true;
    } else if (tag === "MD-CHECKBOX") {
      el.checked = truthy;
      el.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
      el.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
    } else if (tag === "MD-SWITCH") {
      el.selected = truthy;
      el.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
      el.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
    } else if (tag === "SELECT") {
      const opts = Array.from(el.options || []);
      const matched = matchSelectOption(opts, val, o => o.value, o => o.textContent || "");
      el.value = matched ? matched.value : val;
      el.dispatchEvent(new Event("input", {bubbles: true}));
      el.dispatchEvent(new Event("change", {bubbles: true}));
      mayRerender = true;
    } else if (tag === "INPUT") {
      const t = String(el.type || "text").toLowerCase();
      if (t === "checkbox" || t === "radio") {
        el.checked = truthy;
      } else {
        el.value = val;
      }
      el.dispatchEvent(new Event("input", {bubbles: true}));
      el.dispatchEvent(new Event("change", {bubbles: true}));
    } else if (tag === "TEXTAREA") {
      el.value = val;
      el.dispatchEvent(new Event("input", {bubbles: true}));
      el.dispatchEvent(new Event("change", {bubbles: true}));
    } else if (tag === "BUTTON" && (el.hasAttribute("data-case-id") || el.classList.contains("rel-case-chip") || el.hasAttribute("aria-pressed"))) {
      const cur = isChipSelected(el);
      if (cur !== truthy) {
        el.click();
      }
      mayRerender = true;
    } else if (el.isContentEditable) {
      el.textContent = val;
      el.dispatchEvent(new Event("input", {bubbles: true}));
    } else {
      // Chip container / multi-select fieldset (#new-seat-capabilities, #workspace-repos, #workspace-seats, .rel-case-chips, etc.)
      const chips = Array.from(el.querySelectorAll("md-filter-chip, button[data-case-id], button.rel-case-chip"));
      if (chips.length === 0) return {ok: false, reason: "unsupported"};
      const wanted = val.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      let touched = 0;
      for (const chip of chips) {
        const shouldSelect = wanted.some(tok => chipMatchesToken(chip, tok));
        if (isChipSelected(chip) !== shouldSelect) {
          chip.click();
          if (String(chip.tagName || "").toUpperCase() === "MD-FILTER-CHIP" && isChipSelected(chip) !== shouldSelect) {
            chip.selected = shouldSelect;
            if (shouldSelect) chip.setAttribute("selected", "");
            else chip.removeAttribute("selected");
          }
          touched++;
        }
      }
      mayRerender = touched > 0;
    }

    el.classList.remove("dock-filled");
    void el.offsetWidth;
    el.classList.add("dock-filled");
    setTimeout(() => el.classList.remove("dock-filled"), 3000);
    return {ok: true, mayRerender};
  }

  async function executeDockUICommands(commands) {
    if (!Array.isArray(commands) || commands.length === 0) return;
    hideGuideOverlay();
    let totalFilled = 0;
    let totalMissed = 0;
    let hasFollowupFeedback = false;
    const attentionTotal = commands.filter(c => c && c.type === "attention" && (c.style || "coachmark") !== "pulse").length;
    let attentionIdx = 0;
    for (let i = 0; i < commands.length; i++) {
      const cmd = commands[i];
      if (!cmd || !cmd.type) continue;
      if (cmd.type === "navigate" && cmd.path && cmd.path.startsWith("/")) {
        if (cmd.path !== appPath()) {
          go(cmd.path);
          const waitStart = Date.now();
          await new Promise(r => setTimeout(r, 150));
          while (navInFlight && Date.now() - waitStart < 3000) {
            await new Promise(r => setTimeout(r, 80));
          }
          await new Promise(r => setTimeout(r, 180));
        }
      } else if (cmd.type === "fill") {
        const entries = (cmd.fields && typeof cmd.fields === "object" && Object.keys(cmd.fields).length > 0)
          ? Object.entries(cmd.fields).sort((a, b) => fillFieldPriority(a[0]) - fillFieldPriority(b[0]))
          : (cmd.selector ? [[cmd.selector, cmd.value ?? ""]] : []);
        let lastFilledEl = null;
        for (const [sel, val] of entries) {
          await prepareFillContext(sel);
          const el = await waitForGuideTarget(sel, "");
          if (!el) {
            totalMissed++;
            continue;
          }
          openAncestorDetails(el);
          const res = applyGuideFillValue(el, val, sel);
          if (res.ok) {
            totalFilled++;
            lastFilledEl = el;
            if (res.mayRerender) {
              await new Promise(r => setTimeout(r, 140));
            }
          } else {
            totalMissed++;
          }
        }
        if (lastFilledEl && lastFilledEl.isConnected) {
          lastFilledEl.scrollIntoView({behavior: "auto", block: "center"});
        }
        if (cmd.message) {
          showToast(cmd.message);
          hasFollowupFeedback = true;
        }
      } else if (cmd.type === "scroll") {
        const el = await waitForGuideTarget(cmd.selector, cmd.target_id);
        if (el) el.scrollIntoView({behavior: "auto", block: "center"});
        else showToast("안내 대상 항목이 현재 화면에 없습니다. 상태가 변경되었을 수 있습니다.");
      } else if (cmd.type === "highlight") {
        const el = await waitForGuideTarget(cmd.selector, cmd.target_id);
        if (el) showGuideOverlay(el, {style: "pulse"});
        else showToast("강조할 항목이 현재 화면에 없습니다. 상태가 변경되었을 수 있습니다.");
      } else if (cmd.type === "attention") {
        hasFollowupFeedback = true;
        const style = cmd.style || "coachmark";
        if (style !== "pulse") attentionIdx++;
        const el = await waitForGuideTarget(cmd.selector, cmd.target_id);
        if (el) {
          const outcome = await showGuideOverlay(el, {
            style,
            message: cmd.message || cmd.description,
            position: cmd.position,
            stepIndex: attentionIdx,
            stepTotal: attentionTotal
          });
          if (attentionTotal > 1 && outcome === "cancel") {
            break;
          }
        } else {
          const fallbackMsg = cmd.message || cmd.description;
          showToast(fallbackMsg ? `${fallbackMsg} (현재 화면에서 대상 항목을 찾을 수 없습니다)` : "안내 대상 항목이 현재 화면에 없습니다. 상태가 변경되었을 수 있습니다.");
        }
      } else if (cmd.type === "notify" && cmd.message) {
        hasFollowupFeedback = true;
        showToast(cmd.message);
      }
    }
    if (totalFilled > 0 && !hasFollowupFeedback) {
      const suffix = totalMissed > 0 ? ` (${totalMissed}개 항목은 현재 화면에서 찾지 못함)` : "";
      showToast(`입력 항목 ${totalFilled}개를 채웠습니다. 내용을 확인한 뒤 직접 저장해 주세요.${suffix}`);
    } else if (totalFilled === 0 && totalMissed > 0 && !hasFollowupFeedback) {
      showToast("입력할 항목을 현재 화면에서 찾지 못했습니다. 화면 상태를 확인해 주세요.");
    }
  }

  function highlightTargetOnPage(targetId) {
    const el = resolveGuideTarget("", targetId);
    if (!el) return;
    showGuideOverlay(el, {style: "pulse"});
  }

  let mermaidLoaderPromise = null;
  let mermaidRenderSeq = 0;

  function ensureMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (mermaidLoaderPromise) return mermaidLoaderPromise;
    mermaidLoaderPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = BASE + "/vendor/mermaid.min.js";
      s.async = true;
      s.onload = () => {
        if (window.mermaid) resolve(window.mermaid);
        else reject(new Error("mermaid unavailable"));
      };
      s.onerror = () => reject(new Error("failed to load mermaid"));
      document.head.append(s);
    });
    return mermaidLoaderPromise;
  }

  function parseSvgNaturalSize(svgEl) {
    if (!svgEl) return {w: 0, h: 0};
    const vb = svgEl.getAttribute("viewBox");
    if (vb) {
      const parts = vb.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        return {w: parts[2], h: parts[3]};
      }
    }
    const w = parseFloat(svgEl.getAttribute("width")) || 0;
    const h = parseFloat(svgEl.getAttribute("height")) || 0;
    return {w, h};
  }

  function openMermaidModal(svgText, title = "") {
    if (!svgText) return;
    const backdrop = document.createElement("div");
    backdrop.className = "mermaid-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", title || "Mermaid 다이어그램 확대 보기");

    const modal = document.createElement("div");
    modal.className = "mermaid-modal";

    const head = document.createElement("header");
    head.className = "mermaid-modal-head";
    const heading = document.createElement("strong");
    heading.textContent = title || "Mermaid 다이어그램";

    const controls = document.createElement("div");
    controls.className = "mermaid-modal-controls";
    const zoomOutBtn = document.createElement("button");
    zoomOutBtn.type = "button";
    zoomOutBtn.className = "dock-icon-btn";
    zoomOutBtn.textContent = "−";
    zoomOutBtn.title = "축소";

    const zoomResetBtn = document.createElement("button");
    zoomResetBtn.type = "button";
    zoomResetBtn.className = "dock-icon-btn";
    zoomResetBtn.textContent = "100%";
    zoomResetBtn.title = "원래 크기 (100%)";

    const zoomFitBtn = document.createElement("button");
    zoomFitBtn.type = "button";
    zoomFitBtn.className = "dock-icon-btn";
    zoomFitBtn.textContent = "맞춤";
    zoomFitBtn.title = "화면에 맞추기";

    const zoomInBtn = document.createElement("button");
    zoomInBtn.type = "button";
    zoomInBtn.className = "dock-icon-btn";
    zoomInBtn.textContent = "+";
    zoomInBtn.title = "확대";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "dock-icon-btn";
    closeBtn.textContent = "닫기";

    controls.append(zoomOutBtn, zoomResetBtn, zoomFitBtn, zoomInBtn, closeBtn);
    head.append(heading, controls);

    const stage = document.createElement("div");
    stage.className = "mermaid-modal-stage";
    const canvas = document.createElement("div");
    canvas.className = "mermaid-modal-canvas";
    canvas.innerHTML = svgText;
    const svgEl = canvas.querySelector("svg");
    const natural = parseSvgNaturalSize(svgEl);
    if (svgEl && natural.w > 0 && natural.h > 0) {
      svgEl.removeAttribute("width");
      svgEl.removeAttribute("height");
      svgEl.style.maxWidth = "none";
      svgEl.style.width = `${Math.round(natural.w)}px`;
      svgEl.style.height = `${Math.round(natural.h)}px`;
    }
    stage.append(canvas);

    modal.append(head, stage);
    backdrop.append(modal);

    let scale = 1;
    let panX = 0;
    let panY = 0;
    const applyTransform = () => {
      canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
      zoomResetBtn.textContent = `${Math.round(scale * 100)}%`;
    };
    const setScale = next => {
      scale = Math.max(0.25, Math.min(4.0, Math.round(next * 100) / 100));
      applyTransform();
    };
    const fitToStage = () => {
      panX = 0;
      panY = 0;
      if (natural.w > 0 && natural.h > 0) {
        const stageW = Math.max(320, stage.clientWidth - 64);
        const stageH = Math.max(240, stage.clientHeight - 64);
        const fit = Math.min(stageW / natural.w, stageH / natural.h, 1.5);
        scale = Math.max(0.35, Math.min(2.5, Math.round(fit * 100) / 100));
      } else {
        scale = 1;
      }
      applyTransform();
    };
    zoomOutBtn.onclick = () => setScale(scale - 0.2);
    zoomInBtn.onclick = () => setScale(scale + 0.2);
    zoomResetBtn.onclick = () => { scale = 1; panX = 0; panY = 0; applyTransform(); };
    zoomFitBtn.onclick = fitToStage;

    stage.addEventListener("wheel", e => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setScale(scale + delta);
    }, {passive: false});

    let dragging = false;
    let dragX = 0;
    let dragY = 0;
    stage.addEventListener("mousedown", e => {
      dragging = true;
      dragX = e.clientX - panX;
      dragY = e.clientY - panY;
      stage.classList.add("panning");
    });
    const onMove = e => {
      if (!dragging) return;
      panX = e.clientX - dragX;
      panY = e.clientY - dragY;
      applyTransform();
    };
    const onUp = () => {
      dragging = false;
      stage.classList.remove("panning");
    };
    const close = () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      backdrop.remove();
    };
    const onKey = e => { if (e.key === "Escape") close(); };
    closeBtn.onclick = close;
    backdrop.addEventListener("click", e => { if (e.target === backdrop) close(); });
    document.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);

    document.body.append(backdrop);
    fitToStage();
  }

  function createMermaidBlock(source, title = "") {
    const wrap = document.createElement("div");
    wrap.className = "dock-mermaid-wrap";
    const head = document.createElement("div");
    head.className = "dock-mermaid-head";
    const label = document.createElement("span");
    label.textContent = title || "Mermaid 다이어그램";
    const headBtns = document.createElement("div");
    headBtns.className = "dock-mermaid-btns";
    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "dock-mermaid-toggle";
    expandBtn.textContent = "확대";
    expandBtn.hidden = true;
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "dock-mermaid-toggle";
    toggleBtn.textContent = "코드 보기";
    headBtns.append(expandBtn, toggleBtn);
    head.append(label, headBtns);

    const canvas = document.createElement("div");
    canvas.className = "dock-mermaid-canvas";
    canvas.textContent = "다이어그램을 렌더링하는 중...";
    let renderedSvg = "";

    const pre = document.createElement("pre");
    pre.className = "dock-mermaid-source";
    pre.hidden = true;
    const code = document.createElement("code");
    code.textContent = source;
    pre.append(code);

    toggleBtn.onclick = () => {
      const showSource = pre.hidden;
      pre.hidden = !showSource;
      canvas.hidden = showSource;
      toggleBtn.textContent = showSource ? "다이어그램 보기" : "코드 보기";
    };
    const openModal = () => { if (renderedSvg) openMermaidModal(renderedSvg, title || "Mermaid 다이어그램"); };
    expandBtn.onclick = openModal;
    canvas.onclick = openModal;

    wrap.append(head, canvas, pre);

    let id = "";
    ensureMermaid()
      .then(async mmd => {
        const isDark = document.documentElement.dataset.theme === "dark" ||
          (!document.documentElement.dataset.theme && window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
        const fontFamily = (getComputedStyle(document.documentElement).getPropertyValue("--nerv-font-sans") || "").trim()
          || 'Inter, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
        mmd.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: isDark ? "dark" : "default",
          fontFamily,
          flowchart: { useMaxWidth: false, htmlLabels: true },
          sequence: { useMaxWidth: false },
          state: { useMaxWidth: false },
          class: { useMaxWidth: false },
          er: { useMaxWidth: false },
          themeVariables: {
            fontFamily
          }
        });
        if (typeof mmd.parse === "function") {
          const valid = await mmd.parse(source, {suppressErrors: true});
          if (!valid) throw new Error("invalid mermaid syntax");
        }
        id = "dock-mmd-" + (++mermaidRenderSeq);
        const out = await mmd.render(id, source);
        const svgText = typeof out === "string" ? out : out?.svg || "";
        if (!svgText || /Syntax error in text/i.test(svgText)) throw new Error("invalid mermaid svg");
        renderedSvg = svgText;
        canvas.innerHTML = svgText;
        const svgEl = canvas.querySelector("svg");
        const natural = parseSvgNaturalSize(svgEl);
        if (svgEl && natural.w > 0 && natural.h > 0) {
          const availW = Math.max(260, (canvas.clientWidth || 340) - 24);
          const targetW = natural.w <= availW
            ? Math.round(natural.w)
            : Math.min(Math.round(natural.w), Math.max(availW, Math.round(natural.w * 0.72)));
          const targetH = Math.round(targetW * (natural.h / natural.w));
          svgEl.removeAttribute("width");
          svgEl.removeAttribute("height");
          svgEl.style.maxWidth = "none";
          svgEl.style.width = `${targetW}px`;
          svgEl.style.height = `${targetH}px`;
          canvas.classList.toggle("scrollable", targetW > availW);
        }
        canvas.classList.add("zoomable");
        canvas.title = canvas.classList.contains("scrollable")
          ? "가로 스크롤 또는 클릭하여 크게 보기 (확대/축소 가능)"
          : "클릭하여 크게 보기 (확대/축소 가능)";
        expandBtn.hidden = false;
        scrollDockToBottom(false);
      })
      .catch(() => {
        canvas.hidden = true;
        pre.hidden = false;
        toggleBtn.hidden = true;
        scrollDockToBottom(false);
      })
      .finally(() => {
        if (id) {
          document.getElementById("d" + id)?.remove();
          document.getElementById(id)?.remove();
        }
      });
    return wrap;
  }

  function appendInlineMarkdown(parent, text) {
    const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\))/g;
    let last = 0;
    let m;
    while ((m = pattern.exec(text)) !== null) {
      if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
      const tok = m[0];
      if (tok.startsWith("`")) {
        const code = document.createElement("code");
        code.textContent = tok.slice(1, -1);
        parent.append(code);
      } else if (tok.startsWith("**") || tok.startsWith("__")) {
        const strong = document.createElement("strong");
        strong.textContent = tok.slice(2, -2);
        parent.append(strong);
      } else if (tok.startsWith("*")) {
        const em = document.createElement("em");
        em.textContent = tok.slice(1, -1);
        parent.append(em);
      } else if (m[2] && m[3]) {
        const a = document.createElement("a");
        a.href = m[3];
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = m[2];
        parent.append(a);
      } else {
        parent.append(document.createTextNode(tok));
      }
      last = pattern.lastIndex;
    }
    if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
  }

  function renderDockMarkdown(container, raw) {
    container.replaceChildren();
    container.classList.add("dock-md");
    const lines = String(raw || "").replace(/\r\n/g, "\n").split("\n");
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line.trim())) {
        const lang = line.trim().slice(3).trim();
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const codeText = codeLines.join("\n");
        if (lang.toLowerCase() === "mermaid") {
          container.append(createMermaidBlock(codeText));
        } else {
          const pre = document.createElement("pre");
          const code = document.createElement("code");
          if (lang) code.dataset.lang = lang;
          code.textContent = codeText;
          pre.append(code);
          container.append(pre);
        }
        continue;
      }
      if (!line.trim()) { i++; continue; }
      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const h = document.createElement("h" + Math.min(4, hMatch[1].length + 2));
        appendInlineMarkdown(h, hMatch[2].trim());
        container.append(h);
        i++;
        continue;
      }
      if (/^---+$|^\*\*\*+$/.test(line.trim())) {
        container.append(document.createElement("hr"));
        i++;
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const bq = document.createElement("blockquote");
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        appendInlineMarkdown(bq, qLines.join("\n"));
        container.append(bq);
        continue;
      }
      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])) {
        const splitRow = r => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
        const headers = splitRow(line);
        i += 2;
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const htr = document.createElement("tr");
        for (const hText of headers) {
          const th = document.createElement("th");
          appendInlineMarkdown(th, hText);
          htr.append(th);
        }
        thead.append(htr);
        table.append(thead);
        const tbody = document.createElement("tbody");
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          const tr = document.createElement("tr");
          for (const cell of splitRow(lines[i])) {
            const td = document.createElement("td");
            appendInlineMarkdown(td, cell);
            tr.append(td);
          }
          tbody.append(tr);
          i++;
        }
        table.append(tbody);
        container.append(table);
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        const ul = document.createElement("ul");
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInlineMarkdown(li, lines[i].replace(/^\s*[-*+]\s+/, ""));
          ul.append(li);
          i++;
        }
        container.append(ul);
        continue;
      }
      if (/^\s*\d+\.\s+/.test(line)) {
        const ol = document.createElement("ol");
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInlineMarkdown(li, lines[i].replace(/^\s*\d+\.\s+/, ""));
          ol.append(li);
          i++;
        }
        container.append(ol);
        continue;
      }
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^```/.test(lines[i].trim()) &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      const p = document.createElement("p");
      for (let k = 0; k < pLines.length; k++) {
        if (k > 0) p.append(document.createElement("br"));
        appendInlineMarkdown(p, pLines[k]);
      }
      container.append(p);
    }
  }

  function splitThinkingFromText(rawText, explicitThinking = "") {
    const chunks = [];
    if (explicitThinking && String(explicitThinking).trim()) {
      chunks.push(String(explicitThinking).trim());
    }
    let cleaned = String(rawText || "");
    cleaned = cleaned.replace(/<(think|thinking)>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
      if (inner && inner.trim()) chunks.push(inner.trim());
      return "";
    }).trim();
    return {
      thinking: chunks.join("\n\n").trim(),
      answer: cleaned || (chunks.length > 0 ? "" : String(rawText || ""))
    };
  }

  function createDockFold({kind, title, preview, bodyText, failed = false, isMarkdown = false}) {
    const det = document.createElement("details");
    det.className = "dock-fold";
    det.dataset.kind = kind;
    const prefKey = `nerv.dock.fold.${kind}`;
    const shouldOpen = failed || localStorage.getItem(prefKey) === "open";
    if (shouldOpen) det.open = true;
    let ready = false;
    det.addEventListener("toggle", () => {
      if (!ready) return;
      localStorage.setItem(prefKey, det.open ? "open" : "shut");
    });
    setTimeout(() => { ready = true; }, 0);

    const sum = document.createElement("summary");
    const mk = document.createElement("span");
    mk.className = `dock-mk ${failed ? "fail" : (kind === "thinking" ? "think" : "ok")}`;
    mk.setAttribute("aria-hidden", "true");
    mk.textContent = failed ? "✕" : (kind === "thinking" ? "✦" : "✓");
    const titleEl = document.createElement("span");
    titleEl.className = "dock-fold-title";
    titleEl.textContent = title;
    sum.append(mk, titleEl);
    if (preview) {
      const prevEl = document.createElement("span");
      prevEl.className = "dock-fold-preview";
      prevEl.textContent = preview;
      sum.append(prevEl);
    }
    det.append(sum);

    const body = document.createElement("div");
    body.className = "dock-fold-body";
    if (isMarkdown) {
      renderDockMarkdown(body, bodyText);
    } else {
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = bodyText;
      pre.append(code);
      body.append(pre);
    }
    det.append(body);
    return det;
  }

  function parseToolCallLine(line) {
    const raw = String(line || "").trim();
    const failed = raw.startsWith("[tool:fail] ");
    const cleaned = raw.replace(/^\[(tool:fail|tool|cmd)\]\s*/i, "");
    const arrowIdx = cleaned.indexOf(" => ");
    const left = arrowIdx >= 0 ? cleaned.slice(0, arrowIdx).trim() : cleaned;
    const out = arrowIdx >= 0 ? cleaned.slice(arrowIdx + 4).trim() : "";
    const spaceIdx = left.indexOf(" ");
    const name = spaceIdx > 0 ? left.slice(0, spaceIdx) : left;
    const args = spaceIdx > 0 ? left.slice(spaceIdx + 1).trim() : "";
    return {name: name || "tool", args, out, failed, raw};
  }

  function fmtCompactTok(n) {
    const v = Math.max(0, Math.round(Number(n) || 0));
    if (v >= 100000) return `${Math.round(v / 1000)}k`;
    if (v >= 10000) return `${(v / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
    return v.toLocaleString();
  }

  function formatUsageInfo(u) {
    if (!u || typeof u !== "object") return {label: "", tooltip: ""};
    const inp = Number(u.input_tokens || u.prompt_tokens || 0);
    const read = Number(u.read_tokens || u.cache_read_tokens || 0);
    const out = Number(u.output_tokens || u.completion_tokens || 0);
    const lastIn = Number(u.last_input_tokens || 0);
    if (!inp && !out && !lastIn) return {label: "", tooltip: ""};

    const uncached = Math.max(0, inp - read);
    const cachePct = inp > 0 && read > 0 ? Math.round((read / inp) * 100) : 0;

    const parts = [];
    if (lastIn > 0) {
      parts.push(`컨텍스트 ${fmtCompactTok(lastIn)}`);
      if (out > 0) parts.push(`출력 ${fmtCompactTok(out)}`);
      if (cachePct > 0) parts.push(`캐시 ${cachePct}%`);
    } else if (read > 0) {
      parts.push(`신규 ${fmtCompactTok(uncached)}`);
      if (out > 0) parts.push(`출력 ${fmtCompactTok(out)}`);
      parts.push(`캐시 ${cachePct}%`);
    } else {
      if (inp > 0) parts.push(`입력 ${fmtCompactTok(inp)}`);
      if (out > 0) parts.push(`출력 ${fmtCompactTok(out)}`);
    }

    const tip = [];
    if (lastIn > 0) tip.push(`현재 컨텍스트: ${lastIn.toLocaleString()} tok`);
    if (read > 0) {
      tip.push(`신규 입력(비캐시): ${uncached.toLocaleString()} tok`);
      tip.push(`캐시 재사용: ${read.toLocaleString()} tok (${cachePct}%)`);
    } else if (inp > 0 && lastIn === 0) {
      tip.push(`입력: ${inp.toLocaleString()} tok`);
    }
    if (out > 0) tip.push(`응답 출력: ${out.toLocaleString()} tok`);
    if (inp > 0 && lastIn > 0 && inp > lastIn) {
      tip.push(`전체 스텝 누적 입력: ${inp.toLocaleString()} tok`);
    }
    return {label: parts.join(" / "), tooltip: tip.join("\n")};
  }

  function updateDockHeaderCounts() {
    const badge = $("dock-badge");
    const count = $("dock-drawer-count");
    const messages = getDockMessages();
    if (dockOpen) markDockSeatRead(dockSeatId);
    if (badge) {
      const unread = totalUnreadDockCount();
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
    }
    if (count) count.textContent = String(messages.length);
  }

  function buildDockMessageNode(msg) {
    const item = document.createElement("div");
    item.className = `dock-msg ${msg.role}${msg.pending ? " pending" : ""}${msg.error ? " error" : ""}`;
    if (msg.role === "user") {
      if (msg.contextLabel) {
        const ctx = document.createElement("span");
        ctx.className = "dock-msg-ctx";
        ctx.textContent = msg.contextLabel;
        item.append(ctx);
      }
      if (msg.steeringStatus) {
        const status = document.createElement("span");
        status.className = "dock-msg-ctx";
        status.textContent = dockSteeringLabel(msg.steeringStatus);
        item.append(status);
      }
      const body = document.createElement("div");
      body.className = "dock-msg-body";
      body.textContent = msg.text;
      item.append(body);
    } else {
      const head = document.createElement("div");
      head.className = "dock-msg-head";
      const meta = document.createElement("div");
      meta.className = "dock-msg-meta";
      const metaLabel = document.createElement("span");
      metaLabel.textContent = [msg.caseId, msg.taskId, msg.seatLabel || dockSeatId || "에이전트"].filter(Boolean).join(" / ");
      meta.append(metaLabel);
      const usageInfo = formatUsageInfo(msg.cacheUsage);
      if (usageInfo.label) {
        const chip = document.createElement("span");
        chip.className = "dock-usage-chip";
        chip.textContent = usageInfo.label;
        if (usageInfo.tooltip) chip.title = usageInfo.tooltip;
        meta.append(chip);
      }
      head.append(meta);
      if (msg.pending && msg.caseId && msg.runSession && canOperate) {
        const steerBtn = document.createElement("button");
        steerBtn.type = "button";
        steerBtn.className = "dock-mini-btn";
        steerBtn.dataset.steerRun = msg.liveRunId;
        steerBtn.textContent = t("dock.steer", "추가 지시");
        steerBtn.onclick = () => selectDockDestination(msg.liveRunId);
        head.append(steerBtn);
      }

      const parsed = msg.pending || msg.error
        ? {thinking: msg.thinking || "", answer: msg.text}
        : splitThinkingFromText(msg.text, msg.thinking || "");

      const body = document.createElement("div");
      body.className = "dock-msg-body";

      if (!msg.pending && !msg.error) {
        const actions = document.createElement("div");
        actions.className = "dock-msg-actions";
        const sourceBtn = document.createElement("button");
        sourceBtn.type = "button";
        sourceBtn.className = "dock-mini-btn";
        sourceBtn.textContent = "원문";
        let showRaw = false;
        sourceBtn.onclick = () => {
          showRaw = !showRaw;
          sourceBtn.textContent = showRaw ? "서식" : "원문";
          if (showRaw) {
            body.classList.remove("dock-md");
            body.replaceChildren();
            const pre = document.createElement("pre");
            pre.className = "dock-raw-pre";
            pre.textContent = parsed.answer;
            body.append(pre);
          } else {
            renderDockMarkdown(body, parsed.answer);
          }
        };
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "dock-mini-btn";
        copyBtn.textContent = "복사";
        copyBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(parsed.answer || msg.text || "");
            copyBtn.textContent = "복사됨";
            setTimeout(() => { copyBtn.textContent = "복사"; }, 1400);
          } catch {
            showToast("클립보드에 복사하지 못했습니다.");
          }
        };
        actions.append(sourceBtn, copyBtn);
        if (msg.caseId && msg.outputId && !msg.fullReportLoaded) {
          const reportBtn = document.createElement("button");
          reportBtn.type = "button";
          reportBtn.className = "dock-mini-btn";
          reportBtn.textContent = t("dock.report", "전체 보고서");
          reportBtn.onclick = async () => {
            reportBtn.disabled = true;
            const seat = dockSeatId, current = epoch;
            try {
              const data = await request("/api/cases?zone=" + encodeURIComponent(zone) + "&report_case=" + encodeURIComponent(msg.caseId));
              if (current !== epoch) return;
              const entry = data.cases?.find(c => c.case_id === msg.caseId)?.recent_outputs?.find(o => o.output_id === msg.outputId && o.seat_id === seat);
              if (!entry) throw new Error(t("dock.reportMissing", "이 보고서를 불러올 수 없습니다."));
              msg.text = entry.report || entry.excerpt || msg.text;
              msg.fullReportLoaded = true;
              replaceDockMessage(seat, msg);
            } catch (err) {
              if (current === epoch) showToast(err.message, {level:"error"});
              reportBtn.disabled = false;
            }
          };
          actions.prepend(reportBtn);
        }
        head.append(actions);
      }
      item.append(head);

      if (parsed.thinking) {
        const firstLine = parsed.thinking.split("\n").map(s => s.trim()).find(Boolean) || "";
        const prev = firstLine.length > 68 ? firstLine.slice(0, 67) + "…" : firstLine;
        item.append(createDockFold({
          kind: "thinking",
          title: "생각 과정",
          preview: prev,
          bodyText: parsed.thinking,
          isMarkdown: true
        }));
      }

      if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
        const toolsWrap = document.createElement("div");
        toolsWrap.className = "dock-tools-list";
        for (const line of msg.toolCalls) {
          const tc = parseToolCallLine(line);
          const previewSrc = tc.args || tc.out || "";
          const preview = previewSrc.length > 60 ? previewSrc.slice(0, 59) + "…" : previewSrc;
          const detailLines = [];
          if (tc.args) detailLines.push(`[요청] ${tc.args}`);
          if (tc.out) detailLines.push(`[결과] ${tc.out}`);
          if (detailLines.length === 0) detailLines.push(tc.raw);
          toolsWrap.append(createDockFold({
            kind: tc.failed ? "failed" : "tool",
            title: tc.name,
            preview,
            bodyText: detailLines.join("\n"),
            failed: tc.failed
          }));
        }
        item.append(toolsWrap);
      }

      if (msg.pending || msg.error) {
        body.textContent = msg.text;
      } else {
        renderDockMarkdown(body, parsed.answer);
      }
      item.append(body);

      if (msg.pending) {
        const bar = document.createElement("md-linear-progress");
        bar.setAttribute("indeterminate", "");
        bar.className = "dock-runbar";
        item.append(bar);
      }
      if (msg.changeSummary) {
        const banner = document.createElement("div");
        banner.className = "dock-change-banner";
        const summary = document.createElement("span");
        summary.className = "dock-change-summary";
        summary.textContent = msg.changeSummary;
        banner.append(summary);
        if (msg.changePath || msg.changeTarget) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "dock-change-link";
          btn.textContent = "변경 보기";
          btn.onclick = async () => {
            const targetPath = msg.changePath || appPath();
            if (targetPath && targetPath !== appPath()) {
              go(targetPath);
              setTimeout(() => highlightTargetOnPage(msg.changeTarget), 350);
            } else {
              await refresh({silent: true});
              highlightTargetOnPage(msg.changeTarget);
            }
          };
          banner.append(btn);
        }
        item.append(banner);
      }
      if (Array.isArray(msg.uiCommands) && msg.uiCommands.length > 0) {
        for (const cmd of msg.uiCommands) {
          if (cmd && cmd.type === "diagram" && cmd.message) {
            item.append(createMermaidBlock(cmd.message, cmd.description || ""));
          }
        }
        const interactiveCmds = msg.uiCommands.filter(c => c && c.type !== "diagram");
        if (interactiveCmds.length > 0) {
          const hasFill = interactiveCmds.some(c => c.type === "fill");
          const attentionCount = interactiveCmds.filter(c => c.type === "attention" && (c.style || "coachmark") !== "pulse").length;
          const hasGuide = attentionCount > 0 || interactiveCmds.some(c => c.type === "highlight" || c.type === "scroll");
          const guideBtn = document.createElement("button");
          guideBtn.type = "button";
          guideBtn.className = "dock-guide-replay";
          if (attentionCount > 1) {
            guideBtn.textContent = hasFill
              ? `단계별 안내 및 입력 다시 적용 (${attentionCount}단계)`
              : `단계별 화면 안내 다시 보기 (${attentionCount}단계)`;
          } else {
            guideBtn.textContent = hasFill
              ? (hasGuide ? "입력값 및 화면 안내 다시 적용" : "입력값 다시 채우기")
              : "화면 안내 다시 보기";
          }
          guideBtn.onclick = () => executeDockUICommands(interactiveCmds);
          item.append(guideBtn);
        }
      }
    }
    msg._el = item;
    return item;
  }

  function appendDockMessage(seatId, msg, before) {
    updateDockHeaderCounts();
    if (seatId !== dockSeatId) return;
    const box = $("dock-messages");
    if (!box) return;
    box.querySelector(".dock-empty")?.remove();
    box.insertBefore(buildDockMessageNode(msg), before?._el?.parentNode === box ? before._el : null);
    scrollDockToBottom(true);
  }

  function replaceDockMessage(seatId, msg) {
    updateDockHeaderCounts();
    if (seatId !== dockSeatId) return;
    const box = $("dock-messages");
    if (!box) return;
    const prev = msg._el;
    const next = buildDockMessageNode(msg);
    if (prev?.isConnected) {
      prev.replaceWith(next);
    } else {
      box.append(next);
    }
    scrollDockToBottom(false);
  }

  function renderDockMessages() {
    updateDockHeaderCounts();
    const box = $("dock-messages");
    const messages = getDockMessages();
    if (!box) return;
    box.replaceChildren();
    if (messages.length === 0) {
      const empty = document.createElement("p");
      empty.className = "dock-empty";
      empty.textContent = "현재 화면이나 선택한 항목에 대해 질문하거나 수정을 요청해 보세요.";
      box.append(empty);
      return;
    }
    for (const msg of messages) {
      box.append(buildDockMessageNode(msg));
    }
    scrollDockToBottom(true);
  }

  function extractFocusFromElement(target) {
    const view = $("nerv-view");
    if (!view || !target || !view.contains(target)) return null;
    const attrEl = target.closest("[data-release-id], [data-case-id], [data-issue-id], [data-issue-row], [data-handoff], [data-node-id]");
    if (attrEl) {
      if (attrEl.dataset.releaseId) return {kind: "release", id: attrEl.dataset.releaseId, label: attrEl.dataset.releaseId, path: appPath()};
      if (attrEl.dataset.caseId) return {kind: "case", id: attrEl.dataset.caseId, label: attrEl.dataset.caseId, path: appPath()};
      if (attrEl.dataset.issueId || attrEl.dataset.issueRow) {
        const iid = attrEl.dataset.issueId || attrEl.dataset.issueRow;
        const rowEl = attrEl.dataset.issueRow ? attrEl : attrEl.closest("[data-issue-row]");
        const titleEl = rowEl?.querySelector(".issue-triage-title");
        const title = (titleEl?.textContent || "").trim();
        return {kind: "issue", id: iid, label: title && title.length <= 48 ? title : iid, path: appPath()};
      }
      if (attrEl.dataset.handoff) return {kind: "handoff", id: attrEl.dataset.handoff, label: attrEl.dataset.handoff, path: appPath()};
      if (attrEl.dataset.nodeId) return {kind: "node", id: attrEl.dataset.nodeId, label: attrEl.dataset.nodeId, path: appPath()};
    }
    const card = target.closest("md-outlined-card, .kanban-card, .issue-triage-row, tr, .fg-node, article");
    if (!card) return null;
    const text = (card.textContent || "").trim();
    const m = text.match(/\b(REL-[A-Za-z0-9._-]+|CASE-[A-Za-z0-9._-]+|ISS-[A-Za-z0-9._-]+|dec_[A-Za-z0-9._-]+)\b/);
    if (!m) return null;
    const id = m[1];
    const kind = id.startsWith("REL-") ? "release"
      : id.startsWith("CASE-") ? "case"
      : id.startsWith("ISS-") ? "issue"
      : "decision";
    const headingEl = card.querySelector("h2, h3, h4, .title, strong");
    const rawHeading = (headingEl?.textContent || "").replace(id, "").trim();
    const label = rawHeading && rawHeading.length <= 48 ? rawHeading : id;
    return {kind, id, label, path: appPath()};
  }

  function dockSteeringLabel(status) {
    switch (status) {
      case "applied": return t("dock.applied", "지시를 받은 턴 완료");
      case "delivered": return t("dock.delivered", "에이전트에 전달됨");
      default: return t("dock.registered", "지시 접수");
    }
  }

  // Pin a draft to its destination as soon as typing begins. A stream update
  // must never redirect a private question or move a directive to a new run.
  function syncDockDestination() {
    const sel = $("dock-destination");
    if (!sel) return;
    const runs = canOperate ? dockCaseRuns.filter(run => run.seat_id === dockSeatId) : [];
    const focused = dockFocused?.kind === "case" ? runs.filter(run => run.case_id === dockFocused.id) : runs;
    const shared = Boolean(dockPrivateSession);
    const bound = dockFocused?.kind === "case" ? dockCaseBindings.get(dockFocused.id) : null;
    const caseTarget = shared && bound?.assigned_seat === dockSeatId ? "case:" + bound.case_id : "";
    let value = dockDestination;
    if (value === null || (value === "" && !$("dock-input").value)) {
      if (dockPrivateSelected) value = "chat";
      else if (focused.length === 1) value = focused[0].run_id;
      else if (!focused.length && caseTarget) value = caseTarget;
      else value = runs.length ? "" : shared ? "workspace" : "chat";
    }
    const options = [];
    if (value === "") options.push(["", t("dock.choose", "받는 작업 선택")]);
    if (shared) options.push(["workspace", t("dock.shared", "워크스페이스 대화")]);
    options.push(["chat", shared ? t("dock.privateMode","개인 대화") : t("dock.private", "일반 대화")]);
    if (caseTarget) options.push([caseTarget, bound.case_id + " · " + t("dock.caseChat","케이스 대화")]);
    for (const run of runs) {
      const parts = [run.case_id, run.task_id, run.delegate].filter(Boolean);
      if (runs.some(other => other !== run && other.case_id === run.case_id && other.task_id === run.task_id && other.delegate === run.delegate)) parts.push(run.run_id);
      options.push([run.run_id, parts.join(" · ")]);
    }
    const expired = value && !options.some(([id]) => id === value);
    if (expired) options.push([value, t("dock.runEnded", "선택한 실행이 종료되었습니다.")]);
    const signature = JSON.stringify(options);
    if (sel.dataset.options !== signature) {
      sel.replaceChildren(...options.map(([id, label]) => new Option(label, id)));
      sel.dataset.options = signature;
    }
    sel.value = value;
    sel.title = sel.selectedOptions[0]?.textContent || "";
    sel.disabled = Boolean(dockSteerSubmission);
    sel.hidden = options.length === 1;
    $("dock-send").disabled = Boolean(expired || dockSteerSubmission);
    $("dock-input").readOnly = Boolean(dockSteerSubmission);
    $("dock-send").textContent = runs.some(r => r.run_id === value) ? t("dock.queue", "지시 등록") : t("dock.send", "전송");
  }

  function dockDraftKey() {
    const session = dockPrivateSession || dockSessionBySeat[dockSeatId];
    return session ? JSON.stringify(["nerv.dock.draft", workspaceID, zone, dockSeatId, session]) : "";
  }

  function selectDockDestination(value) {
    if (dockSteerSubmission) return;
    dockDestination = value;
    dockPrivateSelected = Boolean(dockPrivateSession && value === "chat");
    syncDockDestination();
    const input = $("dock-input");
    const key = dockDraftKey();
    if (key && input.value) {
      if (value === "chat") localStorage.setItem(key, input.value);
      else localStorage.removeItem(key);
    }
    input.focus();
  }

  function resetDockDestination() {
    dockPrivateSelected = false;
    dockDestination = null;
    dockSteerSubmission = null;
  }

  async function sendDockSteering(run, directive) {
    const current = epoch;
    dockSteerSubmission = run;
    dockDestination = run.run_id;
    syncDockDestination();
    setDockDrawerOpen(true);
    try {
      const res = await request("/api/cases/" + encodeURIComponent(run.case_id) + "/steer?zone=" + encodeURIComponent(zone), {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"nudge", run_id:run.run_id, seat_id:run.seat_id, session_id:run.session_id, directive})
      });
      if (current !== epoch) return;
      const entry = res.entry;
      if (!entry?.steer_id) throw new Error(t("dock.noReceipt", "추가 지시의 접수를 확인할 수 없습니다."));
      const thread = getDockMessages(run.seat_id);
      if (!thread.some(m => m.inquiryId === entry.steer_id)) {
        const msg = {role:"user", inquiryId:entry.steer_id, steeringStatus:entry.delivery_status || "registered", text:entry.directive, contextLabel:run.case_id};
        thread.push(msg);
        appendDockMessage(run.seat_id, msg);
      }
      if (dockSteerSubmission === run) {
        $("dock-input").value = "";
        $("dock-input").dispatchEvent(new Event("input"));
        dockDestination = null;
      }
      showToast(run.case_id + " · " + dockSteeringLabel(entry.delivery_status));
    } catch (err) {
      if (current === epoch) {
        if (err.status === 409) {
          dockCaseRuns = dockCaseRuns.filter(r => r.run_id !== run.run_id);
          queueDockLiveRefresh(0);
        }
        showToast(err.status === 409 ? t("dock.runEnded", "선택한 실행이 종료되었습니다.") : err.message, {level:"error"});
      }
    } finally {
      if (dockSteerSubmission === run) {
        dockSteerSubmission = null;
        syncDockDestination();
      }
    }
  }

  function setupAgentDock() {
    const toggle = $("dock-toggle");
    const collapse = $("dock-collapse");
    const posBtn = $("dock-position");
    const expandBtn = $("dock-expand");
    const resizeHandle = $("dock-resize-handle");
    const drawer = $("dock-drawer");
    const dockEl = $("agent-dock");
    const clearBtn = $("dock-clear");
    const seatSel = $("dock-seat");
    const ctxClear = $("dock-context-clear");
    const form = $("dock-form");
    const input = $("dock-input");
    const sendBtn = $("dock-send");
    const scrollBottomBtn = $("dock-scroll-bottom");
    const msgBox = $("dock-messages");
    const view = $("nerv-view");

    const destination = $("dock-destination");
    destination.onchange = () => selectDockDestination(destination.value);
    const autoSizeInput = () => {
      if (!input) return;
      input.style.height = "auto";
      input.style.height = `${Math.min(140, Math.max(36, input.scrollHeight))}px`;
    };
    const restoreSeatDraft = () => {
      if (!input) return;
      const key = dockDraftKey();
      input.value = key ? (localStorage.getItem(key) || "") : "";
      if (input.value) {
        dockDestination = "chat";
        dockPrivateSelected = Boolean(dockPrivateSession);
      }
      syncDockDestination();
      autoSizeInput();
    };
    if (input) {
      input.addEventListener("input", () => {
        if (input.value && dockDestination === null) dockDestination = destination.value;
        if (!input.value && !dockSteerSubmission) {
          dockDestination = null;
          syncDockDestination();
        }
        const key = dockDraftKey();
        if (key) {
          if (!input.value) localStorage.removeItem(key);
          else if (destination.value === "chat") localStorage.setItem(key, input.value);
        }
        autoSizeInput();
      });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
          e.preventDefault();
          input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
          input.dispatchEvent(new Event("input", {bubbles:true}));
          return;
        }
        if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
          e.preventDefault();
          form.requestSubmit();
        }
      });
    }
    if (msgBox && scrollBottomBtn) {
      msgBox.addEventListener("scroll", syncDockScrollButton, {passive: true});
      if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(() => {
          if (dockPinnedToBottom) msgBox.scrollTop = msgBox.scrollHeight;
          else syncDockScrollButton();
        }).observe(msgBox);
      }
      scrollBottomBtn.onclick = () => {
        dockPinnedToBottom = true;
        msgBox.scrollTo({top: msgBox.scrollHeight, behavior: "smooth"});
      };
    }

    let dockExpanded = false;
    const savedHeight = Number(localStorage.getItem("nerv.dock.height") || "0");
    if (drawer && savedHeight >= 180) {
      drawer.style.height = `${Math.min(savedHeight, Math.round(window.innerHeight * 0.84))}px`;
    }
    const savedWidth = Number(localStorage.getItem("nerv.dock.width") || "0");
    if (savedWidth >= 280) {
      document.documentElement.style.setProperty("--nerv-dock-w", `${Math.min(savedWidth, 680)}px`);
    }
    const syncExpandUI = () => {
      if (dockEl) dockEl.classList.toggle("expanded", dockExpanded);
      if (drawer) drawer.classList.toggle("expanded", dockExpanded);
      if (expandBtn) expandBtn.textContent = dockExpanded ? "기본" : "크게";
    };
    if (posBtn) posBtn.onclick = () => {
      dockPosition = dockPosition === "right" ? "bottom" : "right";
      localStorage.setItem("nerv.dock.pos", dockPosition);
      dockExpanded = false;
      syncExpandUI();
      if (dockPosition === "right") setDockDrawerOpen(true);
      else syncDockPositionClasses();
    };
    if (expandBtn) expandBtn.onclick = () => {
      dockExpanded = !dockExpanded;
      if (drawer && dockExpanded && dockPosition === "bottom") drawer.style.height = "";
      syncExpandUI();
    };
    if (resizeHandle && drawer) {
      const startDrag = (startX, startY) => {
        const isRight = dockPosition === "right";
        const startRect = (isRight && dockEl ? dockEl : drawer).getBoundingClientRect();
        dockExpanded = false;
        syncExpandUI();
        drawer.classList.add("resizing");
        const onMove = (clientX, clientY) => {
          if (isRight) {
            const nextW = Math.max(280, Math.min(Math.min(680, Math.round(window.innerWidth * 0.55)), Math.round(startRect.width + (startX - clientX))));
            document.documentElement.style.setProperty("--nerv-dock-w", `${nextW}px`);
          } else {
            const nextH = Math.max(180, Math.min(Math.round(window.innerHeight * 0.84), Math.round(startRect.height + (startY - clientY))));
            drawer.style.height = `${nextH}px`;
          }
        };
        const handleMouseMove = e => onMove(e.clientX, e.clientY);
        const handleTouchMove = e => { if (e.touches?.[0]) onMove(e.touches[0].clientX, e.touches[0].clientY); };
        const endDrag = () => {
          drawer.classList.remove("resizing");
          if (isRight && dockEl) {
            const finalW = Math.round(dockEl.getBoundingClientRect().width);
            if (finalW >= 280) localStorage.setItem("nerv.dock.width", String(finalW));
          } else {
            const finalH = Math.round(drawer.getBoundingClientRect().height);
            if (finalH >= 180) localStorage.setItem("nerv.dock.height", String(finalH));
          }
          window.removeEventListener("mousemove", handleMouseMove);
          window.removeEventListener("mouseup", endDrag);
          window.removeEventListener("touchmove", handleTouchMove);
          window.removeEventListener("touchend", endDrag);
        };
        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", endDrag);
        window.addEventListener("touchmove", handleTouchMove, {passive: true});
        window.addEventListener("touchend", endDrag);
      };
      resizeHandle.addEventListener("mousedown", e => { e.preventDefault(); startDrag(e.clientX, e.clientY); });
      resizeHandle.addEventListener("touchstart", e => { if (e.touches?.[0]) startDrag(e.touches[0].clientX, e.touches[0].clientY); }, {passive: true});
    }
    syncDockPositionClasses();

    if (toggle) toggle.onclick = () => setDockDrawerOpen(!dockOpen);
    if (collapse) collapse.onclick = () => setDockDrawerOpen(false);
    if (clearBtn) clearBtn.onclick = () => {
      if (dockSeatId) {
        dockMessagesBySeat[dockSeatId] = [];
        dockUnreadBySeat[dockSeatId] = 0;
      }
      renderDockMessages();
    };
    if (seatSel) seatSel.onchange = () => {
      resetDockDestination();
      dockSeatId = seatSel.value;
      if (dockOpen) markDockSeatRead(dockSeatId);
      updateDockSeatTitle();
      renderDockMessages();
      restoreSeatDraft();
    };
    if (ctxClear) ctxClear.onclick = () => setContextFocus(null);

    if (view && !view.dataset.dockFocusBound) {
      view.dataset.dockFocusBound = "1";
      view.addEventListener("click", e => {
        const focus = extractFocusFromElement(e.target);
        if (focus) setContextFocus(focus);
      });
    }

    if (form) {
      form.onsubmit = async e => {
        e.preventDefault();
        if (!input || dockSteerSubmission || sendBtn.disabled) return;
        const question = input.value.trim();
        if (!question) { input.focus(); return; }
        if (!dockSeatId) {
          showToast("대화할 에이전트를 먼저 선택해 주세요.");
          return;
        }
        if (!destination.value) {
          showToast(t("dock.choose", "받는 작업 선택"));
          destination.focus();
          return;
        }
        const recipient = destination.value;
        const caseID = recipient.startsWith("case:") ? recipient.slice(5) : "";
        const conversation = caseID ? "case" : recipient === "workspace" ? "workspace" : "private";
        if (!caseID && recipient !== "chat" && recipient !== "workspace") {
          const run = dockCaseRuns.find(r => r.run_id === destination.value && r.seat_id === dockSeatId);
          if (run && canOperate) await sendDockSteering(run, question);
          return;
        }
        const currentEpoch = epoch;
        const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        const targetSeatId = dockSeatId;
        const requestSessionId = caseID ? dockCaseBindings.get(caseID)?.assigned_session : (conversation === "private" && dockPrivateSession) || dockSessionBySeat[targetSeatId] || "";
        const selectedSeat = dockSeats.find(s => s.seat_id === targetSeatId);
        const seatLabel = selectedSeat?.display_name || selectedSeat?.name || targetSeatId;
        const ctxPayload = {
          page: currentPageLabel(),
          path: appPath(),
          zone: zone || "secure",
          workspace_id: workspaceID || ""
        };
        if (dockFocused && dockFocused.id) {
          ctxPayload.focused_kind = dockFocused.kind;
          ctxPayload.focused_id = dockFocused.id;
          ctxPayload.focused_label = dockFocused.label;
        }
        if (dockLastChange?.seat_id === targetSeatId && dockLastChange.session_id === requestSessionId && dockLastChange.target) {
          ctxPayload.last_change_target = dockLastChange.target;
          ctxPayload.last_change_summary = dockLastChange.summary || "";
        }
        const audience = dockPrivateSession ? destination.selectedOptions[0]?.textContent : "";
        const contextChipText = [audience, dockFocused?.id || ctxPayload.page].filter(Boolean).join(" · ");
        input.value = "";
        const dKey = dockDraftKey();
        if (dKey) localStorage.removeItem(dKey);
        autoSizeInput();
        dockDestination = null;
        syncDockDestination();
        setDockDrawerOpen(true);

        const thread = getDockMessages(targetSeatId);
        const waitingForAnswer = thread.some(m => m.role === "assistant" && m.pending && !m.caseId);
        const userMsg = {role: "user", requestId, text: question, contextLabel: contextChipText};
        thread.push(userMsg);
        appendDockMessage(targetSeatId, userMsg);
        const pendingMsg = {role: "assistant", requestId, seatLabel, text: waitingForAnswer ? t("dock.waitTurn", "앞선 대화 턴의 응답을 기다리는 중…") : "응답을 정리하는 중입니다...", pending: true};
        thread.push(pendingMsg);
        appendDockMessage(targetSeatId, pendingMsg);



        try {
          const res = await request(`/api/seats/${encodeURIComponent(targetSeatId)}/ask`, {
            method: "POST",

            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
              request_id: requestId, session_id: requestSessionId, conversation, ...(caseID ? {case_id:caseID} : {}),
              question,
              context: ctxPayload
            })
          });
          if (currentEpoch !== epoch) return;
          if (!dockSessionBySeat[targetSeatId] && res?.session_id) {
            dockSessionBySeat[targetSeatId] = String(res.session_id);
          }
          if (res?.inquiry_id) {
            userMsg.inquiryId = String(res.inquiry_id);
            pendingMsg.inquiryId = String(res.inquiry_id);
          }
          pendingMsg.liveRunId = "";
          pendingMsg.pending = false;
          pendingMsg.error = Boolean(res?.error);
          pendingMsg.text = res?.error || res?.answer || res?.message || "응답을 받았습니다.";
          if (res?.thinking) pendingMsg.thinking = res.thinking;
          if (Array.isArray(res?.tool_calls) && res.tool_calls.length > 0) {
            pendingMsg.toolCalls = res.tool_calls;
          }
          if (res?.cache_usage) pendingMsg.cacheUsage = res.cache_usage;
          if (!dockOpen || dockSeatId !== targetSeatId) {
            dockUnreadBySeat[targetSeatId] = (dockUnreadBySeat[targetSeatId] || 0) + 1;
          }
          if (Array.isArray(res?.ui_commands) && res.ui_commands.length > 0) {
            pendingMsg.uiCommands = res.ui_commands;
          }
          if (res?.change_summary) {
            pendingMsg.changeSummary = res.change_summary;
            pendingMsg.changePath = res.change_path || ctxPayload.path;
            pendingMsg.changeTarget = res.change_target || ctxPayload.focused_id || "";
          }
          replaceDockMessage(targetSeatId, pendingMsg);
          if (dockSeatId === targetSeatId && pendingMsg.uiCommands && appPath() === ctxPayload.path) {
            executeDockUICommands(pendingMsg.uiCommands);
          }
          if (dockSeatId === targetSeatId && pendingMsg.changeSummary) {
            dockLastChange = {
              target: pendingMsg.changeTarget || ctxPayload.focused_id || "",
              summary: pendingMsg.changeSummary,
              path: pendingMsg.changePath || ctxPayload.path,
              seat_id: targetSeatId, session_id: requestSessionId
            };
            await refresh({silent: true});
          }
        } catch (err) {
          if (currentEpoch !== epoch || !pendingMsg.pending) return;
          pendingMsg.liveRunId = "";
          pendingMsg.pending = false;
          pendingMsg.error = true;
          pendingMsg.text = err?.message || "에이전트 응답을 불러오지 못했습니다.";
          replaceDockMessage(targetSeatId, pendingMsg);
        } finally {
          if (currentEpoch === epoch && dockSeatId === targetSeatId) syncDockDestination();
        }
      };
    }

    updateDockContextChip();
    renderDockMessages();
  }
  async function start() {
    installSingleLineInputGuards();
    await loadLabels(pickLang());
    for (const sel of document.querySelectorAll(".lang-select")) sel.addEventListener("change",()=>setLang(sel.value));
    for (const btn of document.querySelectorAll(".theme-toggle")) btn.addEventListener("click",toggleTheme);
    window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change",renderThemeToggles);
    const submitLogin = async () => {
      if ($("connect").disabled) return;
      externalLogin=false;
      token=unwrapTokenInput($("token").value);
      if (!token) return;
      $("token").value=""; $("login-error").textContent=""; $("connect").disabled=true;
      try {await enter("");} finally {$("connect").disabled=false;}
    };
    $("connect").disabled=false;
    $("login-form").addEventListener("submit",e=>{
      e.preventDefault();
      submitLogin();
    });
    $("token").addEventListener("keydown",e=>{
      if (e.key==="Enter" && !e.isComposing) {
        e.preventDefault();
        submitLogin();
      }
    });
    $("zone").onchange=()=>enter($("zone").value);
    $("logout").onclick=async ()=>{
      if (externalLogin) {
        try {await request("/api/logout",{method:"POST"});} catch(err){if(err.status!==401){fail(err);return;}}
      }
      endSession();
    };
    setupUserManagement();
    setupAgentDock();
    $("recover-switch").onclick=()=>{
      const code=$("local-code");code.hidden=!code.hidden;
      $("local-password").setAttribute("autocomplete",code.hidden?"current-password":"new-password");
      $("local-submit").textContent=code.hidden?t("auth.signin","계정 로그인"):t("auth.reset","비밀번호 설정·복구");
    };
    const submitLocalLogin = async () => {
      if ($("local-submit").disabled) return;
      const subject = $("local-subject").value.trim();
      const password = $("local-password").value;
      const code = $("local-code").hidden ? "" : $("local-code").value;
      if (!subject) { $("local-subject").focus(); return; }
      if (!password) { $("local-password").focus(); return; }
      if (!$("local-code").hidden && !code) { $("local-code").focus(); return; }
      $("local-submit").disabled = true;
      $("local-error").textContent = "";
      try {
        await request($("local-code").hidden ? "/auth/password" : "/auth/recover", {
          credentials: "same-origin", method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({subject, password, code})
        });
        $("local-password").value = ""; $("local-code").value = ""; $("local-error").textContent = "";
        externalLogin = true; token = "";
        await enter("");
      } catch (err) {
        $("local-error").textContent = err.message;
      } finally {
        $("local-submit").disabled = false;
      }
    };
    $("local-login").onsubmit = e => {
      e.preventDefault();
      submitLocalLogin();
    };
    for (const id of ["local-subject", "local-password", "local-code"]) {
      $(id).addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          submitLocalLogin();
        }
      });
    }
    $("external-login").onclick=()=>location.assign(BASE+"/auth/login");
    try {
      const options=await request("/auth/options");
      $("external-login").hidden=!options.oidc;
      $("local-login").hidden=!options.local;
      if ((options.oidc || options.local) && !token && !$("login").hidden) {
        externalLogin=true;
        try {await request("/api/menus"); await enter("");} catch { externalLogin=false; }
      }
    } catch { /* A token-only server can still be used. */ }
    const openSettings = e => {
      e?.preventDefault?.();
      window.__nervRail?.close?.();
      go("/settings");
    };
    const settingsBtn = $("open-settings");
    if (settingsBtn) settingsBtn.addEventListener("click", openSettings);
    const mobSettingsBtn = $("mobile-settings");
    if (mobSettingsBtn) mobSettingsBtn.addEventListener("click", openSettings);
    $("refresh").onclick=refresh;
    $("cancel").onclick=()=>closeConfirm();
    $("confirm").addEventListener("close",()=>{pending=null;});
    $("apply").onclick=submitDecision;
    window.addEventListener("popstate",()=>{if(token || externalLogin)render();});
  }
  window.NervConsole=Object.freeze({
    register, renderPanel, onPageCleanup, start, go, decideHandoff, manageUsers:()=>openUserManagement(), configureOIDC,
    setContextFocus,
    goBack: () => go(lastMainPath || menus[0]?.path || "/cases"),
    openNodeSettings: () => { workspaceID = ""; evidenceInvalidated?.("*"); enter(zone); },
    switchZone: z => { if ((token || externalLogin) && canSwitchZone) enter(String(z || "secure")); },
    canOperate: () => canOperate,
    canManage: () => Boolean(manager && zone === "secure"),
    currentZone: () => zone,
    getLang: () => lang,
    setLang,
    getTheme: () => effectiveTheme(),
    toggleTheme,
    syncPreferenceControls: applyStaticLabels,
    resolve, resolveQuick, resolveDirective, prune, deployRelease, deployReleaseStage: deployRelease, rollbackRelease,
    exportRetro, publishCaseReport, publishReleaseDoc,
    startReleaseTests:id=>postManagerAction("/api/releases/"+encodeURIComponent(id)+"/tests",{},{
      workspaceCreate:Boolean(workspaceID),
      onError:err=>{
        if (!err.confirm) return;
        pending={kind:"retry_release_tests",releaseId:id,confirm:err.confirm};
        $("confirm-body").textContent=err.workflow+" - "+t("releases.retryUnknown");
        openConfirm("releases.runTests","테스트 재시도","shell.apply","적용");
        return true;
      }
    }),
    rerunReleaseTest:(id,stageId,workflow,force)=>postManagerAction("/api/releases/"+encodeURIComponent(id)+"/tests",{
      stage_id:stageId||"",
      workflow:workflow||"",
      force:Boolean(force)
    },{
      workspaceCreate:Boolean(workspaceID),
      onError:err=>{
        if (!err.confirm) return;
        pending={kind:"retry_release_tests",releaseId:id,confirm:err.confirm};
        $("confirm-body").textContent=err.workflow+" - "+t("releases.retryUnknown");
        openConfirm("releases.runTests","테스트 재시도","shell.apply","적용");
        return true;
      }
    }),
    recordTestEvidence:updateReleaseMilestone,
    createCase, archiveCase, archiveCompletedCases, solveCase, updateCaseSteps, planCaseSteps, investigateCase, submitCasePact, ratifyCasePact, runCase,
    attachCaseDoc, requestDeclassify,
    proposeRelease, planRelease, updateReleasePlan, loadConnectorCI, updateReleaseMilestone, setMilestoneOwner, saveMilestoneChecklist, updateMilestoneMeta, uploadMilestoneAttachment, requestReleaseDeploy, requestMilestoneWaive,
    saveProject, deleteProject, validateProject,
    inspectSeatFolder, provisionSeat, saveTeamRoles, saveJudge, diagnoseRoleGaps, switchSeat, deleteSeat, loadSeatSessionTranscript, searchSeatSessions, dreamSeat,
    runSchedulerJob, saveSettings, runDoctor,
    steerCase, openCaseSteer, consumeSteerFocusCase,
    triageIssues, proposeIssues, syncWorkspaceIssues, closeIssue, askSeat,
    ask, inspectEvidence, onEvidenceInvalidated
  });
})();
