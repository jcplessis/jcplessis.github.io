// Poses fixes. pose(p) modifie une pose de repos p (voir restPose dans
// character-rig.js). Bras : [vers l'extérieur, vers le haut, vers l'avant],
// comme facing, direction vers laquelle tourner la paume.
// Jambes : swing (cuisse, négatif = vers l'avant), spread et turn (vers l'extérieur),
// knee (genou plié), ankle (positif = pointe du pied vers le bas).
const FIST = [1.25, 1.35, 1.35, 1.35];
const bothArms = ({ left, right }, change) => [left, right].forEach(change);
const bothLegs = ({ legs }, change) => [legs.left, legs.right].forEach(change);

function handOnHip(arm) {
    arm.upper = [0.85, -0.85, -0.4];
    arm.fore = [-0.85, -0.55, 0.5];
    arm.palm = 0.6;
}

export const POSES = {
    hip: {
        label: 'Main sur la hanche',
        pose(p) {
            handOnHip(p.right);
            p.legs.left.spread = 0.12;
            p.legs.left.turn = 0.3;
            p.tilt = -0.05;
            p.headTilt = 0.1;
        }
    },
    hips: {
        label: 'Poings sur les hanches',
        pose(p) {
            bothArms(p, (arm) => {
                handOnHip(arm);
                arm.fingers = FIST;
            });
            bothLegs(p, (leg) => { leg.spread = 0.16; leg.turn = 0.2; });
            p.lean = -0.06;
        }
    },
    crossed: {
        label: 'Bras croisés',
        pose(p) {
            p.left.upper = [0.2, -1, 0.35];
            p.left.fore = [-1, 0.15, 0.45];
            p.right.upper = [0.2, -1, 0.5];
            p.right.fore = [-1, 0.2, 0.75];
            bothArms(p, (arm) => { arm.fingers = [0.3, 0.3, 0.3, 0.3]; });
            p.legs.right.spread = 0.1;
            p.legs.right.turn = 0.25;
            p.lean = -0.04;
        }
    },
    thinking: {
        label: 'En réflexion',
        pose(p) {
            p.right.upper = [0.05, -1, 0.45];
            p.right.fore = [-0.35, 1, 0.35];
            p.right.facing = [0, 0, -1];
            p.right.fingers = [0.3, 0.9, 1, 1];
            p.left.upper = [0.15, -1, 0.3];
            p.left.fore = [-1, 0.05, 0.6];
            p.nod = 0.12;
            p.headTilt = 0.1;
            p.headTurn = -0.12;
        }
    },
    victory: {
        label: 'V de la victoire',
        pose(p) {
            p.right.upper = [0.7, -0.75, 0.45];
            p.right.fore = [-0.05, 1, 0.3];
            p.right.facing = [0, 0, 1];
            p.right.fingers = [-0.2, -0.2, 1.3, 1.3];
            p.right.splay = 0.22;
            handOnHip(p.left);
            p.headTilt = 0.16;
            p.tilt = 0.06;
            p.legs.left.spread = 0.1;
            p.smile = 1;
        }
    },
    behind: {
        label: 'Mains dans le dos',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.3, -1, -0.4];
                arm.fore = [-0.6, -0.9, -0.45];
            });
            p.lean = 0.1;
            p.headTilt = 0.12;
            p.legs.right.spread = -0.03;
        }
    },
    pointing: {
        label: 'Doigt pointé',
        pose(p) {
            p.right.upper = [0.35, 0.02, 1];
            p.right.fore = [0.1, 0.06, 1];
            p.right.fingers = [-0.2, 1.35, 1.35, 1.35];
            handOnHip(p.left);
            p.twist = 0.15;
            p.legs.left.swing = 0.15;
            p.legs.right.swing = -0.15;
        }
    },
    fist: {
        label: 'Poing levé',
        pose(p) {
            p.right.upper = [0.35, 1, 0.15];
            p.right.fore = [0.05, 1, 0.1];
            p.right.fingers = FIST;
            p.left.upper = [0.45, -1, -0.1];
            p.left.fore = [0.1, -0.4, 1];
            p.left.fingers = FIST;
            bothLegs(p, (leg) => { leg.spread = 0.18; });
            p.nod = -0.15;
            p.smile = 1;
        }
    },
    welcome: {
        label: 'Bras ouverts',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [1, -0.35, 0.45];
                arm.fore = [0.8, 0.1, 0.8];
                arm.facing = [0, 0.6, 1];
            });
            p.curl = 0.08;
            p.lean = -0.04;
        }
    },
    prayer: {
        label: 'Mains jointes',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.35, -1, 0.3];
                arm.fore = [-0.6, 0.8, 0.5];
                arm.facing = [-1, 0, 0];
            });
            p.curl = 0.03;
            p.nod = 0.2;
        }
    },
    salute: {
        label: 'Salut militaire',
        pose(p) {
            p.right.upper = [1, 0.05, 0.25];
            p.right.fore = [-0.85, 0.75, 0.2];
            p.right.facing = [0, -1, 0.3];
            p.left.upper = [0.12, -1, 0];
            p.left.fore = [0.05, -1, 0.05];
            p.curl = 0.02;
            p.lean = -0.05;
        }
    },
    guard: {
        label: 'Garde de kung-fu',
        pose(p) {
            p.left.upper = [0.25, -0.35, 1];
            p.left.fore = [-0.1, 0.55, 1];
            p.left.palm = 0.3;
            p.right.upper = [0.4, -1, 0.1];
            p.right.fore = [-0.35, 0.45, 1];
            p.curl = 0.05;
            p.legs.left = { swing: -0.75, spread: 0.12, turn: 0, knee: 0.85, ankle: -0.1 };
            p.legs.right = { swing: 0.15, spread: 0.2, turn: 0.4, knee: 0.55, ankle: -0.7 };
            p.twist = -0.3;
            p.headTurn = 0.3;
        }
    },
    balance: {
        label: 'En équilibre',
        pose(p) {
            p.legs.left = { swing: 0.4, spread: 0.05, turn: 0.1, knee: 0.7, ankle: 0.6 };
            p.lean = 0.12;
            p.nod = -0.12;
            p.left.upper = [1, 0.1, -0.3];
            p.left.fore = [1, 0.05, -0.2];
            p.right.upper = [0.35, 0.45, 1];
            p.right.fore = [0.1, 0.5, 1];
            p.curl = 0.06;
        }
    },
    sitting: {
        label: 'Assis au sol',
        pose(p) {
            p.legs.left = { swing: -1.5, spread: 0, turn: 0, knee: 0.08, ankle: 0.3 };
            p.legs.right = { swing: -1.55, spread: -0.02, turn: 0, knee: 0.2, ankle: 0.2 };
            bothArms(p, (arm) => {
                arm.upper = [0.35, -1, -0.65];
                arm.fore = [0.15, -1, -0.35];
            });
            p.lean = -0.2;
            p.nod = 0.1;
        }
    },
    kneeling: {
        label: 'À genoux',
        pose(p) {
            bothLegs(p, (leg) => Object.assign(leg, { swing: -1.2, spread: 0.1, turn: 0, knee: 2.7, ankle: 1.2 }));
            bothArms(p, (arm) => {
                arm.upper = [0.2, -1, 0.15];
                arm.fore = [-0.35, -0.75, 0.8];
            });
        }
    },
    heart: {
        label: 'Main sur le cœur',
        pose(p) {
            p.right.upper = [0.3, -1, 0.3];
            p.right.fore = [-1, 0.5, 0.45];
            p.right.facing = [0, 0, -1];
            p.nod = 0.1;
            p.headTilt = 0.08;
        }
    },
    hush: {
        label: 'Chut !',
        pose(p) {
            p.right.upper = [0.35, -0.7, 0.85];
            p.right.fore = [-0.6, 1, -0.1];
            p.right.facing = [-1, 0, 0.2];
            p.right.fingers = [-0.2, 1.35, 1.35, 1.35];
            handOnHip(p.left);
            p.lean = 0.08;
            p.headTilt = 0.1;
        }
    },
    hello: {
        label: 'Coucou',
        pose(p) {
            p.right.upper = [0.9, -0.35, 0.3];
            p.right.fore = [0.2, 1, 0.15];
            p.right.facing = [0, 0, 1];
            p.curl = 0.04;
            p.headTilt = 0.14;
            p.tilt = 0.04;
            p.smile = 1;
        }
    },
    shrug: {
        label: 'Aucune idée',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.35, -1, 0.1];
                arm.fore = [0.85, 0.35, 0.6];
                arm.facing = [0, 1, 0];
            });
            p.curl = 0.1;
            p.headTilt = 0.18;
        }
    },
    relaxed: {
        label: 'Mains derrière la tête',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [1, 0.5, 0];
                arm.fore = [-1, 0.35, -0.5];
                arm.facing = [0, 0, 1];
            });
            p.lean = -0.06;
            p.legs.left.spread = 0.1;
            p.legs.left.turn = 0.25;
        }
    },
    thumb: {
        label: 'Pouce levé',
        pose(p) {
            p.right.upper = [0.3, -0.8, 0.6];
            p.right.fore = [0, 0.35, 1];
            p.right.facing = [-1, 0, 0];
            p.right.fingers = FIST;
            handOnHip(p.left);
            p.headTilt = 0.1;
            p.smile = 1;
        }
    },
    stop: {
        label: 'Stop',
        pose(p) {
            p.right.upper = [0.3, -0.25, 1];
            p.right.fore = [0, 0.6, 1];
            p.right.facing = [0, -0.6, 1];
            p.curl = 0.02;
            p.legs.left.swing = 0.15;
            p.legs.right.swing = -0.15;
        }
    },
    present: {
        label: 'Présentation',
        pose(p) {
            p.left.upper = [0.8, -0.8, 0.3];
            p.left.fore = [1, 0.15, 0.5];
            p.left.facing = [0, 1, 0.3];
            p.right.upper = [0.3, -1, 0.2];
            p.right.fore = [-1, 0.1, 0.5];
            p.right.facing = [0, 0, -1];
            p.curl = 0.06;
            p.twist = 0.12;
            p.headTilt = -0.08;
        }
    },
    bowing: {
        label: 'Salutation',
        pose(p) {
            p.right.upper = [0.3, -1, 0.35];
            p.right.fore = [-1, 0.3, 0.6];
            p.right.facing = [0, 0, -1];
            p.left.upper = [0.8, -0.7, -0.2];
            p.left.fore = [0.9, -0.3, -0.1];
            p.left.facing = [0, 0, 1];
            p.curl = 0.06;
            p.lean = 0.45;
            p.nod = 0.15;
            p.legs.right.swing = 0.12;
        }
    },
    doubleVictory: {
        label: 'Double V',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.75, -0.75, 0.4];
                arm.fore = [0.1, 1, 0.3];
                arm.facing = [0, 0, 1];
                arm.fingers = [-0.2, -0.2, 1.3, 1.3];
                arm.splay = 0.22;
            });
            p.headTilt = 0.12;
            p.smile = 1;
        }
    },
    cheer: {
        label: 'Hourra',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.65, 1, 0.15];
                arm.fore = [0.3, 1, 0.1];
                arm.facing = [0, 0, 1];
            });
            bothLegs(p, (leg) => { leg.spread = 0.14; });
            p.curl = 0.03;
            p.nod = -0.12;
            p.smile = 1;
            p.mouth = 0.5;
        }
    },
    clasped: {
        label: 'Mains croisées devant',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.35, -1, 0.35];
                arm.fore = [-0.65, -0.45, 0.75];
                arm.facing = [0, 0, -1];
            });
            p.nod = 0.08;
        }
    },
    lookout: {
        label: 'Regard au loin',
        pose(p) {
            p.right.upper = [0.9, 0.3, 0.5];
            p.right.fore = [-0.9, 0.75, 0.25];
            p.right.facing = [0, -1, 0.1];
            p.curl = 0.03;
            handOnHip(p.left);
            p.lean = 0.08;
            p.legs.left.swing = 0.12;
            p.legs.right.swing = -0.15;
        }
    },
    archer: {
        label: "Tir à l'arc",
        pose(p) {
            p.left.upper = [1, 0.02, 0.15];
            p.left.fore = [1, 0.02, 0.1];
            p.left.facing = [0, 0, 1];
            p.left.fingers = FIST;
            p.right.upper = [1, 0.05, 0.2];
            p.right.fore = [-1, 0.1, 0.25];
            p.right.facing = [0, 0, -1];
            p.right.fingers = [1, 1, 1, 1.3];
            bothLegs(p, (leg) => { leg.spread = 0.18; leg.turn = 0.25; });
            p.headTurn = 0.7;
        }
    },
    walking: {
        label: 'En marche',
        pose(p) {
            p.legs.left = { swing: -0.4, spread: 0, turn: 0, knee: 0.15, ankle: -0.05 };
            p.legs.right = { swing: 0.3, spread: 0, turn: 0, knee: 0.25, ankle: 0.15 };
            p.right.upper = [0.2, -1, 0.35];
            p.right.fore = [0, -1, 0.7];
            p.left.upper = [0.25, -1, -0.4];
            p.left.fore = [0.1, -1, -0.15];
            p.twist = 0.08;
            p.lean = 0.04;
        }
    },
    hug: {
        label: 'Câlin',
        pose(p) {
            bothArms(p, (arm) => {
                arm.upper = [0.55, -0.35, 1];
                arm.fore = [-0.05, 0.1, 1];
                arm.facing = [-1, 0.2, 0];
            });
            p.curl = 0.1;
            p.lean = 0.1;
            p.headTilt = 0.12;
            p.smile = 1;
        }
    }
};
