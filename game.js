const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const distanceValue = document.getElementById("distanceValue");
const coinValue = document.getElementById("coinValue");
const fuelValue = document.getElementById("fuelValue");
const fuelFill = document.getElementById("fuelFill");
const messageCard = document.getElementById("messageCard");
const messageTitle = document.getElementById("messageTitle");
const messageText = document.getElementById("messageText");
const restartButton = document.getElementById("restartButton");
const touchButtons = Array.from(document.querySelectorAll(".touch-button"));

const DPR = Math.max(window.devicePixelRatio || 1, 1);
const WORLD = {
  gravity: 1320,
  wheelRadius: 24,
  axleLength: 112,
  bodyLift: 24,
  engineForce: 960,
  brakeForce: 680,
  traction: 6.4,
  drag: 0.28,
  wheelDrag: 0.999,
  airTiltForce: 440,
  fuelDrain: 8.8,
  idleGameOverDelay: 2.4,
  maxFuel: 100,
  chunkWidth: 360,
  startX: 160,
  meterScale: 8.5,
};

const viewport = {
  width: window.innerWidth,
  height: window.innerHeight,
  cameraX: 0,
};

const controls = {
  forward: false,
  backward: false,
  tiltLeft: false,
  tiltRight: false,
};

const worldChunks = new Set();
const collectibles = [];
const stars = Array.from({ length: 90 }, (_, index) => createStar(index));

let mission = null;
let lastTimestamp = 0;
let bestDistance = Number(window.localStorage.getItem("moon-rover-best") || 0);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, amount) {
  return a + (b - a) * amount;
}

function modulo(value, base) {
  return ((value % base) + base) % base;
}

function length(x, y) {
  return Math.hypot(x, y);
}

function seeded(seed) {
  const value = Math.sin(seed * 127.1 + seed * seed * 0.031) * 43758.5453123;
  return value - Math.floor(value);
}

function terrainHeight(x) {
  const h1 = Math.sin(x * 0.008) * 66;
  const h2 = Math.sin(x * 0.015 + 1.2) * 34;
  const h3 = Math.sin(x * 0.031 - 0.4) * 14;
  const ramp = Math.sin(x * 0.0028 - 0.7) * 90;
  return viewport.height * 0.66 + h1 + h2 + h3 + ramp;
}

function terrainSlope(x) {
  const s1 = Math.cos(x * 0.008) * 66 * 0.008;
  const s2 = Math.cos(x * 0.015 + 1.2) * 34 * 0.015;
  const s3 = Math.cos(x * 0.031 - 0.4) * 14 * 0.031;
  const s4 = Math.cos(x * 0.0028 - 0.7) * 90 * 0.0028;
  return s1 + s2 + s3 + s4;
}

function terrainNormal(x) {
  const slope = terrainSlope(x);
  const magnitude = Math.hypot(slope, 1);
  return {
    x: -slope / magnitude,
    y: -1 / magnitude,
  };
}

function terrainTangent(x) {
  const slope = terrainSlope(x);
  const magnitude = Math.hypot(1, slope);
  return {
    x: 1 / magnitude,
    y: slope / magnitude,
  };
}

function createStar(index) {
  return {
    x: seeded(index + 11),
    y: seeded(index + 91),
    size: 1.2 + seeded(index + 201) * 2.4,
    glow: 0.15 + seeded(index + 321) * 0.25,
    speed: 0.05 + seeded(index + 411) * 0.12,
  };
}

function ensureChunksAround(x) {
  const startChunk = Math.floor((x - viewport.width) / WORLD.chunkWidth);
  const endChunk = Math.floor((x + viewport.width * 2) / WORLD.chunkWidth);

  for (let chunk = startChunk; chunk <= endChunk; chunk += 1) {
    if (!worldChunks.has(chunk)) {
      worldChunks.add(chunk);
      populateChunk(chunk);
    }
  }

  for (let i = collectibles.length - 1; i >= 0; i -= 1) {
    if (collectibles[i].x < x - viewport.width * 1.5) {
      collectibles.splice(i, 1);
    }
  }
}

