"use strict";

const $ = (id) => document.getElementById(id);
const views = {
  materials: "素材库",
  resource: "素材图集",
  ui: "UI 图集",
  canvas: "摆放画布",
};
const params = new URLSearchParams(location.search);
const state = {
  view: Object.hasOwn(views, params.get("view")) ? params.get("view") : "materials",
  folder: params.get("folder") || "root",
  folders: [],
  materials: [],
  atlases: [],
  alignment: {},
  selected: new Set(),
};

function element(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined) node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

function button(label, action, attrs = {}) {
  const control = element("button", { type: "button", ...attrs }, label);
  control.addEventListener("click", action);
  return control;
}

function link(label, url, attrs = {}) {
  return element("a", { class: "button", href: url, ...attrs }, label);
}

function field(label, control) {
  return element("label", { class: "field" }, element("span", {}, label), control);
}

function report(message = "", error = false) {
  const box = $("dialog").open ? $("dialog-notice") : $("notice");
  box.textContent = message;
  box.dataset.error = String(error);
}

function task(action) {
  return async (...args) => {
    try {
      await action(...args);
    } catch (error) {
      report(error.message, true);
    }
  };
}

async function request(path, body, file) {
  const options = body === undefined && !file ? {} : {
    method: "POST",
    headers: { "X-Artwork-Station": "1", "Content-Type": file ? "application/octet-stream" : "application/json" },
    body: file || JSON.stringify(body),
  };
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "素材站请求失败");
  return data;
}

function previewURL(asset, full = false) {
  return "/api/materials/" + asset.id + "/preview?version=" + asset.version + (full ? "&full=1" : "");
}

function originalURL(asset) {
  return "/api/materials/" + asset.id + "/original?version=" + asset.version;
}

function queryVersion(version) {
  return version ? "&version=" + encodeURIComponent(version) : "";
}

function fileMark(asset) {
  const suffix = asset.filename.match(/\.([^.]{1,8})$/)?.[1]?.toUpperCase();
  return element("span", { class: "file-mark" }, suffix || "FILE");
}

function picture(asset, full = false) {
  const frame = element("span", { class: "card-picture" + (full ? " detail-picture" : "") });
  if (!asset?.width) {
    frame.append(asset ? fileMark(asset) : element("span", { class: "file-mark" }, "ATLAS"));
    return frame;
  }
  const image = element("img", { src: previewURL(asset, full), alt: "", loading: full ? "eager" : "lazy" });
  image.addEventListener("error", () => frame.replaceChildren(fileMark(asset)), { once: true });
  frame.append(image);
  return frame;
}

function humanSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function showDialog(title, ...children) {
  $("dialog-title").textContent = title;
  $("dialog-body").replaceChildren(...children.filter((child) => child != null));
  if (!$("dialog").open) $("dialog").showModal();
  report();
}

$("close-dialog").addEventListener("click", () => $("dialog").close());

function formDialog(title, label, action, submitLabel = "保存") {
  const value = element("input", { type: "text", required: "", maxlength: "180", autofocus: "" });
  const submit = element("button", { class: "primary", type: "submit" }, submitLabel);
  const form = element("form", { class: "form-stack" }, field(label, value), element("div", { class: "actions" }, submit));
  form.addEventListener("submit", task(async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await action(value.value);
    } finally {
      submit.disabled = false;
    }
  }));
  showDialog(title, form);
  value.focus();
}

function folderTrail(folder) {
  const result = [];
  let current = state.folders.find((entry) => entry.id === folder);
  while (current) {
    result.unshift(current);
    current = state.folders.find((entry) => entry.id === current.parent);
  }
  return result;
}

function navigate(view, folder = state.folder) {
  state.view = view;
  state.folder = folder;
  state.selected.clear();
  $("search").value = "";
  report();
  draw();
}

