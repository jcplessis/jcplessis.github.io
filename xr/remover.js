// Mode suppression : on vise un accessoire de tête ou un arbre, qui s'allume, et on le
// retire. Rien n'est effacé des fichiers : tout revient en rechargeant la page ou le costume.
import * as THREE from 'three';
import { findAccessories } from './accessories.js';

const AIM_INTERVAL = 0.1;                // s entre deux recherches de ce qui est visé
const DEPTH = 0.25;                      // m, un accessoire plus loin derrière le corps est caché
const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), Infinity);
const BURIED = new THREE.Matrix4().makeTranslation(0, -1e4, 0);

/**
 * characters : personnages présents. trees : essences d'arbres, chacune une liste
 * d'InstancedMesh (feuillage, tronc...). onChange() : quelque chose a été retiré ou remis.
 * Renvoie { active, toggle(), remove(ray), update(delta, rays) }.
 */
export function createRemover({ scene, menu, characters, trees, onChange }) {
    const raycaster = new THREE.Raycaster();
    const glow = new THREE.MeshBasicMaterial({
        color: 0xff5040, transparent: true, opacity: 0.6, side: THREE.DoubleSide, fog: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const accessories = new WeakMap();   // géométrie → accessoires
    const history = [];                  // { label, isPresent(), restore() }
    let active = false;
    let target = null;                   // { key, label, highlight, parent, take() }
    let sinceAim = 0;

    // Les modèles articulés d'un personnage
    function skinnedMeshes({ mesh }) {
        if (mesh.userData.articulated) return [mesh.userData.articulated];
        const found = [];
        mesh.traverse((child) => { if (child.isSkinnedMesh) found.push(child); });
        return found;
    }

    function accessoriesOf(skinned, unit) {
        const { geometry } = skinned;
        if (!accessories.has(geometry)) accessories.set(geometry, findAccessories(skinned, unit));
        return accessories.get(geometry).filter(({ saved }) => !saved);
    }

    // Copie ne montrant que ces triangles, dans la pose actuelle du personnage
    function extract({ mesh }, skinned, offsets) {
        const source = skinned.parent ? skinned : mesh;      // endormi : modèle figé
        const { attributes, index } = source.geometry;
        const geometry = new THREE.BufferGeometry();
        for (const name of ['position', 'skinIndex', 'skinWeight']) {
            if (attributes[name]) geometry.setAttribute(name, attributes[name]);
        }
        geometry.setIndex(offsets.flatMap((t) => [index.array[t], index.array[t + 1], index.array[t + 2]]));
        geometry.boundingSphere = EVERYWHERE;
        const copy = source.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, glow) : new THREE.Mesh(geometry, glow);
        if (source.isSkinnedMesh) {
            copy.bind(source.skeleton, source.bindMatrix);
            copy.bindMode = source.bindMode;
            copy.boundingSphere = EVERYWHERE;
        }
        copy.frustumCulled = false;
        copy.position.copy(source.position);
        copy.quaternion.copy(source.quaternion);
        copy.scale.copy(source.scale);
        source.parent.updateWorldMatrix(true, false);
        copy.matrixWorld.multiplyMatrices(source.parent.matrixWorld, source.matrix);
        if (copy.isSkinnedMesh) copy.bindMatrixInverse.copy(source.bindMatrixInverse);
        return { copy, parent: source.parent };
    }

    function takeAccessory(character, { geometry }, accessory) {
        const { index } = geometry;      // partagé par le modèle articulé et le modèle figé
        accessory.saved = accessory.offsets.map((t) => [...index.array.slice(t, t + 3)]);
        // Un triangle réduit à un point ne se voit plus
        accessory.offsets.forEach((t, i) => index.array.fill(accessory.saved[i][0], t, t + 3));
        index.needsUpdate = true;
        history.push({
            isPresent: () => characters.includes(character) && skinnedMeshes(character).some((s) => s.geometry === geometry),
            restore() {
                accessory.offsets.forEach((t, i) => index.array.set(accessory.saved[i], t));
                accessory.saved = null;
                index.needsUpdate = true;
            }
        });
    }

    function aimAccessory(character) {
        for (const skinned of skinnedMeshes(character)) {
            const found = accessoriesOf(skinned, character.mesh.scale.y);
            if (!found.length) continue;
            const { copy } = extract(character, skinned, found.flatMap(({ offsets }) => offsets));
            const hit = raycaster.intersectObject(copy, false)[0];
            copy.geometry.dispose();
            if (!hit) continue;
            let face = hit.faceIndex;
            const accessory = found.find(({ offsets }) => (face -= offsets.length) < 0);
            return { distance: hit.distance, character, skinned, accessory };
        }
        return null;
    }

    function takeTree(meshes, i) {
        const matrices = meshes.map((mesh) => {
            const matrix = new THREE.Matrix4();
            mesh.getMatrixAt(i, matrix);
            return matrix;
        });
        const place = (matrixOf) => meshes.forEach((mesh, k) => {
            mesh.setMatrixAt(i, matrixOf(k));
            mesh.instanceMatrix.needsUpdate = true;
        });
        place(() => BURIED);
        history.push({ isPresent: () => true, restore: () => place((k) => matrices[k]) });
    }

    // Ce que vise un rayon : { key, label, highlight(), take() }, ou null
    function aim(ray) {
        if (menu.isAimed(ray)) return null;
        raycaster.ray.copy(ray);
        const body = raycaster.intersectObjects(characters.map(({ mesh }) => mesh), false)[0];
        const hidden = (character, distance) => body
            && distance > body.distance + (character?.mesh === body.object ? DEPTH : 0);

        const worn = characters.map(aimAccessory)
            .filter((hit) => hit && !hidden(hit.character, hit.distance))
            .sort((a, b) => a.distance - b.distance)[0];
        if (worn) {
            const { character, skinned, accessory } = worn;
            return {
                key: accessory,
                source: skinned.parent ? skinned : character.mesh,
                label: `Accessoire de ${character.name}`,
                highlight: () => extract(character, skinned, accessory.offsets),
                take: () => takeAccessory(character, skinned, accessory)
            };
        }

        const hit = raycaster.intersectObjects(trees.flat(), false)[0];
        if (!hit || hidden(null, hit.distance)) return null;
        const meshes = trees.find((list) => list.includes(hit.object));
        const i = hit.instanceId;
        return {
            key: `${trees.indexOf(meshes)}/${i}`,
            label: 'Arbre',
            highlight() {
                const copy = new THREE.Group();
                for (const mesh of meshes) {
                    const part = new THREE.Mesh(mesh.geometry, glow);
                    part.matrixAutoUpdate = false;
                    mesh.getMatrixAt(i, part.matrix);
                    copy.add(part);
                }
                return { copy, parent: scene };
            },
            take: () => takeTree(meshes, i)
        };
    }

    function point(next) {
        if (next?.key === target?.key && next?.source === target?.source) return;
        target?.copy.removeFromParent();
        if (target?.source) target.copy.geometry.dispose();
        target = next;
        if (!next) return;
        const { copy, parent } = next.highlight();
        next.copy = copy;
        parent.add(copy);
    }

    function restore(count) {
        while (count > 0 && history.length) {
            const step = history.pop();
            if (step.isPresent()) count--;
            step.restore();
        }
        onChange();
    }

    const actions = [
        { label: 'Remettre le dernier', run: () => restore(1) },
        { label: 'Tout remettre', run: () => restore(Infinity) },
        { label: 'Terminer', run: () => menu.close() }
    ];
    const panel = {
        aside: true,
        size: 0.36,
        drop: 0.55,
        title: () => (target ? `Supprimer : ${target.label}` : 'Visez un accessoire ou un arbre'),
        items: () => actions.map(({ label }) => ({ label, action: true })),
        choose(i) { actions[i].run(); },
        onClose() {
            active = false;
            point(null);
        }
    };
    const start = () => {
        menu.show(panel);
        active = true;
    };

    return {
        get active() { return active; },
        start,
        toggle() {
            if (active) menu.close();
            else start();
        },
        /** Retire ce que vise ce rayon. Renvoie false s'il n'y a rien à retirer. */
        remove(ray) {
            const aimed = aim(ray);
            if (!aimed) return false;
            point(null);
            aimed.take();
            onChange();
            return true;
        },
        /** À appeler à chaque image avec les rayons de pointage actifs. */
        update(delta, rays) {
            if (!active || (sinceAim += delta) < AIM_INTERVAL) return;
            sinceAim = 0;
            let next = null;
            for (const ray of rays) next ??= aim(ray);
            point(next);
        }
    };
}