function populateChunk(chunk) {
  if (chunk < -2) {
    return;
  }

  const baseX = chunk * WORLD.chunkWidth;
  const density = seeded(chunk + 4);

  if (density > 0.2) {
    const crystalCount = 3 + Math.floor(seeded(chunk + 8) * 4);
    const startX = baseX + 48 + seeded(chunk + 12) * 92;
    const gap = 38 + seeded(chunk + 18) * 12;
    const arch = 12 + seeded(chunk + 24) * 18;
    const floatHeight = 64 + seeded(chunk + 28) * 44;

    for (let index = 0; index < crystalCount; index += 1) {
      const x = startX + index * gap;
      const progress = crystalCount === 1 ? 0.5 : index / (crystalCount - 1);
      const y = terrainHeight(x) - floatHeight - Math.sin(progress * Math.PI) * arch;
      collectibles.push({
        kind: "crystal",
        x,
        y,
        radius: 14,
        bob: seeded(chunk * 17 + index) * Math.PI * 2,
      });
    }
  }

  if (seeded(chunk + 51) > 0.74) {
    const fuelX = baseX + 110 + seeded(chunk + 57) * (WORLD.chunkWidth - 220);
    collectibles.push({
      kind: "fuel",
      x: fuelX,
      y: terrainHeight(fuelX) - 110 - seeded(chunk + 61) * 18,
      radius: 18,
      bob: seeded(chunk + 63) * Math.PI * 2,
    });
  }
}

function createWheel(x) {
  return {
    x,
    y: terrainHeight(x) - WORLD.wheelRadius,
    vx: 0,
    vy: 0,
    grounded: false,
    spin: 0,
  };
}

function createMission() {
  const rear = createWheel(WORLD.startX);
  const front = createWheel(WORLD.startX + WORLD.axleLength);

  return {
    rear,
    front,
    fuel: WORLD.maxFuel,
    crystals: 0,
    distance: 0,
    gameOver: false,
    crashReason: "",
    idleTimer: 0,
    time: 0,
  };
}

function resetMission() {
  mission = createMission();
  worldChunks.clear();
  collectibles.length = 0;
  ensureChunksAround(WORLD.startX);
  viewport.cameraX = WORLD.startX + 40;
  hideMessage();
}

function showMessage(title, text, buttonLabel) {
  messageTitle.textContent = title;
  messageText.textContent = text;
  restartButton.textContent = buttonLabel;
  messageCard.classList.add("visible");
}

function hideMessage() {
  messageCard.classList.remove("visible");
}

function endMission(reason) {
  if (mission.gameOver) {
    return;
  }

  mission.gameOver = true;
  mission.crashReason = reason;
  bestDistance = Math.max(bestDistance, mission.distance);
  window.localStorage.setItem("moon-rover-best", String(bestDistance));
  showMessage(
    "Mission Failed",
    `${reason} Best distance: ${Math.round(bestDistance)} m. Press restart and try another lunar route.`,
    "Restart Mission",
  );
}

function solveAxleConstraint(rear, front) {
  const dx = front.x - rear.x;
  const dy = front.y - rear.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const error = (dist - WORLD.axleLength) / dist;
  const offsetX = dx * error * 0.5;
  const offsetY = dy * error * 0.5;

  rear.x += offsetX;
  rear.y += offsetY;
  front.x -= offsetX;
  front.y -= offsetY;

  const relVx = front.vx - rear.vx;
  const relVy = front.vy - rear.vy;
  const along = (relVx * dx + relVy * dy) / dist;
  const dampX = (dx / dist) * along * 0.05;
  const dampY = (dy / dist) * along * 0.05;

  rear.vx += dampX;
  rear.vy += dampY;
  front.vx -= dampX;
  front.vy -= dampY;
}

