// Mains du joueur en VR, avec ou sans manettes : ce qui touche les cheveux et les
// tissus du personnage éveillé (cloth-physics.js, vrm-character.js), et leur affichage.
import * as THREE from 'three';
import { XRHandMeshModel } from 'three/addons/webxr/XRHandMeshModel.js';

export const SWAY_REACH = 0.2;           // m, distance à laquelle une jupe ondule
const MAX_SPEED = 0.6;                   // m/s, vitesse transmise au plus à une jupe
const GRIP_RADIUS = 0.06;                // m, boule qui représente une manette
// Parties d'une main nue : articulation WebXR et rayon (m). La première sert de paume.
const PARTS = [
    ['middle-finger-phalanx-proximal', 0.045],
    ...['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'].map((finger) => [`${finger}-tip`, 0.02])
];

const createContact = (radius) => ({
    radius, active: false, position: new THREE.Vector3(), sway: new THREE.Vector3()
});
const sides = [0, 1].map(() => ({
    grip: createContact(GRIP_RADIUS), parts: PARTS.map(([, radius]) => createContact(radius))
}));

/**
 * Boules invisibles qui touchent les tissus, en nombre fixe : { radius, active, position,
 * sway }, dans la scène. sway : vitesse horizontale limitée, nulle pour les doigts.
 */
export const contacts = sides.flatMap(({ grip, parts }) => [grip, ...parts]);

const previous = new THREE.Vector3();

// joint : objet suivi, ou undefined
function follow(contact, joint, delta, sways) {
    const wasActive = contact.active;
    contact.active = !!joint?.visible;
    contact.sway.set(0, 0, 0);
    if (!contact.active) return;
    previous.copy(contact.position);
    joint.getWorldPosition(contact.position);
    if (!sways || !wasActive || delta <= 0) return;
    contact.sway.subVectors(contact.position, previous).setY(0).divideScalar(delta).clampLength(0, MAX_SPEED);
}

// Maillage d'une main nue, téléchargé la première fois qu'elle apparaît
function showHands(hand, cameraRig) {
    const models = {};
    let shown = null;
    hand.addEventListener('connected', ({ data }) => {
        if (shown) shown.group.visible = false;
        shown = null;
        if (!data.hand || data.handedness === 'none') return;
        shown = models[data.handedness] ??= createModel(data.handedness);
    });
    hand.addEventListener('disconnected', () => {
        if (shown) shown.group.visible = false;
        shown = null;
    });

    function createModel(handedness) {
        const group = new THREE.Group();
        cameraRig.add(group);
        return { group, mesh: new XRHandMeshModel(group, hand, null, handedness) };
    }

    return () => {
        if (!shown) return;
        shown.group.visible = hand.visible && !!hand.joints.wrist?.visible;
        if (!shown.group.visible) return;
        shown.mesh.updateMesh();
        // Les ombres ne sont recalculées que de temps en temps : la main y laisserait une trace
        shown.group.traverse((child) => { child.castShadow = false; });
    };
}

/** Renvoie la fonction à appeler à chaque image. */
export function setupHands(renderer, cameraRig) {
    const geometry = new THREE.SphereGeometry(GRIP_RADIUS * 0.8, 20, 14);
    const material = new THREE.MeshStandardMaterial({ color: 0xffd166, transparent: true, opacity: 0.45 });
    const tracked = sides.map((side, i) => {
        const grip = renderer.xr.getControllerGrip(i);
        grip.add(new THREE.Mesh(geometry, material));
        const hand = renderer.xr.getHand(i);
        cameraRig.add(grip, hand);
        return { ...side, controller: grip, hand, updateModel: showHands(hand, cameraRig) };
    });

    return (delta) => {
        const presenting = renderer.xr.isPresenting;
        for (const { grip, parts, controller, hand, updateModel } of tracked) {
            follow(grip, presenting ? controller : undefined, delta, true);
            const joints = presenting && hand.visible ? hand.joints : {};
            parts.forEach((contact, i) => follow(contact, joints[PARTS[i][0]], delta, i === 0));
            updateModel();
        }
    };
}