function renderFolders() {
  const nodes = [];
  function appendChildren(parent, depth) {
    for (const folder of state.folders.filter((entry) => entry.parent === parent)) {
      const item = button(folder.name || "全部素材", () => navigate(state.view, folder.id), {
        title: folder.name || "全部素材",
        "aria-current": folder.id === state.folder ? "location" : undefined,
      });
      if (depth) item.style.paddingInlineStart = 11 + Math.min(depth, 4) * 12 + "px";
      nodes.push(item);
      appendChildren(folder.id, depth + 1);
    }
  }
  appendChildren(null, 0);
  $("folders").replaceChildren(...nodes);
  const crumbs = folderTrail(state.folder).map((folder) => (
    button(folder.name || "全部素材", () => navigate(state.view, folder.id))
  ));
  $("breadcrumbs").replaceChildren(...crumbs.flatMap((crumb, index) => (
    index ? [element("span", { "aria-hidden": "true" }, "/"), crumb] : [crumb]
  )));
}

function updateSelection() {
  $("create-atlas").disabled = state.view !== "materials" || state.selected.size === 0;
}

function dataItems() {
  const query = $("search").value.trim().toLowerCase();
  const group = state.view === "ui" || state.view === "resource";
  return (group ? state.atlases : state.materials).filter((item) => (
    item.folder === state.folder && (!group || item.kind === state.view)
    && (!query || [item.name, item.filename || ""].some((text) => text.toLowerCase().includes(query)))
  ));
}

function cardFor(item, group = false) {
  const asset = group ? item.members[0] : item;
  const select = element("input", { type: "checkbox", "aria-label": "选择 " + item.name });
  select.checked = state.selected.has(item.id);
  const detail = group ? item.members.length + " 个成员" : (
    asset.width ? asset.width + " × " + asset.height : humanSize(asset.size)
  );
  const badge = group ? (item.kind === "ui" ? "UI 图集" : "素材图集") : (asset.ui ? "UI" : "");
  const open = button(picture(asset), task(() => group ? viewAtlas(item.id) : viewMaterial(item.id)), { class: "card-open" });
  open.append(element("span", { class: "card-meta" },
    element("span", { class: "card-name", title: item.name }, item.name),
    element("span", { class: "card-detail" }, detail, element("span", { class: "tag" }, badge))));
  const card = element("article", { class: "card", "data-selected": String(select.checked) });
  if (!group && state.view === "materials") card.append(element("label", { class: "select-card" }, select));
  card.append(open);
  select.addEventListener("change", () => {
    if (select.checked) state.selected.add(item.id);
    else state.selected.delete(item.id);
    card.dataset.selected = String(select.checked);
    updateSelection();
  });
  return card;
}

function drawBoard(items) {
  const coordinates = items.map((asset, index) => ({
    x: asset.x ?? 16 + (index % 4) * 164,
    y: asset.y ?? 16 + Math.floor(index / 4) * 165,
  }));
  const board = element("div", { class: "board" });
  board.style.minWidth = Math.max(690, ...coordinates.map(({ x }) => x + 162)) + "px";
  board.style.minHeight = Math.max(440, ...coordinates.map(({ y }) => y + 164)) + "px";
  items.forEach((asset, index) => {
    let point = coordinates[index];
    let down;
    const card = cardFor(asset);
    card.classList.add("placed-card");
    const paint = ({ x, y }) => {
      card.style.left = x + "px";
      card.style.top = y + "px";
    };
    paint(point);
    const handle = button("⠿ 移动", () => {}, {
      class: "drag-handle",
      "aria-label": "移动 " + asset.name + "（方向键调整位置）",
    });
    const limit = (x, y) => ({
      x: Math.max(0, Math.min(board.clientWidth - card.offsetWidth, Math.round(x))),
      y: Math.max(0, Math.min(board.clientHeight - card.offsetHeight, Math.round(y))),
    });
    async function save(next) {
      if (next.x === point.x && next.y === point.y) return;
      try {
        await request("/api/materials/" + asset.id, { position: [next.x, next.y] });
        point = next;
        asset.x = next.x;
        asset.y = next.y;
        paint(next);
        report("已保存画布位置 " + next.x + ", " + next.y);
      } catch (error) {
        paint(point);
        throw error;
      }
    }
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      down = { x: event.clientX, y: event.clientY, point: { ...point } };
      handle.setPointerCapture(event.pointerId);
    });
    const dragPoint = (event) => limit(down.point.x + event.clientX - down.x, down.point.y + event.clientY - down.y);
    handle.addEventListener("pointermove", (event) => { if (down) paint(dragPoint(event)); });
    handle.addEventListener("pointerup", task(async (event) => {
      if (!down) return;
      const next = dragPoint(event);
      down = null;
      await save(next);
    }));
    handle.addEventListener("pointercancel", () => { down = null; paint(point); });
    handle.addEventListener("keydown", task(async (event) => {
      const directions = { ArrowUp: [0, -8], ArrowDown: [0, 8], ArrowLeft: [-8, 0], ArrowRight: [8, 0] };
      if (!directions[event.key]) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      await save(limit(point.x + dx, point.y + dy));
    }));
    card.prepend(handle);
    board.append(card);
  });
  return element("div", { class: "board-scroll" }, board);
}

