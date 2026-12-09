// Keyboard (and a basic gamepad) -> car input.

const down = new Set();
const pressed = new Set();   // keys pressed since last consumed (for menus / one-shot actions)

addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!down.has(e.code)) pressed.add(e.code);
  down.add(e.code);
});
addEventListener('keyup', e => down.delete(e.code));
addEventListener('blur', () => down.clear());

export function wasPressed(...codes) {
  const hit = codes.some(c => pressed.has(c));
  codes.forEach(c => pressed.delete(c));
  return hit;
}
export function clearPressed() { pressed.clear(); }

export function readDriving() {
  const k = c => down.has(c);
  const input = {
    throttle: k('ArrowUp') || k('KeyW') ? 1 : 0,
    brake: k('ArrowDown') || k('KeyS') ? 1 : 0,
    steer: (k('ArrowRight') || k('KeyD') ? 1 : 0) - (k('ArrowLeft') || k('KeyA') ? 1 : 0),
    handbrake: k('Space'),
    fire: k('KeyJ') || k('KeyZ') || k('ControlLeft'),
    // held, or tapped since the last frame (a quick tap must never get lost)
    special: k('KeyX') || k('KeyK') || k('ShiftLeft') || k('ShiftRight') || wasPressed('KeyX', 'KeyK', 'ShiftLeft', 'ShiftRight'),
  };
  // Gamepad: left stick steers, RT/LT throttle/brake, A handbrake, X or RB fire, B or LB special.
  const pad = navigator.getGamepads?.().find(p => p);
  if (pad) {
    const ax = pad.axes[0] || 0;
    if (Math.abs(ax) > 0.15) input.steer = ax;
    input.throttle = Math.max(input.throttle, pad.buttons[7]?.value || 0);
    input.brake = Math.max(input.brake, pad.buttons[6]?.value || 0);
    input.handbrake ||= !!pad.buttons[0]?.pressed;
    input.fire ||= !!(pad.buttons[2]?.pressed || pad.buttons[5]?.pressed);
    input.special ||= !!(pad.buttons[1]?.pressed || pad.buttons[4]?.pressed);
  }
  return input;
}
