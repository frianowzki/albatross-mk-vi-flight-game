// Offset-smoothed Chase, Cockpit, and Wingman camera rig with mouse freelook and subtle G/stall shake.
import * as THREE from 'three';
import { clamp, damp } from './config.js';
import { heightAt } from './heightField.js';

export const CAM_ORDER = ['chase', 'cockpit', 'wingman'];

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase';
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.smoothPos = new THREE.Vector3();
    this.smoothLook = new THREE.Vector3();
    this.initialized = false;

    this._offset = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._qLook = new THREE.Quaternion();
  }

  setMode(mode) {
    if (CAM_ORDER.includes(mode)) {
      this.mode = mode;
      this.lookYaw = 0;
      this.lookPitch = 0;
      this.initialized = false;
    }
  }

  cycle() {
    const idx = CAM_ORDER.indexOf(this.mode);
    this.setMode(CAM_ORDER[(idx + 1) % CAM_ORDER.length]);
    return this.mode;
  }

  addLook(dx, dy) {
    this.lookYaw = clamp(this.lookYaw - dx * 0.004, -1.35, 1.35);
    this.lookPitch = clamp(this.lookPitch - dy * 0.003, -0.55, 0.7);
  }

  snap(physics) {
    this.initialized = false;
    this.update(physics, 0.016, 0);
  }

  update(physics, dt, t) {
    const cam = this.camera;
    if (this.mode === 'cockpit') {
      cam.fov = damp(cam.fov, 64, 10, dt);
      cam.updateProjectionMatrix();
      this._offset.set(0, 0.72, -1.12).applyQuaternion(physics.quaternion);
      cam.position.copy(physics.position).add(this._offset);
      // Subtle stall / WEP vibration
      const vib = (physics.stall ? 0.014 : 0) + (physics.wep ? 0.004 : 0);
      if (vib > 0) {
        cam.position.x += Math.sin(t * 53) * vib;
        cam.position.y += Math.cos(t * 61) * vib;
      }
      this._qLook.setFromEuler(new THREE.Euler(this.lookPitch - 0.055, this.lookYaw, 0, 'YXZ'));
      cam.quaternion.copy(physics.quaternion).multiply(this._qLook);
      return;
    }

    const targetFov = this.mode === 'wingman' ? 50 : physics.wep ? 66 : 58;
    cam.fov = damp(cam.fov, targetFov, 6, dt);
    cam.updateProjectionMatrix();

    if (this.mode === 'wingman') {
      this._offset.set(9.2, 2.1, 7.8);
      this._desiredLook.set(-1.2, -0.1, -6);
    } else {
      this._offset.set(0, 3.1, 13.8);
      this._desiredLook.set(0, -0.4, -36);
    }

    // Apply mouse orbit in external views
    if (Math.abs(this.lookYaw) > 0.001 || Math.abs(this.lookPitch) > 0.001) {
      this._offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw);
      this._offset.y += this.lookPitch * 9;
    }

    this._desiredPos.copy(this._offset).applyQuaternion(physics.quaternion).add(physics.position);
    this._desiredLook.applyQuaternion(physics.quaternion).add(physics.position);

    // Keep camera above terrain & sea
    const minGround = Math.max(2.5, heightAt(this._desiredPos.x, this._desiredPos.z) + 3.0);
    if (this._desiredPos.y < minGround) this._desiredPos.y = minGround;

    if (!this.initialized) {
      this.smoothPos.copy(this._desiredPos);
      this.smoothLook.copy(this._desiredLook);
      this.initialized = true;
    } else {
      const rate = this.mode === 'wingman' ? 9.5 : 8.5;
      this.smoothPos.set(
        damp(this.smoothPos.x, this._desiredPos.x, rate, dt),
        damp(this.smoothPos.y, this._desiredPos.y, rate, dt),
        damp(this.smoothPos.z, this._desiredPos.z, rate, dt),
      );
      this.smoothLook.set(
        damp(this.smoothLook.x, this._desiredLook.x, 12, dt),
        damp(this.smoothLook.y, this._desiredLook.y, 12, dt),
        damp(this.smoothLook.z, this._desiredLook.z, 12, dt),
      );
    }

    cam.position.copy(this.smoothPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.smoothLook);
  }
}
