/**
 * Convert screen-relative movement into world-space movement using camera yaw.
 * strafe: negative = left, positive = right.
 * forward: negative = backward, positive = forward.
 * At yaw 0, forward is world -Z and right is world +X.
 */
export function cameraRelativeMovement(strafe, forward, yaw) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return {
    x: cos * strafe - sin * forward,
    z: -sin * strafe - cos * forward
  };
}
