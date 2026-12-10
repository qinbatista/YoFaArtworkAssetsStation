import { mountBoard } from "/board.js";

const folderCopy = Object.freeze({
    create: '新建文件夹', rename: '重命名文件夹', remove: '删除文件夹', confirm: '确定',
  });

const $ = (id) => document.getElementById(id);
const ROOT_FOLDER = "root";
const LEGACY_FOLDER_PREFIX = "workspace-";
const state = {
  folders: [], materials: [], atlases: [], alignment: {}, selected: new Set(),
  folder: ROOT_FOLDER, filter: "", search: "", camera: {x: 0, y: 0, scale: 1},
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
  const control = element("button", { type: "button", ...attrs, class: ["quiet-button", attrs.class].filter(Boolean).join(" ") }, label);
  control.addEventListener("click", action);
  return control;
}

function link(label, url, attrs = {}) {
  return element("a", { class: "quiet-button", href: url, ...attrs }, label);
}

function field(label, control) {
  return element("label", { class: "field" }, element("span", {}, label), control);
}

function report(message = "", error = false, action = null) {
  const box = $("dialog").open ? $("dialog-notice") : $("imageDialog").open ? $("imageNotice") : $("notice");
  box.hidden = !message;
  box.textContent = message;
  if (action) box.append(action);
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
  closeMenu();
  if ($("imageDialog").open) $("imageDialog").close();
  const dialog = $("dialog");
  dialog.dataset.wide = String(children.some((child) => child?.matches?.(".detail-layout, .split-layout")));
  dialog.dataset.compact = String(children.length === 1 && children[0]?.matches?.(".compact-form"));
  $("dialog-title").textContent = title;
  $("dialog-body").replaceChildren(...children.filter((child) => child != null));
  if (!dialog.open) dialog.showModal();
  report();
}

$("close-dialog").addEventListener("click", () => $("dialog").close());