function updateAlignment() {
  const aligned = state.alignment.status === "aligned";
  $("alignment").dataset.aligned = String(aligned);
  $("alignment").textContent = aligned ? "YoFaAssets 已对齐" : "本地规则";
}

function draw() {
  renderFolders();
  updateSelection();
  updateAlignment();
  for (const control of document.querySelectorAll("[data-view]")) {
    if (control.dataset.view === state.view) control.setAttribute("aria-current", "page");
    else control.removeAttribute("aria-current");
  }
  $("view-title").textContent = views[state.view];
  const params = new URLSearchParams();
  if (state.view !== "materials") params.set("view", state.view);
  if (state.folder !== "root") params.set("folder", state.folder);
  history.replaceState(null, "", location.pathname + (params.size ? "?" + params : ""));
  const items = dataItems();
  $("total").textContent = items.length + " 项";
  const content = $("content");
  if (!items.length) {
    const words = $("search").value.trim() ? ["没有匹配结果", "换一个关键词试试"] : {
      materials: ["拖放素材到这里", "选择文件，或将素材粘贴到当前文件夹"],
      resource: ["暂无素材图集", "在素材库选择文件后组建图集"],
      ui: ["暂无 UI 图集", "先标记 UI 原图，再将它们组成图集"],
      canvas: ["画布上还没有素材", "导入素材后即可在画布中拖动摆放"],
    }[state.view];
    content.replaceChildren(element("div", { class: "empty" }, element("div", {},
      element("strong", {}, words[0]), element("p", {}, words[1]))));
  } else if (state.view === "canvas") {
    content.replaceChildren(drawBoard(items));
  } else {
    const isAtlas = state.view === "resource" || state.view === "ui";
    content.replaceChildren(element("div", { class: "grid" }, ...items.map((item) => cardFor(item, isAtlas))));
  }
}

async function refresh() {
  $("content").setAttribute("aria-busy", "true");
  try {
    Object.assign(state, await request("/api/library"));
    if (!state.folders.some((folder) => folder.id === state.folder)) state.folder = "root";
    draw();
  } finally {
    $("content").setAttribute("aria-busy", "false");
  }
}

async function uploadFiles(files, versionOf = null) {
  if (!files.length) return;
  const folder = state.folder;
  let saved = 0;
  const failures = [];
  for (const file of files) {
    report("正在保存 " + file.name + "（" + (saved + 1) + "/" + files.length + "）");
    const params = new URLSearchParams({
      name: file.name,
      folder,
      upload: crypto.randomUUID().replaceAll("-", ""),
    });
    if (versionOf) {
      params.set("material", versionOf.id);
      params.set("expected", versionOf.current);
    }
    try {
      await request("/api/materials?" + params, undefined, file);
      saved += 1;
    } catch (error) {
      failures.push(file.name + " · " + error.message);
    }
  }
  if (!versionOf && state.view !== "canvas") state.view = "materials";
  await refresh();
  if (versionOf && saved) await viewMaterial(versionOf.id);
  report("已在本地保存 " + saved + " 个文件" + (failures.length ? " · " + failures.join("；") : ""), failures.length > 0);
}

