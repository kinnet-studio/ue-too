/**
 * The content's angle on screen, in whole degrees clockwise from upright
 * (0–359). The content turns the opposite way to the camera.
 */
export function contentDegrees(cameraRotation: number): number {
    const degrees = Math.round((-cameraRotation * 180) / Math.PI);
    return ((degrees % 360) + 360) % 360;
}

/**
 * Where to turn the camera to make the content upright by the shorter way:
 * 0, or a full turn. Takes a camera rotation from 0 to 2π.
 */
export function resetTarget(cameraRotation: number): number {
    return cameraRotation > Math.PI ? 2 * Math.PI : 0;
}
