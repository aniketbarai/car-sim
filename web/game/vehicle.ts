// Four-wheel vehicle dynamics for the browser sim.
//
// Model summary
//  - Rigid body in the plane (vx, vy, yaw rate) with mass, yaw inertia and CG height.
//  - Per-wheel vertical load: static split, longitudinal and lateral load transfer,
//    aero downforce. Loads feed back into tire grip (load sensitivity).
//  - Per-wheel tire forces from Pacejka Magic Formula curves (pure longitudinal slip
//    ratio and lateral slip angle), combined through a friction-circle limit.
//  - Per-wheel spin dynamics: drive torque, brake torque and tire reaction, so wheelspin
//    and wheel lock arise from the tire model rather than being scripted.
//  - Drivetrain: engine torque curve, gear ratios, automatic or manual shifting,
//    rev limiter, shift torque cut, engine braking.
//  - Ackermann steering with a speed-sensitive lock.
//  - Aero drag, rolling resistance, and per-wheel surface friction.
//
// Units: meters, seconds, kilograms, radians, newtons, newton-meters.

export const G = 9.81;
const RHO_AIR = 1.225;

export const CAR = {
  mass: 1350,
  wheelbase: 2.7,
  cgToFront: 1.2,
  cgToRear: 1.5,
  cgHeight: 0.55,
  trackWidth: 1.6,
  yawInertia: 2800,

  wheelRadius: 0.33,
  wheelInertia: 1.2,
  tireFz0: 3400, // reference load per tire for load sensitivity
  muPeak: 1.05, // peak friction for the dry asphalt reference

  cdA: 0.65, // drag area (Cd * A), m^2
  clA: 1.1, // lift area, negative lift = downforce
  rollingCoef: 0.012,

  gearRatios: [3.4, 2.2, 1.6, 1.25, 1.0, 0.82],
  reverseRatio: 3.2,
  finalDrive: 3.6,
  driveEfficiency: 0.9,
  idleRpm: 900,
  redlineRpm: 7200,
  shiftUpRpm: 6500,
  shiftDownRpm: 2600,
  shiftTime: 0.25, // seconds of torque cut during a shift

  // Engine torque curve (rpm, N m).
  torqueRpm: [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 7200],
  torqueNm: [0, 120, 210, 265, 290, 300, 292, 265, 250],

  brakeFront: 2200, // N m per front wheel at full pedal
  brakeRear: 1300, // N m per rear wheel at full pedal
  handbrakeRear: 2600, // extra N m per rear wheel

  maxSteer: 0.6, // rad, lock at standstill
  steerRate: 3.5, // rad/s, road-wheel angle rate
} as const;

export type Wheel = 0 | 1 | 2 | 3; // FL, FR, RL, RR
export const FL: Wheel = 0;
export const FR: Wheel = 1;
export const RL: Wheel = 2;
export const RR: Wheel = 3;

// Position of each wheel in the body frame (x forward, y left), meters.
const WHEEL_POS: [number, number][] = [
  [CAR.cgToFront, CAR.trackWidth / 2],
  [CAR.cgToFront, -CAR.trackWidth / 2],
  [-CAR.cgToRear, CAR.trackWidth / 2],
  [-CAR.cgToRear, -CAR.trackWidth / 2],
];

export interface VehicleState {
  x: number; // world position (m)
  y: number;
  heading: number; // rad
  vx: number; // body-frame forward speed (m/s)
  vy: number; // body-frame lateral speed (m/s), + left
  yawRate: number; // rad/s
  steer: number; // road-wheel angle at the wheel centre (rad)
  omega: [number, number, number, number]; // wheel spin rates (rad/s)
  gear: number; // -1 reverse, 1..6 forward
  // Body motion on the suspension: accelerations as the springs have settled so far.
  pitchAcc: number;
  pitchVel: number;
  rollAcc: number;
  rollVel: number;
  rpm: number; // engine speed
  shiftTimer: number; // s remaining in a torque cut
  ax: number; // longitudinal acceleration from tire forces (m/s^2)
  ay: number; // lateral acceleration from tire forces (m/s^2)
  fz: [number, number, number, number]; // vertical load per wheel (N)
  slipAngle: [number, number, number, number];
  slipRatio: [number, number, number, number];
  skid: [boolean, boolean, boolean, boolean];
  surfaceMu: [number, number, number, number];
}

