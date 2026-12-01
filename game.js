(() => {
  "use strict";

  const SIZE = 96;
  const FIELD_OF_VIEW = Math.PI / 2.8;
  const SAVE_KEY = "vallee-sauvage-save-v1";
  const SLOT_TYPES = ["dirt", "stone", "wood", "leaves", "torch", "flower"];
  const ITEMS = {
    dirt: { label: "Terre", glyph: "🟫", color: "#846044" },
    stone: { label: "Pierre", glyph: "🪨", color: "#88908b" },
    wood: { label: "Bois", glyph: "🪵", color: "#9b7047" },
    leaves: { label: "Feuilles", glyph: "🌿", color: "#659a50" },
    torch: { label: "Torche", glyph: "🔥", color: "#daa15c" },
    flower: { label: "Fleur", glyph: "🌼", color: "#c5a85c" },
    apple: { label: "Pomme", glyph: "🍎", color: "#cb6656" },
    pickaxe: { label: "Pioche", glyph: "⛏️", color: "#a9b5b0" }
  };
  const MOB_TYPES = {
    sheep: { label: "Mouton", glyph: "🐑", peaceful: true },
    rabbit: { label: "Lapin", glyph: "🐇", peaceful: true },
    fox: { label: "Renard", glyph: "🦊", peaceful: true },
    zombie: { label: "Ombre", glyph: "🧟", peaceful: false }
  };

  const canvas = document.querySelector("#world");
  const ctx = canvas.getContext("2d");
  const mini = document.querySelector("#minimap");
  const miniCtx = mini.getContext("2d");
  const wrap = document.querySelector("#canvas-wrap");
  const ui = {
    seed: document.querySelector("#seed-label"),
    position: document.querySelector("#position-label"),
    health: document.querySelector("#health-value"),
    hudHealth: document.querySelector("#hud-health"),
    healthMeter: document.querySelector("#health-meter"),
    energy: document.querySelector("#energy-value"),
    hudEnergy: document.querySelector("#hud-energy"),
    energyMeter: document.querySelector("#energy-meter"),
    inventory: document.querySelector("#inventory-list"),
    inventoryCount: document.querySelector("#inventory-count"),
    hotbar: document.querySelector("#hotbar"),
    biome: document.querySelector("#biome-label"),
    biomeIcon: document.querySelector("#biome-icon"),
    time: document.querySelector("#time-label"),
    mobs: document.querySelector("#mob-list"),
    mobCount: document.querySelector("#mob-count"),
    exploreProgress: document.querySelector("#explore-progress"),
    exploreMeter: document.querySelector("#explore-meter"),
    placedProgress: document.querySelector("#placed-progress"),
    placedMeter: document.querySelector("#placed-meter"),
    quest: document.querySelector("#quest-label"),
    prompt: document.querySelector("#interaction-prompt"),
    message: document.querySelector("#center-message"),
    paused: document.querySelector("#paused-overlay"),
    toast: document.querySelector("#toast"),
    backdrop: document.querySelector("#modal-backdrop"),
    modalTitle: document.querySelector("#modal-title"),
    modalEyebrow: document.querySelector("#modal-eyebrow"),
    modalContent: document.querySelector("#modal-content")
  };

  let seed = randomSeed();
  let random = seededRandom(seed);
  let world = [];
  let player = { x: 48, y: 48, health: 100, energy: 100, heading: 0, pitch: 0 };
  let inventory = { dirt: 10, stone: 5, wood: 6, leaves: 0, torch: 3, flower: 0, apple: 3, pickaxe: 0 };
  let mobs = [];
  let selectedSlot = 0;
  let started = false;
  let paused = false;
  let soundOn = false;
  let placedCount = 0;
  let dayMinutes = 8 * 60;
  let explored = new Set();
  let lastFrame = 0;
  let lastUiUpdate = 0;
  let lastAutoSave = 0;
  let toastTimer = 0;
  let audioContext;
  let minimapBase;
  const keys = new Set();
  let modHandlers = new Map();
  const MOD_EVENTS = new Set(["mod:load", "game:start", "player:mine", "player:place"]);

  function randomSeed() {
    return Math.floor(Math.random() * 2_000_000_000) + 1;
  }

  function seededRandom(initial) {
    let value = initial >>> 0;
    return () => {
      value += 0x6d2b79f5;
      let n = value;
      n = Math.imul(n ^ (n >>> 15), n | 1);
      n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash(x, y, salt = 0) {
    let n = Math.imul(x ^ (seed + salt), 0x45d9f3b);
    n = Math.imul(n ^ y, 0x45d9f3b);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967295;
  }

  function smoothNoise(x, y, scale, salt) {
    const gx = x / scale;
    const gy = y / scale;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const easeX = fx * fx * (3 - 2 * fx);
    const easeY = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, salt);
    const b = hash(ix + 1, iy, salt);
    const c = hash(ix, iy + 1, salt);
    const d = hash(ix + 1, iy + 1, salt);
    const top = a + (b - a) * easeX;
    const bottom = c + (d - c) * easeX;
    return top + (bottom - top) * easeY;
  }

  function terrainAt(x, y) {
    const broad = smoothNoise(x, y, 19, 17);
    const detail = smoothNoise(x, y, 7, 31);
    const ridge = Math.abs(smoothNoise(x, y, 13, 61) - 0.5) * 2;
    const height = Math.max(0, Math.min(5, Math.floor(broad * 4 + detail * 1.5 + ridge * 0.55 - 1)));
    const biomeNoise = smoothNoise(x, y, 31, 123);
    let biome = "meadow";
    if (biomeNoise > 0.69 && (x + y) % 4 !== 0) biome = "forest";
    else if (biomeNoise < 0.16 && x > 47) biome = "snow";
    else if (y < 13 && x > 54) biome = "desert";
    const channel = Math.abs(y - (42 + Math.sin(x / 8) * 9 + Math.cos(x / 15) * 4));
    const isWater = (height < 1 && channel > 3) || (channel < 1.5 && x > 4 && x < 91);
    const surface = isWater ? "water" :
      biome === "snow" ? "snow" : biome === "desert" ? "sand" :
        biome === "forest" ? "forest" : height > 3 ? "rock" : "grass";
    return { height, biome, surface };
  }

  function generateWorld() {
    random = seededRandom(seed);
    world = new Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const terrain = terrainAt(x, y);
        const layers = terrain.surface === "water"
          ? [{ type: "sand" }, { type: "water" }]
          : [{ type: "stone" }, { type: terrain.surface === "grass" || terrain.surface === "forest" ? "dirt" : terrain.surface }, { type: terrain.surface }];
        const treeChance = terrain.biome === "forest" ? 0.16 : terrain.biome === "meadow" ? 0.025 : 0;
        const featureRoll = random();
        let feature = null;
        if (terrain.surface !== "water" && terrain.surface !== "rock") {
          if (featureRoll < treeChance && !(Math.abs(x - 48) < 4 && Math.abs(y - 48) < 4)) {
            feature = { type: "tree", health: 3 };
          } else if (featureRoll < treeChance + 0.045) {
            feature = { type: random() > 0.6 ? "flower" : "rock" };
          }
        }
        world[y * SIZE + x] = {
          ...terrain,
          layers,
          feature,
          baseLayerCount: layers.length,
          baseFeature: feature ? { ...feature } : null,
          placed: false
        };
      }
    }
    mobs = [];
    const spawns = [
      ["sheep", 13], ["rabbit", 12], ["fox", 5], ["zombie", 4]
    ];
    for (const [type, count] of spawns) {
      for (let i = 0; i < count; i += 1) {
        let x = 0;
        let y = 0;
        for (let attempt = 0; attempt < 120; attempt += 1) {
          x = 5 + Math.floor(random() * (SIZE - 10));
          y = 5 + Math.floor(random() * (SIZE - 10));
          const tile = getTile(x, y);
          if (tile && tile.surface !== "water" && !tile.feature && Math.abs(x - 48) + Math.abs(y - 48) > 8) break;
        }
        mobs.push({ id: `${type}-${i}`, type, x, y, targetX: x, targetY: y, cooldown: random() * 3, hp: 2 });
      }
    }
    drawMinimapBase();
    explored = new Set();
    document.querySelector("#seed-label").textContent = `Graine ${seed} · Vallée 96 × 96`;
  }

  function getTile(x, y) {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return null;
    return world[y * SIZE + x];
  }

  function topType(tile) {
    return tile?.layers[tile.layers.length - 1]?.type || tile?.surface || "grass";
  }

  function topLevel(tile) {
    return (tile?.height || 0) * 0.55 + (tile?.layers.length || 0) * 0.23;
  }

  function resizeCanvas() {
    const rect = wrap.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    render();
  }

  function drawFirstPersonWorld(width, height, night) {
    const horizon = height * (0.42 - player.pitch * 0.5);
    const focalLength = width / (2 * Math.tan(FIELD_OF_VIEW / 2));
    const currentTile = getTile(Math.round(player.x), Math.round(player.y));
    const eyeHeight = topLevel(currentTile) + 1.55;
    const directionX = Math.sin(player.heading);
    const directionY = -Math.cos(player.heading);
    const rightX = Math.cos(player.heading);
    const rightY = Math.sin(player.heading);
    const sky = ctx.createLinearGradient(0, 0, 0, horizon * 1.4);
    sky.addColorStop(0, night > 0.1 ? "#172435" : "#71a6c1");
    sky.addColorStop(1, night > 0.1 ? "#71808a" : "#c2d4bd");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = night > 0 ? `rgba(15, 25, 39, ${night * 0.4})` : "#0000";
    if (night > 0) ctx.fillRect(0, 0, width, horizon);
    ctx.fillStyle = "#81916d";
    ctx.fillRect(0, horizon, width, height - horizon);

    const rayStep = width > 900 ? 2 : 1;
    const maxDistance = 32;
    for (let screenX = 0; screenX < width; screenX += rayStep) {
      const cameraX = (screenX + rayStep / 2 - width / 2) / focalLength;
      const rayAngle = player.heading + Math.atan(cameraX);
      const rayX = Math.sin(rayAngle);
      const rayY = -Math.cos(rayAngle);
      let cellX = Math.floor(player.x);
      let cellY = Math.floor(player.y);
      const stepX = Math.sign(rayX) || 1;
      const stepY = Math.sign(rayY) || 1;
      const deltaX = rayX === 0 ? Infinity : Math.abs(1 / rayX);
      const deltaY = rayY === 0 ? Infinity : Math.abs(1 / rayY);
      let sideX = rayX === 0 ? Infinity : (rayX > 0 ? cellX + 1 - player.x : player.x - cellX) * deltaX;
      let sideY = rayY === 0 ? Infinity : (rayY > 0 ? cellY + 1 - player.y : player.y - cellY) * deltaY;
      let lastLevel = topLevel(currentTile);
      let previousFloorY = height;

      while (Math.min(sideX, sideY) < maxDistance) {
        let distance;
        let side;
        if (sideX < sideY) {
          distance = sideX;
          sideX += deltaX;
          cellX += stepX;
          side = 0;
        } else {
          distance = sideY;
          sideY += deltaY;
          cellY += stepY;
          side = 1;
        }
        const tile = getTile(cellX, cellY);
        if (!tile) break;
        distance *= Math.cos(rayAngle - player.heading);
        const level = topLevel(tile);
        const floorY = horizon + (eyeHeight - level) * focalLength / Math.max(distance, 0.35);
        const left = screenX;
        const stripWidth = Math.min(rayStep + 1, width - screenX);

        if (Math.abs(level - lastLevel) > 0.08) {
          const highY = horizon + (eyeHeight - Math.max(level, lastLevel)) * focalLength / Math.max(distance, 0.35);
          const lowY = horizon + (eyeHeight - Math.min(level, lastLevel)) * focalLength / Math.max(distance, 0.35);
          const wallColor = groundColor(level > lastLevel ? topType(tile) : topType(getTile(cellX - (side === 0 ? stepX : 0), cellY - (side === 1 ? stepY : 0))), cellX, cellY);
          ctx.globalAlpha = side === 0 ? 0.82 : 0.66;
          ctx.fillStyle = wallColor;
          ctx.fillRect(left, Math.max(0, highY), stripWidth, Math.max(1, Math.min(height, lowY) - Math.max(0, highY)));
          ctx.globalAlpha = 1;
        }

        const bandTop = Math.max(0, Math.min(previousFloorY, floorY));
        const bandBottom = Math.min(height, Math.max(previousFloorY, floorY));
        if (bandBottom > bandTop) {
          const shade = Math.max(0.42, 1 - distance / 54 - night * 0.35);
          ctx.globalAlpha = shade;
          ctx.fillStyle = groundColor(topType(tile), cellX, cellY);
          ctx.fillRect(left, bandTop, stripWidth, bandBottom - bandTop + 1);
          ctx.globalAlpha = 1;
          if (topType(tile) === "water") {
            ctx.fillStyle = `rgba(71, 157, 170, ${Math.max(0.22, 0.68 - distance / 55)})`;
            ctx.fillRect(left, bandTop, stripWidth, bandBottom - bandTop + 1);
          }
        }
        previousFloorY = floorY;
        lastLevel = level;
      }
    }

    ctx.fillStyle = `rgba(15, 25, 39, ${night * 0.28})`;
    if (night > 0) ctx.fillRect(0, horizon, width, height - horizon);

    const sprites = [];
    for (let y = Math.max(0, Math.floor(player.y - maxDistance)); y < Math.min(SIZE, player.y + maxDistance); y += 1) {
      for (let x = Math.max(0, Math.floor(player.x - maxDistance)); x < Math.min(SIZE, player.x + maxDistance); x += 1) {
        const tile = getTile(x, y);
        if (tile?.feature) sprites.push({ x: x + 0.5, y: y + 0.5, type: tile.feature.type, level: topLevel(tile), distance: Math.hypot(x + 0.5 - player.x, y + 0.5 - player.y) });
      }
    }
    for (const mob of mobs) {
      sprites.push({ x: mob.x, y: mob.y, type: mob.type, level: topLevel(getTile(Math.round(mob.x), Math.round(mob.y))), distance: Math.hypot(mob.x - player.x, mob.y - player.y) });
    }
    sprites.sort((a, b) => b.distance - a.distance);
    for (const sprite of sprites) {
      const dx = sprite.x - player.x;
      const dy = sprite.y - player.y;
      const depth = dx * directionX + dy * directionY;
      if (depth < 0.45 || depth > maxDistance) continue;
      const lateral = dx * rightX + dy * rightY;
      const centerX = width / 2 + lateral * focalLength / depth;
      const baseY = horizon + (eyeHeight - sprite.level) * focalLength / depth;
      const scale = focalLength / depth;
      const spriteWidth = Math.max(2, scale * (sprite.type === "tree" ? 0.8 : 0.62));
      const spriteHeight = scale * (sprite.type === "tree" ? 3.1 : sprite.type === "rock" ? 0.5 : 1.05);
      if (centerX + spriteWidth < 0 || centerX - spriteWidth > width || baseY < 0) continue;
      if (sprite.type === "tree") {
        ctx.fillStyle = "#64462f";
        ctx.fillRect(centerX - spriteWidth * 0.12, baseY - spriteHeight * 0.56, spriteWidth * 0.24, spriteHeight * 0.56);
        ctx.fillStyle = "#285638";
        ctx.beginPath();
        ctx.moveTo(centerX, baseY - spriteHeight);
        ctx.lineTo(centerX + spriteWidth * 0.58, baseY - spriteHeight * 0.48);
        ctx.lineTo(centerX + spriteWidth * 0.4, baseY - spriteHeight * 0.16);
        ctx.lineTo(centerX - spriteWidth * 0.4, baseY - spriteHeight * 0.16);
        ctx.lineTo(centerX - spriteWidth * 0.58, baseY - spriteHeight * 0.48);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#417347";
        ctx.beginPath();
        ctx.moveTo(centerX, baseY - spriteHeight);
        ctx.lineTo(centerX + spriteWidth * 0.43, baseY - spriteHeight * 0.55);
        ctx.lineTo(centerX - spriteWidth * 0.43, baseY - spriteHeight * 0.55);
        ctx.closePath();
        ctx.fill();
      } else if (sprite.type === "flower" || sprite.type === "rock") {
        ctx.fillStyle = sprite.type === "flower" ? "#f5d875" : "#9ba39a";
        ctx.beginPath();
        ctx.ellipse(centerX, baseY - spriteHeight * 0.45, spriteWidth * 0.35, spriteHeight * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.font = `${Math.max(12, spriteHeight * 0.82)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(MOB_TYPES[sprite.type].glyph, centerX, baseY);
      }
    }
  }

  function groundColor(type, x, y) {
    const variation = hash(x, y, 511) * 13 - 6;
    const colors = {
      grass: ["#6eab5d", "#73ae60", "#68a855"],
      forest: ["#508b4d", "#5a9653", "#4d8748"],
      dirt: ["#98734e", "#8d6948", "#a17b51"],
      stone: ["#858e85", "#78847e", "#91988e"],
      rock: ["#777f76", "#6e7770", "#858c81"],
      sand: ["#d0bc83", "#c5b277", "#d7c58d"],
      snow: ["#d4dfd4", "#c8d7ce", "#e0e7dc"],
      water: ["#579fa1", "#519697", "#63a9a7"],
      wood: ["#987047", "#8a613c", "#a47d4f"],
      leaves: ["#50864b", "#5b9353", "#477c43"],
      torch: ["#c18a48", "#aa7640", "#d09b53"],
      flower: ["#75a95d", "#6ea456", "#7bb163"]
    };
    const selected = colors[type] || colors.grass;
    const index = Math.floor((variation + 6) / 5);
    return selected[Math.min(selected.length - 1, index)];
  }

  function nightFactor() {
    const hour = dayMinutes / 60;
    if (hour < 5 || hour > 20) return 0.54;
    if (hour < 7) return 0.54 + (7 - hour) * 0.18;
    if (hour > 18) return 0.54 + (hour - 18) * 0.18;
    return 0;
  }

  function render() {
    if (!world.length) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.width / ratio;
    const height = canvas.height / ratio;
    if (!width || !height) return;
    drawFirstPersonWorld(width, height, nightFactor());
    drawMinimap();
  }

  function targetedTile(maxDistance = 4) {
    const directionX = Math.sin(player.heading);
    const directionY = -Math.cos(player.heading);
    let previousX = Math.floor(player.x);
    let previousY = Math.floor(player.y);
    for (let distance = 0.25; distance <= maxDistance; distance += 0.12) {
      const x = Math.floor(player.x + directionX * distance);
      const y = Math.floor(player.y + directionY * distance);
      if (x === previousX && y === previousY) continue;
      previousX = x;
      previousY = y;
      if (getTile(x, y)) return { x, y };
    }
    return null;
  }

  function drawMinimap() {
    const w = mini.width;
    const h = mini.height;
    const scale = w / SIZE;
    if (minimapBase) miniCtx.drawImage(minimapBase, 0, 0, w, h);
    else miniCtx.clearRect(0, 0, w, h);
    miniCtx.fillStyle = "#f2dc85";
    miniCtx.beginPath();
    miniCtx.arc(player.x * scale, player.y * scale, 2.8, 0, Math.PI * 2);
    miniCtx.fill();
    miniCtx.strokeStyle = "#fff6bf";
    miniCtx.lineWidth = 1;
    miniCtx.beginPath();
    miniCtx.arc(player.x * scale, player.y * scale, 5, 0, Math.PI * 2);
    miniCtx.stroke();
  }

  function drawMinimapBase() {
    minimapBase = document.createElement("canvas");
    minimapBase.width = mini.width;
    minimapBase.height = mini.height;
    const baseCtx = minimapBase.getContext("2d");
    const scale = mini.width / SIZE;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const tile = getTile(x, y);
        const colors = { water: "#579c9b", grass: "#76aa5d", forest: "#467b47", snow: "#cbd8cf", sand: "#ceb87b", rock: "#777f76" };
        baseCtx.fillStyle = colors[tile.surface] || "#76aa5d";
        baseCtx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale));
      }
    }
  }

  function accessibleTile(x, y, range = 4) {
    if (!getTile(x, y)) return false;
    const distance = Math.abs(x - player.x) + Math.abs(y - player.y);
    if (distance > range) {
      showToast("C'est un peu loin… approche-toi.");
      return false;
    }
    return true;
  }

  function mineAt(x, y) {
    if (!started || paused || !accessibleTile(x, y)) return;
    const tile = getTile(x, y);
    if (tile.feature?.type === "tree") {
      tile.feature.health -= inventory.pickaxe ? 2 : 1;
      player.energy = Math.max(0, player.energy - 3);
      if (tile.feature.health <= 0) {
        tile.feature = null;
        inventory.wood += 3;
        inventory.leaves += 2;
        showToast("Arbre récolté : +3 bois, +2 feuilles");
      } else {
        showToast(`Tu récoltes le bois… (${tile.feature.health} coups restants)`);
      }
      sound("wood");
      updateUi();
      emitModEvent("player:mine", { x, y, type: "tree" });
      return;
    }
    if (tile.feature?.type === "flower") {
      tile.feature = null;
      inventory.flower += 1;
      showToast("Une jolie fleur rejoint ton sac.");
      sound("collect");
      updateUi();
      emitModEvent("player:mine", { x, y, type: "flower" });
      return;
    }
    if (tile.feature?.type === "rock") {
      tile.feature = null;
      inventory.stone += 1;
      showToast("Pierre récoltée : +1");
      sound("collect");
      updateUi();
      emitModEvent("player:mine", { x, y, type: "rock" });
      return;
    }
    if (topType(tile) === "water") {
      showToast("L'eau ne se mine pas. Trouve un autre endroit !");
      return;
    }
    if (tile.layers.length <= 1) {
      showToast("Il y a encore de la roche en dessous.");
      return;
    }
    const removed = tile.layers.pop();
    if (removed.type === "stone" || removed.type === "rock") inventory.stone += inventory.pickaxe ? 2 : 1;
    else if (removed.type === "wood") inventory.wood += 1;
    else if (removed.type === "leaves") inventory.leaves += 1;
    else inventory.dirt += 1;
    player.energy = Math.max(0, player.energy - 2);
    showToast(`+1 ${ITEMS[removed.type]?.label || "terre"}`);
    sound("mine");
    updateUi();
    emitModEvent("player:mine", { x, y, type: removed.type });
  }

  function placeAt(x, y) {
    if (!started || paused || !accessibleTile(x, y, 3)) return;
    const tile = getTile(x, y);
    const block = SLOT_TYPES[selectedSlot];
    if (tile.feature?.type === "tree") {
      showToast("Il faut d'abord dégager cet emplacement.");
      return;
    }
    if (tile.surface === "water") {
      showToast("Tu ne peux pas construire sur l'eau.");
      return;
    }
    if (Math.abs(x - player.x) + Math.abs(y - player.y) < 1.15) {
      showToast("Laisse un peu de place autour de toi.");
      return;
    }
    if (inventory[block] < 1) {
      showToast(`Tu n'as plus de ${ITEMS[block].label.toLowerCase()}. Récolte-en d'abord.`);
      return;
    }
    tile.layers.push({ type: block });
    tile.placed = true;
    inventory[block] -= 1;
    placedCount += 1;
    player.energy = Math.max(0, player.energy - 1);
    showToast(`${ITEMS[block].label} posé avec soin.`);
    sound("place");
    updateUi();
    emitModEvent("player:place", { x, y, type: block });
  }

  function interact() {
    if (!started || paused) return;
    const nearby = mobs
      .filter(mob => MOB_TYPES[mob.type].peaceful && Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3)
      .sort((a, b) => Math.abs(a.x - player.x) + Math.abs(a.y - player.y) - Math.abs(b.x - player.x) - Math.abs(b.y - player.y))[0];
    if (!nearby) {
      showToast("Aucun animal à proximité. Explore les alentours !");
      return;
    }
    if (nearby.type === "sheep") {
      inventory.leaves += 1;
      showToast("Le mouton te salue : il t'offre une feuille. 🐑");
    } else if (nearby.type === "rabbit") {
      inventory.apple += 1;
      showToast("Le lapin a trouvé une pomme pour toi ! 🐇");
    } else {
      inventory.wood += 1;
      showToast("Le renard partage une branche. 🦊");
    }
    sound("collect");
    updateUi();
  }

  function attack() {
    if (!started || paused) return;
    const target = mobs.find(mob => mob.type === "zombie" &&
      Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3);
    if (!target) {
      showToast("Aucune ombre assez proche.");
      return;
    }
    target.hp -= inventory.pickaxe ? 2 : 1;
    if (target.hp <= 0) {
      mobs = mobs.filter(mob => mob !== target);
      inventory.stone += 1;
      showToast("Ombre dissipée. +1 pierre");
    } else {
      showToast("Tu repousses une ombre. Elle revient à la charge !");
    }
    sound("mine");
    updateUi();
  }

  function craft(recipe) {
    const recipes = {
      torch: { costs: { wood: 2, stone: 1 }, output: { torch: 4 }, label: "4 torches" },
      pickaxe: { costs: { wood: 2, stone: 3 }, output: { pickaxe: 1 }, label: "une pioche" },
      apple: { costs: { flower: 2, apple: 0 }, output: { apple: 2 }, label: "2 pommes" }
    };
    const item = recipes[recipe];
    if (!item || Object.entries(item.costs).some(([resource, amount]) => inventory[resource] < amount)) {
      showToast("Il te manque des matériaux pour cette recette.");
      return;
    }
    for (const [resource, amount] of Object.entries(item.costs)) inventory[resource] -= amount;
    for (const [resource, amount] of Object.entries(item.output)) inventory[resource] += amount;
    showToast(`Fabriqué : ${item.label} !`);
    sound("collect");
    updateUi();
    openCraftModal();
  }

  function selectedItem() {
    return SLOT_TYPES[selectedSlot];
  }

  function updateUi() {
    ui.position.textContent = `Coordonnées : ${Math.round(player.x)}, ${Math.round(player.y)}`;
    ui.health.textContent = `${Math.round(player.health)}%`;
    ui.hudHealth.textContent = Math.round(player.health);
    ui.healthMeter.style.width = `${player.health}%`;
    ui.energy.textContent = `${Math.round(player.energy)}%`;
    ui.hudEnergy.textContent = Math.round(player.energy);
    ui.energyMeter.style.width = `${player.energy}%`;
    const total = Object.values(inventory).reduce((sum, amount) => sum + amount, 0);
    ui.inventoryCount.textContent = `${total} objets`;
    ui.inventory.innerHTML = Object.entries(inventory)
      .filter(([, amount]) => amount > 0)
      .map(([type, amount]) => `<div class="inventory-item"><span class="item-icon" style="color:${ITEMS[type].color}">${ITEMS[type].glyph}</span><strong>${ITEMS[type].label}</strong><small>× ${amount}</small></div>`)
      .join("") || '<div class="inventory-item"><small>Ton sac est vide.</small></div>';
    ui.hotbar.innerHTML = SLOT_TYPES.map((type, index) =>
      `<button class="hotbar-slot ${index === selectedSlot ? "selected" : ""}" data-slot="${index}" aria-label="${index + 1} ${ITEMS[type].label}, ${inventory[type]} disponibles"><span class="slot-key">${index + 1}</span><span class="slot-glyph">${ITEMS[type].glyph}</span><span class="slot-count">${inventory[type]}</span></button>`
    ).join("");
    const currentHour = Math.floor(dayMinutes / 60) % 24;
    const currentMinute = Math.floor(dayMinutes % 60);
    const day = Math.floor(dayMinutes / 1440) + 1;
    const period = currentHour >= 19 || currentHour < 6;
    ui.time.textContent = `Jour ${day} · ${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;
    ui.biome.textContent = ({ meadow: "Prairie lumineuse", forest: "Forêt murmurante", snow: "Hauts sommets", desert: "Dunes dorées" })[getTile(Math.round(player.x), Math.round(player.y))?.biome] || "Prairie lumineuse";
    ui.biomeIcon.textContent = ({ meadow: "🌿", forest: "🌲", snow: "❄️", desert: "🏜️" })[getTile(Math.round(player.x), Math.round(player.y))?.biome] || "🌿";
    document.querySelector("#weather-label").textContent = period ? "Nuit étoilée" : "Doux et ensoleillé";
    document.querySelector(".weather-icon").textContent = period ? "☾" : "☀";
    document.querySelector(".weather-degree").textContent = period ? "12°" : "22°";
    ui.mobCount.textContent = mobs.length;
    ui.mobs.innerHTML = mobs.slice(0, 4).map(mob => {
      const type = MOB_TYPES[mob.type];
      const distance = Math.round(Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y));
      return `<div class="mob-row"><span class="mob-face">${type.glyph}</span><div><strong>${type.label}</strong><small>${distance < 7 ? "Tout près" : `${distance} pas d'ici`}</small></div><i class="mob-status ${type.peaceful ? "" : "danger"}"></i></div>`;
    }).join("") || '<div class="mob-row"><small>La vallée est calme pour le moment.</small></div>';
    ui.exploreProgress.textContent = `${explored.size} tuiles découvertes · vallée 96 × 96`;
    ui.exploreMeter.style.width = `${Math.min(100, explored.size / (SIZE * SIZE) * 100)}%`;
    ui.placedProgress.textContent = `${placedCount} blocs posés`;
    ui.placedMeter.style.width = `${Math.min(100, placedCount * 5)}%`;
    ui.quest.textContent = placedCount > 0 ? `Tu as posé ${placedCount} bloc${placedCount > 1 ? "s" : ""}. Continue à bâtir !` : "Explore, récolte et donne vie à ton refuge.";
    const nearAnimal = mobs.some(mob => MOB_TYPES[mob.type].peaceful && Math.abs(mob.x - player.x) + Math.abs(mob.y - player.y) < 3);
    ui.prompt.classList.toggle("hidden", !started || paused || !nearAnimal);
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => ui.toast.classList.remove("visible"), 1900);
  }

  function createModApi(handlers) {
    return Object.freeze({
      on(eventName, handler) {
        if (!MOD_EVENTS.has(eventName)) {
          throw new Error(`Événement de mod inconnu : ${eventName}`);
        }
        if (typeof handler !== "function") {
          throw new TypeError("Le gestionnaire d'événement doit être une fonction.");
        }
        const listeners = handlers.get(eventName) || [];
        listeners.push(handler);
        handlers.set(eventName, listeners);
      },
      notify(message) {
        if (typeof message !== "string" || !message.trim()) {
          throw new TypeError("Le message du mod doit être une chaîne non vide.");
        }
        showToast(message.slice(0, 180));
      },
      getPlayer() {
        const tile = getTile(Math.round(player.x), Math.round(player.y));
        return Object.freeze({
          x: player.x,
          y: player.y,
          health: player.health,
          energy: player.energy,
          biome: tile?.biome || "meadow"
        });
      },
      getInventory() {
        return Object.freeze({ ...inventory });
      },
      addItem(item, amount = 1) {
        if (!Object.hasOwn(inventory, item) || !Number.isInteger(amount) || amount < 1 || amount > 99) {
          throw new TypeError("Objet ou quantité invalide (quantité : 1 à 99).");
        }
        const added = Math.min(amount, 99999 - inventory[item]);
        inventory[item] += added;
        updateUi();
        return added > 0;
      }
    });
  }

  function emitModEvent(eventName, detail = {}) {
    for (const handler of [...(modHandlers.get(eventName) || [])]) {
      try {
        handler(Object.freeze({ ...detail }));
      } catch (error) {
        console.error(`Erreur dans le mod JavaScript (${eventName}).`, error);
        showToast("Erreur dans le mod JavaScript (voir la console).");
      }
    }
  }

  function sound(kind) {
    if (!soundOn) return;
    try {
      audioContext ||= new AudioContext();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = kind === "mine" ? 180 : kind === "wood" ? 250 : kind === "place" ? 520 : 680;
      gain.gain.setValueAtTime(0.055, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.09);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.09);
    } catch (error) {
      console.warn("Audio is unavailable in this browser.", error);
    }
  }

  function tileIsSafe(x, y) {
    const tile = getTile(Math.round(x), Math.round(y));
    return tile && tile.surface !== "water" && tile.feature?.type !== "tree";
  }

  function update(delta) {
    if (!started || paused) return;
    const step = Math.min(delta, 0.05);
    let forward = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
    let strafe = Number(keys.has("d")) - Number(keys.has("a"));
    if (keys.has("arrowleft")) player.heading -= step * 1.8;
    if (keys.has("arrowright")) player.heading += step * 1.8;
    if (forward && strafe) { forward *= 0.707; strafe *= 0.707; }
    const dx = (Math.sin(player.heading) * forward + Math.cos(player.heading) * strafe) * step * 3.5;
    const dy = (-Math.cos(player.heading) * forward + Math.sin(player.heading) * strafe) * step * 3.5;
    if (dx || dy) {
      const nx = Math.max(1, Math.min(SIZE - 2, player.x + dx));
      const ny = Math.max(1, Math.min(SIZE - 2, player.y + dy));
      if (tileIsSafe(nx, player.y)) player.x = nx;
      if (tileIsSafe(player.x, ny)) player.y = ny;
      player.energy = Math.max(0, player.energy - step * 0.5);
      for (let oy = -2; oy <= 2; oy += 1) {
        for (let ox = -2; ox <= 2; ox += 1) explored.add(`${Math.round(player.x) + ox},${Math.round(player.y) + oy}`);
      }
    } else {
      player.energy = Math.min(100, player.energy + step * 0.8);
    }
    dayMinutes = (dayMinutes + step * 3.2) % 1440;
    const night = nightFactor() > 0.38;
    for (const mob of mobs) {
      mob.cooldown -= step;
      const dxToPlayer = player.x - mob.x;
      const dyToPlayer = player.y - mob.y;
      const distance = Math.abs(dxToPlayer) + Math.abs(dyToPlayer);
      if (mob.type === "zombie" && night && distance < 13) {
        const speed = step * 0.65;
        const nx = mob.x + Math.sign(dxToPlayer) * speed;
        const ny = mob.y + Math.sign(dyToPlayer) * speed;
        if (tileIsSafe(nx, ny)) { mob.x = nx; mob.y = ny; }
        if (distance < 1.5 && mob.cooldown <= 0) {
          player.health = Math.max(0, player.health - 8);
          mob.cooldown = 2.1;
          showToast("Une ombre t'a touché ! Fuis ou appuie sur Espace pour riposter.");
          if (player.health === 0) {
            player.health = 60;
            player.x = 48;
            player.y = 48;
            showToast("Tu reprends ton souffle près du camp. Vitalité : 60 %.");
          }
        }
      } else if (mob.cooldown <= 0) {
        mob.cooldown = 1.5 + random() * 3;
        if (random() < 0.45) {
          mob.targetX = Math.max(1, Math.min(SIZE - 2, mob.x + random() * 8 - 4));
          mob.targetY = Math.max(1, Math.min(SIZE - 2, mob.y + random() * 8 - 4));
        }
      } else if (mob.type !== "zombie" && distance > 2.5) {
        const stepMob = step * 0.19;
        const nx = mob.x + Math.sign(mob.targetX - mob.x) * stepMob;
        const ny = mob.y + Math.sign(mob.targetY - mob.y) * stepMob;
        if (tileIsSafe(nx, ny)) { mob.x = nx; mob.y = ny; }
      }
    }
  }

  function gameLoop(timestamp) {
    const delta = lastFrame ? (timestamp - lastFrame) / 1000 : 0;
    lastFrame = timestamp;
    update(delta);
    render();
    if (timestamp - lastUiUpdate > 300) {
      updateUi();
      lastUiUpdate = timestamp;
    }
    if (started && timestamp - lastAutoSave > 10000) {
      saveToBrowser();
      lastAutoSave = timestamp;
    }
    requestAnimationFrame(gameLoop);
  }

  function saveData() {
    const changes = {};
    for (let index = 0; index < world.length; index += 1) {
      const tile = world[index];
      if (tile.placed || tile.layers.length !== tile.baseLayerCount ||
        JSON.stringify(tile.feature) !== JSON.stringify(tile.baseFeature)) {
        changes[index] = {
          layers: tile.layers,
          feature: tile.feature,
          placed: tile.placed
        };
      }
    }
    return {
      format: "vallee-sauvage-save",
      version: 1,
      savedAt: new Date().toISOString(),
      world: { seed, size: SIZE, dayMinutes, changes },
      player: { ...player },
      inventory: { ...inventory },
      mobs: mobs.map(mob => ({ ...mob })),
      placedCount,
      explored: Array.from(explored)
    };
  }

  function saveToBrowser() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(saveData()));
    } catch (error) {
      console.warn("Could not save this world to browser storage.", error);
    }
  }

  function applySave(data) {
    if (!data || data.format !== "vallee-sauvage-save" || data.version !== 1 ||
      !Number.isInteger(data.world?.seed) || data.world?.size !== SIZE ||
      !data.player || !data.inventory || !Array.isArray(data.mobs)) {
      throw new Error("Ce fichier n'est pas une sauvegarde Vallée Sauvage valide.");
    }
    if (!Number.isFinite(data.player.x) || !Number.isFinite(data.player.y) ||
      Math.abs(data.player.x) >= SIZE || Math.abs(data.player.y) >= SIZE ||
      !Number.isFinite(data.player.health) || !Number.isFinite(data.player.energy)) {
      throw new Error("Les coordonnées ou les statistiques du personnage sont invalides.");
    }
    seed = data.world.seed;
    generateWorld();
    if (data.world.changes && typeof data.world.changes === "object") {
      for (const [key, change] of Object.entries(data.world.changes)) {
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || index >= world.length ||
          !Array.isArray(change?.layers) || change.layers.length > 30 ||
          change.layers.some(layer => !ITEMS[layer?.type] && !["grass", "snow", "sand", "water", "rock"].includes(layer?.type))) continue;
        world[index].layers = change.layers.map(layer => ({ type: layer.type }));
        world[index].feature = change.feature && ["tree", "flower", "rock"].includes(change.feature.type)
          ? { type: change.feature.type, health: Math.max(1, Math.min(3, Number(change.feature.health) || 3)) }
          : null;
        world[index].placed = Boolean(change.placed);
      }
    }
    player = {
      x: Math.max(1, Math.min(SIZE - 2, data.player.x)),
      y: Math.max(1, Math.min(SIZE - 2, data.player.y)),
      health: Math.max(1, Math.min(100, data.player.health)),
      energy: Math.max(0, Math.min(100, data.player.energy)),
      heading: Number.isFinite(data.player.heading) ? data.player.heading : 0,
      pitch: Number.isFinite(data.player.pitch) ? Math.max(-0.45, Math.min(0.45, data.player.pitch)) : 0
    };
    for (const item of Object.keys(ITEMS)) {
      const amount = Number(data.inventory[item]);
      inventory[item] = Number.isFinite(amount) ? Math.max(0, Math.min(99999, Math.floor(amount))) : 0;
    }
    mobs = data.mobs.slice(0, 120).filter(mob => MOB_TYPES[mob.type] &&
      Number.isFinite(mob.x) && Number.isFinite(mob.y) &&
      mob.x >= 0 && mob.x < SIZE && mob.y >= 0 && mob.y < SIZE)
      .map((mob, index) => ({
        id: `${mob.type}-${index}`,
        type: mob.type,
        x: mob.x,
        y: mob.y,
        targetX: Number.isFinite(mob.targetX) ? mob.targetX : mob.x,
        targetY: Number.isFinite(mob.targetY) ? mob.targetY : mob.y,
        cooldown: Math.max(0, Math.min(20, Number(mob.cooldown) || 0)),
        hp: Math.max(1, Math.min(10, Number(mob.hp) || 2))
      }));
    dayMinutes = Number.isFinite(data.world.dayMinutes) ? (data.world.dayMinutes % 1440 + 1440) % 1440 : 480;
    placedCount = Number.isFinite(data.placedCount) ? Math.max(0, data.placedCount) : 0;
    explored = new Set(Array.isArray(data.explored) ? data.explored.filter(value => typeof value === "string").slice(0, 8000) : []);
    started = true;
    paused = false;
    document.body.classList.add("is-playing");
    ui.message.classList.add("hidden");
    ui.paused.classList.add("hidden");
    updateUi();
    saveToBrowser();
    showToast("Ton monde a bien été chargé. Bon retour dans la vallée !");
  }

  function download(name, content, type = "application/json") {
    const blob = new Blob([content], { type });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function openModal(title, eyebrow, html) {
    ui.modalTitle.textContent = title;
    ui.modalEyebrow.textContent = eyebrow;
    ui.modalContent.innerHTML = html;
    ui.backdrop.classList.remove("hidden");
  }

  function closeModal() {
    ui.backdrop.classList.add("hidden");
  }

  function openSaveModal() {
    const saved = Boolean(localStorage.getItem(SAVE_KEY));
    openModal("Sauvegarder ton monde", "UNE AVENTURE À GARDER", `
      <p class="modal-copy">Ton aventure est sauvegardée automatiquement dans ce navigateur. Exporte aussi un fichier JSON pour la garder ailleurs ou la transférer sur un autre appareil.</p>
      <div class="modal-card"><strong>Monde actuel · graine ${seed}</strong><p>Vallée ${SIZE} × ${SIZE} · ${Object.values(inventory).reduce((a,b)=>a+b,0)} objets · ${placedCount} blocs posés</p></div>
      <div class="modal-buttons"><button class="action-button" id="export-save">↓ Exporter la sauvegarde JSON</button><button class="action-button secondary" id="import-save">↑ Importer un fichier JSON</button><button class="action-button secondary" id="save-now">✓ Enregistrer maintenant</button></div>
      <p class="modal-copy" style="margin-top:13px">${saved ? "Une sauvegarde automatique existe dans ce navigateur." : "Aucune sauvegarde locale pour le moment."} Le fichier exporté contient ta graine, les changements de terrain, ton inventaire, ta position et les rencontres.</p>
    `);
    document.querySelector("#export-save").addEventListener("click", () => {
      download(`vallee-sauvage-${seed}.json`, JSON.stringify(saveData(), null, 2));
      showToast("Sauvegarde JSON exportée !");
    });
    document.querySelector("#import-save").addEventListener("click", () => document.querySelector("#import-file").click());
    document.querySelector("#save-now").addEventListener("click", () => {
      saveToBrowser();
      showToast("Monde sauvegardé dans ce navigateur.");
      openSaveModal();
    });
  }

  function openCraftModal() {
    const recipes = [
      { id: "torch", title: "Torches ×4", description: "2 bois + 1 pierre · éclaire la nuit", costs: ["2 🪵", "1 🪨"] },
      { id: "pickaxe", title: "Pioche", description: "2 bois + 3 pierres · repousse les ombres", costs: ["2 🪵", "3 🪨"] },
      { id: "apple", title: "Pommes ×2", description: "2 fleurs · un petit encas pour la route", costs: ["2 🌼"] }
    ];
    openModal("Fabriquer", "L'ATELIER DU VOYAGEUR", `
      <p class="modal-copy">Associe les ressources récoltées pour fabriquer quelques outils et objets utiles.</p>
      ${recipes.map(recipe => `<div class="recipe-row"><div><strong>${recipe.title}</strong><small>${recipe.description}<br>Matériaux : ${recipe.costs.join(" · ")}</small></div><button class="action-button craft-button" data-recipe="${recipe.id}">Fabriquer</button></div>`).join("")}
      <div class="modal-card"><strong>Dans ton sac</strong><p>🪵 ${inventory.wood} bois · 🪨 ${inventory.stone} pierres · 🌼 ${inventory.flower} fleurs · 🔥 ${inventory.torch} torches · ⛏️ ${inventory.pickaxe} pioches</p></div>
    `);
    document.querySelectorAll(".craft-button").forEach(button => {
      const costs = { torch: [inventory.wood >= 2 && inventory.stone >= 1], pickaxe: [inventory.wood >= 2 && inventory.stone >= 3], apple: [inventory.flower >= 2] };
      button.disabled = !costs[button.dataset.recipe][0];
      button.addEventListener("click", () => craft(button.dataset.recipe));
    });
  }

  const jsTemplate = `api.on("mod:load", () => {
  api.notify("Mon mod JavaScript est chargé !");
});

api.on("game:start", () => {
  api.notify("Bon jeu avec mon mod !");
});

api.on("player:mine", ({ type }) => {
  if (type === "flower" && api.addItem("apple", 1)) {
    api.notify("La fleur t'a donné une pomme !");
  }
});`;

  function openModsModal() {
    const savedCode = localStorage.getItem("vallee-js-mod-code") || jsTemplate;
    openModal("Atelier de mods JavaScript", "TON IDÉE, TON MOD", `
      <p class="modal-copy">Écris ton mod JavaScript, exécute-le dans la vallée ou télécharge-le comme fichier <code>.js</code>. Aucun compilateur ni installation n'est nécessaire.</p>
      <div class="note"><strong>API disponible :</strong> <code>api.on</code> écoute <code>mod:load</code>, <code>game:start</code>, <code>player:mine</code> ou <code>player:place</code> (ces deux derniers transmettent <code>{x, y, type}</code>). Utilise <code>api.notify(message)</code>, <code>api.getPlayer()</code>, <code>api.getInventory()</code> ou <code>api.addItem(item, quantité)</code> (1 à 99). Le code exécuté n'est pas isolé : n'active que des mods de confiance.</div>
      <label class="form-label" for="mod-name">Identifiant du mod (minuscules, chiffres et _)</label>
      <input class="text-input" id="mod-name" maxlength="32" value="mon_mod" spellcheck="false">
      <label class="form-label" for="js-code">Code JavaScript du mod</label>
      <textarea class="code-editor" id="js-code" spellcheck="false"></textarea>
      <div class="modal-buttons"><button class="action-button" id="run-js-mod">▶ Exécuter le mod</button><button class="action-button secondary" id="import-js-mod">↑ Importer un fichier .js</button><button class="action-button secondary" id="download-js-mod">↓ Télécharger le fichier .js</button><button class="action-button secondary" id="reset-js-mod">Réinitialiser le modèle</button></div>
      <input id="mod-file" type="file" accept=".js,text/javascript" hidden>
      <p class="error-text hidden" id="mod-error" role="status"></p>
      <p class="modal-copy" style="margin-top:12px">Les modifications de l'éditeur sont enregistrées dans ce navigateur. L'import charge le code sans l'exécuter : vérifie-le puis clique sur « Exécuter le mod ». Le mod actif reste actif jusqu'au rechargement de la page.</p>
    `);
    const editor = document.querySelector("#js-code");
    const nameInput = document.querySelector("#mod-name");
    editor.value = savedCode;
    editor.addEventListener("input", () => localStorage.setItem("vallee-js-mod-code", editor.value));
    const errorNode = document.querySelector("#mod-error");
    const modFileInput = document.querySelector("#mod-file");
    document.querySelector("#import-js-mod").addEventListener("click", () => modFileInput.click());
    modFileInput.addEventListener("change", async () => {
      const file = modFileInput.files?.[0];
      if (!file) return;
      try {
        editor.value = await file.text();
        localStorage.setItem("vallee-js-mod-code", editor.value);
        errorNode.classList.add("hidden");
        showToast("Code importé. Vérifie-le avant de l'exécuter.");
      } catch (error) {
        console.error("Could not read JavaScript mod file.", error);
        errorNode.textContent = `Impossible de lire le fichier : ${error instanceof Error ? error.message : String(error)}`;
        errorNode.classList.remove("hidden");
      } finally {
        modFileInput.value = "";
      }
    });
    nameInput.addEventListener("input", () => {
      nameInput.value = nameInput.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32);
    });
    document.querySelector("#reset-js-mod").addEventListener("click", () => {
      editor.value = jsTemplate;
      localStorage.setItem("vallee-js-mod-code", jsTemplate);
      showToast("Modèle JavaScript réinitialisé.");
    });
    document.querySelector("#run-js-mod").addEventListener("click", () => {
      try {
        const nextHandlers = new Map();
        const installMod = new Function("api", `"use strict";\n${editor.value}`);
        installMod(createModApi(nextHandlers));
        modHandlers = nextHandlers;
        errorNode.classList.add("hidden");
        showToast("Mod JavaScript exécuté !");
        emitModEvent("mod:load");
        if (started) emitModEvent("game:start");
      } catch (error) {
        console.error("Could not run JavaScript mod.", error);
        errorNode.textContent = `Impossible d'exécuter le mod : ${error instanceof Error ? error.message : String(error)}`;
        errorNode.classList.remove("hidden");
      }
    });
    document.querySelector("#download-js-mod").addEventListener("click", () => {
      const modId = nameInput.value || "mon_mod";
      download(`${modId}.js`, editor.value, "text/javascript;charset=utf-8");
      showToast("Mod JavaScript téléchargé.");
    });
  }

  function openHelpModal() {
    openModal("Comment jouer", "LE PETIT GUIDE DU VOYAGEUR", `
      <p class="modal-copy">Explore la vallée en vue à la première personne, récolte des ressources et construis ton refuge. Ta progression se sauvegarde dans ce navigateur.</p>
      <div class="help-grid">
        <div class="help-cell"><strong>⌨️ Se déplacer</strong><small>WASD pour marcher, souris pour regarder. Les flèches gauche/droite tournent la caméra.</small></div>
        <div class="help-cell"><strong>⛏️ Récolter</strong><small>Vise un bloc avec le réticule puis clic gauche ou E. Coupe les arbres en plusieurs coups.</small></div>
        <div class="help-cell"><strong>▦ Construire</strong><small>Choisis un bloc avec 1–6, puis clic droit ou Q sur une tuile voisine.</small></div>
        <div class="help-cell"><strong>🐑 Rencontrer</strong><small>Approche un animal paisible et appuie sur F pour obtenir une ressource.</small></div>
        <div class="help-cell"><strong>⚔ Se défendre</strong><small>La nuit, les ombres rôdent. Espace les repousse si elles s'approchent.</small></div>
        <div class="help-cell"><strong>✨ Fabriquer</strong><small>Ouvre l'atelier pour fabriquer des torches, une pioche et des en-cas. Appuie sur R pour manger une pomme.</small></div>
      </div>
      <div class="note">Ta sauvegarde est automatique dans ce navigateur. Les boutons Importer et Sauvegarde en haut permettent de transférer ou d'exporter un fichier JSON.</div>
    `);
  }

  function togglePause(force) {
    if (!started) return;
    paused = typeof force === "boolean" ? force : !paused;
    ui.paused.classList.toggle("hidden", !paused);
    ui.prompt.classList.add("hidden");
    if (!paused) {
      canvas.focus();
      if (canvas.requestPointerLock) canvas.requestPointerLock();
    }
  }

  function startGame() {
    if (started) return;
    started = true;
    paused = false;
    document.body.classList.add("is-playing");
    ui.message.classList.add("hidden");
    canvas.focus();
    if (canvas.requestPointerLock) canvas.requestPointerLock();
    for (let oy = -4; oy <= 4; oy += 1) {
      for (let ox = -4; ox <= 4; ox += 1) explored.add(`${48 + ox},${48 + oy}`);
    }
    updateUi();
    saveToBrowser();
    showToast("Bienvenue dans la vallée. Elle est à toi !");
    emitModEvent("game:start");
  }

  document.addEventListener("mousemove", event => {
    if (document.pointerLockElement === canvas && started && !paused) {
      player.heading += event.movementX * 0.0025;
      player.pitch = Math.max(-0.45, Math.min(0.45, player.pitch + event.movementY * 0.002));
    }
  });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  canvas.addEventListener("pointerdown", event => {
    if (!started || paused) return;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) canvas.requestPointerLock();
    const tile = targetedTile();
    if (!tile) return;
    if (event.button === 2) placeAt(tile.x, tile.y);
    else mineAt(tile.x, tile.y);
  });
  ui.hotbar.addEventListener("click", event => {
    const slot = event.target.closest("[data-slot]");
    if (!slot) return;
    selectedSlot = Number(slot.dataset.slot);
    updateUi();
  });
  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (key === "escape") {
      if (!ui.backdrop.classList.contains("hidden")) closeModal();
      else togglePause();
      return;
    }
    if (!started || paused || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (/^[1-6]$/.test(key)) { selectedSlot = Number(key) - 1; updateUi(); }
    if (key === "e") {
      const tile = targetedTile();
      if (tile) mineAt(tile.x, tile.y);
    }
    if (key === "q") {
      const tile = targetedTile(3);
      if (tile) placeAt(tile.x, tile.y);
    }
    if (key === "f") interact();
    if (key === " ") attack();
    if (key === "r" && inventory.apple > 0) {
      inventory.apple -= 1;
      player.health = Math.min(100, player.health + 16);
      player.energy = Math.min(100, player.energy + 30);
      showToast("Une pomme pour reprendre des forces ! 🍎");
      sound("collect");
      updateUi();
    }
    keys.add(key);
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());
  document.querySelector("#start-button").addEventListener("click", startGame);
  document.querySelector("#pause-button").addEventListener("click", () => togglePause());
  document.querySelector("#resume-button").addEventListener("click", () => togglePause(false));
  document.querySelector("#save-open").addEventListener("click", openSaveModal);
  document.querySelector("#import-open").addEventListener("click", () => document.querySelector("#import-file").click());
  document.querySelector("#craft-open").addEventListener("click", openCraftModal);
  document.querySelector("#mods-open").addEventListener("click", openModsModal);
  document.querySelector("#help-open").addEventListener("click", openHelpModal);
  document.querySelector("#modal-close").addEventListener("click", closeModal);
  ui.backdrop.addEventListener("click", event => { if (event.target === ui.backdrop) closeModal(); });
  document.querySelector("#sound-button").addEventListener("click", event => {
    soundOn = !soundOn;
    event.currentTarget.textContent = soundOn ? "♫" : "♪";
    event.currentTarget.setAttribute("aria-label", soundOn ? "Couper les sons" : "Activer les sons");
    showToast(soundOn ? "Sons activés." : "Sons coupés.");
    if (soundOn) sound("collect");
  });
  document.querySelector("#import-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      applySave(data);
      closeModal();
    } catch (error) {
      console.error("Save import failed:", error);
      const message = error instanceof SyntaxError ? "Ce fichier JSON ne peut pas être lu." : error.message;
      if (ui.backdrop.classList.contains("hidden")) openSaveModal();
      const errorNode = document.createElement("p");
      errorNode.className = "error-text";
      errorNode.textContent = message || "Impossible d'importer cette sauvegarde.";
      ui.modalContent.append(errorNode);
    }
    event.target.value = "";
  });
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("beforeunload", saveToBrowser);

  generateWorld();
  try {
    const localSave = localStorage.getItem(SAVE_KEY);
    if (localSave) {
      const data = JSON.parse(localSave);
      applySave(data);
      ui.message.classList.add("hidden");
      showToast("Bon retour ! Ta dernière sauvegarde est chargée.");
    } else {
      updateUi();
    }
  } catch (error) {
    console.warn("The automatic save could not be loaded.", error);
    updateUi();
  }
  resizeCanvas();
  requestAnimationFrame(gameLoop);
})();