function collideWheel(wheel, throttle, powerFactor, dt) {
  const ground = terrainHeight(wheel.x);
  wheel.grounded = false;

  if (wheel.y + WORLD.wheelRadius < ground) {
    wheel.spin += (wheel.vx / WORLD.wheelRadius) * dt;
    return;
  }

  const normal = terrainNormal(wheel.x);
  const tangent = terrainTangent(wheel.x);
  const penetration = wheel.y + WORLD.wheelRadius - ground;

  wheel.x += normal.x * penetration;
  wheel.y += normal.y * penetration;

  const normalVelocity = wheel.vx * normal.x + wheel.vy * normal.y;
  if (normalVelocity < 0) {
    wheel.vx -= normal.x * normalVelocity;
    wheel.vy -= normal.y * normalVelocity;
  }

  let tangentVelocity = wheel.vx * tangent.x + wheel.vy * tangent.y;
  const driveForce = throttle >= 0 ? WORLD.engineForce : WORLD.brakeForce;
  const drive = throttle * driveForce * powerFactor * dt;

  wheel.vx += tangent.x * drive;
  wheel.vy += tangent.y * drive;

  tangentVelocity = wheel.vx * tangent.x + wheel.vy * tangent.y;
  wheel.vx -= tangent.x * tangentVelocity * WORLD.traction * dt;
  wheel.vy -= tangent.y * tangentVelocity * WORLD.traction * dt;

  wheel.spin += (tangentVelocity / WORLD.wheelRadius) * dt;
  wheel.grounded = true;
}

function vehicleGeometry() {
  const rear = mission.rear;
  const front = mission.front;
  const dx = front.x - rear.x;
  const dy = front.y - rear.y;
  const angle = Math.atan2(dy, dx);
  const dist = Math.hypot(dx, dy) || 1;
  const axis = { x: dx / dist, y: dy / dist };
  const normal = { x: axis.y, y: -axis.x };
  const mid = {
    x: (rear.x + front.x) * 0.5,
    y: (rear.y + front.y) * 0.5,
  };
  const center = {
    x: mid.x + normal.x * WORLD.bodyLift,
    y: mid.y + normal.y * WORLD.bodyLift,
  };

  const nose = {
    x: center.x + axis.x * 40,
    y: center.y + axis.y * 40,
  };
  const tail = {
    x: center.x - axis.x * 38,
    y: center.y - axis.y * 38,
  };
  const pilot = {
    x: center.x + axis.x * 12 + normal.x * 26,
    y: center.y + axis.y * 12 + normal.y * 26,
  };

  return {
    rear,
    front,
    axis,
    normal,
    center,
    nose,
    tail,
    pilot,
    angle,
  };
}

function missionSpeed() {
  const avgVx = (mission.rear.vx + mission.front.vx) * 0.5;
  const avgVy = (mission.rear.vy + mission.front.vy) * 0.5;
  return Math.hypot(avgVx, avgVy);
}

function collectPickups(vehicle) {
  for (let i = collectibles.length - 1; i >= 0; i -= 1) {
    const item = collectibles[i];
    const wobble = Math.sin(mission.time * 2.8 + item.bob) * 4;
    const points = [
      vehicle.center,
      vehicle.rear,
      vehicle.front,
      { x: vehicle.pilot.x, y: vehicle.pilot.y },
    ];

    let collected = false;
    for (const point of points) {
      const dx = point.x - item.x;
      const dy = point.y - (item.y + wobble);
      if (Math.hypot(dx, dy) <= item.radius + 24) {
        collected = true;
        break;
      }
    }

    if (!collected) {
      continue;
    }

    if (item.kind === "crystal") {
      mission.crystals += 1;
    } else if (item.kind === "fuel") {
      mission.fuel = clamp(mission.fuel + 34, 0, WORLD.maxFuel);
    }

    collectibles.splice(i, 1);
  }
}

