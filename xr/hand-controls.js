// Commandes à mains nues, en VR. Pincer en visant un personnage ouvre son menu. Pincer
// puis déplacer la main imite un joystick : main gauche pour se déplacer, main droite
// pour tourner. En mode suppression, pincer retire ce qui est visé. Toucher le bouton du poignet gauche ouvre le menu général.
import * as THREE from 'three';

const DEAD_ZONE = 0.025;                 // m, en deçà la main est considérée immobile
const FULL_SPEED = 0.12;                 // m, déplacement donnant la vitesse maximale
const TURN_REACH = 0.08;                 // m, équivaut à un joystick poussé à fond
const TOUCH = 0.03, RELEASE = 0.06;      // m, du bout de l'index au bouton
const BUTTON_RADIUS = 0.018;
const KNUCKLE = 'index-finger-phalanx-proximal';     // ne bouge pas quand les doigts se ferment
const GOLD = 0xffd166;
const UP = new THREE.Vector3(0, 1, 0);

// Trois barres dorées dans une pastille sombre
function createWristButton() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#141828';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.stroke();
    for (const y of [42, 64, 86]) ctx.fillRect(36, y - 5, 56, 10);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const button = new THREE.Mesh(
        new THREE.CircleGeometry(BUTTON_RADIUS, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, fog: false }));
    button.position.set(0, 0.03, 0.02);  // sur le dos du poignet, comme une montre
    return button;
}

/**
 * controllerRay(controller) : rayon de pointage. move(x, y, delta) et turn(x) : mêmes
 * effets que les joysticks. remover : voir remover.js. roster() : liste des personnages, ou null.
 * Renvoie { isBare(controller), update(delta) }.
 */
export function setupHandControls({ renderer, camera, cameraRig, menu, remover, controllerRay, move, turn, roster }) {
    const button = createWristButton();
    let touching = false;
    const marker = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.8, depthTest: false });
    const sphere = new THREE.SphereGeometry(0.008, 16, 12);

    const slots = [0, 1].map((i) => {
        const controller = renderer.xr.getController(i);
        const hand = renderer.xr.getHand(i);
        // Repère laissé là où le pincement a commencé
        const anchor = new THREE.Mesh(sphere, marker);
        anchor.renderOrder = 101;
        anchor.visible = false;
        cameraRig.add(anchor);
        const slot = { controller, hand, anchor, side: null, pinch: null };

        const release = () => {
            if (slot.pinch?.dragging && slot.side === 'right') turn(0);
            slot.pinch = null;
            anchor.visible = false;
        };
        hand.addEventListener('connected', ({ data }) => {
            slot.side = data.hand ? data.handedness : null;
            if (slot.side === 'left') hand.joints.wrist.add(button);
        });
        hand.addEventListener('disconnected', () => {
            release();
            slot.side = null;
        });
        controller.addEventListener('selectstart', () => {
            if (!slot.side) return;
            const ray = controllerRay(controller);
            if (menu.isAimed(ray)) menu.select(ray);
            else slot.pinch = { start: fromHead(slot), ray, character: menu.characterAt(ray), dragging: false };
        });
        controller.addEventListener('selectend', () => {
            const { pinch } = slot;
            release();
            if (!pinch || pinch.dragging) return;
            if (remover.active) {
                if (!remover.remove(pinch.ray)) remover.start();     // ramène le panneau devant soi
            } else if (pinch.character) menu.everything(pinch.character);
            else menu.close();
        });
        return slot;
    });

    // Position de la main par rapport à la tête, dans le repère du joueur : marcher
    // dans la pièce ou tourner la vue ne compte pas comme un geste
    function fromHead({ hand, controller }, name = KNUCKLE) {
        const joint = hand.joints[name];
        const place = (joint?.visible ? joint : controller).getWorldPosition(new THREE.Vector3());
        return place.sub(camera.getWorldPosition(new THREE.Vector3()))
            .applyQuaternion(cameraRig.quaternion.clone().invert());
    }

    function drag(slot, delta) {
        const { pinch, anchor, side } = slot;
        const offset = fromHead(slot).sub(pinch.start).setY(0);
        const length = offset.length();
        if (!pinch.dragging && length > DEAD_ZONE) {
            pinch.dragging = true;
            pinch.anchor = fromHead(slot, 'index-finger-tip').sub(offset);
        }
        anchor.visible = pinch.dragging;
        if (!pinch.dragging) return;
        anchor.position.copy(pinch.anchor).applyQuaternion(cameraRig.quaternion)
            .add(camera.getWorldPosition(new THREE.Vector3()));
        cameraRig.worldToLocal(anchor.position);

        const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
        const right = new THREE.Vector3().crossVectors(forward, UP);
        offset.applyQuaternion(cameraRig.quaternion);
        if (side === 'right') {
            turn(THREE.MathUtils.clamp(offset.dot(right) / TURN_REACH, -1, 1));
            return;
        }
        const speed = THREE.MathUtils.clamp((length - DEAD_ZONE) / (FULL_SPEED - DEAD_ZONE), 0, 1);
        if (speed) offset.multiplyScalar(speed / length);
        else offset.set(0, 0, 0);
        move(offset.dot(right), -offset.dot(forward), delta);
    }

    function updateButton() {
        const finger = slots.find(({ side, hand }) => side === 'right' && hand.visible)?.hand.joints['index-finger-tip'];
        const wrist = slots.find(({ side, hand }) => side === 'left' && hand.visible)?.hand.joints.wrist;
        if (!finger?.visible || !wrist?.visible) return;
        const distance = finger.getWorldPosition(new THREE.Vector3())
            .distanceTo(button.getWorldPosition(new THREE.Vector3()));
        if (distance > RELEASE) touching = false;
        if (distance > TOUCH || touching) return;
        touching = true;
        menu.toggleMain(roster());
    }

    return {
        /** Vrai si ce pointeur est une main nue, et non une manette. */
        isBare: (controller) => slots.some((slot) => slot.controller === controller && slot.side),
        update(delta) {
            for (const slot of slots) if (slot.pinch) drag(slot, delta);
            updateButton();
        }
    };
}