// Per-car setup multipliers from the garage (and a damage penalty from crashes).
export interface Tuning {
  power?: number; // engine torque multiplier
  grip?: number; // tyre friction multiplier
  brakes?: number; // brake torque multiplier
}

export interface Controls {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1, + = left
  handbrake: boolean;
  autoShift: boolean;
  tractionControl: boolean; // cuts drive torque when the driven wheels slip
  shift: -1 | 0 | 1; // one-shot manual gear request
  reverse?: boolean; // engaged once the car is almost stopped
  speedLimit?: number; // m/s, 0 or absent = off
}

export function createState(x = 0, y = 0, heading = 0): VehicleState {
  return {
    x,
    y,
    heading,
    vx: 0,
    vy: 0,
    yawRate: 0,
    steer: 0,
    omega: [0, 0, 0, 0],
    gear: 1,
    pitchAcc: 0,
    pitchVel: 0,
    rollAcc: 0,
    rollVel: 0,
    rpm: CAR.idleRpm,
    shiftTimer: 0,
    ax: 0,
    ay: 0,
    fz: [0, 0, 0, 0],
    slipAngle: [0, 0, 0, 0],
    slipRatio: [0, 0, 0, 0],
    skid: [false, false, false, false],
    surfaceMu: [1, 1, 1, 1],
  };
}

// Pacejka Magic Formula core. Input is normalized slip; output in [-1, 1].
function magic(s: number, B: number, C: number, E: number): number {
  const bs = B * s;
  return Math.sin(C * Math.atan(bs - E * (bs - Math.atan(bs))));
}

const LAT = { B: 9.0, C: 1.35, E: 0.95 };
const LON = { B: 11.0, C: 1.6, E: 0.6 };

// Tire force in the wheel frame. kappa = slip ratio, alpha = slip angle (rad).
function tireForce(fz: number, mu: number, kappa: number, alpha: number): [number, number] {
  // Load sensitivity: friction coefficient drops as the load rises.
  const loadFactor = Math.min(1.1, Math.max(0.7, 1 - 0.1 * (fz / CAR.tireFz0 - 1)));
  const muEff = mu * CAR.muPeak * loadFactor;
  const fmax = muEff * fz;
  let fx = fmax * 1.05 * magic(kappa, LON.B, LON.C, LON.E);
  let fy = -fmax * magic(alpha, LAT.B, LAT.C, LAT.E);
  // Combined slip: friction circle.
  const mag = Math.hypot(fx, fy);
  if (mag > fmax) {
    const k = fmax / mag;
    fx *= k;
    fy *= k;
  }
  return [fx, fy];
}

// Road-wheel angle for each front wheel from the centre steer (Ackermann geometry).
function ackermann(delta: number, wheelY: number): number {
  if (Math.abs(delta) < 1e-6) return 0;
  const t = Math.tan(delta);
  return Math.atan((CAR.wheelbase * t) / (CAR.wheelbase - wheelY * t));
}

// Speed-sensitive steering lock: the angle that corners at about the tyres' limit at this
// speed, plus a little for the slip angle, and never more than the rack allows.
export function steerLock(speed: number): number {
  const gripLimit = Math.atan((CAR.wheelbase * 0.95 * G) / Math.max(speed * speed, 1));
  return Math.min(CAR.maxSteer, gripLimit * 0.92 + 0.022);
}

// Turns on/off keys into hand movements: quick at parking speed, calmer when fast,
// and quicker back to centre or into opposite lock than away from centre.
export function steerRamp(current: number, target: number, speed: number, dt: number): number {
  const returning = target === 0 || target * current < 0;
  const rate = (returning ? 7 : 2.2 + 2.3 / (1 + speed / 15)) * dt;
  return current + Math.max(-rate, Math.min(rate, target - current));
}