function formDialog(title, label, action, submitLabel = "保存", initial = "") {
  const value = element("input", { type: "text", required: "", maxlength: "180",
    autofocus: "", autocomplete: "off", "aria-label": label, placeholder: label, value: initial });
  const submit = element("button", { class: "quiet-button primary", type: "submit" }, submitLabel);
  const form = element("form", { class: "compact-form" }, value, submit);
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

function route(folder = state.folder, options = {}) {
  const query = new URLSearchParams();
  if (folder !== ROOT_FOLDER) query.set("folder", folder);
  if (options.board) query.set("board", "1");
  if (options.filter) query.set("view", options.filter);
  return "/ui" + (query.size ? "?" + query : "");
}

function routeLink(node, url) {
  node.href = url;
  node.addEventListener("click", task(async (event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    await navigate(url);
  }));
  return node;
}

async function navigate(url) {
  history.pushState(null, "", url);
  state.selected.clear();
  state.search = "";
  state.camera = { x: 0, y: 0, scale: 1 };
  report();
  await refresh();
}

function materialsIn(folder) {
  return state.materials.filter((asset) => asset.folder === folder);
}

function atlasesIn(folder) {
  return state.atlases.filter((atlas) => atlas.folder === folder);
}

function isVisibleFolder(folder) {
  return !folder.id.startsWith(LEGACY_FOLDER_PREFIX)
    || state.folders.some((entry) => entry.parent === folder.id)
    || state.materials.some((item) => item.folder === folder.id)
    || state.atlases.some((item) => item.folder === folder.id);
}

function foldersIn(parent) {
  return state.folders.filter((folder) => folder.parent === parent && isVisibleFolder(folder));
}

function folderCard(folder, url, own = false) {
  const contents = materialsIn(folder.id);
  const placeholder = element("span", { class: "material-album-empty", "aria-hidden": "true" });
  placeholder.innerHTML = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="5" y="7" width="38" height="34" rx="4"/><circle cx="16" cy="17" r="4"/><path d="M6 34l11-11 8 8 7-9 10 12"/></svg>';
  const cover = element("span", { class: "material-folder-cover" }, placeholder);
  const previews = contents.filter((item) => item.width).slice(0, 3);
  if (previews.length) {
    for (const [index, asset] of previews.entries()) {
      const image = element("img", {
        class: "material-folder-page" + (index ? "" : " page-current"),
        "data-stack-depth": index || undefined, src: previewURL(asset), alt: index ? "" : "文件夹封面",
      });
      image.addEventListener("error", () => image.classList.add("page-failed"), { once: true });
      cover.append(image);
    }
  }
  if (contents.length) cover.append(element("span", { class: "material-folder-count" }, String(contents.length)));
  const title = own ? "本层素材" : folder.name;
  return routeLink(element("a", { class: "material-folder", "aria-label": title, draggable: "false",
    "data-folder": own ? undefined : folder.id }, cover,
    element("span", { class: "material-folder-caption" }, element("strong", {}, title))), url);
}

function materialTile(item) {
  const node = element("article", { class: "canvas-node freely-placed-material",
    role: "button", tabindex: "0", title: item.name, "aria-label": item.name });
  if (item.width) {
    node.append(element("img", { src: previewURL(item), alt: item.name, draggable: "false", loading: "lazy" }));
  } else {
    node.classList.add("document-node");
    node.append(element("span", { class: "media-symbol" }, fileMark(item)),
      element("span", { class: "board-document-name" }, item.name));
  }
  const version = item.versionNumber || 1;
  node.append(element("span", { class: "version-badge", "aria-label": "右键查看全部版本" },
    element("span", { class: "version-ribbon" }, "V" + version)));
  if (item.ui) node.append(element("span", { class: "ui-split-badge", "aria-label": "UI 图集" }, "▦"));
  node.classList.toggle("selected", state.selected.has(item.id));
  return node;
}

function atlasTile(atlas, columns) {
  const node = element("article", { class: "canvas-node freely-placed-material ui-atlas-group", "aria-label": atlas.name });
  if (atlas.kind === "resource") node.classList.add("resource-collection");
  const frame = element("span", { class: "ui-atlas-group-frame" });
  const header = element("div", { class: "ui-atlas-group-heading" },
    element("span", { class: "resource-collection-label" }, atlas.kind === "ui" ? "UI 图集" : "素材图集"),
    button(atlas.name, task(() => viewAtlas(atlas.id)), { class: "ui-atlas-group-name" }),
    button(atlas.id, task(() => copyIdentity(atlas.id)), { class: "ui-atlas-group-id", title: atlas.id }));
  const members = element("div", { class: "ui-atlas-member-grid" });
  members.style.gridTemplateColumns = "repeat(" + columns + ", 300px)";
  for (const item of atlas.members) {
    const media = element("span", { class: "ui-atlas-member-image" },
      item.width ? element("img", { src: previewURL(item), alt: item.filename, loading: "lazy" }) : fileMark(item));
    const open = element("button", { class: "ui-atlas-member-open", type: "button", "aria-label": item.filename }, media);
    open.addEventListener("click", task(() => viewMaterial(item.id, item.version)));
    members.append(element("article", { class: "ui-atlas-member" },
      button(item.filename, task(() => copyIdentity(item.id)), { class: "ui-atlas-member-id", title: item.id }),
      open));
  }
  if (atlas.kind === "ui") node.append(element("span", { class: "ui-split-badge", "data-kind": "atlas" }, "▦"));
  node.append(frame, header, members);
  return node;
}

function drawBoard(assets, atlases, revealAtlas) {
  const terms = state.search.toLowerCase();
  const groups = state.filter ? atlases.filter((atlas) => atlas.kind === state.filter) : atlases;
  const listedGroups = groups.filter((atlas) => !terms || atlas.name.toLowerCase().includes(terms));
  const grouped = new Set(listedGroups.flatMap((atlas) => atlas.members.map((item) => item.version)));
  const items = state.filter ? [] : assets.filter((item) => !grouped.has(item.version)
    && (!terms || [item.name, item.filename].some((value) => value.toLowerCase().includes(terms))));
  const byRow = Math.max(1, Math.ceil(Math.max(innerWidth - 24, 300) / 324));
  const cards = items.map((item, index) => ({
    id: item.id,
    asset: item,
    width: 300,
    height: item.width ? Math.min(460, Math.max(100, Math.round(300 * item.height / item.width))) : 212,
    x: item.x ?? 24 + index % byRow * 324,
    y: item.y ?? 34 + Math.floor(index / byRow) * 369,
    element: materialTile(item),
  }));
  let groupTop = cards.reduce((bottom, item) => Math.max(bottom, item.y + item.height + 34), 34);
  for (const atlas of listedGroups) {
    const columns = Math.min(4, byRow, atlas.members.length);
    const height = 88 + Math.ceil(atlas.members.length / columns) * 370;
    cards.push({ id: atlas.id, atlas, x: 24, y: groupTop, width: 24 + columns * 324, height,
      element: atlasTile(atlas, columns) });
    groupTop += height + 24;
  }
  const created = cards.find((card) => card.id === revealAtlas);
  if (created) {
    const camera = state.camera;
    const x = camera.x + created.x * camera.scale;
    const y = camera.y + created.y * camera.scale;
    if (x < 0 || x > innerWidth - 160) camera.x = 24 - created.x * camera.scale;
    if (y < 48 || y > innerHeight - 88) camera.y = 64 - created.y * camera.scale;
  }
  mountBoard($("workspaceCanvas"), cards, state.camera, {
    open: task((card) => viewMaterial(card.id, card.asset.version)),
    menu: openCanvasMenu,
    move: task(async (card, x, y) => {
      const point = [x,y].map((value) => Math.min(20000, Math.max(0, Math.round(value))));
      try {
        await request("/api/materials/" + card.id, { position: point });
        [card.x, card.y] = point;
        [card.asset.x, card.asset.y] = point;
        card.element.style.left = point[0] + "px";
        card.element.style.top = point[1] + "px";
      } catch (error) {
        card.element.style.left = card.x + "px";
        card.element.style.top = card.y + "px";
        throw error;
      }
    }),
    select: (card) => {
      if (state.selected.has(card.id)) state.selected.delete(card.id);
      else state.selected.add(card.id);
      card.element.classList.toggle("selected", state.selected.has(card.id));
    },
    group: (items) => createAtlas(items),
  });
  return cards.length;
}

function draw(revealAtlas) {
  const query = new URLSearchParams(location.search);
  const folder = state.folders.find((item) => item.id === state.folder);
  closeMenu();
  paintAlignment();
  $("workspaceStage").hidden = false;
  $("folderGrid").hidden = true;
  $("workspaceCanvas").hidden = true;
  $("materialFolderId").hidden = true;
  const direct = materialsIn(state.folder);
  const atlases = atlasesIn(state.folder);
  const children = foldersIn(state.folder);
  const atRoot = state.folder === ROOT_FOLDER;
  const hasStoredMaterials = direct.length > 0 || atlases.length > 0;
  const boardRequested = query.has("board") || Boolean(state.filter);
  const isBoard = atRoot ? hasStoredMaterials && boardRequested : boardRequested || children.length === 0;
  const returnToFolder = isBoard && (atRoot || children.length || state.filter);
  $("parent-link").hidden = atRoot && !isBoard;
  $("parent-link").href = route(returnToFolder ? state.folder : folder.parent || ROOT_FOLDER);
  if (!isBoard) {
    $("folderGrid").hidden = false;
    const cards = children.map((child) => folderCard(child, route(child.id)));
    if (hasStoredMaterials) cards.unshift(folderCard(folder, route(folder.id, { board: true }), true));
    $("folderGrid").replaceChildren(...cards);
    return;
  }
  $("materialFolderId").textContent = (folder.name || "本层素材") + " · " + folderIdentity();
  $("materialFolderId").title = $("materialFolderId").textContent + " · 点击复制素材文件夹 ID";
  $("materialFolderId").hidden = false;
  $("workspaceCanvas").hidden = false;
  return drawBoard(direct, atlases, revealAtlas);
}

async function refresh(revealAtlas) {
  Object.assign(state, await request("/api/library"));
  const query = new URLSearchParams(location.search);
  const legacyGame = query.get("game");
  const requested = query.get("folder") || (legacyGame ? LEGACY_FOLDER_PREFIX + legacyGame : ROOT_FOLDER);
  const folder = state.folders.find((entry) => entry.id === requested && isVisibleFolder(entry));
  state.folder = folder?.id || ROOT_FOLDER;
  state.filter = ["resource", "ui"].includes(query.get("view")) ? query.get("view") : "";
  if (query.has("game")) {
    history.replaceState(null, "", route(state.folder, { board: query.has("board"), filter: state.filter }));
  }
  draw(revealAtlas);
}

function folderIdentity() {
  return "material-folder:local:" + state.folder;
}

async function copyIdentity(id) {
  await navigator.clipboard.writeText(id);
  report("已复制");
}

function createFolder() {
  const parent = state.folder;
  formDialog(folderCopy.create, "文件夹名称", async (name) => {
    await request("/api/folders", { name, parent });
    $("dialog").close();
    await navigate(route(parent));
  }, folderCopy.confirm);
}

function renameFolder(folder) {
  formDialog(folderCopy.rename, "文件夹名称", async (name) => {
    await request("/api/folders/" + folder.id, { name });
    $("dialog").close();
    await refresh();
  }, "保存", folder.name);
}

async function deleteFolder(folder) {
  const endpoint = "/api/folders/" + folder.id;
  await request(endpoint + "/trash", {});
  state.selected.clear();
  await refresh();
  const undo = button("撤销", task(async () => {
    undo.disabled = true;
    try {
      const restored = await request(endpoint + "/restore", {});
      await refresh();
      report("已恢复 " + restored.name);
    } catch (error) {
      undo.disabled = false;
      report(error.message, true, undo);
    }
  }));
  report("已删除 " + folder.name, false, undo);
}

function createAtlas(ids = [...state.selected]) {
  if (!ids.length) { report("请选择要归类的素材"); return; }
  formDialog("归类素材", "图集名称", async (name) => {
    const result = await request("/api/atlases", { name, folder: state.folder, members: ids });
    state.selected.clear();
    state.search = "";
    $("dialog").close();
    await refresh(result.id);
    report(result.kind === "ui" ? "已创建 UI 图集" : "已创建素材图集");
  }, "创建");
}

function closeMenu() { $("contextMenu").hidden = true; }

function menuButton(text, action, className) {
  return button(text, task(async () => { closeMenu(); await action(); }), { role: "menuitem", class: className });
}

function showContextMenu(event, items) {
  const menu = $("contextMenu");
  menu.replaceChildren(...items);
  menu.hidden = false;
  const x = event.clientX ?? event.target.getBoundingClientRect().left;
  const y = event.clientY ?? event.target.getBoundingClientRect().bottom;
  menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + "px";
  if (event.type === "keydown") menu.querySelector("button")?.focus();
}

function openFolderMenu(event) {
  event.preventDefault();
  const folderId = event.target.closest("[data-folder]")?.dataset.folder;
  const folder = state.folders.find((entry) => entry.id === folderId);
  const items = [menuButton(folderCopy.create, createFolder)];
  if (folder) {
    items.push(menuButton(folderCopy.rename, () => renameFolder(folder)),
      menuButton(folderCopy.remove, () => deleteFolder(folder), "danger"));
  }
  showContextMenu(event, items);
}

function openCanvasMenu(event, card) {
  const asset = card?.asset;
  const atlas = card?.atlas;
  const items = [];
  const add = (text, action, className) => items.push(menuButton(text, action, className));
  if (asset) {
    add("查看全部版本（" + (asset.versionCount || 1) + "）", () => viewMaterial(asset.id));
    items.push(link(asset.width ? "下载这个图片" : "下载原文件", originalURL(asset), { role: "menuitem" }));
    if (asset.width) {
      add(asset.ui ? "取消 UI 标记" : "标记为 UI 图集", async () => {
        await request("/api/materials/" + asset.id, { ui: !asset.ui });
        await refresh();
      }, "ui-material-action");
      add("拆分图片", () => splitEditor(asset.id, asset.version));
    }
    add("放置文件", () => showPlacement(asset.id, asset.version));
    add("素材属性 / 添加版本", () => editMaterial(asset.id, asset.version));
    add("归类所选素材", () => createAtlas([...new Set([...state.selected, asset.id])]));
  } else if (atlas) {
    add("查看图集", () => viewAtlas(atlas.id));
    add("拆分图集", () => splitEditor(atlas.id));
    add("放置原文件", () => showPlacement(atlas.id));
  } else {
    add(folderCopy.create, () => createFolder());
    add("导入素材", () => $("file-picker").click());
    if (state.selected.size) add("归类所选素材", () => createAtlas());
    add("查看全部素材", () => navigate(route(state.folder, { board: true })));
    add("素材图集", () => navigate(route(state.folder, { filter: "resource" })));
    add("UI 图集", () => navigate(route(state.folder, { filter: "ui" })));
    add("搜索素材", () => formDialog("搜索素材", "名称", async (value) => {
      state.search = value.trim();
      $("dialog").close();
      if (!new URLSearchParams(location.search).has("board")) {
        history.replaceState(null, "", route(state.folder, { board: true }));
        state.filter = "";
      }
      const matches = draw();
      report(state.search && !matches ? "没有匹配的素材" : "");
    }, "搜索"));
    add("适应画布", () => { state.camera = { x: 0, y: 0, scale: 0.75 }; draw(); });
  }
  showContextMenu(event, items);
}

async function uploadFiles(files, versionOf = null) {
  if (!files.length) return;
  const folder = versionOf?.folder || state.folder;
  let saved = 0;
  const failures = [];
  for (const file of files) {
    report("正在保存 " + file.name);
    const query = new URLSearchParams({ name: file.name, folder, upload: crypto.randomUUID().replaceAll("-", "") });
    if (versionOf) {
      query.set("material", versionOf.id);
      query.set("expected", versionOf.current);
    }
    try {
      await request("/api/materials?" + query, undefined, file);
      saved += 1;
    } catch (error) {
      failures.push(file.name + " · " + error.message);
    }
  }
  if (!versionOf && saved) history.replaceState(null, "", route(folder, { board: true }));
  await refresh();
  if (versionOf && saved) await editMaterial(versionOf.id);
  report("已在本地保存 " + saved + " 个文件" + (failures.length ? " · " + failures.join("，") : ""), failures.length > 0);
}

$("file-picker").addEventListener("change", task(async (event) => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  await uploadFiles(files);
}));
const workspace = $("workspaceStage");
const canvas = $("workspaceCanvas");
workspace.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  if (canvas.hidden) {
    delete workspace.dataset.dropping;
    event.dataTransfer.dropEffect = "none";
    return;
  }
  workspace.dataset.dropping = "true";
  event.dataTransfer.dropEffect = "copy";
});
workspace.addEventListener("dragleave", (event) => {
  if (!workspace.contains(event.relatedTarget)) delete workspace.dataset.dropping;
});
workspace.addEventListener("drop", task(async (event) => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  delete workspace.dataset.dropping;
  if (!canvas.hidden) await uploadFiles(Array.from(event.dataTransfer.files));
}));
document.addEventListener("paste", task(async (event) => {
  if (canvas.hidden || $("dialog").open || $("imageDialog").open || !event.clipboardData.files.length) return;
  event.preventDefault();
  await uploadFiles(Array.from(event.clipboardData.files));
}));
const folderGrid = $("folderGrid");
folderGrid.addEventListener("contextmenu", openFolderMenu);
folderGrid.addEventListener("keydown", (event) => {
  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openFolderMenu(event);
});
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest("#contextMenu") && event.button !== 2) closeMenu();
});
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
window.addEventListener("popstate", task(() => { state.selected.clear(); state.search = ""; return refresh(); }));
$("materialFolderId").addEventListener("click", task(() => copyIdentity(folderIdentity())));
$("parent-link").addEventListener("click", task(async (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  await navigate($("parent-link").href);
}));

