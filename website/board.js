// Bind the inherited YoFaAssets canvas chrome to local material cards.
export function mountBoard(host, cards, camera, actions) {
  const shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
  if (!shadow.querySelector("link")) {
    for (const href of ["/planning/editor.css", "/shared/glass-workspaces.css", "/station.css"]) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      shadow.append(link);
    }
  }
  host.dataset.yofaTheme = "aurora";
  host.dataset.fileWorkspace = "ui";
  host.classList.add("local-board");
  shadow.querySelector(".viewport")?.remove();

  const viewport = document.createElement("section");
  viewport.className = "viewport local-viewport";
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "无限画布");
  const world = document.createElement("div");
  world.className = "world";
  viewport.append(world);
  shadow.append(viewport);
  const owners = new Map();
  for (const card of cards) {
    const tile = card.element;
    tile.dataset.boardCard = card.id;
    tile.style.left = card.x + "px";
    tile.style.top = card.y + "px";
    tile.style.width = card.width + "px";
    tile.style.height = card.height + "px";
    owners.set(card.id, card);
    world.append(tile);
  }

  function paintCamera() {
    world.style.transform = "translate(" + camera.x + "px, " + camera.y + "px) scale(" + camera.scale + ")";
    viewport.style.backgroundSize = 24 * camera.scale + "px " + 24 * camera.scale + "px";
    viewport.style.backgroundPosition = camera.x + "px " + camera.y + "px";
  }

  function cardAt(element) {
    const tile = element?.closest?.("[data-board-card]");
    return tile ? owners.get(tile.dataset.boardCard) : null;
  }

  paintCamera();
  let gesture = null;
  let target = null;

  function targetAt(x, y, moving) {
    return shadow.elementsFromPoint(x, y).map(cardAt).find((card) => (
      card?.asset && card !== moving
    ));
  }

  function paintTarget(next) {
    target?.element.removeAttribute("data-group-target");
    target = next;
    if (target) target.element.dataset.groupTarget = "";
  }

  viewport.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const card = cardAt(event.target);
    if (card?.asset && (event.ctrlKey || event.metaKey)) {
      actions.select(card);
      return;
    }
    if (card && !card.asset) return;
    gesture = { pointer: event.pointerId, card, startX: event.clientX, startY: event.clientY,
      left: card?.x ?? camera.x, top: card?.y ?? camera.y, moved: false };
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
    gesture.moved = true;
    if (gesture.card) {
      const tile = gesture.card.element;
      tile.dataset.moving = "";
      tile.style.left = gesture.left + dx / camera.scale + "px";
      tile.style.top = gesture.top + dy / camera.scale + "px";
      paintTarget(targetAt(event.clientX, event.clientY, gesture.card));
    } else {
      viewport.classList.add("dragging");
      camera.x = gesture.left + dx;
      camera.y = gesture.top + dy;
      paintCamera();
    }
  });
  function finish(event, cancelled) {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const { card, moved, startX, startY, left, top } = gesture;
    const destination = target;
    gesture = null;
    paintTarget(null);
    viewport.classList.remove("dragging");
    if (!card) return;
    card.element.removeAttribute("data-moving");
    if (cancelled || destination) {
      card.element.style.left = left + "px";
      card.element.style.top = top + "px";
    }
    if (cancelled) return;
    if (destination) actions.group([destination.id, card.id]);
    else if (moved) actions.move(card, left + (event.clientX - startX) / camera.scale,
      top + (event.clientY - startY) / camera.scale);
    else actions.open(card);
  }
  viewport.addEventListener("pointerup", (event) => finish(event, false));
  viewport.addEventListener("pointercancel", (event) => finish(event, true));
  viewport.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    actions.menu(event, cardAt(event.target));
  });
  viewport.addEventListener("click", (event) => {
    const card = cardAt(event.target);
    if (card?.asset && event.detail === 0) actions.open(card);
  });
  viewport.addEventListener("keydown", (event) => {
    const card = cardAt(event.target);
    if (card?.asset && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      actions.open(card);
      return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      event.stopPropagation();
      actions.menu(event, card);
      return;
    }
    const directions = { ArrowUp: [0, -8], ArrowDown: [0, 8], ArrowLeft: [-8, 0], ArrowRight: [8, 0] };
    if (!card?.asset || !directions[event.key]) return;
    event.preventDefault();
    const [dx, dy] = directions[event.key];
    actions.move(card, card.x + dx, card.y + dy);
  });
  viewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    const bounds = viewport.getBoundingClientRect();
    const x = event.clientX - bounds.x;
    const y = event.clientY - bounds.y;
    const next = Math.max(0.25, Math.min(4, camera.scale * Math.exp(-0.0015 * event.deltaY)));
    camera.x = x - (x - camera.x) * next / camera.scale;
    camera.y = y - (y - camera.y) * next / camera.scale;
    camera.scale = next;
    paintCamera();
  }, { passive: false });
  return viewport;
}
