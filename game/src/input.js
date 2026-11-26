// Keyboard + mouse input: continuous stick/throttle axes plus one-shot action callbacks.
// W/S or Up/Down pitch, A/D or Left/Right roll, Q/E rudder, Shift/Ctrl throttle, Space WEP,
// B brakes, G gear, F flaps, C camera, V weather, [ ] clock, N map, Tab 2D/3D, H gauges,
// P autopilot, R restart, 1-4 sorties, M mute, drag mouse to look.
export class Input {
  constructor(target, actions) {
    this.keys = new Set();
    this.actions = actions;
    this.dragging = false;
    this.axes = { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, wep: false, brakes: false };
    this.scripted = null; // set by the screenshot harness to drive the aircraft deterministically

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.actions.any?.();
      const act = ONE_SHOT[e.code];
      if (act) this.actions[act]?.(e);
      if (e.code.startsWith('Digit')) this.actions.mission?.(Number(e.code.slice(5)) - 1);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    target.addEventListener('mousedown', () => {
      this.dragging = true;
      this.actions.any?.();
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (this.dragging) this.actions.look?.(e.movementX, e.movementY);
    });
    target.addEventListener('dblclick', () => this.actions.look?.(0, 0, true));
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  poll() {
    if (this.scripted) return this.scripted;
    const a = this.axes;
    a.pitch = (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (this.down('KeyW', 'ArrowUp') ? 1 : 0);
    a.roll = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    a.yaw = (this.down('KeyE') ? 1 : 0) - (this.down('KeyQ') ? 1 : 0);
    a.throttleDelta = (this.down('ShiftLeft', 'ShiftRight', 'KeyX') ? 1 : 0) - (this.down('ControlLeft', 'ControlRight', 'KeyZ') ? 1 : 0);
    a.wep = this.down('Space');
    a.brakes = this.down('KeyB');
    return a;
  }
}

const ONE_SHOT = {
  KeyG: 'gear',
  KeyF: 'flaps',
  KeyC: 'camera',
  KeyV: 'weather',
  BracketLeft: 'hourBack',
  BracketRight: 'hourForward',
  KeyN: 'mapToggle',
  Tab: 'modeToggle',
  KeyH: 'gauges',
  KeyP: 'autopilot',
  KeyR: 'restart',
  KeyM: 'mute',
};