function engineTorque(rpm: number): number {
  const r = CAR.torqueRpm;
  const t = CAR.torqueNm;
  if (rpm <= r[0]) return t[0];
  for (let i = 1; i < r.length; i++) {
    if (rpm <= r[i]) {
      const f = (rpm - r[i - 1]) / (r[i] - r[i - 1]);
      return t[i - 1] + f * (t[i] - t[i - 1]);
    }
  }
  return t[t.length - 1];
}

const RPM_PER_RADS = (60 / (2 * Math.PI));

export function gearRpm(omegaRear: number, gear: number): number {
  return Math.abs(omegaRear) * (gear < 0 ? CAR.reverseRatio : CAR.gearRatios[gear - 1]) * CAR.finalDrive * RPM_PER_RADS;
}

export function stepVehicle(
  s: VehicleState,
  c: Controls,
  dt: number,
  surfaceMuAt: (x: number, y: number) => number,
  tuning?: Tuning,
  damage = 0,
): VehicleState {
  const m = CAR.mass;
  const L = CAR.wheelbase;
  const a = CAR.cgToFront;
  const b = CAR.cgToRear;
  const h = CAR.cgHeight;
  const tw = CAR.trackWidth;
  const R = CAR.wheelRadius;
  const Iw = CAR.wheelInertia;

  const speed = Math.hypot(s.vx, s.vy);

  // ---- Drivetrain: gear selection and engine speed ----
  let gear = s.gear;
  let shiftTimer = Math.max(0, s.shiftTimer - dt);
  const drivenOmega = (s.omega[RL] + s.omega[RR]) / 2;

  // The engine is geared to the driven wheels, so the revs follow wheelspin the same way
  // they do in a real car. While the clutch slips away from rest the throttle holds the
  // revs up, which is what produces a launch.
  const wheelRpm = (g: number) => gearRpm(drivenOmega, g);
  const nearlyStopped = speed < 1;
  const launching = c.throttle > 0.02 && speed < 9 && gear > 0 && gear <= 2;
  const clutchRpm = launching ? CAR.idleRpm + c.throttle * 3400 : 0;

  // The gearbox shifts on road speed (as an automatic does from its output shaft), while
  // the engine speed itself follows the driven wheels.
  const roadRpm = gearRpm(speed / R, gear);
  let rpm = Math.max(CAR.idleRpm, Math.min(CAR.redlineRpm + 200, Math.max(wheelRpm(gear), clutchRpm)));

  if (c.reverse && gear > 0 && nearlyStopped) gear = -1;
  else if (!c.reverse && gear < 0 && nearlyStopped) gear = 1;

  if (gear < 0) {
    // No shifting in reverse.
  } else if (c.autoShift) {
    if (shiftTimer <= 0 && gear < 6 && roadRpm > CAR.shiftUpRpm && c.throttle > 0.05) {
      gear += 1;
      shiftTimer = CAR.shiftTime;
    } else if (shiftTimer <= 0 && gear > 1 && roadRpm < CAR.shiftDownRpm) {
      gear -= 1;
      shiftTimer = CAR.shiftTime;
    }
  } else if (c.shift !== 0) {
    const next = Math.min(6, Math.max(1, gear + c.shift));
    if (next !== gear) {
      gear = next;
      shiftTimer = CAR.shiftTime;
    }
  }

  const ratio = (gear < 0 ? -CAR.reverseRatio : CAR.gearRatios[gear - 1]) * CAR.finalDrive;
  const reverseRpm = gear < 0 ? Math.min(wheelRpm(gear), CAR.redlineRpm * 0.6) : wheelRpm(gear);

  // A gear change picks the new ratio up straight away; otherwise the gauge eases towards it.
  const targetRpm = Math.max(
    CAR.idleRpm,
    Math.min(CAR.redlineRpm + 200, Math.max(gear < 0 ? reverseRpm : wheelRpm(gear), clutchRpm)),
  );
  rpm = gear !== s.gear ? targetRpm : s.rpm + (targetRpm - s.rpm) * Math.min(1, dt * 18);
  rpm = Math.max(CAR.idleRpm, Math.min(CAR.redlineRpm + 200, rpm));

  // ---- Speed limiter (driver aid): lift the throttle and brush the brakes ----
  const limit = c.speedLimit && c.speedLimit > 0 ? c.speedLimit : 0;
  const overLimit = limit > 0 && Math.abs(s.vx) > limit;
  const limiterBrake = overLimit ? Math.min(0.4, (Math.abs(s.vx) - limit) * 0.3) : 0;
  const brakePedal = Math.max(c.brake, limiterBrake);

  // Engine torque at the crank (engine braking when off throttle).
  let engine = 0;
  if (shiftTimer <= 0 && c.throttle > 0 && !overLimit) engine = c.throttle * engineTorque(rpm);
  // Rev limiter: fuel cut at the redline keeps wheelspin in check.
  if (rpm >= CAR.redlineRpm) engine = 0;
  if (gear < 0 && speed > 9) engine = 0;
  engine -= (1 - c.throttle) * (10 + 0.01 * rpm) * (rpm > CAR.idleRpm ? 1 : 0);
  // Torque at the rear wheels (split evenly between the two driven wheels).
  // Traction control: when the driven wheels slip past a threshold, cut drive torque.
  let tcFactor = 1;
  if (c.tractionControl) {
    const slipRear = (Math.abs(s.slipRatio[RL]) + Math.abs(s.slipRatio[RR])) / 2;
    if (slipRear > 0.12) tcFactor = Math.max(0.25, 1 - (slipRear - 0.12) * 3);
  }
  // Garage engine upgrades and crash damage both scale the torque at the crank.
  const health = 1 - Math.min(0.6, damage * 0.45);
  engine *= (tuning?.power ?? 1) * health;
  const driveWheelTorque = engine * ratio * CAR.driveEfficiency * tcFactor;
  const driveTorque: [number, number, number, number] = [0, 0, driveWheelTorque / 2, driveWheelTorque / 2];

  // The wheels cannot turn faster than the engine in the selected gear.
  const omegaCap = (CAR.redlineRpm + 200) / RPM_PER_RADS / Math.max(0.2, Math.abs(ratio));

  // ---- Steering ----
  const targetSteer = c.steer * steerLock(speed);
  const dSteer = Math.max(-CAR.steerRate * dt, Math.min(CAR.steerRate * dt, targetSteer - s.steer));
  const steer = s.steer + dSteer;

  // ---- Per-wheel steering angle (Ackermann on the front axle) ----
  const delta: [number, number, number, number] = [
    ackermann(steer, WHEEL_POS[0][1]),
    ackermann(steer, WHEEL_POS[1][1]),
    0,
    0,
  ];

  // ---- Vertical loads (static split + load transfer + aero) ----
  const aeroDown = 0.5 * RHO_AIR * CAR.clA * speed * speed;
  // The body pitches and rolls on damped springs, so weight moves over a fraction of a second.
  const spring = (pos: number, vel: number, target: number): [number, number] => {
    const w = 11; // natural frequency, rad/s
    const nextVel = vel + (w * w * (target - pos) - 2 * 0.65 * w * vel) * dt;
    return [pos + nextVel * dt, nextVel];
  };
  const [pitchAcc, pitchVel] = spring(s.pitchAcc, s.pitchVel, s.ax);
  const [rollAcc, rollVel] = spring(s.rollAcc, s.rollVel, s.ay);
  const fzFrontAxle = (m * G * b) / L - (m * pitchAcc * h) / L + aeroDown * 0.45;
  const fzRearAxle = (m * G * a) / L + (m * pitchAcc * h) / L + aeroDown * 0.55;
  const latTransfer = (m * rollAcc * h) / tw; // total lateral load transfer
  const rollFront = 0.55;
  const dFront = latTransfer * rollFront;
  const dRear = latTransfer * (1 - rollFront);
  // For a left-hand lateral acceleration (ay > 0) load moves to the right wheels.
  const fz: [number, number, number, number] = [
    Math.max(150, fzFrontAxle / 2 + dFront / 2),
    Math.max(150, fzFrontAxle / 2 - dFront / 2),
    Math.max(150, fzRearAxle / 2 + dRear / 2),
    Math.max(150, fzRearAxle / 2 - dRear / 2),
  ];

  // ---- Brakes ----
  const brakeScale = (tuning?.brakes ?? 1) * (1 - Math.min(0.35, damage * 0.3));
  const brakeTorque: [number, number, number, number] = [
    brakePedal * CAR.brakeFront * brakeScale,
    brakePedal * CAR.brakeFront * brakeScale,
    brakePedal * CAR.brakeRear * brakeScale + (c.handbrake ? CAR.handbrakeRear : 0),
    brakePedal * CAR.brakeRear * brakeScale + (c.handbrake ? CAR.handbrakeRear : 0),
  ];

  // ABS: ease off a wheel that is about to lock (part of the driver assists).
  if (c.tractionControl && speed > 3 && s.gear > 0) {
    for (let i = 0; i < 4; i++) {
      if (c.handbrake && i > 1) continue;
      if (s.slipRatio[i] < -0.12) brakeTorque[i] *= Math.max(0.3, 1 + (s.slipRatio[i] + 0.12) * 6);
    }
  }

  // ---- Per-wheel tire forces ----
  const cosH = Math.cos(s.heading);
  const sinH = Math.sin(s.heading);
  const gripScale = (tuning?.grip ?? 1) * (1 - Math.min(0.4, damage * 0.22));
  const omegaNext: [number, number, number, number] = [0, 0, 0, 0];
  const kappaArr = [0, 0, 0, 0];
  const alphaArr = [0, 0, 0, 0];
  const muArr: [number, number, number, number] = [1, 1, 1, 1];
  let sumFx = 0;
  let sumFy = 0;
  let sumMoment = 0;

  for (let i = 0; i < 4; i++) {
    const [px, py] = WHEEL_POS[i];
    // Hub velocity in the body frame: v + omega x r.
    const vpx = s.vx - s.yawRate * py;
    const vpy = s.vy + s.yawRate * px;
    const cd = Math.cos(delta[i]);
    const sd = Math.sin(delta[i]);
    // Velocity in the wheel frame.
    const vxw = vpx * cd + vpy * sd;
    const vyw = -vpx * sd + vpy * cd;

    const kappa = (s.omega[i] * R - vxw) / Math.max(Math.abs(vxw), 1.0);
    const alphaNow = Math.atan2(vyw, Math.max(Math.abs(vxw), 0.5));
    // Tyres need some rolling distance to build up cornering force (relaxation length).
    const alpha = s.slipAngle[i] + (alphaNow - s.slipAngle[i]) * Math.min(1, (Math.max(Math.abs(vxw), 6) * dt) / 0.25);

    // Surface grip under this wheel.
    const wx = s.x + cosH * px - sinH * py;
    const wy = s.y + sinH * px + cosH * py;
    const mu = surfaceMuAt(wx, wy) * gripScale;
    muArr[i] = mu;

    const [fxw, fyw] = tireForce(fz[i], mu, kappa, alpha);

    // Rotate the wheel-frame force into the body frame.
    const fxb = fxw * cd - fyw * sd;
    const fyb = fxw * sd + fyw * cd;
    sumFx += fxb;
    sumFy += fyb;
    sumMoment += px * fyb - py * fxb;

    // Wheel spin: drive torque + brake torque + tire reaction (-Fx * R).
    const omega = s.omega[i];
    const tb = brakeTorque[i];
    const reaction = -fxw * R;
    const drivingTorque = driveTorque[i] + reaction;
    // A moving wheel gets the full brake opposing its spin. A stopped wheel is held
    // by the brake as long as the brake torque exceeds the torque trying to turn it.
    const brakeSigned =
      Math.abs(omega) > 1e-3 ? -Math.sign(omega) * tb : -Math.sign(drivingTorque) * Math.min(tb, Math.abs(drivingTorque));
    let next = omega + ((driveTorque[i] + brakeSigned + reaction) / Iw) * dt;
    // A brake cannot reverse a wheel: if it would cross zero, the wheel locks at zero.
    if (tb > 0 && omega !== 0 && Math.sign(next) !== Math.sign(omega)) next = 0;
    // No wheel can out-turn the engine in the selected gear (a hard numerical backstop).
    if (Math.abs(next) > omegaCap) next = Math.sign(next) * omegaCap;
    omegaNext[i] = next;

    kappaArr[i] = kappa;
    alphaArr[i] = alpha;
  }

  // ---- Aero drag and rolling resistance (body x, opposing motion) ----
  const drag = -Math.sign(s.vx) * 0.5 * RHO_AIR * CAR.cdA * s.vx * s.vx;
  const rolling = -CAR.rollingCoef * m * G * Math.tanh(s.vx / 0.3);

  const totalFx = sumFx + drag + rolling;
  const totalFy = sumFy;

  const axForce = totalFx / m;
  const ayForce = totalFy / m;

  // Rigid body: include centripetal terms.
  const dvx = axForce + s.vy * s.yawRate;
  const dvy = ayForce - s.vx * s.yawRate;
  const dr = sumMoment / CAR.yawInertia;

  // Stability control: resist yaw well beyond what the steering asks for.
  let escMoment = 0;
  if (c.tractionControl && !c.handbrake && s.vx > 6) {
    const limit = (0.95 * G * Math.min(...muArr)) / s.vx;
    const wanted = Math.max(-limit, Math.min(limit, (s.vx * Math.tan(steer)) / L));
    const excess = s.yawRate - wanted;
    if (Math.abs(excess) > 0.12) escMoment = Math.max(-4600, Math.min(4600, -(excess - Math.sign(excess) * 0.12) * 8000));
  }

  // It also catches a slide: turn the nose back towards where the car is travelling.
  if (c.tractionControl && !c.handbrake && s.vx > 6) {
    const beta = Math.atan2(s.vy, s.vx);
    if (Math.abs(beta) > 0.08) escMoment += (beta - Math.sign(beta) * 0.08) * 17000;
  }

  let nvx = s.vx + dvx * dt;
  let nvy = s.vy + dvy * dt;
  let nyaw = s.yawRate + (dr + escMoment / CAR.yawInertia) * dt;

  // Come to rest cleanly when nearly stopped and braking.
  if (speed < 0.05 && c.throttle < 0.01 && c.brake > 0.05) {
    nvx = 0;
    nvy = 0;
    nyaw = 0;
  }

  const heading = s.heading + nyaw * dt;
  const x = s.x + (nvx * Math.cos(heading) - nvy * Math.sin(heading)) * dt;
  const y = s.y + (nvx * Math.sin(heading) + nvy * Math.cos(heading)) * dt;

  // Skid marks: a tire is sliding when its slip angle or wheelspin is large.
  const skid: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  for (let i = 0; i < 4; i++) {
    const big = Math.abs(alphaArr[i]) > 0.14 || Math.abs(kappaArr[i]) > 0.3;
    skid[i] = big && speed > 3;
  }

  return {
    x,
    y,
    heading,
    vx: nvx,
    vy: nvy,
    yawRate: nyaw,
    steer,
    omega: omegaNext,
    gear,
    pitchAcc,
    pitchVel,
    rollAcc,
    rollVel,
    rpm,
    shiftTimer,
    ax: axForce,
    ay: ayForce,
    fz,
    slipAngle: alphaArr as [number, number, number, number],
    slipRatio: kappaArr as [number, number, number, number],
    skid,
    surfaceMu: muArr,
  };
}
