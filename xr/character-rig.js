// Pose et animation des personnages, livrés bras écartés.
// Au repos, un modèle MMD est un Mesh statique dont la pose est figée dans la
// géométrie (gratuit à l'affichage). Son squelette ne sert que pendant une animation.
// Les modèles VRM (vrm-character.js) partagent Rig et createAnimator.
import * as THREE from 'three';
import { ANIMATIONS } from './character-animations.js';
import { POSES } from './character-poses.js';
import { createCloth, inModelSpace } from './cloth-physics.js';
import { drape } from './drape.js';
import { Gaze } from './gaze.js';

const { degToRad, smoothstep } = THREE.MathUtils;
const MAX_TWIST = degToRad(120);         // torsion de l'avant-bras
const BLEND_TIME = 0.4;                  // s, entrée et sortie d'une animation
const CLOTH_BLEND = 0.6;                 // s, entrée de la physique des tissus au premier réveil
const SETTLE_TIME = 1.2;                 // s, pour que les tissus retombent après une animation
const DOWN = new THREE.Vector3(0, -1, 0);
const SLEEVE_DROP = 0.85;                // 0 : manches raides, 1 : tombent à la verticale
// Unités MMD : épaisseur du corps sous la hanche et le genou, pied autour de la cheville
const SEAT = 1, KNEE = 0.6, TOE = 1.5, HEEL = -0.4;
const FINGERS = ['人指', '中指', '薬指', '小指'];
const JOINTS = ['１', '２', '３'];
// Expressions MMD, par ordre de préférence. smile : yeux plissés ; lips et brows :
// bouche et sourcils du sourire adressé au joueur, les yeux ouverts.
const EXPRESSIONS = { smile: ['笑い'], mouth: ['あ'], lips: ['にやり', '口角上げ'], brows: ['にこり'] };
const SMILING = { smile: 0.2, lips: 1, brows: 0.6 };
const NECK_SHARE = 0.4;                  // part du cou quand la tête suit le joueur
const EYE_RADIUS = 0.35;                 // unités MMD, de l'iris au centre de l'œil
const EYE_GAIN = 0.4;                    // les iris, très grands, sortiraient de l'œil

// Directions des bras : [vers l'extérieur, vers le haut, vers l'avant].
// Angles en radians, longueurs en unités MMD (8 cm).
const arm = () => ({
    upper: [Math.tan(degToRad(20)), -1, 0],
    fore: [Math.tan(degToRad(9)), -1, Math.tan(degToRad(14))],
    palm: 0,
    fingers: [0, 0, 0, 0],               // flexion ajoutée, de l'index à l'auriculaire
    splay: 0                             // écart entre l'index et le majeur
});
// Positif : cuisse en arrière, jambe et pied vers l'extérieur, genou plié, pied pointé
const leg = () => ({ swing: 0, spread: 0, turn: 0, knee: 0, ankle: 0 });
export const restPose = () => ({
    height: 0, spin: 0, crouch: 0,
    lean: 0, tilt: 0, twist: 0,          // buste : avant, côté, torsion
    nod: 0, headTilt: 0, headTurn: 0,
    curl: degToRad(13),                  // doigts, par phalange
    left: arm(), right: arm(),
    legs: { left: leg(), right: leg() },
    smile: 0, mouth: 0
});

function blend(from, to, weight) {
    if (typeof from === 'number') return from + (to - from) * weight;
    if (Array.isArray(from)) return from.map((value, i) => blend(value, to[i], weight));
    return Object.fromEntries(Object.keys(from).map((key) => [key, blend(from[key], to[key], weight)]));
}

