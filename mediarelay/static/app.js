import {destinationSettings, deviceSettings, transferSettings} from "./preferences.js";
import {networkPanel} from "./network-panel.js";
import {hardwareView} from "./hardware.js";

const auth = document.querySelector("#auth");
const authContent = document.querySelector("#auth-content");
const workspace = document.querySelector("#workspace");
const feedback = document.querySelector("#feedback");
const authFeedback = document.querySelector("#auth-feedback");
const view = document.querySelector("#view");
const nav = document.querySelector("#nav");
const logout = document.querySelector("#logout");
let access = sessionStorage.getItem("mediarelayAccess") || "";
let active = "Resumen";
let readDestinations = [];
let explorer = null;
const ui = {node, panel, toolbar, form, field, checkField, selectField, action, entries, entry, metrics, feedback};
const managementTabs = ["Estado", "Red", "Destinos y reglas", "Transferencias", "Dispositivo"];
const changeLabels = {
  "config.update": "Ajustes del dispositivo", "network.join": "Guardar Wi-Fi", "network.select": "Cambiar de Wi-Fi",
  "network.scan": "Buscar redes", "network.policy": "Activación del punto de acceso",
  "hotspot.update": "Acceso al punto de acceso", "job.action": "Control del envío"
};
const outcomeLabels = {applied: "Aplicado", sent: "Entregado al gestor Wi-Fi", rejected: "La Pi rechazó el cambio",
  conflict: "En conflicto con un cambio posterior", unavailable: "Gestión local no disponible", expired: "Caducado"};

function node(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}