function updateMission(dt) {
  if (!mission || mission.gameOver) {
    return;
  }

  mission.time += dt;
  ensureChunksAround(mission.front.x);

  const throttle =
    (controls.forward ? 1 : 0) -
    (controls.backward ? 1 : 0);
  const tilt =
    (controls.tiltRight ? 1 : 0) -
    (controls.tiltLeft ? 1 : 0);
  const wheels = [mission.rear, mission.front];

  for (const wheel of wheels) {
    wheel.vy += WORLD.gravity * dt;
    wheel.vx *= 1 - WORLD.drag * dt;
    wheel.vy *= WORLD.wheelDrag;
  }

  if (!mission.rear.grounded || !mission.front.grounded) {
    mission.rear.vy += tilt * WORLD.airTiltForce * dt;
    mission.front.vy -= tilt * WORLD.airTiltForce * dt;
    mission.rear.vx -= tilt * 120 * dt;
    mission.front.vx += tilt * 120 * dt;
  }

  for (const wheel of wheels) {
    wheel.x += wheel.vx * dt;
    wheel.y += wheel.vy * dt;
  }

  solveAxleConstraint(mission.rear, mission.front);
  collideWheel(mission.rear, mission.fuel > 0 ? throttle : 0, 1, dt);
  collideWheel(mission.front, mission.fuel > 0 ? throttle : 0, 0.45, dt);
  solveAxleConstraint(mission.rear, mission.front);

  const vehicle = vehicleGeometry();
  collectPickups(vehicle);

  const engineRunning =
    mission.fuel > 0 &&
    throttle !== 0 &&
    (mission.rear.grounded || mission.front.grounded);
  if (engineRunning) {
    mission.fuel = clamp(
      mission.fuel - Math.abs(throttle) * WORLD.fuelDrain * dt,
      0,
      WORLD.maxFuel,
    );
  }

  mission.distance = Math.max(
    mission.distance,
    (vehicle.center.x - WORLD.startX) / WORLD.meterScale,
  );

  const pilotGround = terrainHeight(vehicle.pilot.x);
  if (vehicle.pilot.y + 10 >= pilotGround) {
    endMission("The pilot canopy hit the lunar surface.");
  }

  if (mission.fuel <= 0 && missionSpeed() < 24) {
    mission.idleTimer += dt;
    if (mission.idleTimer >= WORLD.idleGameOverDelay) {
      endMission("The rover ran out of fuel.");
    }
  } else {
    mission.idleTimer = 0;
  }

  viewport.cameraX = lerp(
    viewport.cameraX,
    vehicle.center.x + clamp((mission.rear.vx + mission.front.vx) * 0.22, -80, 180),
    clamp(dt * 2.4, 0, 1),
  );
}

function worldToScreenX(x) {
  return x - viewport.cameraX + viewport.width * 0.34;
}