// Au repos, les os sont alignés sur les axes du modèle (il regarde vers +Z)
export class Rig {
    /**
     * object : objet à déplacer ; bones : Map des os par nom MMD, placés dans
     * l'espace du modèle ; unit : longueur d'une unité MMD dans cet espace.
     */
    constructor({ object, bones, unit = 1 }) {
        this.object = object;
        this.bones = bones;
        this.unit = unit;
        this.gaze = new Gaze();
        this.dangling = false;           // jambes pendantes, pour qui ne touche pas le sol
        const at = (name) => {
            const bone = this.bones.get(name);
            return bone && new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
        };
        this.arms = {};
        for (const [key, side] of [['left', '左'], ['right', '右']]) {
            const shoulder = at(side + '腕'), elbow = at(side + 'ひじ'), wrist = at(side + '手首');
            if (!shoulder || !elbow || !wrist) continue;
            const upper = elbow.clone().sub(shoulder).normalize();
            const fore = wrist.clone().sub(elbow).normalize();
            // Direction de la paume, tournée vers le bas quand les bras sont écartés
            const index = at(side + '人指１'), little = at(side + '小指１');
            const palm = index && little
                ? index.sub(wrist).cross(little.sub(wrist)).projectOnPlane(fore).normalize() : DOWN.clone();
            if (palm.y > 0) palm.negate();
            this.arms[key] = { side, upper, fore, palm, out: Math.sign(upper.x) };
        }
        const hip = at('左足'), knee = at('左ひざ'), ankle = at('左足首');
        this.leg = hip && knee && ankle && { thigh: hip.y - knee.y, shin: knee.y - ankle.y, foot: Math.max(0, ankle.y) };
        this.sleeves = [];
    }

    // Manches : tissus (os soumis à la physique MMD) attachés directement au bras
    findSleeves(skinned) {
        const armBones = new Set();
        for (const { side } of Object.values(this.arms)) {
            for (const [name, bone] of this.bones) {
                if (name.startsWith(side) && /腕|ひじ|手捩|手首/.test(name)) armBones.add(bone);
            }
        }
        const { bones } = skinned.skeleton;
        const bodies = skinned.geometry.userData.MMD?.rigidBodies ?? [];
        const cloth = new Set(bodies.filter(({ type }) => type > 0).map(({ boneIndex }) => bones[boneIndex]));
        this.sleeves = [...cloth]
            .filter((bone) => bone && !armBones.has(bone) && armBones.has(bone.parent))
            .map((bone) => ({ bone, direction: this.chainDirection(bone), rest: null }))
            .filter(({ direction }) => direction);
    }

