// 6-DOF flight dynamics for ALBATROSS Mk.VI: aerodynamic lift/drag/stall, WEP boost, thermals,
// ground/runway/carrier deck contact, arrestor wire trap, fuel burn and airframe integrity.
import * as THREE from 'three';
import { AIRFRAME, AIR_DENSITY, GRAVITY, CARRIER, clamp, damp, lerp } from './config.js';
import { surfaceAt, carrierPose, heightAt } from './heightField.js';
import { THERMALS } from './landmarks.js';

const UP = new THREE.Vector3(0, 1, 0);

export class FlightPhysics {
  constructor() {
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.angVel = new THREE.Vector3(); // local pitch(x), yaw(y), roll(z)
    this.ctrl = { pitch: 0, roll: 0, yaw: 0 };

    this.throttle = 0.65;
    this.wep = false;
    this.flaps = 0; // 0, 0.5, 1
    this.gearDown = true;
    this.gearAnim = 1;
    this.brakes = false;
    this.autopilot = false;

    this.fuel = 1;
    this.integrity = 1;
    this.airspeed = 0;
    this.groundSpeed = 0;
    this.vs = 0;
    this.aoa = 0;
    this.gLoad = 1;
    this.agl = 0;
    this.heading = 0;
    this.pitchDeg = 0;
    this.rollDeg = 0;
    this.stall = false;
    this.onGround = false;
    this.surfaceKind = 'land';
    this.trapped = false;
    this.crashed = false;
    this.crashReason = '';
    this.lastTouchdown = null;
    this.inThermal = false;

    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._relVel = new THREE.Vector3();
    this._force = new THREE.Vector3();
    this._qDelta = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  reset({ x = 0, y = 260, z = 2400, heading = 0, speed = 84, throttle = 0.68, gear = false, flaps = 0, fuel = 1 }) {
    this.position.set(x, y, z);
    const rad = (heading * Math.PI) / 180;
    this.quaternion.setFromEuler(new THREE.Euler(0, -rad, 0, 'YXZ'));
    this._fwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    this.velocity.copy(this._fwd).multiplyScalar(speed);
    this.angVel.set(0, 0, 0);
    this.ctrl = { pitch: 0, roll: 0, yaw: 0 };
    this.throttle = throttle;
    this.wep = false;
    this.flaps = flaps;
    this.gearDown = gear;
    this.gearAnim = gear ? 1 : 0;
    this.brakes = false;
    this.autopilot = false;
    this.fuel = fuel;
    this.integrity = 1;
    this.trapped = false;
    this.crashed = false;
    this.crashReason = '';
    this.lastTouchdown = null;
    this.onGround = false;
    this.updateReadouts(0);
  }

  step(dt, input, wind, t) {
    if (this.crashed) {
      this.velocity.multiplyScalar(Math.exp(-3 * dt));
      this.updateReadouts(t);
      return;
    }

    // Smooth gear & throttle
    this.gearAnim = damp(this.gearAnim, this.gearDown ? 1 : 0, 3.2, dt);
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.55, 0, 1);
    this.wep = input.wep && this.fuel > 0.01 && this.throttle > 0.85;
    this.brakes = input.brakes;

    // Local basis
    this._fwd.set(0, 0, -1).applyQuaternion(this.quaternion);
    this._right.set(1, 0, 0).applyQuaternion(this.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(this.quaternion);

    // Relative airspeed vector
    this._relVel.copy(this.velocity).sub(wind);
    const vFwd = this._relVel.dot(this._fwd);
    const vRight = this._relVel.dot(this._right);
    const vUp = this._relVel.dot(this._up);
    const speed = Math.max(0.1, this._relVel.length());
    this.airspeed = speed;

    // Autopilot wings-level & altitude-hold assist
    let cmdPitch = input.pitch;
    let cmdRoll = input.roll;
    let cmdYaw = input.yaw;
    if (this.autopilot && !this.onGround) {
      if (Math.abs(cmdRoll) < 0.05) cmdRoll = clamp(this.rollDeg / 35, -0.6, 0.6);
      if (Math.abs(cmdPitch) < 0.05) cmdPitch = clamp((-this.vs * 0.04) - (this.pitchDeg - 2) * 0.03, -0.5, 0.5);
    }
    this.ctrl.pitch = damp(this.ctrl.pitch, cmdPitch, 9, dt);
    this.ctrl.roll = damp(this.ctrl.roll, cmdRoll, 10, dt);
    this.ctrl.yaw = damp(this.ctrl.yaw, cmdYaw, 8, dt);

    // Angle of attack & stall check
    const aoa = Math.atan2(-vUp, Math.max(8, vFwd));
    this.aoa = aoa;
    const stallLimit = AIRFRAME.stallAlpha + this.flaps * 0.05;
    this.stall = !this.onGround && (Math.abs(aoa) > stallLimit || speed < 32 - this.flaps * 5);

    // Dynamic pressure & lift/drag
    const rho = AIR_DENSITY * Math.exp(-Math.max(0, this.position.y) / 9500);
    const q = 0.5 * rho * speed * speed;
    let cl = AIRFRAME.cl0 + this.flaps * 0.48 + AIRFRAME.clAlpha * clamp(aoa, -0.35, 0.35);
    if (this.stall) cl *= 0.45;
    const liftMag = q * AIRFRAME.wingArea * cl;
    const cd = AIRFRAME.cd0 + this.flaps * 0.055 + this.gearAnim * 0.025 + (cl * cl) / (Math.PI * AIRFRAME.aspect * 0.82);
    const dragMag = q * AIRFRAME.wingArea * cd;

    // Engine thrust & fuel consumption
    const powerFactor = this.fuel > 0 ? (this.wep ? AIRFRAME.wepBoost : 1) : 0;
    const thrust = this.throttle * powerFactor * Math.min(AIRFRAME.staticThrust, AIRFRAME.power / Math.max(25, speed));
    if (this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - ((0.14 + this.throttle * 0.86) * (this.wep ? 1.85 : 1) * dt) / AIRFRAME.fuelSeconds);
    }

    // Thermal updrafts
    let thermalLift = 0;
    this.inThermal = false;
    for (let i = 0; i < THERMALS.length; i += 1) {
      const th = THERMALS[i];
      const d = Math.hypot(this.position.x - th.x, this.position.z - th.z);
      if (d < th.radius && this.position.y < 1200) {
        thermalLift += th.strength * (1 - d / th.radius) * AIRFRAME.mass * 0.65;
        this.inThermal = true;
      }
    }

    // Sum forces
    this._force.set(0, -AIRFRAME.mass * GRAVITY + thermalLift, 0);
    this._force.addScaledVector(this._fwd, thrust);
    this._force.addScaledVector(this._up, liftMag);
    this._force.addScaledVector(this._relVel, -dragMag / speed);
    // Lateral keel damping (weathercock stability)
    this._force.addScaledVector(this._right, -vRight * q * 0.24 * AIRFRAME.wingArea);

    // G-load felt by airframe
    const accY = (this._force.dot(this._up) / AIRFRAME.mass + GRAVITY * this._up.y) / GRAVITY;
    this.gLoad = damp(this.gLoad, clamp(accY, -3, 7), 8, dt);

    // Angular response scaled by airspeed authority
    const authority = clamp(speed / 58, 0.25, 1.35);
    const targetPitchRate = this.ctrl.pitch * 1.15 * authority - aoa * 0.45 * authority;
    const targetRollRate = -this.ctrl.roll * 1.95 * authority;
    const targetYawRate = -this.ctrl.yaw * 0.85 * authority - (vRight / Math.max(18, speed)) * 0.7;

    this.angVel.x = damp(this.angVel.x, this.stall ? targetPitchRate - 0.35 : targetPitchRate, 6.5, dt);
    this.angVel.y = damp(this.angVel.y, targetYawRate, 5.5, dt);
    this.angVel.z = damp(this.angVel.z, targetRollRate, 7.5, dt);

    // Integrate velocity & position
    this.velocity.addScaledVector(this._force, dt / AIRFRAME.mass);
    this.position.addScaledVector(this.velocity, dt);

    // Integrate orientation
    this._qDelta.setFromEuler(new THREE.Euler(this.angVel.x * dt, this.angVel.y * dt, this.angVel.z * dt, 'YXZ'));
    this.quaternion.multiply(this._qDelta).normalize();

    // Ground / runway / carrier contact
    const surf = surfaceAt(this.position.x, this.position.z, t);
    this.surfaceKind = surf.kind;
    const clearance = this.gearAnim > 0.75 ? AIRFRAME.gearHeight : AIRFRAME.bellyHeight;
    const floorY = surf.height + clearance;

    if (this.position.y <= floorY) {
      const impactVs = -this.velocity.y;
      const wasAirborne = !this.onGround;
      this.position.y = floorY;

      if (surf.kind === 'water') {
        this.crashed = true;
        this.integrity = 0;
        this.crashReason = 'DITCHED IN OPEN WATER';
      } else if (wasAirborne && (impactVs > 9.5 || (this.gearAnim < 0.7 && impactVs > 4.5) || Math.abs(this.rollDeg) > 28)) {
        this.crashed = true;
        this.integrity = 0;
        this.crashReason = this.gearAnim < 0.7 ? 'GEAR-UP IMPACT' : `HARD IMPACT (${Math.round(impactVs * 196.85)} FPM)`;
      } else {
        this.onGround = true;
        if (this.velocity.y < 0) this.velocity.y = 0;
        if (wasAirborne && impactVs > 0.6) {
          const fpm = Math.round(impactVs * 196.85);
          if (impactVs > 4.8) this.integrity = Math.max(0.15, this.integrity - (impactVs - 4.8) * 0.12);
          const grade = fpm < 180 ? 'BUTTER' : fpm < 360 ? 'FIRM' : 'HARD';
          this.lastTouchdown = { fpm, grade, kind: surf.kind, time: t };
        }
        // Level pitch & roll on the ground
        this._euler.setFromQuaternion(this.quaternion, 'YXZ');
        this._euler.z = damp(this._euler.z, 0, 12, dt);
        this._euler.x = clamp(this._euler.x, -0.02, 0.22);
        if (this.airspeed < AIRFRAME.vRotate * 0.75) this._euler.x = damp(this._euler.x, 0.02, 10, dt);
        this.quaternion.setFromEuler(this._euler);

        // Nosewheel steering
        if (Math.abs(this.ctrl.yaw) > 0.01) {
          const steer = new THREE.Quaternion().setFromAxisAngle(UP, -this.ctrl.yaw * dt * 0.8);
          this.quaternion.premultiply(steer);
        }

        // Rolling resistance, wheel brakes & carrier arrestor wire trap
        let decel = surf.kind === 'land' ? 2.4 : 0.45;
        if (this.brakes) decel += 11.5;
        if (surf.kind === 'deck') {
          const cp = carrierPose(t);
          const dz = this.position.z - cp.z;
          // Arrestor wires sit in the aft third of CVN-09
          if (dz > 20 && dz < CARRIER.length * 0.46 && this.throttle < 0.85) {
            this.trapped = true;
            decel += 28;
          }
          const relZ = this.velocity.z - cp.vz;
          this.velocity.x = damp(this.velocity.x, 0, decel * 0.35 + 1.5, dt);
          this.velocity.z = cp.vz + relZ * Math.exp(-decel * dt * 0.25);
        } else {
          const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
          if (hSpeed > 0.2) {
            const newSpeed = Math.max(0, hSpeed - decel * dt);
            const ratio = newSpeed / hSpeed;
            this.velocity.x *= ratio;
            this.velocity.z *= ratio;
          } else {
            this.velocity.x = 0;
            this.velocity.z = 0;
          }
        }
      }
    } else {
      this.onGround = false;
      this.trapped = false;
    }

    this.updateReadouts(t);
  }

  updateReadouts(t) {
    this._euler.setFromQuaternion(this.quaternion, 'YXZ');
    this.heading = ((-this._euler.y * 180) / Math.PI + 360) % 360;
    this.pitchDeg = (this._euler.x * 180) / Math.PI;
    this.rollDeg = (this._euler.z * 180) / Math.PI;
    this.vs = this.velocity.y;
    this.groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const ground = Math.max(0, heightAt(this.position.x, this.position.z));
    this.agl = Math.max(0, this.position.y - ground);
    if (this.airspeed < 0.1) this.airspeed = this.velocity.length();
  }
}
