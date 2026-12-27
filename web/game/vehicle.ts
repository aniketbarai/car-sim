// Planar vehicle dynamics: bicycle model with Pacejka "Magic Formula" tire forces,
// longitudinal weight transfer, aero/rolling drag, and a friction-circle limit.
// Units: meters, seconds, kilograms, radians.

export interface VehicleParams {
  mass: number; // kg
  wheelbase: number; // m
  cgToFront: number; // m (a)
  cgToRear: number; // m (b)
  cgHeight: number; // m (h)
  yawInertia: number; // kg m^2
  mu: number; // peak tire friction on asphalt
  maxEngineForce: number; // N at low speed
  maxBrakeForce: number; // N total
  maxSteer: number; // rad at low speed
  dragCoef: number; // 0.5 * rho * Cd * A
  rollingCoef: number;
  maxSpeed: number; // m/s, soft limit via power falloff
}

export const CAR: VehicleParams = {
  mass: 1300,
  wheelbase: 2.6,
  cgToFront: 1.1,
  cgToRear: 1.5,
  cgHeight: 0.5,
  yawInertia: 2300,
  mu: 1.45,
  maxEngineForce: 7000,
  maxBrakeForce: 14000,
  maxSteer: 0.55,
  dragCoef: 0.42,
  rollingCoef: 0.015,
  maxSpeed: 78,
};

export interface VehicleState {
  x: number; // world position (m)
  y: number;
  heading: number; // rad, 0 = +x axis
  vx: number; // body-frame forward velocity
  vy: number; // body-frame lateral velocity (+ left)
  yawRate: number; // rad/s
  steer: number; // current front wheel angle (rad)
  ax: number; // longitudinal accel, for HUD
}

export interface Controls {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1 (+1 = left)
  handbrake: boolean;
}

export function createState(x = 0, y = 0, heading = 0): VehicleState {
  return { x, y, heading, vx: 0, vy: 0, yawRate: 0, steer: 0, ax: 0 };
}

// Pacejka Magic Formula (normalized slip). Returns a value in [-1, 1] times peak.
function magic(slip: number, B: number, C: number, E: number): number {
  const bx = B * slip;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

// Lateral force coefficient for a slip angle (radians). Peak ~ mu.
function lateralCurve(alpha: number): number {
  return magic(alpha, 9.0, 1.3, 0.97);
}

const G = 9.81;
const RHO_DRAG = 1;

export function stepVehicle(
  s: VehicleState,
  c: Controls,
  p: VehicleParams,
  dt: number,
  surfaceMu: number,
): VehicleState {
  const L = p.wheelbase;
  const a = p.cgToFront;
  const b = p.cgToRear;
  const h = p.cgHeight;
  const m = p.mass;

  // Steering: angle limited by speed (less lock at speed), smoothed rate.
  const speed = Math.hypot(s.vx, s.vy);
  // Lock falls off quickly with speed so the tires stay inside their grip limit.
  const lock = 0.03 + (p.maxSteer - 0.03) / (1 + Math.pow(speed / 5, 2));
  const targetSteer = c.steer * lock;
  const maxRate = 1.3; // rad/s, steering-wheel speed
  const dSteer = Math.max(-maxRate * dt, Math.min(maxRate * dt, targetSteer - s.steer));
  const steer = s.steer + dSteer;

  // Longitudinal drive / brake force at the axles.
  const vx = s.vx;
  const sign = vx >= 0 ? 1 : -1;
  const v = Math.abs(vx);
  let driveForce = 0;
  if (c.throttle > 0) {
    const falloff = Math.max(0, 1 - v / p.maxSpeed);
    driveForce = c.throttle * p.maxEngineForce * falloff;
  }
  let brakeForce = 0;
  if (c.brake > 0 && v > 0.05) {
    brakeForce = -sign * c.brake * p.maxBrakeForce;
  }
  // Rear-wheel drive; brakes split 60/40 front/rear.
  const fxRearCmd = driveForce + brakeForce * 0.4;
  const fxFrontCmd = brakeForce * 0.6;

  // Aero drag and rolling resistance (opposes motion).
  const drag = -sign * p.dragCoef * RHO_DRAG * v * v;
  const rolling = -sign * p.rollingCoef * m * G * (v > 0.1 ? 1 : v * 10);

  // Static weight distribution + longitudinal transfer (ax from previous step).
  const axPrev = s.ax;
  const fzFront = Math.max(200, (m * G * b) / L - (m * axPrev * h) / L);
  const fzRear = Math.max(200, (m * G * a) / L + (m * axPrev * h) / L);

  const mu = p.mu * surfaceMu * (c.handbrake ? 1 : 1);
  const fMaxF = mu * fzFront;
  const fMaxR = mu * fzRear * (c.handbrake ? 0.45 : 1);

  // Slip angles.
  const vxSafe = Math.max(Math.abs(s.vx), 1.5) * (s.vx < 0 ? -1 : 1);
  const alphaF = Math.atan2(s.vy + a * s.yawRate, vxSafe) - steer;
  const alphaR = Math.atan2(s.vy - b * s.yawRate, vxSafe);

  // Longitudinal forces clamped to friction limit, then lateral via friction circle.
  const fxRear = Math.max(-fMaxR, Math.min(fMaxR, fxRearCmd + drag * 0.5 + rolling * 0.5));
  const fxFront = Math.max(-fMaxF, Math.min(fMaxF, fxFrontCmd + drag * 0.5 + rolling * 0.5));

  const circleR = Math.sqrt(Math.max(0, 1 - Math.pow(fxRear / Math.max(fMaxR, 1), 2)));
  const circleF = Math.sqrt(Math.max(0, 1 - Math.pow(fxFront / Math.max(fMaxF, 1), 2)));

  // Lateral tire forces (wheel frame). Force opposes the slip direction.
  const fyFront = -fMaxF * circleF * lateralCurve(alphaF);
  const fyRear = -fMaxR * circleR * lateralCurve(alphaR);

  // Rotate front tire forces (fxFront along the body x-axis, fyFront perpendicular to the
  // wheel) into the body frame, then sum with the rear axle.
  const cosd = Math.cos(steer);
  const sind = Math.sin(steer);
  const fxFrontBody = fxFront * cosd - fyFront * sind;
  const fyFrontBody = fxFront * sind + fyFront * cosd;

  // Longitudinal load transfer follows the tire-force acceleration only (not the
  // centripetal vy*r term, which would otherwise feed back and unload the tires).
  const axForce = (fxRear + fxFrontBody) / m;
  const axBody = axForce + s.vy * s.yawRate;
  const ayBody = (fyRear + fyFrontBody) / m - s.vx * s.yawRate;
  const yawAcc = (a * fyFrontBody - b * fyRear) / p.yawInertia;

  let nvx = s.vx + axBody * dt;
  let nvy = s.vy + ayBody * dt;
  let nyaw = s.yawRate + yawAcc * dt;

  // Stop creeping when nearly still and not accelerating.
  if (Math.abs(nvx) < 0.05 && c.throttle === 0) nvx = 0;
  if (Math.abs(nvy) < 0.02 && Math.abs(nyaw) < 0.005 && c.throttle === 0) {
    nvy = 0;
    nyaw = 0;
  }

  const heading = s.heading + nyaw * dt;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const x = s.x + (nvx * cos - nvy * sin) * dt;
  const y = s.y + (nvx * sin + nvy * cos) * dt;

  return {
    x,
    y,
    heading,
    vx: nvx,
    vy: nvy,
    yawRate: nyaw,
    steer,
    ax: axForce,
  };
}
