// Regard du personnage éveillé : il suit le joueur des yeux, puis de la tête, et lui
// sourit. Les angles sont ceux du regard par rapport au buste, en radians.
import * as THREE from 'three';

const { clamp, damp, degToRad } = THREE.MathUtils;
const MAX_TURN = degToRad(60);           // tête tournée sur le côté
const MAX_UP = degToRad(30), MAX_DOWN = degToRad(35);
export const MAX_EYE_TURN = degToRad(28);       // par rapport à la tête
const MAX_EYE_UP = degToRad(16), MAX_EYE_DOWN = degToRad(20);
const HEAD_SHARE = 0.85;                 // la tête laisse un peu de travail aux yeux
const HEAD_SPEED = 5, EYE_SPEED = 16, SMILE_SPEED = 2.5;   // 1/s
// Au-delà, le joueur est derrière lui : il regarde devant. L'écart évite d'hésiter.
const NOTICE = degToRad(105), LOSE = degToRad(120);

export class Gaze {
    turn = 0; down = 0;                  // tête
    eyeTurn = 0; eyeDown = 0;
    smile = 0;
    #attentive = false;
    #turnSpeed = 0; #downSpeed = 0;

    /**
     * direction : du visage vers le joueur, dans le repère du buste (il regarde vers +Z) ;
     * nod : inclinaison de la tête déjà due à l'animation, vers l'avant.
     */
    follow({ x, y, z }, nod, delta) {
        const dt = Math.min(delta, 0.05);
        let turn = Math.atan2(x, z);
        this.#attentive = Math.abs(turn) < (this.#attentive ? LOSE : NOTICE);
        if (!this.#attentive) turn = 0;
        const down = this.#attentive ? -Math.atan2(y, Math.hypot(x, z)) - nod : 0;

        // Ressort amorti : la tête démarre et s'arrête en douceur
        const ease = (angle, speed, goal) => (
            speed + ((goal - angle) * HEAD_SPEED - 2 * speed) * HEAD_SPEED * dt);
        this.#turnSpeed = ease(this.turn, this.#turnSpeed, clamp(turn * HEAD_SHARE, -MAX_TURN, MAX_TURN));
        this.#downSpeed = ease(this.down, this.#downSpeed, clamp(down * HEAD_SHARE, -MAX_UP - nod, MAX_DOWN - nod));
        this.turn += this.#turnSpeed * dt;
        this.down += this.#downSpeed * dt;

        // Les yeux, plus vifs, font le reste du chemin
        this.eyeTurn = damp(this.eyeTurn, clamp(turn - this.turn, -MAX_EYE_TURN, MAX_EYE_TURN), EYE_SPEED, dt);
        this.eyeDown = damp(this.eyeDown, clamp(down - this.down, -MAX_EYE_UP, MAX_EYE_DOWN), EYE_SPEED, dt);
        this.smile = damp(this.smile, this.#attentive ? 1 : 0, SMILE_SPEED, dt);
    }
}