async function viewMaterial(id, version) {
  closeMenu();
  const asset = await request("/api/materials/" + id + (version ? "?version=" + version : ""));
  if ($("dialog").open) $("dialog").close();
  const dialog = $("imageDialog");
  $("imageTitle").textContent = asset.name;
  const total = asset.versions.length;
  const selected = total - asset.versions.findIndex((entry) => entry.id === asset.version);
  const folderName = state.folders.find((folder) => folder.id === asset.folder)?.name;
  $("imageMeta").textContent = [folderName, "V" + selected].filter(Boolean).join(" · ");
  $("materialId").textContent = asset.id;
  $("materialId").title = "复制素材 ID";
  $("materialId").onclick = task(() => copyIdentity(asset.id));
  $("downloadLayout").href = originalURL(asset);
  const ext = asset.filename.split(".").at(-1).toUpperCase();
  $("downloadLayout").textContent = asset.width && ext.length < 6 ? "下载 " + ext : "下载原文件";
  $("imagePhotoshop").hidden = !["PSD","PSB"].includes(ext);
  $("previewImage").hidden = !asset.width;
  $("filePreview").hidden = Boolean(asset.width);
  $("filePreview").replaceChildren(fileMark(asset));
  if (asset.width) {
    $("previewImage").src = previewURL(asset, true);
    $("previewImage").alt = asset.name;
  }
  const strip = $("imageVersions");
  strip.hidden = total < 2;
  strip.replaceChildren(...asset.versions.slice().reverse().map((item, index) => {
    const thumbnail = /\.(png|gif|jpe?g|webp|psd|psb)$/i.test(item.filename)
      ? element("img", { src: previewURL({ id: asset.id, version: item.id }), alt: "", loading: "lazy" })
      : fileMark(item);
    return button(element("span", {}, thumbnail), task(() => viewMaterial(id, item.id)),
      { class: "image-version", "aria-current": item.id === asset.version ? "true" : undefined,
        "aria-label": "预览版本 V" + (index + 1) });
  }));
  for (const [index, control] of [...strip.children].entries()) control.append(element("span", { class: "version-tile" }, "V" + (index + 1)));
  if (!dialog.open) dialog.showModal();
  report();
}
$("closeImage").addEventListener("click", () => $("imageDialog").close());