function worldToScreenY(y) {
  return y;
}

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, viewport.height);
  sky.addColorStop(0, "#07101c");
  sky.addColorStop(0.45, "#143056");
  sky.addColorStop(1, "#2c1956");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  for (const star of stars) {
    const x = modulo(star.x * viewport.width - viewport.cameraX * star.speed, viewport.width + 80) - 40;
    const y = star.y * viewport.height * 0.55;
    const radius = star.size * (1 + Math.sin(mission.time * 0.8 + star.x * 10) * star.glow);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(viewport.width * 0.83, viewport.height * 0.2, 72, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(247, 201, 72, 0.18)";
  ctx.fill();

  drawMountains(0.12, viewport.height * 0.68, "#162548", 110, 0.0022);
  drawMountains(0.2, viewport.height * 0.75, "#1f2d54", 86, 0.0036);
}

function drawMountains(parallax, baseY, color, amplitude, frequency) {
  ctx.beginPath();
  ctx.moveTo(-10, viewport.height + 10);

  for (let sx = -20; sx <= viewport.width + 20; sx += 18) {
    const worldX = viewport.cameraX * parallax + sx;
    const y =
      baseY +
      Math.sin(worldX * frequency) * amplitude +
      Math.sin(worldX * frequency * 2.6 + 0.5) * (amplitude * 0.28);
    ctx.lineTo(sx, y);
  }

  ctx.lineTo(viewport.width + 10, viewport.height + 10);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawTerrain() {
  const groundGradient = ctx.createLinearGradient(0, viewport.height * 0.45, 0, viewport.height);
  groundGradient.addColorStop(0, "#2f1d61");
  groundGradient.addColorStop(0.5, "#25164f");
  groundGradient.addColorStop(1, "#110d23");

  ctx.beginPath();
  ctx.moveTo(-20, viewport.height + 20);
  for (let sx = -20; sx <= viewport.width + 20; sx += 14) {
    const worldX = viewport.cameraX - viewport.width * 0.34 + sx;
    ctx.lineTo(sx, terrainHeight(worldX));
  }
  ctx.lineTo(viewport.width + 20, viewport.height + 20);
  ctx.closePath();
  ctx.fillStyle = groundGradient;
  ctx.fill();

  ctx.beginPath();
  for (let sx = -20; sx <= viewport.width + 20; sx += 14) {
    const worldX = viewport.cameraX - viewport.width * 0.34 + sx;
    const y = terrainHeight(worldX);
    if (sx === -20) {
      ctx.moveTo(sx, y);
    } else {
      ctx.lineTo(sx, y);
    }
  }
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#58f1f7";
  ctx.shadowBlur = 14;
  ctx.shadowColor = "rgba(88, 241, 247, 0.55)";
  ctx.stroke();
  ctx.shadowBlur = 0;

  for (let sx = -20; sx <= viewport.width + 20; sx += 56) {
    const worldX = viewport.cameraX - viewport.width * 0.34 + sx;
    const y = terrainHeight(worldX);
    const height = 14 + seeded(Math.floor(worldX / 12)) * 18;
    ctx.beginPath();
    ctx.moveTo(sx - 3, y);
    ctx.lineTo(sx + 3, y);
    ctx.lineTo(sx, y - height);
    ctx.closePath();
    ctx.fillStyle = "rgba(247, 201, 72, 0.16)";
    ctx.fill();
  }
}

function drawCollectibles() {
  for (const item of collectibles) {
    const x = worldToScreenX(item.x);
    const y = worldToScreenY(item.y + Math.sin(mission.time * 2.8 + item.bob) * 4);

    if (x < -50 || x > viewport.width + 50) {
      continue;
    }

    ctx.save();
    ctx.translate(x, y);

    if (item.kind === "crystal") {
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(13, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(-13, 0);
      ctx.closePath();
      ctx.fillStyle = "#f7c948";
      ctx.shadowBlur = 18;
      ctx.shadowColor = "rgba(247, 201, 72, 0.65)";
      ctx.fill();
    } else {
      ctx.fillStyle = "#ff7b8f";
      ctx.shadowBlur = 18;
      ctx.shadowColor = "rgba(255, 123, 143, 0.55)";
      ctx.fillRect(-15, -17, 30, 34);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-4, -11, 8, 22);
      ctx.fillRect(-11, -4, 22, 8);
    }

    ctx.restore();
  }
}

function drawWheel(x, y, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);

  ctx.beginPath();
  ctx.arc(0, 0, WORLD.wheelRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#07111e";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#7cf2f5";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "rgba(124, 242, 245, 0.55)";
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 2;
  for (let spoke = 0; spoke < 4; spoke += 1) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(WORLD.wheelRadius - 6, 0);
    ctx.stroke();
  }

  ctx.restore();
}

function drawVehicle() {
  const vehicle = vehicleGeometry();
  const rearX = worldToScreenX(vehicle.rear.x);
  const frontX = worldToScreenX(vehicle.front.x);
  const rearY = worldToScreenY(vehicle.rear.y);
  const frontY = worldToScreenY(vehicle.front.y);
  const centerX = worldToScreenX(vehicle.center.x);
  const centerY = worldToScreenY(vehicle.center.y);

  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(180, 244, 255, 0.7)";
  ctx.beginPath();
  ctx.moveTo(rearX, rearY);
  ctx.lineTo(centerX - vehicle.axis.x * 18, centerY - vehicle.axis.y * 18);
  ctx.lineTo(frontX, frontY);
  ctx.stroke();

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(vehicle.angle);

  ctx.fillStyle = "#e9fcff";
  ctx.shadowBlur = 20;
  ctx.shadowColor = "rgba(88, 241, 247, 0.35)";

  ctx.beginPath();
  ctx.moveTo(-44, 14);
  ctx.lineTo(-30, -12);
  ctx.lineTo(18, -18);
  ctx.lineTo(48, -4);
  ctx.lineTo(42, 14);
  ctx.lineTo(-18, 18);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#58f1f7";
  ctx.beginPath();
  ctx.moveTo(-8, -10);
  ctx.lineTo(22, -14);
  ctx.lineTo(36, -4);
  ctx.lineTo(6, -1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#f7c948";
  ctx.fillRect(12, 6, 24, 7);

  ctx.restore();

  if (controls.forward && mission.fuel > 0) {
    const exhaustX = worldToScreenX(vehicle.tail.x - vehicle.axis.x * 12);
    const exhaustY = worldToScreenY(vehicle.tail.y - vehicle.axis.y * 12);
    ctx.save();
    ctx.translate(exhaustX, exhaustY);
    ctx.rotate(vehicle.angle + Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18, -6);
    ctx.lineTo(28, 0);
    ctx.lineTo(18, 6);
    ctx.closePath();
    ctx.fillStyle = "rgba(247, 201, 72, 0.8)";
    ctx.fill();
    ctx.restore();
  }

  drawWheel(rearX, rearY, vehicle.rear.spin);
  drawWheel(frontX, frontY, vehicle.front.spin);
}

function updateHud() {
  distanceValue.textContent = `${Math.max(0, Math.round(mission.distance))} m`;
  coinValue.textContent = String(mission.crystals);
  fuelValue.textContent = `${Math.round(mission.fuel)}%`;
  fuelFill.style.transform = `scaleX(${clamp(mission.fuel / WORLD.maxFuel, 0, 1)})`;
}

function render() {
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  drawBackground();
  drawTerrain();
  drawCollectibles();
  drawVehicle();
  updateHud();
}

function resize() {
  viewport.width = window.innerWidth;
  viewport.height = window.innerHeight;
  canvas.width = Math.floor(viewport.width * DPR);
  canvas.height = Math.floor(viewport.height * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function frame(timestamp) {
  if (!lastTimestamp) {
    lastTimestamp = timestamp;
  }

  const dt = Math.min((timestamp - lastTimestamp) / 1000, 1 / 30);
  lastTimestamp = timestamp;

  updateMission(dt);
  render();
  requestAnimationFrame(frame);
}

function setTouchControl(button, isActive) {
  const action = button.dataset.control;
  controls[action] = isActive;
  button.classList.toggle("active", isActive);
}

window.addEventListener("resize", resize);

window.addEventListener("keydown", (event) => {
  if (event.repeat) {
    return;
  }

  if (event.code === "ArrowUp" || event.code === "KeyW") {
    controls.forward = true;
  } else if (event.code === "ArrowDown" || event.code === "KeyS") {
    controls.backward = true;
  } else if (event.code === "ArrowLeft" || event.code === "KeyA") {
    controls.tiltLeft = true;
  } else if (event.code === "ArrowRight" || event.code === "KeyD") {
    controls.tiltRight = true;
  } else if (event.code === "Space" && mission?.gameOver) {
    resetMission();
  }
});

window.addEventListener("keyup", (event) => {
  if (event.code === "ArrowUp" || event.code === "KeyW") {
    controls.forward = false;
  } else if (event.code === "ArrowDown" || event.code === "KeyS") {
    controls.backward = false;
  } else if (event.code === "ArrowLeft" || event.code === "KeyA") {
    controls.tiltLeft = false;
  } else if (event.code === "ArrowRight" || event.code === "KeyD") {
    controls.tiltRight = false;
  }
});

for (const button of touchButtons) {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    setTouchControl(button, true);
  });

  button.addEventListener("pointerup", () => setTouchControl(button, false));
  button.addEventListener("pointerleave", () => setTouchControl(button, false));
  button.addEventListener("pointercancel", () => setTouchControl(button, false));
}

restartButton.addEventListener("click", resetMission);

resize();
resetMission();
showMessage(
  "Moon Rover Run",
  "Launch across luminous lunar ridges, grab crystals, collect spare fuel, and keep your rover upright over every crater.",
  "Launch Mission",
);
requestAnimationFrame(frame);
