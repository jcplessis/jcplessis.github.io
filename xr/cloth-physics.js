// Physique des cheveux et des tissus, d'après les réglages fournis avec les modèles
// MMD (masse, freinage, angle maximum, ressort de chaque pièce). Chaque personnage
// éveillé a son propre monde physique, détruit dès qu'il se fige.
import * as THREE from 'three';
import { HAND_RADIUS, SWAY_REACH, hands } from './hands.js';

const AMMO_URL = 'https://unpkg.com/three@0.160.0/examples/jsm/libs/ammo.wasm.js';
const STEP = 1 / 65;          // s, pas de calcul conseillé par three.js
const MAX_STEPS = 4;          // par image, au-delà la physique ralentit
const STALL = 0.25;           // s, image trop longue : on repart de la pose
const MAX_TURN = 20;          // rad/s, évite que de petites pièces se retournent d'un coup
const MAX_STRETCH = 1;        // unité MMD (8 cm), évite que le tissu s'étire
const GROUND_DEPTH = 10;      // unités MMD, pour que rien ne traverse le sol
const GRAVITY = 98;           // réglage de three.js pour les modèles MMD
const WIND = 14;              // même unité que la gravité
const WIND_DIRECTION = new THREE.Vector3(0.8, 0, 0.5).normalize();   // celle de l'herbe
const SWAY_RATE = 12;         // 1/s, vitesse à laquelle une jupe suit la main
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

        // Groupe de collision réservé à ce que touchent seulement les pièces données.
        // Le moteur n'en a que 16 : on en prend un que le modèle n'utilise pas.
        reserveGroup(bodies) {
            this.usedGroups ??= new Set(this.bodies.map(({ params }) => params.groupIndex));
            let index = 15;
            while (index > 0 && this.usedGroups.has(index)) index--;
            this.usedGroups.add(index);
            const group = 1 << index;
            for (const piece of this.bodies) {
                const proxy = piece.body.getBroadphaseProxy();
                const others = proxy.get_m_collisionFilterMask() & ~group;
                proxy.set_m_collisionFilterMask(bodies.includes(piece) ? others | group : others);
            }
            return group;
        }

        /** Sol sur lequel reposent les pièces données. */
        addGround(height, bodies) {
            const group = this.reserveGroup(bodies);
            const size = new Ammo.btVector3(200, GROUND_DEPTH, 200);
            const shape = new Ammo.btBoxShape(size);
            const place = new Ammo.btTransform();
            place.setIdentity();
            size.setValue(0, height - GROUND_DEPTH, 0);
            place.setOrigin(size);
            const state = new Ammo.btDefaultMotionState(place);
            size.setValue(0, 0, 0);
            const info = new Ammo.btRigidBodyConstructionInfo(0, state, shape, size);
            const body = new Ammo.btRigidBody(info);
            [info, place, size].forEach((o) => Ammo.destroy(o));
            this.world.addRigidBody(body, group, 0xffff);
            this.ground = { body, state, shape };
        }

        /** Boules invisibles pour les mains, qui ne poussent que les pièces données. */
        addHands(count, radius, bodies) {
            const group = this.reserveGroup(bodies);
            this.vector = new Ammo.btVector3(0, 0, 0);
            this.transform = new Ammo.btTransform();
            this.transform.setIdentity();
            this.hands = Array.from({ length: count }, () => {
                this.vector.setValue(0, -1000, 0);
                this.transform.setOrigin(this.vector);
                const shape = new Ammo.btSphereShape(radius);
                const state = new Ammo.btDefaultMotionState(this.transform);
                this.vector.setValue(0, 0, 0);
                const info = new Ammo.btRigidBodyConstructionInfo(0, state, shape, this.vector);
                const body = new Ammo.btRigidBody(info);
                Ammo.destroy(info);
                body.setCollisionFlags(body.getCollisionFlags() | 2);    // déplacée par nous
                body.setActivationState(4);                              // jamais endormie
                this.world.addRigidBody(body, group, 0xffff);
                return { body, state, shape };
            });
        }

        moveHand(i, { x, y, z }) {
            this.vector.setValue(x, y, z);
            this.transform.setOrigin(this.vector);
            this.hands[i].state.setWorldTransform(this.transform);
        }

        push(body, { x, y, z }) {
            this.vector.setValue(x, y, z);
            body.applyCentralImpulse(this.vector);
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
            for (const { body, state, shape } of [...this.hands, this.ground ?? []].flat()) {
                this.world.removeRigidBody(body);
                [body, state, shape].forEach((o) => Ammo.destroy(o));
            }
            [this.vector, this.transform].forEach((o) => Ammo.destroy(o));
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
const hand = new THREE.Vector3();
const sway = new THREE.Vector3();
const AWAY = new THREE.Vector3(0, -1000, 0);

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
        this.size = skinned.scale.x;
        this.hanging = this.findHanging();
        const draped = this.physics.bodies.filter(({ params }) => params.draped && params.type !== 0);
        if (draped.length) this.physics.addGround(0, draped);
        this.physics.addHands(hands.length, HAND_RADIUS / this.size,
            this.pieces.filter((piece) => !this.hanging.includes(piece)).map(({ body }) => body));
    }

    // Les jupes et bas de robes : ce qui pend du bassin, ou devant lui. Les mains les
    // font onduler, mais ne peuvent pas les soulever.
    findHanging() {
        const hip = this.skinned.skeleton.bones.find(({ name }) => name === '左足');
        const height = hip?.matrixWorld.elements[13] ?? 0, depth = hip?.matrixWorld.elements[14] ?? 0;
        return this.pieces.filter(({ bone }) => {
            let above = bone.parent;
            while (above && above.name !== '上半身') above = above.parent;
            const { elements } = bone.matrixWorld;
            return !above || (elements[13] < height && elements[14] > depth);
        });
    }

    touch(delta) {
        const { parent } = this.skinned;
        hands.forEach(({ active, position: place, sway: speed }, i) => {
            if (!active) {
                this.physics.moveHand(i, AWAY);
                return;
            }
            parent.worldToLocal(hand.copy(place)).divideScalar(this.size);
            this.physics.moveHand(i, hand);
            sway.copy(speed).applyQuaternion(rotation).divideScalar(this.size);
            if (sway.lengthSq() < 0.01) return;
            for (const { body: { body, params } } of this.hanging) {
                const origin = body.getCenterOfMassTransform().getOrigin();
                const distance = hand.distanceTo(position.set(origin.x(), origin.y(), origin.z()));
                const share = Math.max(0, 1 - (distance * this.size) / SWAY_REACH) * Math.min(1, SWAY_RATE * delta);
                if (share) this.physics.push(body, position.copy(sway).multiplyScalar(params.weight * share));
            }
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
        this.touch(delta);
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
