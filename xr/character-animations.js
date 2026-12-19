// Animations programmées. pose(t, p) modifie une pose de repos p (voir restPose
// dans character-rig.js) à l'instant t, en secondes. L'entrée et la sortie sont
// adoucies automatiquement. Bras : [vers l'extérieur, vers le haut, vers l'avant],
// comme facing, direction vers laquelle tourner la paume.
const { PI, sin, cos, min, max } = Math;
const clamp01 = (x) => min(1, max(0, x));
const ease = (x) => { const c = clamp01(x); return c * c * (3 - 2 * c); };

export const ANIMATIONS = {
    wave: {
        label: "Salut",
        duration: 3,
        pose(t, p) {
            const swing = sin(t * 2 * PI * 1.7);
            p.right.upper = [1, 0.15, 0.25];
            p.right.fore = [0.15 + 0.4 * swing, 1, 0.15];
            p.right.facing = [0, 0, 1];
            p.curl = 0.03;
            p.headTilt = 0.12;
            p.tilt = 0.04 * swing;
            p.smile = 1;
        }
    },
    bow: {
        label: "Révérence",
        duration: 2.8,
        pose(t, p) {
            const down = ease((t - 0.1) / 0.8) * ease((2.6 - t) / 0.8);
            p.lean = 0.75 * down;
            p.nod = 0.25 * down;
            // Les bras pendent devant le buste incliné
            for (const arm of [p.left, p.right]) {
                arm.upper = [0.25, -1, 0.15 * down];
                arm.fore = [0.02, -1, 0.3];
            }
        }
    },
    jump: {
        label: "Saut de joie",
        duration: 2.4,
        pose(t, p) {
            // Deux sauts : élan, envol, réception
            const u = clamp01((t - 0.2) / 2) * 2 % 1;
            const air = clamp01((u - 0.25) / 0.5);
            const flying = air > 0 && air < 1;
            p.height = 4.5 * 4 * air * (1 - air);
            p.crouch = flying ? 0.25 * sin(PI * air) : 0.5 * sin(PI * clamp01(u < 0.25 ? u / 0.25 : (u - 0.75) / 0.25));
            const lift = sin(PI * clamp01(u));
            for (const arm of [p.left, p.right]) {
                arm.upper = [0.8, -0.6 + 1.5 * lift, 0.3];
                arm.fore = [0.5, -0.4 + 1.6 * lift, 0.35];
            }
            p.nod = -0.12;
            p.smile = 1;
            p.mouth = 0.5;
        }
    },
    twirl: {
        label: "Pirouette",
        duration: 2.6,
        pose(t, p) {
            const turn = ease((t - 0.35) / 1.8);
            p.spin = 2 * PI * turn;
            p.height = 1.2 * sin(PI * turn);
            for (const arm of [p.left, p.right]) {
                arm.upper = [1, -0.25, 0.15];
                arm.fore = [1, 0.1, 0.35];
            }
            p.curl = 0.06;
            p.headTilt = 0.1;
            p.smile = 1;
        }
    },
    dance: {
        label: "Danse",
        duration: 6.4,
        pose(t, p) {
            const beat = t * 2 * PI * 0.95;
            p.tilt = 0.12 * sin(beat);
            p.twist = 0.2 * sin(beat);
            p.headTilt = -0.14 * sin(beat);
            p.crouch = 0.13 * (1 - cos(2 * beat));
            [p.left, p.right].forEach((arm, i) => {
                const up = 0.5 + 0.5 * sin(beat + i * PI);
                arm.upper = [0.9, -0.55 + 0.75 * up, 0.35];
                arm.fore = [0.15, 0.55 + 0.6 * up, 0.6];
            });
            p.smile = 1;
        }
    },
    stretch: {
        label: "Étirement",
        duration: 3.6,
        pose(t, p) {
            const reach = ease(t / 1.1) * ease((3.6 - t) / 0.9);
            p.lean = -0.12 * reach;
            p.nod = -0.22 * reach;
            p.tilt = 0.14 * sin((t - 1) * 2.4) * reach;
            for (const arm of [p.left, p.right]) {
                arm.upper = [0.7 - 0.35 * reach, -1 + 2 * reach, 0.1];
                arm.fore = [0.35 - 0.4 * reach, -1 + 2 * reach, 0.1];
            }
            p.smile = reach;
            p.mouth = 0.35 * reach;
        }
    }
};