    // De l'attache du tissu vers son bout, au repos (null pour un os isolé)
    chainDirection(root) {
        const start = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
        const farthest = new THREE.Vector3();
        root.traverse((bone) => {
            const offset = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).sub(start);
            if (offset.lengthSq() > farthest.lengthSq()) farthest.copy(offset);
        });
        return farthest.lengthSq() > 0 ? farthest.normalize() : null;
    }

    // Orientation d'un os par rapport au modèle
    orientation(bone) {
        const total = new THREE.Quaternion();
        for (let b = bone; b?.isBone; b = b.parent) total.premultiply(b.quaternion);
        return total;
    }

    // Plus le bras s'éloigne de sa pose de repos, plus le tissu tombe à la verticale
    hangSleeves() {
        for (const sleeve of this.sleeves) {
            const parent = this.orientation(sleeve.bone.parent);
            sleeve.rest ??= parent.clone();      // premier appel : pose de repos
            const drop = SLEEVE_DROP * smoothstep(parent.angleTo(sleeve.rest), 0, degToRad(70));
            const now = sleeve.direction.clone().applyQuaternion(parent);
            const fall = new THREE.Quaternion().slerp(
                new THREE.Quaternion().setFromUnitVectors(now, DOWN), drop);
            // Rotation exprimée dans le repère du bras
            sleeve.bone.quaternion.copy(parent).invert().multiply(fall).multiply(parent);
        }
    }

    /** Pose de repos de ce personnage. */
    rest() {
        const pose = restPose();
        if (this.dangling) {                 // un genou plus replié que l'autre, pointes vers le bas
            Object.assign(pose.legs.left, { swing: 0.05, knee: 0.35, ankle: 0.5 });
            Object.assign(pose.legs.right, { swing: -0.3, knee: 1, ankle: 0.6 });
        }
        return pose;
    }

    // De combien descendre pour que le point le plus bas, pied, genou ou bassin, touche le sol
    findDrop({ legs, crouch }) {
        if (!this.leg || this.dangling) return 0;
        const { cos, sin } = Math;
        const { thigh, shin, foot } = this.leg;
        const reach = [legs.left, legs.right].flatMap(({ swing, spread, knee, ankle }) => {
            const thighTurn = swing - crouch, shinTurn = thighTurn + knee + 2 * crouch;
            const footTurn = shinTurn + ankle - crouch;
            const kneeDepth = thigh * cos(thighTurn) * cos(spread);
            const ankleDepth = kneeDepth + shin * cos(shinTurn) * cos(spread);
            const sole = [TOE, HEEL].map((z) => foot * cos(footTurn) + z * this.unit * sin(footTurn));
            return [kneeDepth + KNEE * this.unit, ankleDepth + Math.max(...sole)];
        });
        return thigh + shin + foot - Math.max(SEAT * this.unit, ...reach);
    }

    turn(name, x, y, z) {
        this.bones.get(name)?.rotation.set(x, y, z);
    }

    // Rotations du bras et de l'avant-bras, par rapport au modèle
    armTurns({ upper, fore, out }, pose) {
        const direction = ([o, u, f]) => new THREE.Vector3(o * out, u, f).normalize();
        const upperTurn = new THREE.Quaternion().setFromUnitVectors(upper, direction(pose.upper));
        const bend = new THREE.Quaternion().setFromUnitVectors(
            fore.clone().applyQuaternion(upperTurn), direction(pose.fore));
        return { upperTurn, bend };
    }

    /** Remplace facing, direction voulue de la paume, par la torsion d'avant-bras palm. */
    aimPalms(pose) {
        for (const [key, data] of Object.entries(this.arms)) {
            const { facing } = pose[key];
            if (!facing) continue;
            delete pose[key].facing;
            const { upperTurn, bend } = this.armTurns(data, pose[key]);
            const total = bend.multiply(upperTurn);
            const axis = data.fore.clone().applyQuaternion(total);
            const palm = data.palm.clone().applyQuaternion(total);
            const wanted = new THREE.Vector3(facing[0] * data.out, facing[1], facing[2]).projectOnPlane(axis).normalize();
            const angle = Math.atan2(palm.clone().cross(wanted).dot(axis), palm.dot(wanted));
            pose[key].palm = THREE.MathUtils.clamp(angle * data.out, -MAX_TWIST, MAX_TWIST);
        }
        return pose;
    }

    poseArm(data, pose) {
        const { side, fore, out } = data;
        const { upperTurn, bend } = this.armTurns(data, pose);
        this.bones.get(side + '腕').quaternion.copy(upperTurn);

        // Rotation exprimée dans le repère du bras déjà tourné
        this.bones.get(side + 'ひじ').quaternion.copy(upperTurn).invert().multiply(bend).multiply(upperTurn);

        // Torsion de l'avant-bras, répartie sur ses os intermédiaires
        for (const [bone, share] of [['手捩', 1], ['手捩1', 0.25], ['手捩2', 0.5], ['手捩3', 0.75]]) {
            this.bones.get(side + bone)?.quaternion.setFromAxisAngle(fore, pose.palm * out * share);
        }
        if (!this.bones.has(side + '手捩')) {
            // Pas d'os de torsion : le coude et le poignet se partagent le mouvement
            const half = new THREE.Quaternion().setFromAxisAngle(fore, (pose.palm * out) / 2);
            this.bones.get(side + 'ひじ').quaternion.multiply(half);
            this.bones.get(side + '手首').quaternion.copy(half);
        }
    }

    /** Fait suivre du regard un point de la scène, à partir de la pose en cours. */
    follow(target, pose, delta) {
        const { position, rotation } = this.face();
        const direction = target.clone().sub(position).applyQuaternion(rotation.invert());
        this.gaze.follow(direction, pose.nod, delta);
    }

    /** Position des yeux et orientation du buste, dans la scène. */
    face() {
        const chest = this.bones.get('上半身2') ?? this.bones.get('上半身') ?? this.object;
        return {
            position: (this.bones.get('左目') ?? this.bones.get('頭') ?? this.object).getWorldPosition(new THREE.Vector3()),
            rotation: chest.getWorldQuaternion(new THREE.Quaternion())
        };
    }

    // S'ajoute au mouvement de tête de l'animation
    poseGaze({ turn, down, eyeTurn, eyeDown }) {
        for (const [name, share] of [['首', NECK_SHARE], ['頭', 1 - NECK_SHARE]]) {
            this.bones.get(name)?.quaternion.multiply(aim(turn * share, down * share));
        }
        this.poseEyes(eyeTurn, eyeDown);
    }

    poseEyes() {}

    /** Position d'origine du modèle, bras écartés. */
    bindPose() {
        for (const bone of this.bones.values()) bone.quaternion.identity();
        this.object.position.y = 0;
        this.object.rotation.y = 0;
    }

    apply(pose, { cloth = false } = {}) {
        for (const [key, data] of Object.entries(this.arms)) {
            this.poseArm(data, pose[key]);
            FINGERS.forEach((finger, i) => {
                const bend = pose.curl + pose[key].fingers[i];
                for (const joint of JOINTS) this.turn(data.side + finger + joint, 0, 0, -data.out * bend);
                const apart = [-1, 1, 0, 0][i] * pose[key].splay;
                this.turn(data.side + finger + JOINTS[0], 0, data.out * apart, -data.out * bend);
            });
        }
        // Le buste a deux os principaux, qui se partagent le mouvement
        for (const bone of ['上半身', '上半身2']) this.turn(bone, pose.lean / 2, pose.twist / 2, pose.tilt / 2);
        this.turn('首', pose.nod / 3, pose.headTurn / 3, pose.headTilt / 3);
        this.turn('頭', pose.nod / 1.5, pose.headTurn / 1.5, pose.headTilt / 1.5);

        // Les os « D » portent la peau des jambes
        for (const [key, side, out] of [['left', '左', 1], ['right', '右', -1]]) {
            const { swing, spread, turn, knee, ankle } = pose.legs[key];
            for (const suffix of ['', 'D']) {
                this.bones.get(side + '足' + suffix)?.rotation
                    .set(swing - pose.crouch, turn * out, spread * out, 'ZXY');
                this.turn(side + 'ひざ' + suffix, knee + 2 * pose.crouch, 0, 0);
                this.turn(side + '足首' + suffix, ankle - pose.crouch, 0, -spread * out);
            }
        }
        this.poseGaze(this.gaze);
        if (!cloth) this.hangSleeves();      // sinon la physique s'en charge

        const { object } = this;
        object.position.y = (pose.height * this.unit - this.findDrop(pose)) * object.scale.y;
        object.rotation.y = pose.spin;
    }
}

