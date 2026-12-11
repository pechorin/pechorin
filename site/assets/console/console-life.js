(() => {
  const canvas = document.querySelector(".life-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const titleCanvas = document.querySelector(".title-life");
  const titleCtx = titleCanvas?.getContext("2d");
  const surfaces = document.querySelectorAll(".life-field .project-row, .footer-life");
  const footer = document.querySelector(".footer-life");
  const rail = document.querySelector(".project-rail");
  const pulse = rail?.querySelector(".rail-pulse");
  const junctions = Array.from(document.querySelectorAll(".life-field .rail-junction"));
  const generateButton = document.querySelector(".life-generate");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const pitch = 9;
  const titleRows = 16,
    wakeColumns = 34;
  const seedWakeWidth = 16,
    seedGap = 6;
  const matureAge = 2;
  // This eastbound Conway pattern leads the randomly populated wake.
  const titleHead = [
    ".####.",
    "#...#.",
    "....#.",
    "##.#..",
    "......",
    "#.....",
    "..#...",
    "#...#.",
    ".....#",
    "#....#",
    ".#####",
  ];
  const generationMs = 390;
  const paintInterval = 1000 / 30;
  const stillLifeGenerations = 4;
  const trailOpacity = 0.85;
  const flashDuration = 520;
  const flashes = [];
  const flashSprites = new Map();
  const bondDirections = [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
  ];
  // Overlaps last only until all contacts in the same input batch are resolved.
  const colonyFlag = 1,
    contactFlag = 2,
    overlapFlag = 4;
  // These connected Conway seeds spread east for a few generations, then die out or settle.
  const railSeeds = [
    ["##...", "##.#.", ".#.##", ".###."],
    ["#..##", "#..##", "#####"],
    ["####", "...#", ".###"],
  ];
  let railAnimation,
    lastRailCycle = null,
    railStops = [],
    railTimer = 0;
  let titleBoard,
    titleVisible = false;
  let board, lastPoint;
  let clearAreas = [],
    paintedAreas = [],
    viewport;
  let viewportDirty = false,
    tweenVisible = false;
  let live = new Map(),
    previous = new Map();
  let dirty = false;
  let frame = 0,
    simTimer = 0,
    lastPaint = null,
    lastTime = null,
    elapsed = 0;
  function readCellColors() {
    const styles = getComputedStyle(document.documentElement);
    const colors = {};
    for (const role of ["inside", "outside", "contact", "footer-contact", "header", "header-cool"]) {
      colors[role] = styles.getPropertyValue(`--life-${role}`).trim();
    }
    return colors;
  }
  let palette = readCellColors();
  document.addEventListener("console-cell-colors-change", () => {
    palette = readCellColors();
    flashSprites.clear();
    if (board) {
      if (dirty) markContacts(live);
      if (dirty || viewportDirty) prepareLayers();
      draw(elapsed / generationMs);
    }
    if (titleBoard) drawTitle();
  });

  function makeGrid(columns, rows) {
    const stride = columns + 2; // The dead border prevents wrapping between rows.
    return {
      columns,
      rows,
      stride,
      stillLifeAges: new Map(),
      touched: [],
      counts: new Uint8Array(stride * (rows + 2)),
      neighbors: [-stride - 1, -stride, -stride + 1, -1, 1, stride - 1, stride, stride + 1],
    };
  }

  function remapCells(cells, from, to, dx = 0, dy = 0) {
    const kept = new Map();
    for (const [id, flags] of cells) {
      const col = (id % from.stride) + dx,
        row = Math.floor(id / from.stride) + dy;
      if (col < 1 || col > to.columns || row < 1 || row > to.rows) continue;
      const dest = row * to.stride + col;
      if (
        to.surfaceIds &&
        !(flags & colonyFlag) &&
        (!to.surfaceIds[dest] || to.surfaceIds[dest] !== from.surfaceIds[id])
      )
        continue;
      kept.set(dest, flags);
    }
    return kept;
  }

  function fit() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const columns = Math.ceil(box.width / pitch),
      rows = Math.ceil(box.height / pitch);
    const grid = board?.columns === columns && board.rows === rows ? board : makeGrid(columns, rows);
    const { stride } = grid;
    const surfaceIds = new Uint16Array(stride * (rows + 2)),
      tiles = new Map();
    const cardMask = new Path2D(),
      footerMask = new Path2D(),
      outsideMask = new Path2D();
    outsideMask.rect(0, 0, box.width, box.height);
    surfaces.forEach((surface, index) => {
      const r = surface.getBoundingClientRect();
      const left = r.left + surface.clientLeft - box.left,
        right = r.right - surface.clientLeft - box.left;
      const top = r.top + surface.clientTop - box.top,
        bottom = r.bottom - surface.clientTop - box.top;
      const mask = surface === footer ? footerMask : cardMask;
      mask.rect(left, top, right - left, bottom - top);
      outsideMask.rect(left, top, right - left, bottom - top);
      const start = Math.ceil(left / pitch - 0.5) + 1,
        end = Math.ceil(right / pitch - 0.5) + 1;
      for (let y = Math.ceil(top / pitch - 0.5); y < Math.ceil(bottom / pitch - 0.5); y++) {
        const row = (y + 1) * stride;
        surfaceIds.fill(index + 1, row + start, row + end);
      }
      tiles.set(surface, { id: index + 1, left, top, right, bottom });
    });
    const fitted = {
      ...grid,
      tiles,
      surfaceIds,
      footerId: tiles.get(footer)?.id,
      footerMask,
      left: box.left + scrollX,
      top: box.top + scrollY,
      zones: [
        { mask: cardMask, trail: "inside", colony: "inside", contact: "contact", opacity: 0.43 },
        { mask: footerMask, trail: "inside", colony: "outside", contact: "footer-contact", opacity: 0.72 },
        { mask: outsideMask, trail: null, colony: "outside", contact: "contact", opacity: 0.78 },
      ],
    };
    if (board) {
      live = remapCells(live, board, fitted);
      previous = remapCells(previous, board, fitted);
    }
    board = fitted;

    const scale = Math.min(
      window.devicePixelRatio || 1,
      1.5,
      4096 / Math.max(box.width, box.height),
      Math.sqrt(3_000_000 / (box.width * box.height)),
    );
    const width = Math.max(1, Math.round(box.width * scale)),
      height = Math.max(1, Math.round(box.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(width / box.width, 0, 0, height / box.height, 0, 0);
    ctx.lineWidth = 0.75;
    ctx.clearRect(0, 0, box.width, box.height);
    lastPoint = null;
    paintedAreas = [];
    measureViewport();
    markContacts(live);
    prepareLayers();
    draw(elapsed / generationMs);
    schedule();
  }

  function cellAt(x, y, surfaceId = 0) {
    const col = Math.floor(x / pitch),
      row = Math.floor(y / pitch);
    if (col < 0 || col >= board.columns || row < 0 || row >= board.rows) return;
    const id = (row + 1) * board.stride + col + 1;
    if (board.surfaceIds[id] === surfaceId) return { col, row };

    // At a surface edge, pick just one center on the same side as the pointer.
    let nearest,
      nearestDistance = Infinity;
    for (let py = Math.max(0, row - 1); py <= Math.min(row + 1, board.rows - 1); py++) {
      for (let px = Math.max(0, col - 1); px <= Math.min(col + 1, board.columns - 1); px++) {
        const neighbor = (py + 1) * board.stride + px + 1;
        if (board.surfaceIds[neighbor] !== surfaceId) continue;
        const distance = ((px + 0.5) * pitch - x) ** 2 + ((py + 0.5) * pitch - y) ** 2;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = { col: px, row: py };
        }
      }
    }
    return nearest;
  }

  function seedCell(id, source, visible) {
    const before = live.get(id);
    const flags = (before ?? 0) | source;
    const collision =
      board.surfaceIds[id] === board.footerId &&
      before !== undefined &&
      (before & contactFlag ? source === 0 : (before & colonyFlag) !== source);
    const seeded = collision ? flags | overlapFlag : flags;
    if (before === seeded && (!visible || previous.has(id))) return;
    live.set(id, seeded);
    if (visible) previous.set(id, flags & ~overlapFlag);
    dirty = true;
  }

  function plant(cell, start) {
    const dx = cell.col - start.col,
      dy = cell.row - start.row;
    // Interpolate between snapped cells to avoid gaps at card edges.
    const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
    for (let i = 1; i <= steps; i++) {
      const col = start.col + Math.round((dx * i) / steps);
      const row = start.row + Math.round((dy * i) / steps);
      const id = (row + 1) * board.stride + col + 1;
      seedCell(id, 0, true);
    }
  }

  function trace(event) {
    if (
      event.pointerType === "touch" ||
      reducedMotion.matches ||
      event.target.closest?.("a .project-name, .footer-life a")
    ) {
      lastPoint = null;
      return;
    }
    if (!board) fit();
    if (!board) return;
    const tile = board.tiles.get(event.currentTarget);
    for (const sample of [...(event.getCoalescedEvents?.() || []), event]) {
      const x = sample.pageX - board.left,
        y = sample.pageY - board.top;
      const within = x >= tile.left && x < tile.right && y >= tile.top && y < tile.bottom;
      const cell = within && cellAt(x, y, tile.id);
      if (!cell) {
        lastPoint = null;
        continue;
      }
      const continuing = lastPoint?.surfaceId === tile.id && lastPoint.pointerId === event.pointerId;
      if (
        tile.id === board.footerId &&
        continuing &&
        cell.col === lastPoint.col &&
        cell.row === lastPoint.row
      )
        continue;
      plant(cell, continuing ? lastPoint : cell);
      lastPoint = { ...cell, surfaceId: tile.id, pointerId: event.pointerId };
    }
    schedule();
  }

  function isBlue(id, flags) {
    const surface = board.surfaceIds[id];
    return !surface || (surface === board.footerId && (flags & colonyFlag) !== 0);
  }

  function markContact(population, id, result) {
    const ancestry = population.get(id) & colonyFlag;
    population.set(id, result === colonyFlag ? colonyFlag : ancestry | contactFlag);
    if (board.surfaceIds[id] !== board.footerId) return;
    const x = ((id % board.stride) - 0.5) * pitch;
    const y = (Math.floor(id / board.stride) - 0.5) * pitch;
    if (x >= viewport.left && x <= viewport.right && y >= viewport.top && y <= viewport.bottom) {
      const prior = flashes.findIndex((flash) => flash.x === x && flash.y === y);
      if (prior >= 0) flashes.splice(prior, 1);
      else if (flashes.length >= 32) flashes.shift();
      const role = result === colonyFlag ? "outside" : "footer-contact";
      flashes.push({ x, y, role, start: performance.now() });
    }
  }

  function markContacts(population) {
    const touching = new Map();
    for (const [id, flags] of population) {
      if (flags & overlapFlag) touching.set(id, flags & contactFlag ? colonyFlag : contactFlag);
      if (flags & contactFlag || isBlue(id, flags)) continue;
      const inFooter = board.surfaceIds[id] === board.footerId;
      let result = 0;
      for (const offset of board.neighbors) {
        const neighbor = id + offset;
        const other = population.get(neighbor);
        if (other === undefined) continue;
        if (other & contactFlag) {
          if (!inFooter || board.surfaceIds[neighbor] !== board.footerId) continue;
          touching.set(neighbor, colonyFlag);
          result = colonyFlag;
        } else if (isBlue(neighbor, other)) {
          touching.set(neighbor, contactFlag);
          // A green cell touching both colors turns blue.
          result ||= contactFlag;
        }
      }
      if (result) touching.set(id, result);
    }
    for (const [id, result] of touching) markContact(population, id, result);
  }

  function removeStillLifes(grid, current, next) {
    // Include births and deaths when grouping neighbors so an oscillator's stationary
    // cells are counted together with the moving part.
    const unvisited = new Set(current.keys());
    for (const id of next.keys()) unvisited.add(id);
    const ages = new Map();
    for (const start of unvisited) {
      unvisited.delete(start);
      const group = [start];
      let unchanged = true;
      for (let i = 0; i < group.length; i++) {
        const id = group[i];
        if (!current.has(id) || !next.has(id)) unchanged = false;
        for (const offset of grid.neighbors) {
          const neighbor = id + offset;
          if (unvisited.delete(neighbor)) group.push(neighbor);
        }
      }
      if (!unchanged) continue;

      const footprint = group.sort((a, b) => a - b).join(",");
      const age = (grid.stillLifeAges.get(footprint) ?? 0) + 1;
      if (age >= stillLifeGenerations) {
        for (const id of group) next.delete(id);
      } else {
        ages.set(footprint, age);
      }
    }
    grid.stillLifeAges = ages;
  }

  function nextGeneration(grid, current, birth = 0) {
    const { rows, stride, counts, touched } = grid;
    const next = new Map(),
      colonyParent = 16; // Low four bits hold the neighbor count.
    for (const [id, flags] of current) {
      const colony = grid.surfaceIds && flags & colonyFlag;
      const trailSurface = colony ? 0 : grid.surfaceIds?.[id];
      for (const offset of grid.neighbors) {
        const neighbor = id + offset;
        if (trailSurface && grid.surfaceIds[neighbor] !== trailSurface) continue;
        const value = counts[neighbor];
        if (!value) touched.push(neighbor);
        counts[neighbor] = (value + 1) | (colony ? colonyParent : 0);
      }
    }
    for (const id of touched) {
      const value = counts[id],
        count = value & 15;
      counts[id] = 0;
      const col = id % stride;
      if (id <= stride || id >= (rows + 1) * stride || col === 0 || col === stride - 1) continue;
      const alive = current.has(id);
      if (count === 3 || (count === 2 && alive)) {
        next.set(id, current.get(id) ?? (value & colonyParent ? colonyFlag : birth));
      }
    }
    touched.length = 0;
    removeStillLifes(grid, current, next);
    return next;
  }

  function prepareLayers() {
    const blocks = new Map(),
      groups = [],
      blockSize = 24,
      blocksAcross = Math.ceil(board.columns / blockSize);
    const { stride } = board;
    function layerFor(was, is, flags) {
      const phase = was && is ? 0 : is ? 1 : 2;
      const key = flags * 3 + phase;
      groups[key] ??= { flags, phase, opacity: flags & colonyFlag ? 1 : trailOpacity };
      return groups[key];
    }
    function connected(cells, id, neighbor, dx, dy) {
      return cells.has(neighbor) && (!dx || !dy || (!cells.has(id + dx) && !cells.has(id + dy * stride)));
    }
    function addCell(id, flags, was, is) {
      const col = (id % stride) - 1,
        row = Math.floor(id / stride) - 1;
      const x = (col + 0.5) * pitch,
        y = (row + 0.5) * pitch;
      if (x < viewport.left || x > viewport.right || y < viewport.top || y > viewport.bottom) return;
      const surface = board.surfaceIds[id];
      const key =
        surface && surface !== board.footerId
          ? surface
          : -1 - Math.floor(row / blockSize) * blocksAcross - Math.floor(col / blockSize);
      let patch = blocks.get(key);
      if (!patch) {
        patch = { left: x, right: x, top: y, bottom: y };
        blocks.set(key, patch);
      }
      patch.left = Math.min(patch.left, x);
      patch.right = Math.max(patch.right, x);
      patch.top = Math.min(patch.top, y);
      patch.bottom = Math.max(patch.bottom, y);
      const layer = layerFor(was, is, flags);
      layer.dots ??= new Path2D();
      layer.dots.moveTo(x + 1.5, y);
      layer.dots.arc(x, y, 1.5, 0, Math.PI * 2);
      for (const [dx, dy] of bondDirections) {
        const neighbor = id + dx + dy * stride;
        const oldBond = was && connected(previous, id, neighbor, dx, dy);
        const newBond = is && connected(live, id, neighbor, dx, dy);
        if (!oldBond && !newBond) continue;
        const cells = newBond ? live : previous;
        const bond = layerFor(oldBond, newBond, cells.get(id) & cells.get(neighbor));
        bond.bonds ??= new Path2D();
        bond.bonds.moveTo(x + dx, y + dy);
        bond.bonds.lineTo(x + (pitch - 1) * dx, y + (pitch - 1) * dy);
      }
    }
    for (const [id, flags] of live) addCell(id, flags, previous.has(id), true);
    for (const [id, flags] of previous) if (!live.has(id)) addCell(id, flags, true, false);
    clearAreas = Array.from(blocks.values(), (p) => [
      p.left - pitch,
      p.top - pitch,
      p.right - p.left + 2 * pitch,
      p.bottom - p.top + 2 * pitch,
    ]);
    const layers = groups.filter(Boolean);
    for (const zone of board.zones) {
      zone.layers = zone.trail ? layers : layers.filter((layer) => layer.flags & colonyFlag);
    }
    tweenVisible = layers.some((layer) => layer.phase !== 0);
    viewportDirty = dirty = false;
  }

  function measureViewport() {
    const x = scrollX - board.left,
      y = scrollY - board.top;
    viewport = {
      left: x - pitch,
      top: y - pitch,
      right: x + innerWidth + pitch,
      bottom: y + innerHeight + pitch,
    };
    viewportDirty = true;
  }

  function flashSprite(role) {
    let sprite = flashSprites.get(role);
    if (!sprite) {
      sprite = document.createElement("canvas");
      sprite.width = sprite.height = 32;
      const brush = sprite.getContext("2d");
      const glow = brush.createRadialGradient(16, 16, 0, 16, 16, 16);
      glow.addColorStop(0, palette[role]);
      glow.addColorStop(1, "transparent");
      brush.fillStyle = glow;
      brush.fillRect(0, 0, 32, 32);
      flashSprites.set(role, sprite);
    }
    return sprite;
  }

  function drawFlashes(now) {
    while (flashes.length && now - flashes[0].start >= flashDuration) flashes.shift();
    ctx.save();
    ctx.clip(board.footerMask);
    for (const { x, y, role, start } of flashes) {
      const age = Math.max(0, (now - start) / flashDuration);
      const radius = 5 + 11 * age;
      ctx.globalAlpha = 0.85 * (1 - age);
      ctx.drawImage(flashSprite(role), x - radius, y - radius, 2 * radius, 2 * radius);
      paintedAreas.push([x - radius - 2, y - radius - 2, 2 * radius + 4, 2 * radius + 4]);
    }
    ctx.restore();
  }

  function draw(progress, now = performance.now()) {
    for (const rect of paintedAreas) ctx.clearRect(...rect);
    paintedAreas = flashes.length ? clearAreas.slice() : clearAreas;
    if (flashes.length) drawFlashes(now);
    if (!clearAreas.length) return;
    const t = progress * progress * (3 - 2 * progress);
    const weights = [1, t, 1 - t];
    for (const zone of board.zones) {
      if (!zone.layers.length) continue;
      ctx.save();
      ctx.clip(zone.mask, "evenodd");
      for (const layer of zone.layers) {
        const alpha = zone.opacity * layer.opacity * weights[layer.phase];
        if (!alpha) continue;
        const role =
          layer.flags & contactFlag ? zone.contact : layer.flags & colonyFlag ? zone.colony : zone.trail;
        const color = palette[role];
        if (layer.bonds) {
          ctx.strokeStyle = color;
          ctx.globalAlpha = alpha * 0.62;
          ctx.stroke(layer.bonds);
        }
        if (layer.dots) {
          ctx.fillStyle = color;
          ctx.globalAlpha = alpha;
          ctx.fill(layer.dots);
        }
      }
      ctx.restore();
    }
  }

  function animate(now) {
    frame = 0;
    if (lastPaint !== null && now - lastPaint < paintInterval - 1) {
      schedule();
      return;
    }
    lastPaint = now;
    if (titlePlaying()) tickTitle(now);
    if (!live.size && !previous.size && !flashes.length) {
      lastTime = null;
      schedule();
      return;
    }
    if (dirty) markContacts(live);
    if (lastTime !== null) elapsed += Math.min(now - lastTime, generationMs);
    lastTime = now;
    if (elapsed >= generationMs) {
      elapsed -= generationMs;
      previous = live;
      live = nextGeneration(board, previous);
      markContacts(live);
      dirty = true;
    }
    const changed = dirty || viewportDirty;
    if (changed) prepareLayers();
    if (changed || tweenVisible || flashes.length) draw(elapsed / generationMs, now);
    schedule();
  }

  function schedule() {
    const titleActive = titlePlaying();
    if (
      document.hidden ||
      reducedMotion.matches ||
      !(live.size || previous.size || flashes.length || titleActive)
    ) {
      cancelAnimationFrame(frame);
      clearTimeout(simTimer);
      frame = simTimer = 0;
      lastTime = lastPaint = null;
      if (titleBoard) titleBoard.lastTime = null;
    } else if (titleActive || dirty || viewportDirty || tweenVisible || flashes.length || lastTime === null) {
      if (simTimer) clearTimeout(simTimer);
      simTimer = 0;
      if (!frame) frame = requestAnimationFrame(animate);
    } else if (!frame && !simTimer) {
      // Static or offscreen cells only need their next generation.
      simTimer = setTimeout(
        () => {
          simTimer = 0;
          frame = requestAnimationFrame(animate);
        },
        Math.max(0, lastTime + generationMs - elapsed - performance.now()),
      );
    }
  }

  function seedRailWave({ x, y }) {
    if (!board) fit();
    if (!board) return;
    const origin = cellAt(x, y);
    if (!origin) return;
    const seed = railSeeds[Math.floor(Math.random() * railSeeds.length)];
    const vertical = Math.random() < 0.5 ? -1 : 1;
    for (const [dy, row] of seed.entries()) {
      const cy = origin.row + dy * vertical;
      if (cy < 0 || cy >= board.rows) continue;
      for (let dx = 0; dx < row.length && origin.col + dx < board.columns; dx++) {
        if (row[dx] !== "#") continue;
        const id = (cy + 1) * board.stride + origin.col + dx + 1;
        seedCell(id, colonyFlag, dx === 0);
      }
    }
    dirty = true;
  }

  function seedTitle(grid) {
    const cells = new Map();
    const headWidth = titleHead[0].length,
      headCol = grid.startFront - headWidth + 1;
    const wakeWidth = Math.max(0, headCol - seedGap - grid.startCol);
    let slots = wakeWidth * (grid.rows - 2);
    let remaining = Math.round(slots * (0.25 + Math.random() * 0.125));
    // Sample without replacement so the launch has a bounded density on every load.
    for (let row = 1; row < grid.rows - 1; row++) {
      for (let col = 0; col < wakeWidth; col++) {
        if (Math.random() * slots < remaining) {
          const id = (row + 1) * grid.stride + grid.startCol + col + 1;
          cells.set(id, Math.random() < 0.5 ? -matureAge : 0);
          remaining--;
        }
        slots--;
      }
    }
    for (const [dy, row] of titleHead.entries()) {
      for (let dx = 0; dx < row.length; dx++) {
        if (row[dx] !== "#") continue;
        const id = (dy + 2) * grid.stride + headCol + dx + 1;
        cells.set(id, dx < headWidth / 2 ? -matureAge : 0);
      }
    }
    return cells;
  }

  function fitTitle() {
    const { width, height, left } = titleCanvas.getBoundingClientRect();
    if (!width || !height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (
      titleBoard?.width === width &&
      titleBoard.height === height &&
      titleCanvas.width === w &&
      titleCanvas.height === h
    )
      return;
    const pitch = Math.min(5, height / titleRows),
      visibleColumns = Math.ceil(width / pitch);
    const label = titleCanvas.parentElement.querySelector(".wordmark > span").getBoundingClientRect();
    const headWidth = titleHead[0].length;
    const startCol = Math.max(
      0,
      Math.min(visibleColumns - headWidth, Math.floor((label.left - left) / pitch)),
    );
    const headCol = Math.max(
      startCol,
      Math.min(startCol + seedWakeWidth + seedGap, visibleColumns - headWidth),
    );
    const startFront = headCol + headWidth - 1;
    const grid = {
      ...makeGrid(visibleColumns + wakeColumns, titleRows),
      visibleColumns,
      startCol,
      width,
      height,
      pitch,
      startFront,
      front: startFront,
      top: (height - titleRows * pitch) / 2,
      generation: titleBoard?.generation ?? 0,
      elapsed: titleBoard?.elapsed ?? 0,
      lastTime: titleBoard?.lastTime ?? null,
    };
    if (titleBoard) {
      const progress =
        (titleBoard.front - titleBoard.startFront) /
        Math.max(1, titleBoard.visibleColumns - titleBoard.startFront);
      let dx = Math.round(startFront + progress * (visibleColumns - startFront) - titleBoard.front);
      // Keep the visible shape together when a narrower header moves its front toward the left edge.
      let leftmost = Infinity,
        rightmost = -Infinity;
      for (const cells of [titleBoard.live, titleBoard.previous]) {
        for (const id of cells.keys()) {
          const col = (id % titleBoard.stride) - 1;
          if (col < titleBoard.visibleColumns) {
            leftmost = Math.min(leftmost, col);
            rightmost = Math.max(rightmost, col);
          }
        }
      }
      dx = Math.max(-leftmost, Math.min(dx, visibleColumns - 1 - rightmost));
      grid.live = remapCells(titleBoard.live, titleBoard, grid, dx);
      grid.previous = remapCells(titleBoard.previous, titleBoard, grid, dx);
      grid.front = titleBoard.front + dx;
    } else {
      grid.live = seedTitle(grid);
      grid.previous = new Map(grid.live);
    }
    titleBoard = grid;
    if (titleCanvas.width !== w) titleCanvas.width = w;
    if (titleCanvas.height !== h) titleCanvas.height = h;
    titleCtx.setTransform(w / width, 0, 0, h / height, 0, 0);
    titleCtx.clearRect(0, 0, width, height);
    prepareTitle(grid);
    drawTitle();
  }

  function titlePlaying() {
    return titleVisible && titleBoard && (titleBoard.live.size || titleBoard.previous.size);
  }

  function tickTitle(now) {
    const grid = titleBoard;
    if (grid.lastTime !== null) grid.elapsed += Math.min(now - grid.lastTime, generationMs);
    grid.lastTime = now;
    if (grid.elapsed >= generationMs) {
      grid.elapsed -= generationMs;
      grid.previous = grid.live;
      grid.live = nextGeneration(grid, grid.previous, ++grid.generation);
      // Advance the trailing cutoff even if a random collision leaves an oscillator behind.
      let front = grid.front + (grid.generation % 4 === 0 ? 1 : 0),
        onScreen = false;
      for (const id of grid.live.keys()) front = Math.max(front, (id % grid.stride) - 1);
      for (const id of grid.live.keys()) {
        const col = (id % grid.stride) - 1;
        if (col <= front - wakeColumns) grid.live.delete(id);
        else if (col < grid.visibleColumns) onScreen = true;
      }
      if (!onScreen) grid.live.clear();
      grid.front = front;
      prepareTitle(grid);
    }
    drawTitle();
  }

  function prepareTitle(grid) {
    const layers = [],
      size = grid.pitch * 0.62;
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    function pixel(id, born, phase) {
      const age = grid.generation - born - (phase === 2 ? 1 : 0);
      const mature = age >= matureAge;
      const color = mature ? "header-cool" : "header";
      const key = (mature ? 3 : 0) + phase;
      layers[key] ??= { color, phase, path: new Path2D() };
      const x = ((id % grid.stride) - 0.5) * grid.pitch,
        y = grid.top + (Math.floor(id / grid.stride) - 0.5) * grid.pitch;
      layers[key].path.rect(x - size / 2, y - size / 2, size, size);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    for (const [id, born] of grid.live) pixel(id, born, grid.previous.has(id) ? 0 : 1);
    for (const [id, born] of grid.previous) if (!grid.live.has(id)) pixel(id, born, 2);
    grid.layers = layers.filter(Boolean);
    grid.area =
      left <= right ? [left - size, top - size, right - left + 2 * size, bottom - top + 2 * size] : null;
  }

  function drawTitle() {
    const grid = titleBoard;
    if (grid.painted) titleCtx.clearRect(...grid.painted);
    grid.painted = grid.area;
    const progress = grid.elapsed / generationMs,
      t = progress * progress * (3 - 2 * progress);
    for (const layer of grid.layers) {
      const weight = layer.phase === 0 ? 1 : layer.phase === 1 ? t : 1 - t;
      if (!weight) continue;
      titleCtx.fillStyle = palette[layer.color];
      titleCtx.globalAlpha = 0.76 * weight;
      titleCtx.fill(layer.path);
    }
  }

  function measureRail() {
    if (!pulse) return;
    const top = pulse.getBoundingClientRect().top,
      box = canvas.getBoundingClientRect();
    const spacing = parseFloat(getComputedStyle(pulse).getPropertyValue("--pulse-step"));
    railStops = junctions.map((junction) => {
      const r = junction.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top, offset: (r.top - top) / spacing };
    });
    lastRailCycle = null;
    checkRailCrossings();
  }

  function checkRailCrossings() {
    clearTimeout(railTimer);
    const timing = railAnimation?.effect.getComputedTiming();
    if (timing?.progress == null || !railStops.length || railAnimation.playState === "paused") return;
    const cycle = timing.currentIteration + timing.progress;
    let remaining = 1;
    for (const stop of railStops) {
      const at = cycle + stop.offset;
      if (lastRailCycle !== null && Math.floor(at) > Math.floor(lastRailCycle + stop.offset))
        seedRailWave(stop);
      remaining = Math.min(remaining, 1 - (at - Math.floor(at)));
    }
    lastRailCycle = cycle;
    // Sample the CSS timeline again at the next junction, accounting for a delayed wake.
    railTimer = setTimeout(
      checkRailCrossings,
      Math.max(16, Math.ceil((remaining * timing.duration) / railAnimation.playbackRate)),
    );
    if (dirty) schedule();
  }

  function syncRail() {
    railAnimation =
      pulse && !document.hidden && !reducedMotion.matches && !rail.hasAttribute("data-flight-paused")
        ? pulse
            .getAnimations?.({ subtree: true })
            .find((animation) => animation.animationName === "console-project-pulse")
        : null;
    lastRailCycle = null;
    checkRailCrossings();
    schedule();
  }

  const corner = document.querySelector(".life-corner");
  let cornerVisible = false,
    cornerStarted = false;
  const cornerObserver =
    corner &&
    new IntersectionObserver(([entry]) => {
      cornerVisible = entry.isIntersecting;
      startCorner();
    });
  function generate(reportSeed = false) {
    if (document.hidden || reducedMotion.matches) return;
    if (!board) fit();
    if (!board) return;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    let state = seed;
    const { rows, columns, stride } = board;
    const width = Math.min(20, Math.ceil(columns / 2));
    const height = Math.min(14, rows);
    const threshold = 0.32 * 2 ** 32;
    for (let y = 0; y < height; y++) {
      const span = Math.ceil(width * Math.sqrt(1 - (y / height) ** 2));
      for (let x = 0; x < span; x++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        if (state >= threshold) continue;
        const id = (rows - y) * stride + columns - x;
        seedCell(id, colonyFlag, true);
      }
    }
    cornerStarted = dirty = true;
    cornerObserver?.disconnect();
    schedule();
    if (reportSeed) {
      const status = `Сид 0x${seed.toString(16).padStart(8, "0").toUpperCase()}`;
      generateButton.title = `${generateButton.getAttribute("aria-label")} · ${status}`;
      document.getElementById("life-status").value = status;
    }
  }

  function startCorner() {
    if (cornerVisible && !cornerStarted) generate();
  }
  generateButton?.addEventListener("click", () => generate(true));
  if (corner) cornerObserver.observe(corner);
  if (titleCtx) {
    new ResizeObserver(fitTitle).observe(titleCanvas);
    new IntersectionObserver(([entry]) => {
      titleVisible = entry.isIntersecting;
      if (titleBoard) titleBoard.lastTime = null;
      schedule();
    }).observe(titleCanvas);
    fitTitle();
  }
  for (const surface of surfaces) {
    surface.addEventListener("pointermove", trace, { passive: true });
    for (const event of ["pointerleave", "pointercancel"]) {
      surface.addEventListener(event, () => {
        lastPoint = null;
      });
    }
  }
  function viewportChanged() {
    lastPoint = null;
    if (board) {
      measureViewport();
      schedule();
    }
  }
  window.addEventListener("scroll", viewportChanged, { passive: true });
  window.addEventListener("resize", viewportChanged, { passive: true });
  const resize = new ResizeObserver(() => {
    measureRail();
    if (board) fit();
  });
  resize.observe(document.body);
  for (const surface of surfaces) resize.observe(surface);
  if (pulse) {
    resize.observe(rail);
    for (const junction of junctions) resize.observe(junction.parentElement);
    pulse.addEventListener("animationstart", syncRail);
    pulse.addEventListener("animationiteration", checkRailCrossings);
    new MutationObserver(syncRail).observe(rail, {
      attributes: true,
      attributeFilter: ["data-flight-paused"],
    });
    measureRail();
    syncRail();
  }
  document.addEventListener("visibilitychange", () => {
    lastPoint = null;
    startCorner();
    syncRail();
  });
  reducedMotion.addEventListener("change", () => {
    syncRail();
    if (!reducedMotion.matches) {
      startCorner();
      return;
    }
    dirty = false;
    flashes.length = 0;
    live.clear();
    previous.clear();
    board = lastPoint = null;
    clearAreas = [];
    paintedAreas = [];
    viewportDirty = tweenVisible = false;
    elapsed = 0;
    canvas.width = canvas.height = 1;
    if (titleBoard) {
      titleBoard.previous = titleBoard.live;
      titleBoard.elapsed = 0;
      prepareTitle(titleBoard);
      drawTitle();
    }
  });
})();