async function api(path, method = "GET", data, authenticated = true) {
  const headers = {};
  if (authenticated && access) headers.Authorization = "Bearer " + access;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/v1/" + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data)
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || "Error " + response.status);
  }
  return response;
}
async function data(...args) {
  return (await api(...args)).json();
}
function action(label, run, primary = false) {
  const button = node("button", label, primary ? "primary" : "");
  button.type = "button";
  button.addEventListener("click", async () => {
    button.disabled = true;
    feedback.textContent = "";
    try {
      await run();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  return button;
}
function panel(title, ...children) {
  const section = node("section", undefined, "panel");
  section.append(node("h2", title), ...children);
  return section;
}
function field(name, label, type, value = "") {
  const item = node("label", label);
  const input = node(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.name = name;
  input.value = value;
  item.append(input);
  return item;
}
function form(fields, label, submit, message = feedback) {
  const result = node("form");
  const button = node("button", label, "primary");
  button.type = "submit";
  const controls = node("div", undefined, "form-actions");
  controls.append(button);
  result.append(...fields, controls);
  result.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    button.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(result)));
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  return result;
}
function entries(items, render, empty) {
  const listing = node("div");
  if (!items.length) listing.append(node("p", empty, "empty"));
  for (const item of items) listing.append(render(item));
  return listing;
}
function entry(title, subtitle, actions = []) {
  const row = node("div", undefined, "entry row");
  const label = node("div");
  label.append(node("strong", title), node("small", subtitle));
  const buttons = node("div", undefined, "actions");
  buttons.append(...actions);
  row.append(label);
  if (actions.length) row.append(buttons);
  return row;
}
function toolbar(...buttons) {
  const group = node("div", undefined, "actions");
  group.append(...buttons);
  return group;
}

function heading(title, description) {
  const group = node("div", undefined, "auth-heading");
  group.append(node("h1", title), node("p", description));
  return group;
}

function metrics(values) {
  const grid = node("div", undefined, "grid");
  for (const [label, value] of values) {
    const box = node("div", undefined, "metric");
    box.append(node("small", label), node("strong", value));
    grid.append(box);
  }
  return grid;
}
function showSession(value) {
  access = value;
  if (value) sessionStorage.setItem("mediarelayAccess", value);
  else sessionStorage.removeItem("mediarelayAccess");
  auth.hidden = !!value;
  workspace.hidden = !value;
  logout.hidden = !value;
}
async function signIn(values, register = false) {
  const value = (await data(register ? "register" : "login", "POST", values, false)).token;
  access = value;
  await data("devices");
  showSession(value);
  await render();
}
async function loginView() {
  const credentials = () => [
    field("email", "Correo electrónico", "email"), field("password", "Contraseña", "password")
  ];
  authFeedback.textContent = "";
  authContent.replaceChildren(heading("Entra en tu cuenta", "Gestiona tus dispositivos y sigue el envío de tus fotos."),
    form(credentials(), "Entrar", values => signIn(values), authFeedback));
  const info = await data("info", "GET", undefined, false);
  if (info.registration !== "closed" && !auth.hidden) {
    const alternative = node("div", undefined, "auth-alternative");
    alternative.append(action("Crear cuenta", () => {
      const fields = credentials();
      if (info.registration === "invite") fields.push(field("invite", "Invitación", "password"));
      authFeedback.textContent = "";
      authContent.replaceChildren(heading("Crea tu cuenta", "Podrás vincular tus Raspberry Pi desde el panel."),
        form(fields, "Crear cuenta", values => signIn(values, true), authFeedback),
        action("Volver a iniciar sesión", loginView));
    }));
    authContent.append(alternative);
  }
}
function selectField(name, label, options, value) {
  const wrapper = node("label", label);
  const control = node("select");
  control.name = name;
  for (const [optionValue, text] of options) {
    const option = node("option", text);
    option.value = optionValue;
    control.append(option);
  }
  control.value = value;
  wrapper.append(control);
  return wrapper;
}

function checkField(name, label, value) {
  const wrapper = node("label", label, "check-label");
  const input = node("input");
  input.type = "checkbox";
  input.name = name;
  input.value = "1";
  input.checked = value;
  wrapper.prepend(input);
  return wrapper;
}

const hotspotOptions = [["no_internet", "Solo sin acceso a Internet"], ["always", "Siempre encendido"]];

function formatBytes(bytes) {
  return new Intl.NumberFormat("es", { maximumFractionDigits: 1 }).format(bytes / 1073741824) + " GB";
}
async function readView() {
  const selector = node("div", undefined, "actions");
  for (const destination of readDestinations) {
    selector.append(action(destination.id, async () => {
      explorer = {id: destination.id, path: ""};
      await readView();
    }));
  }
  view.replaceChildren(panel("Destinos de lectura", selector));
  if (!explorer) return;
  const {id, path} = explorer;
  const prefix = "read/" + encodeURIComponent(id);
  const items = await data(prefix + "?path=" + encodeURIComponent(path));
  const folder = panel(path || id, entries(items, item => entry(
    item.name, item.folder ? "Carpeta" : (item.size ? item.size + " bytes" : "Archivo"),
    [action(item.folder ? "Abrir" : "Descargar", async () => {
      if (item.folder) {
        explorer = {id, path: item.path};
        await readView();
        return;
      }
      const response = await api(prefix + "/download?path=" + encodeURIComponent(item.path));
      const object = URL.createObjectURL(await response.blob());
      const anchor = node("a");
      anchor.href = object;
      anchor.download = item.name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(object), 10_000);
    })]
  ), "La carpeta está vacía."));
  if (path) folder.prepend(action("Subir un nivel", async () => {
    explorer = {id, path: path.split("/").slice(0, -1).join("/")};
    await readView();
  }));
  view.append(folder);
}

let dashboardTimer = null;

function clearDashboardTimer() {
  clearInterval(dashboardTimer);
  dashboardTimer = null;
}

function watchDevices(container, update) {
  clearDashboardTimer();
  dashboardTimer = setInterval(async () => {
    try {
      const devices = await data("devices");
      if (container.isConnected) update(devices);
    } catch {
      // Preserve the last successful view through a temporary connection loss.
    }
  }, 8_000);
}

function deviceStatus(device) {
  if (device.revoked) return ["Revocada", "offline"];
  if (!device.online) return ["Desconectada", "offline"];
  if (device.reported?.activity?.transferring) return ["Transfiriendo", "transferring"];
  return ["En línea", "online"];
}

function pendingConfiguration(device) {
  const desired = device.desired?.edge?.hotspot_mode;
  return Boolean(device.desired && (device.reported?.revision !== device.revision ||
    (desired && device.reported?.activity?.hotspot_mode !== desired)));
}

function deviceSummary(device) {
  const [label, tone] = deviceStatus(device);
  const indicator = node("span", label, "status-indicator " + tone);
  const snapshot = device.reported;
  const elements = [indicator];
  if (device.conflict) elements.push(node("span", "Conflicto de configuración", "status-indicator attention"));
  else if (pendingConfiguration(device)) elements.push(node("span", "Cambios pendientes", "status-indicator attention"));
  const statuses = node("div", undefined, "device-statuses");
  statuses.append(...elements);
  if (!snapshot) return [statuses, node("p", "A la espera del primer estado.")];
  const activity = snapshot.activity;
  const lastSeen = device.last_seen ? new Date(device.last_seen).toLocaleString() : "";
  const caption = node("p", (device.online ? "Última comunicación " : "Último estado recibido ") + lastSeen, "secondary");
  const facts = metrics([
    ["Cámaras", snapshot.cameras],
    ["En transferencia", activity?.transferring ?? "—"],
    ["En cola", activity?.waiting ?? snapshot.queue],
    ["Fallidas", activity?.failed ?? "—"],
    ["Espacio libre", formatBytes(snapshot.free_bytes)]
  ]);
  if (activity?.storage_total) {
    const disk = node("progress", undefined, "capacity");
    disk.setAttribute("aria-label", "Ocupación del disco");
    disk.max = activity.storage_total;
    disk.value = Math.max(0, activity.storage_total - snapshot.free_bytes);
    facts.append(disk);
  }
  const link = activity?.internet == null ? "" : (activity.internet ? " · Internet disponible" : " · Sin Internet");
  const hotspot = activity?.hotspot_active == null ? "" : (activity.hotspot_active ? " · Hotspot activo" : " · Hotspot apagado");
  return [statuses, caption, facts, node("p", "Edge " + snapshot.version + link + hotspot, "secondary")];
}

async function serverView() {
  if (active === "Explorador") return readView();
  if (active === "Auditoría") {
    const audit = await data("audit");
    view.replaceChildren(panel("Actividad", entries(audit, event => entry(
      event.event, new Date(event.created_at).toLocaleString()
    ), "Todavía no hay actividad.")));
    return;
  }
  const dashboard = node("div");
  function update(devices) {
    const running = devices.filter(device => !device.revoked);
    const cards = node("div", undefined, "device-grid");
    for (const device of devices) {
      cards.append(panel(device.name,
        ...(device.reported?.hardware ? [node("p", device.reported.hardware.model, "secondary")] : []),
        ...deviceSummary(device),
        ...(device.revoked ? [] : [action("Gestionar", () => detail(device))])));
    }
    if (!devices.length) cards.append(panel("Dispositivos", node("p", "Introduce el código de Vinculación de tu Raspberry Pi para empezar.", "empty")));
    dashboard.replaceChildren(metrics([
      ["Dispositivos", running.length], ["En línea", running.filter(item => item.online).length],
      ["Activas", running.filter(item => item.online && item.reported?.activity?.transferring).length]
    ]), cards);
  }
  update(await data("devices"));
  view.replaceChildren(dashboard, panel("Añadir Raspberry Pi", form([
    field("code", "Código temporal de vinculación", "text")
  ], "Vincular dispositivo", async values => {
    await data("pair/approve", "POST", {code: values.code.trim()});
    await render();
  })));
  watchDevices(dashboard, update);
}

async function detail(device) {
  let currentRevision = device.revision;
  const summary = node("div");
  summary.replaceChildren(...deviceSummary(device));
  const equipment = node("div");
  equipment.append(hardwareView(device.reported?.hardware, !device.online));
  const command = name => data("devices/" + device.id + "/commands", "POST", {action: name, id: crypto.randomUUID()});
  const header = panel(device.name, summary, toolbar(
    action("Buscar cámaras", async () => { await command("camera.scan"); feedback.textContent = "Orden en cola."; }),
    action("Reintentar transferencias", async () => { await command("sync.retry"); feedback.textContent = "Orden en cola."; }),
    action("Revocar dispositivo", async () => {
      if (confirm("¿Revocar el acceso de este dispositivo?")) {
        await data("devices/" + device.id, "DELETE");
        await render();
      }
    })));
  const base = device.desired || {};
  const configured = base.edge || {};
  const settings = form([
    checkField("automatic", "Importación automática", base.automatic_import ?? true),
    checkField("ptp", "Importación desde cámaras PTP", configured.enable_ptp ?? true),
    field("interval", "Intervalo de escaneo en segundos", "number", base.poll_seconds ?? 30),
    field("reserve", "Reserva de espacio en MiB", "number", base.min_free_mib ?? 256),
    field("quota", "Cuota del catálogo en MiB (0 = sin cuota)", "number", configured.storage_quota_mib ?? 0),
    selectField("hotspot", "Cuándo activar el hotspot", [["", "Conservar el modo actual"], ...hotspotOptions], configured.hotspot_mode || ""),
    node("p", "Con el modo permanente, esa radio se dedica al hotspot. Usa Ethernet u otra interfaz para tener Internet a la vez.", "secondary")
  ], "Guardar configuración", async values => {
    const policy = {...base,
      automatic_import: values.automatic === "1",
      poll_seconds: Number(values.interval),
      min_free_mib: Number(values.reserve),
      edge: {...configured, enable_ptp: values.ptp === "1", storage_quota_mib: Number(values.quota)}
    };
    if (values.hotspot) policy.edge.hotspot_mode = values.hotspot;
    const result = await data("devices/" + device.id + "/desired", "PUT", {revision: currentRevision, policy});
    currentRevision = result.revision;
    feedback.textContent = "Configuración guardada. Se aplicará cuando el dispositivo esté conectado.";
  });
  const settingsNavigation = node("nav");
  settingsNavigation.setAttribute("aria-label", "Ajustes de la Raspberry Pi");
  const content = node("div", undefined, "stack");
  const changes = node("div");
  let selection = "Estado";
  let latest = null;
  let activeNetwork = null;
  let changeSignature = null;
  const endpoint = "devices/" + device.id + "/management";

  async function load() {
    latest = await data(endpoint);
    const signature = JSON.stringify(latest.changes);
    if (signature !== changeSignature) {
      changeSignature = signature;
      changes.replaceChildren(...(latest.changes.length ?
        [panel("Cambios en la Pi", entries(latest.changes, item => entry(
          changeLabels[item.operation] || "Ajustes", outcomeLabels[item.outcome] || "Pendiente de la Pi"
        ), ""))] : []));
    }
    return latest;
  }

  async function send(operation, values = {}) {
    const response = await data(endpoint, "POST", {operation, values});
    await load();
    return response;
  }

  async function deviceData(path, method = "GET", values) {
    const current = latest?.snapshot;
    if (method === "GET") {
      if (path === "network") {
        if (!current?.network) throw new Error("La Pi aún no ha comunicado el estado de su red.");
        return {...current.network, scan: current.scan};
      }
      if (path === "network/known") return current.known || {networks: []};
      if (path === "network/scan") {
        await send("network.scan");
        return {scheduled: true, ...(current.scan || {})};
      }
    }
    if (path.startsWith("settings?")) {
      return send("config.update", {
        revision: current.revision, configuration: values, apply_existing: path.endsWith("=true")
      });
    }
    if (path.startsWith("jobs/")) {
      return send("job.action", {id: Number(path.split("/")[1]), action: values.action});
    }
    const operations = {"network": "network.join", "network/select": "network.select",
      "network/policy": "network.policy", "network/hotspot": "hotspot.update"};
    if (operations[path]) return send(operations[path], values);
    throw new Error("Ajuste no disponible.");
  }

  function saved(message) {
    feedback.textContent = message;
  }

  async function showTab(tab) {
    selection = tab;
    activeNetwork = null;
    feedback.textContent = "";
    settingsNavigation.replaceChildren();
    for (const name of managementTabs) {
      const control = action(name, () => showTab(name));
      if (name === tab) control.setAttribute("aria-current", "page");
      settingsNavigation.append(control);
    }
    if (tab === "Estado") {
      content.replaceChildren(panel("Hardware", equipment));
      return;
    }
    try {
      await load();
      if (selection !== tab || !content.isConnected) return;
      const snapshot = latest.snapshot;
      if (!snapshot) {
        content.replaceChildren(tab === "Dispositivo" ? panel("Ajustes de importación", settings) :
          panel(tab, node("p", "Espera a que la Pi se conecte con una versión que admita estos ajustes.", "note")));
      } else if (tab === "Red") {
        activeNetwork = await networkPanel(ui, deviceData, {remote: true});
        if (selection === tab) content.replaceChildren(activeNetwork.root);
      } else if (tab === "Destinos y reglas") {
        content.replaceChildren(destinationSettings(ui, deviceData, snapshot.configuration, saved, {remote: true}));
      } else if (tab === "Transferencias") {
        content.replaceChildren(transferSettings(ui, deviceData, snapshot.jobs, saved, {remote: true}));
      } else {
        content.replaceChildren(deviceSettings(ui, deviceData, snapshot.configuration, null, saved, {remote: true}));
      }
    } catch (error) {
      if (selection === tab) content.replaceChildren(panel(tab, node("p", error.message, "note attention")));
    }
  }

  view.replaceChildren(action("Volver a dispositivos", render), header, settingsNavigation, content, changes);
  await showTab(selection);
  await load().catch(() => {});
  watchDevices(summary, async devices => {
    const next = devices.find(item => item.id === device.id);
    if (next) {
      summary.replaceChildren(...deviceSummary(next));
      if (selection === "Estado") equipment.replaceChildren(hardwareView(next.reported?.hardware, !next.online));
      await load().catch(() => {});
      await activeNetwork?.refresh().catch(() => {});
    }
  });
}
async function render() {
  clearDashboardTimer();
  feedback.textContent = "";
  nav.replaceChildren();
  readDestinations = await data("read").catch(() => []);
  document.querySelector("#page-title").textContent = active === "Resumen" ? "Tus dispositivos" : active;
  document.querySelector("#page-description").textContent = active === "Resumen" ? "Consulta tus Raspberry Pi y sus transferencias." : "";
  const tabs = ["Resumen", "Auditoría"];
  if (readDestinations.length) tabs.push("Explorador");
  for (const tab of tabs) {
    const control = action(tab, async () => { active = tab; await render(); });
    if (tab === active) control.setAttribute("aria-current", "page");
    nav.append(control);
  }
  try {
    await serverView();
  } catch (error) {
    view.replaceChildren(node("p", error.message));
  }
}
logout.addEventListener("click", async () => {
  clearDashboardTimer();
  await data("session", "DELETE").catch(() => {});
  showSession("");
  await loginView();
});
document.querySelector("#refresh").addEventListener("click", render);
if (access) {
  showSession(access);
  await render();
} else {
  await loginView().catch(error => { authFeedback.textContent = error.message; });
}