const aim = (turn, down) => new THREE.Quaternion().setFromEuler(new THREE.Euler(down, turn, 0, 'YXZ'));

// L'os d'un œil est placé différemment d'un modèle à l'autre. On fait donc tourner
// l'iris autour d'un centre calculé derrière lui, dans l'axe de sa surface.
function findEye({ geometry, skeleton }, name) {
    const bone = skeleton.bones.find((candidate) => candidate.name === name);
    if (!bone) return null;
    const own = new Set();
    bone.traverse((child) => own.add(skeleton.bones.indexOf(child)));
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const isIris = (v) => {
        let weight = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) if (own.has(skinIndex.array[k])) weight += skinWeight.array[k];
        return weight > 0.5;
    };
    const index = geometry.index.array;
    const centre = new THREE.Vector3(), normal = new THREE.Vector3(), part = new THREE.Vector3();
    const triangle = new THREE.Triangle();
    let total = 0;
    for (let i = 0; i < index.length; i += 3) {
        if (!isIris(index[i]) || !isIris(index[i + 1]) || !isIris(index[i + 2])) continue;
        triangle.setFromAttributeAndIndices(position, index[i], index[i + 1], index[i + 2]);
        const area = triangle.getArea();
        if (!area) continue;
        total += area;
        centre.addScaledVector(triangle.getMidpoint(part), area);
        normal.addScaledVector(triangle.getNormal(part), area);
    }
    if (!total) return null;
    const pivot = centre.divideScalar(total).addScaledVector(normal.normalize(), -EYE_RADIUS);
    return { bone, rest: bone.position.clone(), pivot: pivot.sub(new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld)) };
}

