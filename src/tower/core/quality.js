// Keeps movement smooth on hardware that cannot draw the full picture in time. Too many slow
// frames in a row and the picture is drawn smaller, down to half its width, for as long as things
// move. As soon as they rest it is drawn once more in full.
const steps = [1, 0.82, 0.66, 0.5];
const budget = 20.5; // ms from frame to frame, which leaves screens with 50 pictures a second alone
const rest = 160; // ms without a frame until the full picture returns

// show(scale) changes the size of the picture, redraw() draws it once.
export function createQuality(show, redraw) {
    const last = steps.length - 1;
    let level = 0; // step for things that move
    let shown = 0; // step on the screen
    let skip = 0; // frames and
    let wait = 0; // ms that do not count after a change, while older frames are still on their way
    let count = 0;
    let sum = 0;
    let worst = 0;
    let second = 0;
    let full = 0; // ms per frame in full size, when that was too long
    let fullAt = 0; // and when that was
    let sure = 0; // until then the smallest size is known to help
    let calm = 0; // ms of smooth movement in a smaller size
    let patience = 20e3; // of those until a larger size gets another try
    let trying = false;
    let quiet = 0; // no more changes before this moment
    let doubt = 60e3; // ms of that
    let timer = 0;

    function to(step) {
        if (shown === step) return;
        shown = step;
        skip = 5;
        wait = 400;
        count = sum = worst = second = 0;
        show(steps[step]);
    }
    function judge(mean, now) {
        if (mean > budget) {
            if (trying) patience = Math.min(patience * 2, 600e3);
            trying = false;
            calm = 0;
            if (!level) {
                full = mean;
                fullAt = now;
            }
            if (level === last) {
                if (now < sure) return;
                if (mean < full * 0.85) {
                    sure = now + 60e3;
                    doubt = 60e3;
                } else {
                    // The size makes no difference: the screen is slow by itself, or the processor is
                    // busy. Unless the comparison is from another view, then the full size is timed anew.
                    level = 0;
                    if (now - fullAt < 5e3) {
                        quiet = now + doubt;
                        doubt = Math.min(doubt * 2, 600e3);
                    }
                }
                return;
            }
            const share = (steps[level] ** 2 * budget * 0.8) / mean;
            do level++;
            while (level < last && steps[level] ** 2 > share);
        } else if (level) {
            trying = false;
            calm += sum;
            if (calm < patience) return;
            calm = 0;
            trying = true;
            level--;
        }
    }
    return {
        // Before every frame of a movement. gap: ms since the one before, 0 for the first.
        moving(gap, now) {
            clearTimeout(timer);
            timer = 0;
            to(level);
            if (skip > 0 || wait > 0) {
                skip--;
                wait -= gap;
            }
            // A longer gap means that the page was in the background.
            else if (gap && gap < 1000) {
                sum += gap;
                count++;
                if (gap > worst) {
                    second = worst;
                    worst = gap;
                } else if (gap > second) second = gap;
                if (count < 8 || (count < 24 && sum < 500)) return;
                // Without the two longest, which may have built a shader.
                if (now > quiet) judge((sum - worst - second) / (count - 2), now);
                count = sum = worst = second = 0;
            }
        },
        // After the last one.
        still() {
            if (!shown || timer) return;
            timer = setTimeout(() => {
                timer = 0;
                to(0);
                redraw();
            }, rest);
        },
        full: () => to(0),
        get scale() { return steps[shown]; },
    };
}