$("upload").addEventListener("click", () => $("file-picker").click());
$("file-picker").addEventListener("change", task(async (event) => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  await uploadFiles(files);
}));
document.querySelectorAll("[data-view]").forEach((control) => {
  control.addEventListener("click", () => navigate(control.dataset.view));
});
$("search").addEventListener("input", draw);
$("new-folder").addEventListener("click", () => {
  formDialog("新建文件夹", "文件夹名称", async (name) => {
    const result = await request("/api/folders", { name, parent: state.folder });
    state.folder = result.id;
    state.selected.clear();
    $("dialog").close();
    await refresh();
    report("文件夹已创建");
  }, "创建");
});
$("create-atlas").addEventListener("click", () => {
  const members = [...state.selected];
  formDialog("组建图集", "图集名称", async (name) => {
    const result = await request("/api/atlases", { name, folder: state.folder, members });
    state.selected.clear();
    state.view = result.kind;
    $("search").value = "";
    $("dialog").close();
    await refresh();
    report("已创建" + views[result.kind]);
  }, "创建");
});

const workspace = $("workspace");
workspace.addEventListener("dragover", (event) => {
  if (event.dataTransfer.types.includes("Files")) {
    event.preventDefault();
    workspace.dataset.dropping = "true";
    event.dataTransfer.dropEffect = "copy";
  }
});
workspace.addEventListener("dragleave", (event) => {
  if (!workspace.contains(event.relatedTarget)) delete workspace.dataset.dropping;
});
workspace.addEventListener("drop", task(async (event) => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  delete workspace.dataset.dropping;
  await uploadFiles(Array.from(event.dataTransfer.files));
}));
document.addEventListener("paste", task(async (event) => {
  if ($("dialog").open || !event.clipboardData.files.length) return;
  event.preventDefault();
  await uploadFiles(Array.from(event.clipboardData.files));
}));

function showPlacement(id, version) {
  const output = element("div", { class: "list" });
  const folder = element("input", { type: "text", placeholder: "例如 export/ui", autofocus: "" });
  const submit = element("button", { type: "submit", class: "primary" }, "放置文件");
  const form = element("form", { class: "form-stack" },
    field("placed/ 内的文件夹", folder),
    element("div", { class: "actions" }, submit), output);
  form.addEventListener("submit", task(async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await request("/api/place", { id, version, folder: folder.value.trim() });
      output.replaceChildren(...result.files.map((file) => element("code", {}, file.path)));
      report("已校验并放置 " + result.files.length + " 个文件");
    } finally {
      submit.disabled = false;
    }
  }));
  showDialog("放置到本地文件夹", form);
  folder.focus();
}

