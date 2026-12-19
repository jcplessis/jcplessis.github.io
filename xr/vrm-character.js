// Personnages au format VRM, avec les mêmes animations que les modèles MMD.
// Les os à ressort du format VRM remplacent la physique des tissus.
import * as THREE from 'three';
import {
    VRMLoaderPlugin, VRMSpringBoneCollider, VRMSpringBoneColliderShapeSphere, VRMUtils
} from '@pixiv/three-vrm';
import { Rig, createAnimator, restPose } from './character-rig.js';
import { MAX_EYE_TURN } from './gaze.js';
import { SWAY_REACH, contacts } from './hands.js';

const MMD_UNIT = 0.08;                   // m, unité des hauteurs dans les animations
const WIND = 0.12;                       // même unité que la gravité des os à ressort
const WIND_DIRECTION = new THREE.Vector3(0.8, 0, 0.5).normalize();   // celle de l'herbe
const SWAY = 0.8;                        // gravité ajoutée à une jupe par m/s de la main
const GREET = 0.5;                       // force du sourire adressé au joueur
const EYE_GAIN = 90 / MAX_EYE_TURN;      // 90 : angle donnant le regard extrême prévu par l'auteur
const HALF_TURN = new THREE.Quaternion(0, 1, 0, 0);
const AWAY = new THREE.Vector3(0, -1000, 0);
const BODY_RADIUS = 0.25;                // m, zone cliquable

// Nom MMD, utilisé par Rig, de chaque os VRM
const BONES = { 上半身: 'spine', 上半身2: 'chest', 首: 'neck', 頭: 'head' };
for (const [side, prefix] of [['左', 'left'], ['右', 'right']]) {
    Object.assign(BONES, {
        [side + '腕']: prefix + 'UpperArm', [side + 'ひじ']: prefix + 'LowerArm', [side + '手首']: prefix + 'Hand',
        [side + '足']: prefix + 'UpperLeg', [side + 'ひざ']: prefix + 'LowerLeg', [side + '足首']: prefix + 'Foot'
    });
    for (const [finger, name] of [['人指', 'Index'], ['中指', 'Middle'], ['薬指', 'Ring'], ['小指', 'Little']]) {
        ['Proximal', 'Intermediate', 'Distal'].forEach((joint, i) => {
            BONES[side + finger + '１２３'[i]] = prefix + name + joint;
        });
    }
}

class VrmRig extends Rig {
    constructor(vrm, pivot) {
        pivot.updateMatrixWorld(true);
        const bones = new Map();
        for (const [name, vrmName] of Object.entries(BONES)) {
            const node = vrm.humanoid.getNormalizedBoneNode(vrmName);
            if (!node) continue;
            // Rig règle un os fictif, car un modèle VRM 0 regarde vers -Z et non +Z
            const bone = new THREE.Object3D();
            bone.matrixWorld.copy(node.matrixWorld);
            bone.userData.node = node;
            bones.set(name, bone);
        }
        super({ object: pivot, bones, unit: MMD_UNIT });
        this.vrm = vrm;
        this.flip = vrm.meta.metaVersion === '0' ? -1 : 1;
    }

    face() {
        const node = (name) => this.vrm.humanoid.getNormalizedBoneNode(name);
        const rotation = (node('chest') ?? node('spine')).getWorldQuaternion(new THREE.Quaternion());
        if (this.flip < 0) rotation.multiply(HALF_TURN);
        return { position: (node('leftEye') ?? node('head')).getWorldPosition(new THREE.Vector3()), rotation };
    }

    poseEyes(turn, down) {
        const { lookAt } = this.vrm;
        if (!lookAt) return;
        lookAt.yaw = turn * EYE_GAIN;
        lookAt.pitch = down * EYE_GAIN;
    }

    apply(pose, options) {
        super.apply(pose, options);
        for (const { quaternion: { x, y, z, w }, userData } of this.bones.values()) {
            userData.node.quaternion.set(x * this.flip, y, z * this.flip, w);
        }
        this.vrm.expressionManager?.setValue('happy', pose.smile);
        this.vrm.expressionManager?.setValue('aa', pose.mouth);
        this.vrm.expressionManager?.setValue('relaxed', GREET * this.gaze.smile * (1 - pose.smile));
    }
}

