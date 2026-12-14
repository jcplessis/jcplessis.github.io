// Modèles personnels, visibles uniquement sur le serveur de développement.
// Ils vivent dans xr/local/ (exclu de git, car non redistribuables) et sont
// décrits par xr/local/models.json :
//   [{ "file": "perso/perso.pmx", "position": [2, 0, -1], "rotation": 0, "scale": 0.08 }]
// rotation est en degrés ; position, rotation et scale sont facultatifs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FOLDER = 'local/';
const MMD_SCALE = 0.08;      // 1 unité MMD ≈ 8 cm

async function loadModel(file) {
    const url = FOLDER + file;
    if (/\.pm[dx]$/i.test(file)) {
        // Chargé à la demande : inutile sur le site public
        const { MMDLoader } = await import('three/addons/loaders/MMDLoader.js');
        return { object: await new MMDLoader().loadAsync(url), defaultScale: MMD_SCALE };
    }
    const gltf = await new GLTFLoader().loadAsync(url);
    return { object: gltf.scene, defaultScale: 1 };
}

/** Charge les modèles locaux et appelle onModel(object) pour chacun. */
export async function loadLocalModels(onModel) {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;

    const response = await fetch(FOLDER + 'models.json', { cache: 'no-store' });
    if (!response.ok) return;

    for (const { file, position = [2, 0, -1], rotation = 0, scale } of await response.json()) {
        try {
            const { object, defaultScale } = await loadModel(file);
            object.position.fromArray(position);
            object.rotation.y = THREE.MathUtils.degToRad(rotation);
            object.scale.setScalar(scale ?? defaultScale);
            onModel(object);
        } catch (error) {
            console.error(`Erreur chargement modèle local ${file} :`, error);
        }
    }
}