async function viewMaterial(id, version) {
  const asset = await request("/api/materials/" + id + (version ? "?version=" + version : ""));
  const inspection = await request("/api/inspect?id=" + id + queryVersion(asset.version));
  const folderInput = element("select", { "aria-label": "移动到文件夹" }, ...state.folders.map((folder) => (
    element("option", { value: folder.id }, folderTrail(folder.id).map((entry) => entry.name || "全部素材").join(" / "))
  )));
  folderInput.value = asset.folder;
  const marked = element("input", { type: "checkbox", "aria-label": "标记为 UI 原图", disabled: asset.width ? undefined : "" });
  marked.checked = Boolean(asset.ui);
  const versionInput = element("select", { "aria-label": "原文件版本" }, ...asset.versions.map((item, index) => (
    element("option", { value: item.id }, "V" + (asset.versions.length - index) + " · " + item.filename)
  )));
  versionInput.value = asset.version;
  versionInput.addEventListener("change", task(() => viewMaterial(id, versionInput.value)));
  const rename = element("input", { type: "text", value: asset.name, required: "", maxlength: "180" });
  const submit = element("button", { type: "submit" }, "保存分类");
  const form = element("form", { class: "form-stack" }, field("名称", rename), field("文件夹", folderInput),
    element("label", { class: "check-row" }, marked, "标记为 UI 原图"),
    element("div", { class: "actions" }, submit));
  form.addEventListener("submit", task(async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const update = { name: rename.value, folder: folderInput.value };
      if (!marked.disabled) update.ui = marked.checked;
      await request("/api/materials/" + id, update);
      await refresh();
      report("分类已保存");
    } finally {
      submit.disabled = false;
    }
  }));

  const newVersion = element("input", { type: "file", hidden: "" });
  newVersion.addEventListener("change", task(async () => {
    if (newVersion.files.length) await uploadFiles(Array.from(newVersion.files), asset);
  }));
  const history = inspection.splits.filter((split) => split.members.some((member) => member.version === asset.version));
  const actions = element("div", { class: "actions" },
    link("下载原文件", originalURL(asset)), button("添加版本", () => newVersion.click()),
    button("放置文件", () => showPlacement(id, asset.version)));
  if (asset.width) actions.append(button("拆分图片", task(() => splitEditor(id, asset.version))));
  showDialog(asset.name, element("div", { class: "detail-layout" }, picture(asset, true),
    element("div", { class: "dialog-pane" }, field("原文件版本", versionInput), form,
      element("p", { class: "muted" }, humanSize(asset.size), asset.width ? " · " + asset.width + " × " + asset.height : ""),
      element("code", { title: asset.sha256 }, asset.sha256.slice(0, 16)),
      newVersion)), actions, historyList(history));
}

async function viewAtlas(id) {
  const atlas = await request("/api/inspect?id=" + id);
  const actions = element("div", { class: "actions" },
    button("拆分图集", task(() => splitEditor(id)), { disabled: atlas.members.some((asset) => asset.width) ? undefined : "" }),
    button("放置原文件", () => showPlacement(id)),
    link("拆分 Skill ↗", atlas.kind === "ui" ? "/guide/ui-collection-split" : "/guide/asset-atlas-split",
      { target: "_blank", rel: "noopener" }),
    button("解散图集", () => {
      const confirm = button("确认解散", task(async () => {
        await request("/api/atlases/" + id, { dissolve: true });
        $("dialog").close();
        await refresh();
        report("图集已解散，成员原文件仍在素材库");
      }), { class: "primary" });
      showDialog("解散图集", element("div", { class: "actions" }, confirm));
    }));
  const originals = atlas.members.map((asset) => element("div", { class: "list-row" },
    element("span", {}, asset.filename),
    button("查看成员", task(() => viewMaterial(asset.id, asset.version)))));
  showDialog(atlas.name, actions, element("div", { class: "list" }, ...originals),
    element("code", {}, atlas.id), historyList(atlas.splits));
}

function historyList(splits) {
  if (!splits.length) return null;
  return element("section", {}, element("h3", {}, "拆分记录"), element("div", { class: "list" },
    ...splits.map((result) => element("div", { class: "list-row" },
      element("span", {}, result.created, " · " + result.members.length + " 张原图"),
      button("查看产物", () => showResult(result))))));
}

function showResult(result) {
  const base = "/api/split-files/" + result.id + "/";
  const blocks = result.members.map((member) => {
    const downloads = element("div", { class: "download-row" },
      ...member.layers.map((layer) => link(layer.name + " PNG", base + layer.file + "?download=1")));
    if (member.psd) downloads.prepend(link("下载分层 PSD", base + member.psd));
    return element("section", {},
      element("h3", {}, member.filename),
      element("p", { class: "muted" }, member.canvas.join(" × ") + " · " + member.layers.length + " 层 · "
        + (member.matchesSource ? "合成与原图一致" : "局部拆分，合成与原图有差异")), downloads);
  });
  const pending = result.pending.length ? " · " + result.pending.length + " 个成员未拆分" : "";
  showDialog("拆分产物", element("div", { class: "actions" }, link("下载清单", base + "manifest.json"),
    element("span", { class: "muted" }, result.members.length + " 张已拆分" + pending)), ...blocks);
}