class MmdRig extends Rig {
    constructor(skinned) {
        skinned.updateMatrixWorld(true);
        super({ object: skinned, bones: new Map(skinned.skeleton.bones.map((bone) => [bone.name, bone])) });
        this.findSleeves(skinned);
        this.eyes = ['左目', '右目'].map((name) => findEye(skinned, name)).filter(Boolean);
    }

    poseEyes(turn, down) {
        const rotation = aim(turn * EYE_GAIN, down * EYE_GAIN);
        for (const { bone, rest, pivot } of this.eyes) {
            bone.quaternion.copy(rotation);
            bone.position.copy(pivot).applyQuaternion(rotation).negate().add(pivot).add(rest);
        }
    }

    bindPose() {
        super.bindPose();
        for (const { bone, rest } of this.eyes) bone.position.copy(rest);
    }

    apply(pose, options) {
        super.apply(pose, options);
        const skinned = this.object;
        for (const [key, index] of Object.entries(skinned.morphTargetDictionary)) {
            skinned.morphTargetInfluences[index] = Math.max(pose[key] ?? 0, (SMILING[key] ?? 0) * this.gaze.smile);
        }
    }
}

// Chaque expression pèse plusieurs centaines de Ko : on ne garde que les utiles
function keepUsefulMorphs(skinned) {
    const { geometry, morphTargetDictionary: found = {} } = skinned;
    const all = geometry.morphAttributes.position ?? [];
    const kept = Object.entries(EXPRESSIONS)
        .map(([key, names]) => [key, all[found[names.find((name) => all[found[name]])]]])
        .filter(([, morph]) => morph);
    geometry.morphAttributes = kept.length ? { position: kept.map(([, morph]) => morph) } : {};
    skinned.morphTargetDictionary = Object.fromEntries(kept.map(([key], i) => [key, i]));
    skinned.morphTargetInfluences = kept.map(() => 0);
}

// Géométrie statique, à remplir avec bakePose
function createBakedGeometry({ geometry }) {
    const baked = new THREE.BufferGeometry();
    baked.setAttribute('position', geometry.attributes.position.clone());
    baked.setAttribute('normal', geometry.attributes.normal.clone());
    baked.setAttribute('uv', geometry.attributes.uv);
    baked.setIndex(geometry.index);
    baked.groups = geometry.groups;
    return baked;
}

