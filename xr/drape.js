// Traînes et queues plus longues que les jambes. Livrées pendantes, elles passeraient
// sous le sol : on recourbe le modèle lui-même, vers l'arrière, avant de s'en servir.
// Tout suit (peau, os, réglages de physique), si bien que le reste du code l'ignore.
import * as THREE from 'three';

const AXIS = new THREE.Vector3(1, 0, 0);
const point = new THREE.Vector3();
const normal = new THREE.Vector3();
const moved = new THREE.Vector3();
const part = new THREE.Vector3();
const euler = new THREE.Euler();
const turn = new THREE.Quaternion();

/**
 * Rotation autour de l'axe gauche-droite qui couche un segment, de plus en plus à
 * mesure qu'il approche de la hauteur voulue. Les largeurs du tissu sont conservées.
 */
function layDown({ y, z }, height, { floor, ease }) {
    const length = Math.hypot(y, z);
    const fall = THREE.MathUtils.clamp((floor - height) * ease, -length, length);
    if (y >= fall) return 0;
    return Math.atan2(-Math.sqrt(length ** 2 - fall ** 2), fall) - Math.atan2(z, y);
}

/**
 * Rotation autour du segment pour qu'un ruban se pose à plat, pas sur la tranche.
 * across : direction perpendiculaire au tissu ; laid : 0 = pendant, 1 = couché.
 */
function layFlat(along, across, laid) {
    const up = new THREE.Vector3(0, 1, 0).projectOnPlane(along).normalize();
    const side = across.clone().projectOnPlane(along).normalize();
    if (side.dot(up) < 0) side.negate();
    const angle = Math.atan2(part.crossVectors(side, up).dot(along), side.dot(up));
    return new THREE.Quaternion().setFromAxisAngle(along, angle * laid);
}

// Direction perpendiculaire au tissu, pour les os dont la pièce est une plaque
function findFaces({ rigidBodies }, bones) {
    const faces = new Map();
    for (const { boneIndex, shapeType, width, height, depth, rotation } of rigidBodies) {
        if (shapeType !== 1 || depth > width / 2 || depth > height) continue;
        faces.set(bones[boneIndex], new THREE.Vector3(0, 0, 1).applyEuler(euler.set(...rotation, 'ZYX')));
    }
    return faces;
}

/**
 * Couche sur le sol les chaînes d'os données. skinned doit être dans sa position d'origine.
 * chains : [{ bones, floor, ease }] : début du nom des os, hauteur visée (unités MMD) et
 * raideur de la courbe. Les os attachés à ces chaînes les suivent.
 */
export function drape(skinned, chains) {
    const { geometry, skeleton } = skinned;
    const { bones } = skeleton;
    skinned.updateMatrixWorld(true);
    const rest = new Map(bones.map((bone) => [bone, new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld)]));
    const chainOf = (bone) => chains.find((chain) => bone.name.startsWith(chain.bones));

    const faces = findFaces(geometry.userData.MMD, bones);
    const placed = new Map();                // os → { position, rotation }, s'il a bougé
    skinned.traverse((bone) => {             // les parents d'abord
        if (!bone.isBone) return;
        const parent = placed.get(bone.parent);
        const position = rest.get(bone).clone();
        if (parent) position.sub(rest.get(bone.parent)).applyQuaternion(parent.rotation).add(parent.position);
        const rotation = parent?.rotation.clone() ?? new THREE.Quaternion();
        const chain = chainOf(bone);
        const next = chain && bone.children.find((child) => chainOf(child) === chain);
        if (next) {
            const angle = layDown(next.position, position.y, chain);
            rotation.setFromAxisAngle(AXIS, angle);
            const face = faces.get(bone);
            if (face && angle) {
                const along = next.position.clone().applyQuaternion(rotation).normalize();
                const laid = THREE.MathUtils.clamp(1 + along.y, 0, 1);
                rotation.premultiply(layFlat(along, face.clone().applyQuaternion(rotation), laid));
            }
        }
        if (parent || next) placed.set(bone, { position, rotation });
    });

    moveSkin(geometry, bones, rest, placed);
    movePhysics(geometry.userData.MMD, bones, rest, placed);
    for (const [bone, { position }] of placed) {
        bone.position.copy(position).sub(placed.get(bone.parent)?.position ?? rest.get(bone.parent));
    }
    skinned.updateMatrixWorld(true);
    skeleton.calculateInverses();
    geometry.boundingBox = geometry.boundingSphere = null;
    return placed.size;
}

function moveSkin({ attributes, morphAttributes }, bones, rest, placed) {
    const { position, normal: normals, skinIndex, skinWeight } = attributes;
    const moves = bones.map((bone) => placed.get(bone));
    for (let v = 0; v < position.count; v++) {
        let total = 0, touched = false;
        for (let k = 0; k < 4; k++) {
            const weight = skinWeight.getComponent(v, k);
            total += weight;
            if (weight && moves[skinIndex.getComponent(v, k)]) touched = true;
        }
        if (!touched) continue;
        point.fromBufferAttribute(position, v);
        normal.fromBufferAttribute(normals, v);
        const place = new THREE.Vector3(), facing = new THREE.Vector3();
        for (let k = 0; k < 4; k++) {
            const weight = skinWeight.getComponent(v, k) / total;
            if (!weight) continue;
            const bone = skinIndex.getComponent(v, k);
            const move = moves[bone];
            moved.copy(point);
            part.copy(normal);
            if (move) {
                moved.sub(rest.get(bones[bone])).applyQuaternion(move.rotation).add(move.position);
                part.applyQuaternion(move.rotation);
            }
            place.addScaledVector(moved, weight);
            facing.addScaledVector(part, weight);
        }
        position.setXYZ(v, ...place);
        normals.setXYZ(v, ...facing.normalize());
        // Les expressions sont des positions complètes, pas des écarts
        for (const morph of morphAttributes.position ?? []) {
            moved.fromBufferAttribute(morph, v).sub(point).add(place);
            morph.setXYZ(v, ...moved);
        }
    }
}

// Les pièces sont décrites par rapport à leur os, les articulations dans l'espace du modèle
function movePhysics({ rigidBodies, constraints }, bones, rest, placed) {
    const rotate = (params, rotation) => {
        turn.setFromEuler(euler.set(...params.rotation, 'ZYX')).premultiply(rotation);
        euler.setFromQuaternion(turn, 'ZYX');
        params.rotation = [euler.x, euler.y, euler.z];
    };
    for (const body of rigidBodies) {
        const move = placed.get(bones[body.boneIndex]);
        if (!move) continue;
        body.position = part.fromArray(body.position).applyQuaternion(move.rotation).toArray();
        rotate(body, move.rotation);
        body.draped = true;
    }
    for (const joint of constraints) {
        const bone = bones[rigidBodies[joint.rigidBodyIndex2].boneIndex];
        const move = placed.get(bone);
        if (!move) continue;
        joint.position = part.fromArray(joint.position).sub(rest.get(bone))
            .applyQuaternion(move.rotation).add(move.position).toArray();
        rotate(joint, move.rotation);
    }
}
