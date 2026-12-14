// Mains du joueur en VR (manettes ou mains nues) : leur position sert à faire réagir
// les cheveux et les tissus du personnage éveillé (cloth-physics.js, vrm-character.js).
import * as THREE from 'three';

export const HAND_RADIUS = 0.06;         // m
export const SWAY_REACH = 0.2;           // m, distance à laquelle une jupe ondule
const MAX_SPEED = 0.6;                   // m/s, vitesse transmise au plus à une jupe

/** Position et vitesse dans la scène. sway : vitesse horizontale, limitée. */
export const hands = [0, 1].map(() => ({
    active: false, position: new THREE.Vector3(), sway: new THREE.Vector3()
}));

const previous = new THREE.Vector3();

/** Renvoie la fonction à appeler à chaque image. */
export function setupHands(renderer, cameraRig) {
    const geometry = new THREE.SphereGeometry(HAND_RADIUS * 0.8, 20, 14);
    const material = new THREE.MeshStandardMaterial({ color: 0xffd166, transparent: true, opacity: 0.45 });
    const grips = hands.map((_, i) => {
        const grip = renderer.xr.getControllerGrip(i);
        grip.add(new THREE.Mesh(geometry, material));
        cameraRig.add(grip);
        return grip;
    });

    return (delta) => {
        hands.forEach((hand, i) => {
            const wasActive = hand.active;
            hand.active = renderer.xr.isPresenting && grips[i].visible;
            if (!hand.active) return;
            previous.copy(hand.position);
            grips[i].getWorldPosition(hand.position);
            hand.sway.set(0, 0, 0);
            if (!wasActive || delta <= 0) return;
            hand.sway.subVectors(hand.position, previous).setY(0).divideScalar(delta).clampLength(0, MAX_SPEED);
        });
    };
}