// Fige la pose actuelle du squelette dans la géométrie statique
function bakePose(skinned, baked) {
    const { geometry, skeleton } = skinned;
    inModelSpace(skinned, () => skeleton.update());
    const m = skeleton.boneMatrices;
    const position = baked.attributes.position.array;
    const normal = baked.attributes.normal.array;
    position.set(geometry.attributes.position.array);
    normal.set(geometry.attributes.normal.array);
    const neutral = geometry.attributes.position.array;
    skinned.morphTargetInfluences.forEach((influence, i) => {
        if (!influence) return;
        const morph = geometry.morphAttributes.position[i].array;
        for (let v = 0; v < position.length; v++) position[v] += influence * (morph[v] - neutral[v]);
    });
    const index = geometry.attributes.skinIndex.array;
    const weight = geometry.attributes.skinWeight.array;
    const b = new Float32Array(12);

    for (let v = 0, w = 0; v < position.length; v += 3, w += 4) {
        b.fill(0);
        let total = 0;
        for (let k = 0; k < 4; k++) {
            const influence = weight[w + k];
            if (!influence) continue;
            total += influence;
            const o = index[w + k] * 16;
            for (let c = 0; c < 4; c++) {
                for (let r = 0; r < 3; r++) b[c * 3 + r] += influence * m[o + c * 4 + r];
            }
        }
        if (!total) continue;
        const x = position[v], y = position[v + 1], z = position[v + 2];
        const nx = normal[v], ny = normal[v + 1], nz = normal[v + 2];
        for (let r = 0; r < 3; r++) {
            position[v + r] = (b[r] * x + b[3 + r] * y + b[6 + r] * z + b[9 + r]) / total;
            normal[v + r] = b[r] * nx + b[3 + r] * ny + b[6 + r] * nz;
        }
        const length = Math.hypot(normal[v], normal[v + 1], normal[v + 2]) || 1;
        for (let r = 0; r < 3; r++) normal[v + r] /= length;
    }

    baked.attributes.position.needsUpdate = true;
    baked.attributes.normal.needsUpdate = true;
    baked.boundingBox = baked.boundingSphere = null;     // recalculés au besoin
}

// Au repos mais vivant : respiration et léger balancement
function breathe(pose, time, weight) {
    const breath = Math.sin(time * 1.5) * weight;
    const sway = Math.sin(time * 0.6) * weight;
    pose.lean += -0.012 * breath;
    pose.nod += 0.012 * breath;
    pose.tilt += 0.012 * sway;
    pose.headTilt += -0.02 * sway;
    for (const arm of [pose.left, pose.right]) arm.upper[0] += 0.015 * breath;
    return pose;
}

/**
 * Transforme un SkinnedMesh MMD en Mesh statique au repos, avec userData.animator.
 * dangling : ses jambes pendent, car il flotte. draped : chaînes d'os à coucher sur le
 * sol (voir drape.js).
 */
export function createRestingMesh(skinned, { dangling = false, draped = [] } = {}) {
    keepUsefulMorphs(skinned);
    if (draped.length) drape(skinned, draped);
    const rig = new MmdRig(skinned);
    rig.dangling = dangling;
    rig.apply(rig.rest());
    const mesh = new THREE.Mesh(createBakedGeometry(skinned), skinned.material);
    bakePose(skinned, mesh.geometry);
    skinned.frustumCulled = false;
    skinned.castShadow = true;

    mesh.userData.articulated = skinned;      // à libérer avec lui
    mesh.userData.animator = createAnimator({
        rig,
        createCloth: () => createCloth(skinned),
        // Remplace le modèle figé par le modèle articulé
        show() {
            skinned.scale.copy(mesh.scale);
            mesh.parent.add(skinned);
            mesh.visible = false;
        },
        freeze() {
            bakePose(skinned, mesh.geometry);
            skinned.removeFromParent();
            mesh.visible = true;
        }
    });
    return mesh;
}

/**
 * Animateur : { playing, posture, moving, awake, wake(), sleep(), play(), hold(name),
 * update(delta, player), stop() }.
 * Éveillé, le personnage respire, regarde le joueur et ses tissus bougent ; endormi, il est figé dans
 * sa dernière pose, d'où il repart au réveil suivant.
 * show() et freeze() : appelés quand il quitte l'état figé et quand il y revient.
 */