function gridFor(item, columns, rows) {
  const cells = [];
  for (let y = 0; y < rows; y += 1) {
    const top = Math.floor(y * item.height / rows);
    for (let x = 0; x < columns; x += 1) {
      const left = Math.floor(x * item.width / columns);
      const right = Math.floor((x + 1) * item.width / columns);
      const bottom = Math.floor((y + 1) * item.height / rows);
      cells.push({ name: (y + 1) + "-" + (x + 1), bounds: [left, top, right - left, bottom - top] });
    }
  }
  return cells;
}

async function splitEditor(id, version) {
  const scope = await request("/api/inspect?id=" + id + queryVersion(version));
  const members = scope.members.filter((asset) => asset.width);
  if (!members.length) throw new Error("这个范围没有可拆分的图片");
  const plans = new Map(members.map((item) => [item.id, {
    item, enabled: true, parts: [], grid: [Math.min(2, item.width), Math.min(2, item.height)],
  }]));
  let active = plans.get(members[0].id);
  const memberPicker = element("select", { "aria-label": "要编辑的原图" }, ...members.map((item) => (
    element("option", { value: item.id }, item.filename)
  )));
  const include = element("input", { type: "checkbox" });
  const columns = element("input", { type: "number", min: "1", max: "32", required: "" });
  const rows = element("input", { type: "number", min: "1", max: "32", required: "" });
  const list = element("div", { class: "list parts-list" });
  const stage = element("div", { class: "crop-stage checker", "aria-label": "原图拆分选区" });
  const overlays = element("div");
  let start;
  function rectangle(part) {
    const { width, height } = active.item;
    const [x, y, w, h] = part.bounds;
    const box = element("span", { class: "region" }, part.name);
    Object.assign(box.style, {
      left: x / width * 100 + "%", top: y / height * 100 + "%",
      width: w / width * 100 + "%", height: h / height * 100 + "%",
    });
    return box;
  }
  function drawRegions(draft = null) {
    const parts = active.grid ? gridFor(active.item, ...active.grid) : active.parts;
    overlays.replaceChildren(...[...parts, ...(draft ? [draft] : [])].map(rectangle));
  }
  function drawEditor() {
    const item = active.item;
    include.checked = active.enabled;
    columns.value = active.grid?.[0] || Math.min(2, item.width);
    rows.value = active.grid?.[1] || Math.min(2, item.height);
    stage.style.aspectRatio = item.width + " / " + item.height;
    stage.style.maxWidth = item.width / item.height * 52 + "dvh";
    stage.replaceChildren(element("img", { src: previewURL(item, true), alt: item.filename }), overlays);
    drawParts();
  }
  function drawParts() {
    drawRegions();
    list.replaceChildren(...active.parts.map((part, index) => {
      const name = element("input", { type: "text", value: part.name, "aria-label": "图层 " + (index + 1) + " 名称" });
      name.addEventListener("input", () => { part.name = name.value; drawRegions(); });
      return element("div", { class: "list-row" }, name, button("移除", () => {
        active.parts.splice(index, 1);
        drawParts();
      }, { "aria-label": "移除 " + part.name }));
    }));
  }
  function cursor(event) {
    const rect = stage.getBoundingClientRect();
    const unit = (value) => Math.min(1, Math.max(0, value));
    return [
      Math.round(unit((event.clientX - rect.left) / rect.width) * active.item.width),
      Math.round(unit((event.clientY - rect.top) / rect.height) * active.item.height),
    ];
  }
  function selection(event) {
    const [x, y] = cursor(event);
    return [Math.min(x, start[0]), Math.min(y, start[1]), Math.abs(x - start[0]), Math.abs(y - start[1])];
  }
  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    start = cursor(event);
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointermove", (event) => {
    if (start) drawRegions({ name: "", bounds: selection(event) });
  });
  stage.addEventListener("pointerup", (event) => {
    if (!start) return;
    const bounds = selection(event);
    start = null;
    if (bounds[2] && bounds[3]) {
      active.grid = null;
      const names = new Set(active.parts.map((part) => part.name));
      let next = active.parts.length + 1;
      while (names.has("图层 " + next)) next += 1;
      active.parts.push({ name: "图层 " + next, bounds });
    }
    drawParts();
  });
  stage.addEventListener("pointercancel", () => { start = null; drawRegions(); });
  memberPicker.addEventListener("change", () => { active = plans.get(memberPicker.value); drawEditor(); });
  include.addEventListener("change", () => { active.enabled = include.checked; });
  const grid = button("应用网格", task(() => {
    const c = Number(columns.value);
    const r = Number(rows.value);
    if (!Number.isInteger(c) || !Number.isInteger(r) || c < 1 || r < 1 || c > Math.min(32, active.item.width)
      || r > Math.min(32, active.item.height) || c * r > 256) throw new Error("网格超出图片或拆分数量上限");
    active.grid = [c, r];
    active.parts = [];
    drawParts();
    report();
  }));
  const submit = button("保存拆分", task(async () => {
    const members = [...plans.values()].filter((plan) => plan.enabled).map((plan) => ({
      id: plan.item.id, version: plan.item.version, sha256: plan.item.sha256,
      ...(plan.grid ? { grid: plan.grid } : { parts: plan.parts }),
    }));
    if (!members.length || members.some((member) => member.parts?.length === 0)) {
      throw new Error("请选择至少一张原图并为所选原图设置拆分区域");
    }
    submit.disabled = true;
    try {
      report("正在保存拆分产物…");
      const result = await request("/api/split", { id, version, plan: { members } });
      showResult(result);
    } finally {
      submit.disabled = false;
    }
  }), { class: "primary" });
  const controls = element("div", { class: "dialog-pane" }, field("原图", memberPicker),
    element("label", { class: "check-row" }, include, "包含此原图"),
    element("div", { class: "short-fields" }, field("列", columns), field("行", rows)), grid, list);
  const guidance = element("p", { class: "muted" }, "拖动画出自定义区域，或为规则图集应用网格。");
  showDialog(scope.kind === "ui" ? "拆分 UI 图集" : "拆分素材",
    element("div", { class: "split-layout" }, element("div", { class: "dialog-pane" }, stage, guidance), controls),
    element("div", { class: "actions" }, submit, link("拆分 Skill ↗",
      scope.kind === "ui" ? "/guide/ui-split" : "/guide/asset-atlas-split", { target: "_blank", rel: "noopener" })));
  drawEditor();
}

$("alignment").addEventListener("click", task(async () => {
  const { alignment } = await request("/api/library");
  state.alignment = alignment;
  updateAlignment();
  const status = alignment.status === "aligned" ? "已读取当前 YoFaAssets 规则" : "正在使用项目内置规则";
  const details = alignment.changedGuidance?.length
    ? "上游有 " + alignment.changedGuidance.length + " 份流程文档更新，详见素材管理 Skill。"
    : "单个图集最多 " + alignment.atlasMemberLimit + " 个成员。";
  showDialog("YoFaAssets 对齐", element("p", {}, status), element("p", { class: "muted" }, details),
    alignment.sourceError ? element("p", { class: "muted" }, alignment.sourceError) : null,
    link("查看素材管理 Skill ↗", "/guide/assets-management", { target: "_blank", rel: "noopener" }));
}));

document.addEventListener("visibilitychange", task(async () => {
  if (!document.hidden && !$("dialog").open) await refresh();
}));
task(refresh)();
