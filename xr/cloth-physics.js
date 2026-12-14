// Physique des cheveux et des tissus, d'après les réglages fournis avec les modèles
// MMD (masse, freinage, angle maximum, ressort de chaque pièce). Chaque personnage
// éveillé a son propre monde physique, détruit dès qu'il se fige.
import * as THREE from 'three';

const AMMO_URL = 'https://unpkg.com/three@0.160.0/examples/jsm/libs/ammo.wasm.js';
const STEP = 1 / 65;          // s, pas de calcul conseillé par three.js
const MAX_STEPS = 4;          // par image, au-delà la physique ralentit
const STALL = 0.25;           // s, image trop longue : on repart de la pose
const MAX_TURN = 20;          // rad/s, évite que de petites pièces se retournent d'un coup
const MAX_STRETCH = 1;        // unité MMD (8 cm), évite que le tissu s'étire
const GRAVITY = 98;           // réglage de three.js pour les modèles MMD
const WIND = 14;              // même unité que la gravité
const WIND_DIRECTION = new THREE.Vector3(0.8, 0, 0.5).normalize();   // celle de l'herbe
const RIGID = /胸|chest/i;    // ces pièces suivent simplement le buste

let ClothPhysics = null;      // défini une fois le moteur chargé
let loading = null;

/** Télécharge le moteur physique. Sans lui, les animations marchent quand même. */
export function loadClothPhysics() {
    loading ??= start().catch((error) => console.warn('Physique indisponible :', error));
    return loading;
}

async function start() {
    await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = AMMO_URL;
        script.onload = resolve;
        script.onerror = () => reject(new Error('Ammo.js introuvable'));
        document.head.append(script);
    });
    const [{ MMDPhysics }] = await Promise.all([
        import('three/addons/animation/MMDPhysics.js'),
        // MMDPhysics attend le moteur initialisé dans la variable globale Ammo
        new Promise((resolve) => window.Ammo().then((ammo) => { window.Ammo = ammo; resolve(); }))
    ]);
    ClothPhysics = defineClothPhysics(MMDPhysics);
}

function defineClothPhysics(MMDPhysics) {
    return class extends MMDPhysics {
        // Garde de quoi libérer la mémoire, que le ramasse-miettes ne voit pas
        _createWorld() {
            const config = new Ammo.btDefaultCollisionConfiguration();
            const dispatcher = new Ammo.btCollisionDispatcher(config);
            const broadphase = new Ammo.btDbvtBroadphase();
            const solver = new Ammo.btSequentialImpulseConstraintSolver();
            const world = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, config);
            this.force = new Ammo.btVector3(0, -GRAVITY, 0);
            this.engine = [world, solver, broadphase, dispatcher, config, this.force];
            return world;
        }

        // Le vent s'ajoute à la gravité
        setWind({ x, z }) {
            this.force.setValue(x, -GRAVITY, z);
            this.world.setGravity(this.force);
        }

        // Vitesse indépendante du nombre d'images par seconde
        _stepSimulation(delta) {
            this.world.stepSimulation(delta, MAX_STEPS, STEP);
        }

        // La recopie vers les os est faite par Cloth, des parents vers les enfants
        _updateBones() {}

        dispose() {
            for (const { constraint } of this.constraints) {
                this.world.removeConstraint(constraint);
                Ammo.destroy(constraint);
            }
            for (const { body, boneOffsetForm, boneOffsetFormInverse } of this.bodies) {
                this.world.removeRigidBody(body);
                const shape = body.getCollisionShape(), state = body.getMotionState();
                [body, state, shape, boneOffsetForm, boneOffsetFormInverse].forEach((o) => Ammo.destroy(o));
            }
            const { transforms, quaternions, vector3s } = this.manager;
            [...transforms, ...quaternions, ...vector3s, ...this.engine].forEach((o) => Ammo.destroy(o));
        }
    };
}

const ONE = new THREE.Vector3(1, 1, 1);
const target = new THREE.Matrix4();
const local = new THREE.Matrix4();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const scale = new THREE.Vector3();
const wind = new THREE.Vector3();

// Les réglages MMD valent pour un modèle à l'échelle 1, hors de la scène
export function inModelSpace(skinned, action) {
    const { parent } = skinned;
    const size = skinned.scale.x, height = skinned.position.y;
    skinned.parent = null;
    skinned.scale.setScalar(1);
    skinned.position.y = height / size;
    skinned.updateMatrixWorld(true);
    try {
        action();
    } finally {
        skinned.parent = parent;
        skinned.scale.setScalar(size);
        skinned.position.y = height;
    }
}