function showPlacement(id, version) {
  const output = element("div", { class: "list" });
  const folder = element("input", { type: "text", placeholder: "例如 export/ui", autofocus: "" });
  const submit = element("button", { type: "submit", class: "quiet-button primary" }, "放置文件");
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

async function editMaterial(id, version) {
  const asset = await request("/api/materials/" + id + (version ? "?version=" + version : ""));
  const inspection = await request("/api/inspect?id=" + id + queryVersion(asset.version));
  const folderInput = element("select", { "aria-label": "移动到文件夹" }, ...state.folders.filter(isVisibleFolder).map((folder) => (
    element("option", { value: folder.id }, folderTrail(folder.id).map((entry) => entry.name || "全部素材").join(" / "))
  )));
  folderInput.value = asset.folder;
  const marked = element("input", { type: "checkbox", "aria-label": "标记为 UI 原图", disabled: asset.width ? undefined : "" });
  marked.checked = Boolean(asset.ui);
  const versionInput = element("select", { "aria-label": "原文件版本" }, ...asset.versions.map((item, index) => (
    element("option", { value: item.id }, "V" + (asset.versions.length - index) + " · " + item.filename)
  )));
  versionInput.value = asset.version;
  versionInput.addEventListener("change", task(() => editMaterial(id, versionInput.value)));
  const rename = element("input", { type: "text", value: asset.name, required: "", maxlength: "180" });
  const submit = element("button", { type: "submit", class: "quiet-button" }, "保存分类");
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


const sync = $("yofa-global-sync");
const syncPanel = $("yofa-global-sync-panel");

function paintAlignment() {
  const alignment = state.alignment;
  const linked = alignment.status === "aligned";
  const status = linked ? "已读取当前 YoFaAssets 规则" : "正在使用项目内置规则";
  sync.dataset.indicator = linked ? "connected" : "pending";
  sync.title = status;
  sync.setAttribute("aria-label", "查看同步状态");
  $("sync-message").textContent = status;
  $("sync-details").textContent = alignment.sourceError || (alignment.changedGuidance?.length
    ? "上游有 " + alignment.changedGuidance.length + " 份流程文档更新。"
    : "单个图集最多 " + alignment.atlasMemberLimit + " 个成员。");
}

function setSyncPanel(open, restore = false) {
  syncPanel.hidden = !open;
  sync.setAttribute("aria-expanded", String(open));
  if (open) syncPanel.focus();
  else if (restore) sync.focus();
}

sync.addEventListener("click", task(async () => {
  if (!syncPanel.hidden) return setSyncPanel(false, true);
  state.alignment = (await request("/api/library")).alignment;
  paintAlignment();
  setSyncPanel(true);
}));
document.addEventListener("pointerdown", (event) => {
  if (!syncPanel.hidden && !syncPanel.contains(event.target) && !sync.contains(event.target)) setSyncPanel(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !syncPanel.hidden) setSyncPanel(false, true);
});
document.addEventListener("visibilitychange", task(async () => {
  if (!document.hidden && !$("dialog").open && !$("imageDialog").open) await refresh();
}));
task(refresh)();
