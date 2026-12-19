// Accessoires de tête d'un personnage : chapeau, coiffe, lunettes, boucles d'oreilles...
// Un modèle est d'un seul tenant : on y retrouve chaque accessoire par ses triangles, qui
// ne touchent ni le visage ni les cheveux et ne suivent que la tête. Les vêtements, eux,
// n'en font pas partie.
import * as THREE from 'three';

const HEAD = /^(頭|head|.*_head)$/i;
const HEAD_WEIGHT = 0.95;                // part minimale de l'accessoire suivant la tête
const GAP = 0.01;                        // m, pièces plus proches que cela : un seul accessoire
// Noms des matières dans les modèles MMD (chinois ou japonais)
const ORNAMENT = /[饰飾冠镜鏡簪绳繩罩盔坠墜环環钉釘]|帽(?![发髮])|面具/;
const FACE_OR_HAIR = /[目眼睫眉瞳口舌齿齒牙颜顏面脸臉照髮发髪肌肤耳角影鼻星辫]|二重|表情|[<>●]|face|eye|hair|skin|body|mouth|brow/i;

// Certains modèles ont des pièces cachées, d'opacité nulle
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
export function findAccessories({ geometry, skeleton, material }, unit) {
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const index = geometry.index.array;
    const materials = [material].flat();
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: index.length, materialIndex: 0 }];
    const triangles = groups
        .filter(({ materialIndex }) => isOrnament(materials[materialIndex]))
        .flatMap(({ start, count }) => Array.from({ length: count / 3 }, (_, i) => start + i * 3));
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
    const onHead = headBones(skeleton);
    const weights = new Map();
    for (const v of vertices) {
        const sum = weights.get(find(v)) ?? { head: 0, total: 0 };
        weights.set(find(v), sum);
        for (let k = 0; k < 4; k++) {
            const weight = skinWeight.getComponent(v, k);
            sum.total += weight;
            if (onHead[skinIndex.getComponent(v, k)]) sum.head += weight;
        }
    }
    const isKept = (v) => {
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