const place = new THREE.Vector3();

// Même interface que Cloth, dans cloth-physics.js
class SpringCloth {
    constructor(vrm) {
        this.vrm = vrm;
        this.time = 0;
        this.colliders = contacts.map(({ radius }) => (
            new VRMSpringBoneCollider(new VRMSpringBoneColliderShapeSphere({ radius }))));
        const spine = vrm.humanoid.getRawBoneNode('spine');
        this.joints = [...(vrm.springBoneManager?.joints ?? [])].map((joint) => {
            const { settings, bone, colliderGroups } = joint;
            // Les mains poussent les cheveux et les manches, mais font seulement
            // onduler ce qui pend du bassin
            let above = bone.parent;
            while (above && above !== spine) above = above.parent;
            if (above) joint.colliderGroups = [...colliderGroups, { colliders: this.colliders }];
            return {
                joint, settings, colliderGroups, hanging: !above,
                gravity: settings.gravityDir.clone().multiplyScalar(settings.gravityPower)
            };
        });
    }

    reset() {}

    update(delta) {
        this.time += delta;
        const gust = 0.5 + 0.35 * Math.sin(this.time * 1.6) + 0.15 * Math.sin(this.time * 3.7);
        this.colliders.forEach((collider, i) => {
            collider.position.copy(contacts[i].active ? contacts[i].position : AWAY);
        });
        const swaying = contacts.filter(({ active, sway }) => active && sway.lengthSq() > 0);
        for (const { joint, settings, gravity, hanging } of this.joints) {
            settings.gravityDir.copy(gravity).addScaledVector(WIND_DIRECTION, WIND * gust);
            for (const { position, sway } of hanging ? swaying : []) {
                const distance = joint.bone.getWorldPosition(place).distanceTo(position);
                settings.gravityDir.addScaledVector(sway, SWAY * Math.max(0, 1 - distance / SWAY_REACH));
            }
            settings.gravityPower = settings.gravityDir.length();
            settings.gravityDir.normalize();
        }
        this.vrm.update(Math.min(delta, 0.05));
    }

    save() { return null; }

    dispose() {
        for (const { joint, settings, gravity, colliderGroups } of this.joints) {
            joint.colliderGroups = colliderGroups;
            settings.gravityPower = gravity.length();
            settings.gravityDir.copy(gravity).normalize();
        }
    }
}

/** Extension à enregistrer dans GLTFLoader pour lire les fichiers VRM. */
export const vrmPlugin = (parser) => new VRMLoaderPlugin(parser);

/** Objet à placer dans la scène, avec userData.animator (voir character-rig.js). */
export function createVrmCharacter({ userData: { vrm } }) {
    VRMUtils.rotateVRM0(vrm);
    // Comme pour les modèles MMD, la poitrine suit simplement le buste
    const springs = vrm.springBoneManager;
    for (const joint of [...(springs?.joints ?? [])]) {
        if (/bust/i.test(joint.bone.name)) springs.deleteJoint(joint);
    }
    vrm.scene.traverse((child) => { child.frustumCulled = false; });
    const pivot = new THREE.Group();
    pivot.add(vrm.scene);
    const height = new THREE.Box3().setFromObject(vrm.scene).max.y;

    // Une capsule invisible, plus rapide à viser que le personnage animé
    const capsule = new THREE.CapsuleGeometry(BODY_RADIUS, height - 2 * BODY_RADIUS).translate(0, height / 2, 0);
    const root = new THREE.Mesh(capsule, new THREE.MeshBasicMaterial({ visible: false }));
    root.add(pivot);

    const rig = new VrmRig(vrm, pivot);
    rig.apply(restPose());
    vrm.update(0);
    root.userData.animator = createAnimator({
        rig,
        createCloth: () => new SpringCloth(vrm),
        show() {},
        freeze() { vrm.update(0); }
    });
    return root;
}
