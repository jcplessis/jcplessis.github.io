// Accessoires d'un personnage, retrouvés par leurs triangles car un modèle est d'un seul
// tenant. Sur la tête : tout ce qui ne suit qu'elle et n'est ni visage ni cheveux. Ailleurs :
// ce qui se porte par-dessus la tenue (cape, écharpe, ailes, sac, bijoux, Vision), reconnu
// au nom de sa matière. Les vêtements eux-mêmes n'en font pas partie.
import * as THREE from 'three';

const HEAD = /^(頭|head|.*_head)$/i;
const HEAD_WEIGHT = 0.95;                // part minimale de l'accessoire suivant la tête
const GAP = 0.01;                        // m, pièces plus proches que cela : un seul accessoire
// Noms des matières dans les modèles MMD (chinois ou japonais)
const ORNAMENT = /[饰飾冠镜鏡簪绳繩罩盔坠墜环環钉釘]|帽(?![发髮])|面具/;
const OVER_OUTFIT = /神之眼|披[风風肩]|肩披|斗篷|[围圍领領]巾|围脖|包|翼|[背肩挂]饰|肩甲|手[环環镯链]|腕|戒指|项链|耳[坠墜饰環环钉]|[徽勋]章|金属链|枪|弩|手里剑|鼓|壶|瓶|灯|书|相机|麦克风|猫/;
const SKIRT = /裙/;
const FACE_OR_HAIR = /[目眼睫眉瞳口舌齿齒牙颜顏面脸臉照髮发髪肌肤耳角影鼻星辫]|二重|表情|[<>●]|face|eye|hair|skin|body|mouth|brow/i;

// Certains modèles ont des pièces cachées, d'opacité nulle
const isOverOutfit = ({ name, opacity }) => opacity > 0 && OVER_OUTFIT.test(name) && !SKIRT.test(name);
const isOrnament = ({ name, opacity }) => opacity > 0 && (ORNAMENT.test(name) || !FACE_OR_HAIR.test(name));

// Ensembles disjoints
function createSets(size) {
    const parent = Uint32Array.from({ length: size }, (_, i) => i);
    const find = (i) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
    };
    return { find, join: (a, b) => { parent[find(a)] = find(b); } };
}

function headBones({ bones }) {
    const followsHead = (bone) => !!bone?.isBone && (HEAD.test(bone.name) || followsHead(bone.parent));
    return bones.map(followsHead);
}

/**
 * Liste des accessoires d'un SkinnedMesh : { offsets }, positions de leurs triangles
 * dans l'index de la géométrie. unit : taille en m d'une unité du modèle.
 */
export function findAccessories(skinned, unit) {
    const onHead = findPieces(skinned, unit, isOrnament, true);
    const taken = new Set(onHead.flatMap(({ offsets }) => offsets));
    const others = findPieces(skinned, unit, isOverOutfit, false, taken);
    return [...onHead, ...others];
}

// headOnly : ne garder que les pièces qui suivent la tête. taken : triangles déjà pris
function findPieces({ geometry, skeleton, material }, unit, accepts, headOnly, taken = new Set()) {
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const index = geometry.index.array;
    const materials = [material].flat();
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
    const triangles = groups
        .filter(({ materialIndex }) => accepts(materials[materialIndex]))
        .flatMap(({ start, count }) => Array.from({ length: count / 3 }, (_, i) => start + i * 3))
        .filter((t) => !taken.has(t));
    const vertices = [...new Set(triangles.flatMap((t) => [index[t], index[t + 1], index[t + 2]]))];
    const point = new THREE.Vector3();

    // Les sommets sont dédoublés aux coutures de texture : on les rejoint par position
    const { find, join } = createSets(position.count);
    const seen = new Map();
    for (const v of vertices) {
        const key = point.fromBufferAttribute(position, v).toArray().map((x) => x.toFixed(4)).join();
        if (seen.has(key)) join(v, seen.get(key));
        else seen.set(key, v);
    }
    for (const t of triangles) {
        join(index[t], index[t + 1]);
        join(index[t], index[t + 2]);
    }

    // Ne garde que ce qui suit la tête
    const isOnHead = headBones(skeleton);
    const weights = new Map();
    for (const v of vertices) {
        const sum = weights.get(find(v)) ?? { head: 0, total: 0 };
        weights.set(find(v), sum);
        for (let k = 0; k < 4; k++) {
            const weight = skinWeight.getComponent(v, k);
            sum.total += weight;
            if (isOnHead[skinIndex.getComponent(v, k)]) sum.head += weight;
        }
    }
    const isKept = (v) => {
        if (!headOnly) return true;
        const { head, total } = weights.get(find(v));
        return head > HEAD_WEIGHT * total;
    };
    const kept = vertices.filter(isKept);
    const keptTriangles = triangles.filter((t) => isKept(index[t]));

    // Réunit les pièces voisines, comme un chapeau et sa plume
    const size = GAP / unit;
    const cellOf = (v) => point.fromBufferAttribute(position, v).divideScalar(size).floor().toArray();
    const cells = new Map();
    for (const v of kept) cells.set(cellOf(v).join(), v);
    for (const v of kept) {
        const [x, y, z] = cellOf(v);
        for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
            const near = cells.get([x + dx, y + dy, z + dz].join());
            if (near !== undefined) join(v, near);
        }
    }
    const accessories = new Map();
    for (const t of keptTriangles) {
        const id = find(index[t]);
        if (!accessories.has(id)) accessories.set(id, { offsets: [] });
        accessories.get(id).offsets.push(t);
    }
    return [...accessories.values()];
}