export function createAnimator({ rig, createCloth, show, freeze }) {
    let current = null, last = null, time = 0;   // animation en cours
    let settledAt = 0;
    let shownPose = null, previousPose = null;   // pour enchaîner deux animations
    let awake = false, idleTime = 0;
    let presence = 0;                            // monte de 0 à 1 au premier réveil
    let running = false, cloth = null;
    let frozenCloth = null;                      // état des tissus au dernier endormissement

    let posture = null;                          // nom de la pose fixe, ou null

    // Ce à quoi il revient entre deux animations : sa pose fixe, ou le repos
    const basePose = () => {
        const pose = rig.rest();
        if (!posture) return breathe(pose, idleTime, smoothstep(presence, 0, 1));
        POSES[posture].pose(pose);
        return rig.aimPalms(pose);
    };
    const stopCloth = () => {
        cloth?.dispose();
        cloth = null;
    };
    // La physique est un plus : en cas de problème, l'animation continue sans elle
    const withCloth = (action) => {
        try {
            action();
        } catch (error) {
            console.warn('Physique des tissus coupée :', error);
            stopCloth();
        }
    };
    const start = () => {
        if (running) return;
        running = true;
        show();
        withCloth(() => {
            rig.bindPose();
            cloth = createCloth();
            rig.apply(shownPose ?? basePose(), { cloth: !!cloth });
            cloth?.reset(frozenCloth);
        });
        if (!cloth) rig.apply(shownPose ?? basePose());
    };

    return {
        /** Nom de l'animation en cours, ou null. */
        get playing() { return current && last; },
        /** Nom de la pose fixe, ou null au repos. */
        get posture() { return posture; },
        /** Vrai pendant une animation ou un changement de pose. */
        get moving() { return running && (!!current || time < settledAt); },
        get awake() { return awake; },
        /** Réveille le personnage, avec la physique de ses tissus. */
        wake() {
            awake = true;
            start();
        },
        /** Le laisse se figer, une fois son animation terminée. */
        sleep() {
            awake = false;
        },
        /**
         * Lance une animation : celle demandée, quitte à enchaîner sur celle en
         * cours, ou une au hasard s'il n'y en a pas déjà une.
         */
        play({ name } = {}) {
            if (current && !name) return false;
            previousPose = current ? shownPose : null;
            const choices = Object.keys(ANIMATIONS).filter((key) => key !== last);
            last = name ?? choices[Math.floor(Math.random() * choices.length)];
            current = ANIMATIONS[last];
            time = 0;
            settledAt = current.duration + SETTLE_TIME;
            start();
            return true;
        },
        /** Prend une pose fixe et la garde ; null pour revenir au repos. */
        hold(name) {
            if (name === posture && !current) return;
            posture = name;
            previousPose = shownPose ?? rig.rest();
            current = null;
            time = 0;
            settledAt = BLEND_TIME + SETTLE_TIME;
            start();
        },
        /** player : position du joueur. Renvoie false une fois le personnage figé. */
        update(delta, player) {
            if (!running) return false;
            time += delta;
            idleTime += delta;
            if (current && time >= current.duration) current = null;

            if (!current && !awake && time >= settledAt) {
                this.stop();
                return false;
            }
            presence = Math.min(1, presence + delta / CLOTH_BLEND);
            const alive = smoothstep(presence, 0, 1);
            let pose = basePose();
            if (current) {
                const target = rig.rest();
                current.pose(time, target);
                rig.aimPalms(target);
                pose = blend(pose, target, smoothstep(Math.min(time, current.duration - time), 0, BLEND_TIME));
                pose.spin = target.spin;     // un tour complet ne doit pas se défaire
            }
            if (previousPose && time < BLEND_TIME) {
                // Au plus court : inutile de défaire un tour presque complet
                const spin = Math.atan2(Math.sin(previousPose.spin), Math.cos(previousPose.spin));
                pose = blend({ ...previousPose, spin }, pose, smoothstep(time, 0, BLEND_TIME));
            }
            shownPose = pose;
            rig.follow(player, pose, delta);
            rig.apply(pose, { cloth: !!cloth });
            if (cloth) withCloth(() => cloth.update(delta, frozenCloth ? 1 : alive));
            return true;
        },
        /** Fige le personnage tel qu'il est. */
        stop() {
            if (!running) return;
            if (current) rig.apply(shownPose = basePose(), { cloth: !!cloth });   // pas au milieu d'un geste
            current = null;
            awake = running = false;
            freeze();
            frozenCloth = cloth?.save() ?? null;
            stopCloth();
        }
    };
}
