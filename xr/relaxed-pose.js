// Pose naturelle pour les modèles MMD, livrés bras écartés : bras le long du
// corps, coudes et doigts légèrement pliés. La pose est ensuite figée dans la
// géométrie, donc elle ne coûte rien à l'affichage.
import * as THREE from 'three';

const { degToRad } = THREE.MathUtils;
const UPPER_ARM_OUT = degToRad(20);      // écart du bras par rapport à la verticale
const FOREARM_OUT = degToRad(9);
const FOREARM_FORWARD = degToRad(14);
const FINGER_CURL = degToRad(13);        // par phalange
const FINGERS = ['人指', '中指', '薬指', '小指'];
const JOINTS = ['１', '２', '３'];

// Au repos, les os MMD sont alignés sur les axes du modèle (il regarde vers +Z)
function relaxArm(bones, side, restPosition) {
    const upper = bones.get(side + '腕');
    const elbow = bones.get(side + 'ひじ');
    const wrist = bones.get(side + '手首');
    if (!upper || !elbow || !wrist) return false;

    const direction = (from, to) => restPosition(to).sub(restPosition(from)).normalize();
    const upperRest = direction(upper, elbow);
    const out = Math.sign(upperRest.x);

    const upperTarget = new THREE.Vector3(out * Math.sin(UPPER_ARM_OUT), -Math.cos(UPPER_ARM_OUT), 0);
    const upperTurn = new THREE.Quaternion().setFromUnitVectors(upperRest, upperTarget);
    upper.quaternion.copy(upperTurn);

    const forearm = direction(elbow, wrist).applyQuaternion(upperTurn);
    const forearmTarget = new THREE.Vector3(
        out * Math.tan(FOREARM_OUT), -1, Math.tan(FOREARM_FORWARD)).normalize();
    const bend = new THREE.Quaternion().setFromUnitVectors(forearm, forearmTarget);
    // Rotation exprimée dans le repère du bras déjà tourné
    elbow.quaternion.copy(upperTurn).invert().multiply(bend).multiply(upperTurn);

    const curl = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -out * FINGER_CURL);
    for (const finger of FINGERS) {
        for (const joint of JOINTS) bones.get(side + finger + joint)?.quaternion.copy(curl);
    }
    return true;
}

// Applique le squelette aux sommets et aux normales, une fois pour toutes
function bakeSkin(skinned) {
    const { geometry, skeleton } = skinned;
    skeleton.update();
    const m = skeleton.boneMatrices;
    const position = geometry.attributes.position.array;
    const normal = geometry.attributes.normal.array;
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
    geometry.boundingBox = geometry.boundingSphere = null;
}

/** Détend les bras d'un SkinnedMesh MMD et renvoie un Mesh statique équivalent. */
export function toRelaxedMesh(skinned) {
    const bones = new Map(skinned.skeleton.bones.map((bone) => [bone.name, bone]));
    skinned.updateMatrixWorld(true);
    const restPosition = (bone) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);

    const posed = ['左', '右'].map((side) => relaxArm(bones, side, restPosition));
    if (posed.includes(true)) {
        skinned.updateMatrixWorld(true);
        bakeSkin(skinned);
    }

    const { geometry } = skinned;
    geometry.morphAttributes = {};
    geometry.deleteAttribute('skinIndex');
    geometry.deleteAttribute('skinWeight');
    skinned.skeleton.dispose();

    const mesh = new THREE.Mesh(geometry, skinned.material);
    mesh.userData.relaxed = !posed.includes(false);
    return mesh;
}
