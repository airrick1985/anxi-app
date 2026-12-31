// Critically damped springs: they start and stop softly and take a new goal at any time.
export function createSprings(count) {
    const at = new Float64Array(count);
    const speed = new Float64Array(count);
    const goal = new Float64Array(count);
    const time = new Float64Array(count).fill(0.25); // seconds, about a quarter of the way there

    // Returns false once everything has come to rest.
    function step(dt) {
        let moving = false;
        for (let i = 0; i < count; i++) {
            const gap = at[i] - goal[i];
            if (Math.abs(gap) < 0.004 && Math.abs(speed[i]) < 0.02) {
                at[i] = goal[i];
                speed[i] = 0;
                continue;
            }
            const w = 2 / time[i];
            const x = w * dt;
            const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
            const push = (speed[i] + w * gap) * dt;
            speed[i] = (speed[i] - w * push) * decay;
            at[i] = goal[i] + (gap + push) * decay;
            moving = true;
        }
        return moving;
    }
    function jump() {
        at.set(goal);
        speed.fill(0);
    }
    return { at, goal, time, step, jump };
}
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