class Cloth {
    /** Le squelette doit être dans sa position d'origine, bras écartés. */
    constructor(skinned) {
        this.skinned = skinned;
        this.time = 0;
        const { rigidBodies, constraints } = skinned.geometry.userData.MMD;
        const { bones } = skinned.skeleton;
        const params = rigidBodies.map((body) => (
            RIGID.test(body.name + (bones[body.boneIndex]?.name ?? '')) ? { ...body, type: 0 } : body));
        this.physics = new ClothPhysics(skinned, params, constraints);

        const bodies = new Map();
        for (const body of this.physics.bodies) {
            if (body.params.type !== 0 && body.params.boneIndex !== -1) bodies.set(body.bone, body);
        }
        this.pieces = [];
        skinned.traverse((bone) => {             // les parents d'abord
            if (!bodies.has(bone)) return;
            this.pieces.push({
                bone, body: bodies.get(bone),
                restPosition: bone.position.clone(),
                position: bone.position.clone(), quaternion: new THREE.Quaternion()
            });
        });
    }

    /**
     * Place les pièces sur le corps, une fois le personnage dans sa pose de départ.
     * state : état rendu par save(), pour reprendre là où le tissu s'était figé.
     */
    reset(state) {
        state?.forEach(({ position, quaternion }, i) => {
            const piece = this.pieces[i];
            piece.position.copy(position);
            piece.quaternion.copy(quaternion);
            piece.bone.position.copy(position);
            piece.bone.quaternion.copy(quaternion);
        });
        inModelSpace(this.skinned, () => this.physics.reset());
    }

    /** État visible du tissu. */
    save() {
        return this.pieces.map(({ bone }) => ({
            position: bone.position.clone(), quaternion: bone.quaternion.clone()
        }));
    }

    /** Avance la physique. weight : 0 = tissu au repos, 1 = tissu simulé. */
    update(delta, weight) {
        this.time += delta;
        const gust = 0.5 + 0.35 * Math.sin(this.time * 1.6) + 0.15 * Math.sin(this.time * 3.7);
        this.skinned.parent.getWorldQuaternion(rotation).invert();
        this.physics.setWind(wind.copy(WIND_DIRECTION).applyQuaternion(rotation).multiplyScalar(WIND * gust));
        inModelSpace(this.skinned, () => {
            if (delta > STALL) this.physics.reset();
            this.physics.update(Math.min(delta, STALL));
            this.readBones(MAX_TURN * delta);
        });
        for (const piece of this.pieces) {
            piece.bone.position.lerpVectors(piece.restPosition, piece.position, weight);
            piece.bone.quaternion.identity().slerp(piece.quaternion, weight);
        }
    }

    // Place chaque os là où la simulation a mis sa pièce de tissu
    readBones(maxTurn) {
        const { manager } = this.physics;
        for (const piece of this.pieces) {
            const { bone, body } = piece;
            const form = body._getWorldTransformForBone();
            const origin = manager.getOrigin(form), basis = manager.getBasis(form);
            target.compose(
                position.set(origin.x(), origin.y(), origin.z()),
                rotation.set(basis.x(), basis.y(), basis.z(), basis.w()), ONE);
            manager.freeQuaternion(basis);
            manager.freeTransform(form);

            bone.parent.updateWorldMatrix(false, false);
            local.copy(bone.parent.matrixWorld).invert().multiply(target).decompose(position, rotation, scale);
            if (!Number.isFinite(position.x + rotation.w)) throw new Error('simulation instable');

            piece.quaternion.rotateTowards(rotation, maxTurn);
            // Type 1 : pièce libre. Type 2 : elle tourne, mais reste attachée à son os
            if (body.params.type === 1) {
                piece.position.copy(position).sub(piece.restPosition)
                    .clampLength(0, MAX_STRETCH).add(piece.restPosition);
            }
            bone.quaternion.copy(piece.quaternion);
            bone.position.copy(piece.position);
            bone.updateWorldMatrix(false, false);
            if (body.params.type === 2) body._setPositionFromBone();
        }
    }

    /** Remet le tissu au repos et libère la mémoire. */
    dispose() {
        for (const { bone, restPosition } of this.pieces) {
            bone.position.copy(restPosition);
            bone.quaternion.identity();
        }
        this.physics.dispose();
    }
}

/** Physique d'un personnage, ou null si le moteur ou les réglages manquent. */
export function createCloth(skinned) {
    if (!ClothPhysics || !skinned.geometry.userData.MMD?.rigidBodies?.length) return null;
    return new Cloth(skinned);
}
